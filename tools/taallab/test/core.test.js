// Scheduling, import/export, validation, migrations, review grading, grammar rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dict } from './helpers.js';
import * as F from '../../../assets/js/taallab/core/fsrs.js';
import { makeEntry, migrateEntry, mergeEntries, SCHEMA, skillsFor, dupKey } from '../../../assets/js/taallab/core/model.js';
import { parseFile, guessMapping, toCandidates, englishScore, makeDutchScore, lastLine, parseDelimited } from '../../../assets/js/taallab/core/importers.js';
import { validate, applyFixes } from '../../../assets/js/taallab/core/validate.js';
import { toAnkiTxt, toCSV, toTxt, backupManifest, readManifest, makeGap, ankiGuid } from '../../../assets/js/taallab/core/exporters.js';
import { buildQueue, applyAnswer, ratingsFor } from '../../../assets/js/taallab/core/review.js';
import { weakForms, stemOf, adjNeedsE, adjForm, spellingRule, unstressedPrefix, explainVerb, articlePattern, GERMAN, germanLeak } from '../../../assets/js/taallab/core/dutch.js';
import { tokenize, editDistance, htmlToText, sentences } from '../../../assets/js/taallab/core/text.js';

const DAY = 86400000;

// ---- FSRS -------------------------------------------------------------------------------------------------

test('fsrs: a new card rated good comes back in a few days; again comes back in minutes', () => {
  const now = Date.UTC(2026, 0, 1);
  const c = F.newCard(now);
  const good = F.review(c, F.GOOD, now);
  const days = (good.due - now) / DAY;
  assert.ok(days >= 2 && days <= 5, `good interval ${days}`);
  const again = F.review(c, F.AGAIN, now);
  assert.ok(again.due - now <= 10 * 60000);
  assert.equal(again.st, 1);
});

test('fsrs: intervals grow with successful reviews and shrink after a lapse', () => {
  let now = Date.UTC(2026, 0, 1);
  let c = F.review(F.newCard(now), F.GOOD, now);
  const ivals = [];
  for (let i = 0; i < 4; i++) {
    now = c.due;
    const next = F.review(c, F.GOOD, now);
    ivals.push((next.due - now) / DAY);
    c = next;
  }
  for (let i = 1; i < ivals.length; i++) assert.ok(ivals[i] > ivals[i - 1], `intervals ${ivals}`);
  now = c.due;
  const lapsed = F.review(c, F.AGAIN, now);
  assert.equal(lapsed.lapses, 1);
  assert.ok(lapsed.s < c.s);
  assert.equal(lapsed.st, 3);
});

test('fsrs: retrievability is 90% after exactly one stability', () => {
  assert.ok(Math.abs(F.retrievability(10, 10) - 0.9) < 1e-9);
});

// ---- model and migrations -----------------------------------------------------------------------------

test('entries get skills that fit: nouns article/plural, verbs forms', () => {
  const noun = makeEntry({ nl: 'de hond', pos: 'noun', pl: 'honden' });
  assert.equal(noun.art, 'de');
  assert.equal(noun.lemma, 'hond');
  assert.ok(noun.skills.artpl);
  const verb = makeEntry({ nl: 'schrijven', pos: 'verb', vf: { ps: 'schreef', pp: 'geschreven' } });
  assert.ok(verb.skills.forms);
  assert.deepEqual(skillsFor({ pos: 'intj' }), ['meaning', 'use', 'ear']);
  assert.equal(makeEntry({ nl: 'in ieder geval' }).kind, 'chunk');
});

test('migration from schema 1 keeps everything and upgrades the context', () => {
  const old = { id: 'x1', nl: 'fiets', tr: 'bike', ctx: 'Ik pak de fiets.', created: 1000, skills: { meaning: { st: 2, due: 5, s: 3, d: 5, reps: 2, lapses: 0, last: 1 } }, custom: 'kept' };
  const m = migrateEntry(old, 1);
  assert.equal(m.custom, 'kept');
  assert.equal(m.ctx[0].text, 'Ik pak de fiets.');
  assert.equal(m.skills.meaning.reps, 2, 'review history is not reset');
  assert.ok(m.skills.use, 'new skills are added');
  assert.equal(m.list, 'main');
  assert.equal(SCHEMA, 2);
});

test('merging duplicates keeps the stronger schedule and joins contexts', () => {
  const a = makeEntry({ nl: 'fiets', tr: 'bike' });
  const b = makeEntry({ nl: 'fiets', tr: 'bicycle' });
  a.ctx = [{ text: 'A' }]; b.ctx = [{ text: 'B' }];
  b.skills.meaning = { ...b.skills.meaning, reps: 5, st: 2 };
  const m = mergeEntries(a, b);
  assert.equal(m.id, a.id);
  assert.equal(m.skills.meaning.reps, 5);
  assert.deepEqual(m.ctx.map((c) => c.text), ['A', 'B']);
  assert.match(m.tr, /bike; bicycle/);
  assert.equal(dupKey(a), dupKey(b));
});

// ---- import -------------------------------------------------------------------------------------------

const ANKI = `#separator:tab
#html:true
#guid column:1
#tags column:4
f3Kx9q\tto pay\tto give money for something<br>syn: to settle<br><i>I paid the bill.</i><br>betalen\tnl::verbs
a8Hq2z\tworktop\tthe surface in a kitchen<div>aanrecht</div>\tnl::house
p1Zz0w\tto write\tput letters on paper<br>schrijfen\t
k9Lm3n\tpractice\tdoing something often<br>praktjik\t
`;

test('Anki text export: GUID, tags, HTML, Dutch answer on the last line of the back', async () => {
  await dict.loadCore();
  const parsed = parseFile('deck.txt', ANKI);
  assert.equal(parsed.format, 'anki-txt');
  assert.equal(parsed.rows[0].guid, 'f3Kx9q');
  assert.deepEqual(parsed.rows[0].tags, ['nl::verbs']);
  const roles = guessMapping(parsed, makeDutchScore((w) => !!dict.coreOf(w)), englishScore);
  assert.deepEqual(roles, ['tr', 'nlLast']);
  const cands = toCandidates(parsed, roles, 'deck.txt');
  assert.equal(cands[0].nl, 'betalen');
  assert.equal(cands[0].tr, 'to pay');
  assert.match(cands[0].notes, /I paid the bill/);
  assert.equal(cands[1].nl, 'aanrecht');
  assert.equal(cands[0].importKey, 'guid:f3Kx9q');
});

test('scenario 7: import check finds typos, missing articles and forms; fixes apply only when accepted', async () => {
  const parsed = parseFile('deck.txt', ANKI);
  const cands = toCandidates(parsed, ['tr', 'nlLast'], 'deck.txt');
  const issues = await validate(cands, dict, []);
  const typo = issues.filter((i) => i.type === 'typo').map((i) => i.fix.value);
  assert.ok(typo.includes('schrijven'), JSON.stringify(typo));
  assert.ok(typo.includes('praktijk'));
  const art = issues.find((i) => i.type === 'article' && cands[i.i].nl === 'aanrecht');
  assert.equal(art.fix.value, 'de/het');
  const forms = issues.find((i) => i.type === 'forms' && cands[i.i].nl === 'betalen');
  assert.equal(forms.fix.value.pp, 'betaald');
  // accept only the typo for schrijfen
  const accepted = new Set(issues.filter((i) => i.type === 'typo' && i.fix.value === 'schrijven'));
  const fixed = applyFixes(cands, issues, accepted);
  assert.equal(fixed[2].nl, 'schrijven');
  assert.equal(fixed[3].nl, 'praktjik', 'rejected fixes change nothing');
  assert.equal(cands[2].nl, 'schrijfen', 'the original candidates are not changed');
});

test('importing the same file again updates instead of duplicating', async () => {
  const parsed = parseFile('deck.txt', ANKI);
  const cands = toCandidates(parsed, ['tr', 'nlLast'], 'deck.txt');
  const bank = cands.map((c) => makeEntry({ nl: c.nl, tr: c.tr, importKey: c.importKey }));
  const again = toCandidates(parseFile('deck.txt', ANKI), ['tr', 'nlLast'], 'deck.txt');
  const issues = await validate(again, dict, bank);
  assert.equal(issues.filter((i) => i.type === 'duplicate').length, 0);
  assert.ok(again.every((c) => c.update), 'every row is recognised as an update');
});

test('plain text and Markdown lists, CSV with quotes', () => {
  const md = parseFile('woorden.md', '---\ntags: nl\n---\n# Keuken\n- de [[pan]] - pan\n- **het aanrecht** = worktop\n| NL | EN |\n|---|---|\n| de lepel | spoon |\n');
  const cells = md.rows.map((r) => r.cells);
  assert.deepEqual(cells, [['de pan', 'pan'], ['het aanrecht', 'worktop'], ['de lepel', 'spoon']]);
  const rows = parseDelimited('nl,en\n"de hond, groot","dog, big"\nkat,"cat ""meow"""\n', ',');
  assert.deepEqual(rows[1], ['de hond, groot', 'dog, big']);
  assert.deepEqual(rows[2], ['kat', 'cat "meow"']);
  const csv = parseFile('x.csv', 'Dutch,English\nfiets,bike\n');
  assert.deepEqual(csv.header, ['Dutch', 'English']);
  assert.equal(csv.rows.length, 1);
  assert.deepEqual(lastLine('a\nb\nNL: de kat'), { last: 'de kat', rest: 'a\nb' });
});

// ---- export -------------------------------------------------------------------------------------------

test('Anki export: stable GUIDs, gap sentence, forms; original GUIDs are kept', () => {
  const e = makeEntry({ nl: 'betalen', pos: 'verb', tr: 'to pay', vf: { ps: 'betaalde', pp: 'betaald', aux: 'h' } });
  e.ctx = [{ text: 'Ik heb de rekening al betaald.' }];
  const txt = toAnkiTxt([e], { formsOf: () => ['betaald', 'betaalde'] });
  const line = txt.trim().split('\n').pop().split('\t');
  assert.equal(line[0], ankiGuid(e));
  assert.equal(ankiGuid(e), ankiGuid({ ...e }), 'same id, same GUID');
  assert.equal(line[1], 'betaald');
  assert.equal(line[4], 'Ik heb de rekening al ___.');
  assert.equal(line[7], 'betalen – betaalde – heeft betaald');
  assert.match(txt, /^#guid column:1$/m);
  const imported = makeEntry({ nl: 'fiets', importKey: 'guid:abc123' });
  assert.equal(ankiGuid(imported), 'abc123');
  assert.match(toCSV([e]), /^nl,translation/);
  assert.equal(toTxt([makeEntry({ nl: 'hond', pos: 'noun', art: 'de', tr: 'dog' })]), 'de hond = dog\n');
});

test('makeGap finds inflected forms and chunks', () => {
  assert.deepEqual(makeGap('Hij heeft een brief geschreven.', ['schrijven', 'geschreven']).gapped, 'Hij heeft een brief ___.');
  assert.equal(makeGap('Ik kom in ieder geval.', ['in ieder geval']).gapped, 'Ik kom ___.');
  assert.equal(makeGap('Niets hier.', ['fiets']), null);
});

test('scenario 8: a backup restores entries, review history and media list', () => {
  const e = makeEntry({ nl: 'kat', draw: 'm1' });
  e.skills.meaning = { ...e.skills.meaning, reps: 4, st: 2 };
  const m = backupManifest({ entries: [e], log: [{ t: 1, kind: 'review', id: e.id }], kv: { lists: [{ id: 'main' }] }, texts: [], media: [{ id: 'm1', type: 'image/png', name: 'kat.png', size: 10 }], appVersion: 't' });
  const back = readManifest(JSON.parse(JSON.stringify(m)));
  assert.equal(back.entries[0].skills.meaning.reps, 4);
  assert.equal(back.entries[0].draw, 'm1');
  assert.equal(back.media[0].file, 'media/m1');
  assert.equal(back.log.length, 1);
  assert.throws(() => readManifest({ format: 'other' }));
  assert.throws(() => readManifest({ format: 'taallab-backup', schema: SCHEMA + 1 }));
  // an old backup is migrated on the way in
  const old = readManifest({ format: 'taallab-backup', schema: 1, entries: [{ id: 'o', nl: 'boom', ctx: 'een boom', created: 1 }] });
  assert.equal(old.entries[0].ctx[0].text, 'een boom');
});

// ---- review ---------------------------------------------------------------------------------------------

test('queue: collect-only lists are not reviewed; due before new; daily new limit', () => {
  const now = Date.UTC(2026, 5, 1);
  const a = makeEntry({ nl: 'a' }, now - 10 * DAY);
  a.skills.meaning = { ...a.skills.meaning, st: 2, s: 2, due: now - DAY, last: now - 3 * DAY };
  const b = makeEntry({ nl: 'b', list: 'anki' }, now - 5 * DAY);
  b.skills.meaning = { ...b.skills.meaning, st: 2, s: 2, due: now - DAY, last: now - 3 * DAY };
  const news = Array.from({ length: 12 }, (_, i) => makeEntry({ nl: 'n' + i }, now - DAY + i));
  const q = buildQueue([a, b, ...news], { now, limit: 20, newLimit: 5, lists: { anki: { mode: 'collect' } } });
  assert.equal(q[0].id, a.id);
  assert.ok(!q.some((x) => x.id === b.id));
  assert.equal(q.length, 1 + 5);
});

test('grading: a form error fails the form skill, not the meaning; a right guess is only "hard"', () => {
  const r = ratingsFor('use', { ok: false, type: 'form' });
  assert.equal(r.forms, F.AGAIN);
  assert.equal(r.meaning, F.GOOD);
  assert.equal(ratingsFor('meaning', { ok: true, type: 'ok' }, { guessed: true }).meaning, F.HARD);
  const e = makeEntry({ nl: 'betalen', pos: 'verb', vf: { pp: 'betaald', ps: 'betaalde' } });
  const { entry, log } = applyAnswer(e, 'use', { ok: false, type: 'form', expected: 'betaald', given: 'betalt' });
  assert.equal(entry.stats.errors.form, 1);
  assert.equal(log.type, 'form');
  assert.equal(entry.skills.forms.st, 1);
});

// ---- grammar rules -----------------------------------------------------------------------------------

test('weak verb rules', () => {
  assert.equal(weakForms('betalen').pp, 'betaald');
  assert.equal(weakForms('werken').pp, 'gewerkt');
  assert.equal(weakForms('leven').pastSg, 'leefde');
  assert.equal(weakForms('reizen').pastSg, 'reisde');
  assert.equal(weakForms('fietsen').pp, 'gefietst');
  assert.equal(weakForms('praten').pp, 'gepraat');
  assert.equal(weakForms('antwoorden').pp, 'geantwoord');
  assert.equal(weakForms('opbellen', { separable: 'op' }).pp, 'opgebeld');
  assert.equal(weakForms('bellen').pp, 'gebeld');
  assert.equal(weakForms('wandelen').pp, 'gewandeld');
  assert.equal(stemOf('zitten').stem, 'zit');
  assert.equal(stemOf('maken').stem, 'maak');
  assert.equal(unstressedPrefix('beuken'), null);
  assert.equal(unstressedPrefix('herinneren'), 'her');
  assert.equal(unstressedPrefix('vertalen'), 'ver');
});

test('adjective -e (ANS 6.2.1.1) and spelling rules', () => {
  // the rule decides only whether an -e is needed; the form itself comes from the data
  assert.equal(adjNeedsE({ det: 'een', art: 'het' }), false);
  assert.equal(adjNeedsE({ det: '', art: 'het' }), false);
  assert.equal(adjNeedsE({ det: 'geen', art: 'het' }), false);
  assert.equal(adjNeedsE({ det: 'het', art: 'het' }), true);
  assert.equal(adjNeedsE({ det: 'een', art: 'de' }), true);
  assert.equal(adjNeedsE({ det: 'een', art: 'het', num: 'pl' }), true);
  assert.equal(adjForm({ w: 'groot', e: ['grote'] }, true), 'grote');
  assert.equal(adjForm({ w: 'houten', e: [], noE: 1 }, true), 'houten');
  assert.equal(adjForm({ w: 'raar' }, true), null, 'no data, no form');
  assert.equal(stemOf('komen').stem, 'kom');
  assert.equal(stemOf('huwen').stem, 'huw');
  assert.equal(spellingRule('maaken', 'maken').kind, 'open');
  assert.equal(spellingRule('bom', 'boom').kind, 'closed');
  assert.equal(spellingRule('ziten', 'zitten').kind, 'double');
  assert.equal(spellingRule('reizen', 'reizen'), null);
});

test('explanations only when the rule gives the data form', () => {
  assert.match(explainVerb('werken', 'pp', 'gewerkt').nl, /Regelmatig/);
  assert.match(explainVerb('lopen', 'pp', 'gelopen', { f: { ps: ['liep'], pp: ['gelopen'] }, aux: 'hz' }).nl, /volgt de regel niet/);
  assert.equal(explainVerb('faxen', 'past', 'faxte').ref, 'irregular', 'x is not in the ANS kofschip list: no rule explanation');
  assert.equal(articlePattern('datum', 'de').fits, false, '-um is mostly het; de datum is an exception (ANS 3.3.2.3.i)');
  assert.equal(articlePattern('regering', 'de').fits, true);
  assert.equal(germanLeak('was', 'wat', () => true), null, 'a Dutch word is never called German');
  for (const k of ['was', 'wie', 'viel', 'wo', 'nicht', 'bin']) assert.ok(!(k in GERMAN), k);
});

test('text helpers', () => {
  assert.deepEqual(tokenize("Zo'n auto's, 's ochtends!").filter((t) => t.w).map((t) => t.t), ["Zo'n", "auto's", "'s", 'ochtends']);
  assert.equal(tokenize('Hij belt op.').map((t) => t.t).join(''), 'Hij belt op.');
  assert.equal(editDistance('betalt', 'betaald'), 2);
  assert.equal(editDistance('praktjik', 'praktijk'), 1);
  assert.equal(htmlToText('a<br>b<div>c</div>&amp;'), 'a\nb\nc\n&');
  assert.deepEqual(sentences('Hoi. Hoe gaat het? Goed!'), ['Hoi.', 'Hoe gaat het?', 'Goed!']);
});
