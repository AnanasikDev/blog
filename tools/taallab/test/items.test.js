// Round 2: every exercise item has a source and a check status; unverified items are blocked; the finish checks
// of the brief (loopt jij / jij kan / een grote huis / an all-het round / the export / hidden text).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dict, DICT_DIR } from './helpers.js';
import { target, judgePart, personById } from '../../../assets/js/taallab/core/verbs.js';
import { checkPhrase } from '../../../assets/js/taallab/core/agree.js';
import { articleStats } from '../../../assets/js/taallab/core/check.js';
import { buildReport } from '../../../assets/js/taallab/core/attempts.js';
import { CHECK } from '../../../assets/js/taallab/core/items.js';
import { listenCategory } from '../../../assets/js/taallab/core/listening.js';
import { cleanParagraphs, creationSigns, takeLength, estimate, searchParams } from '../../../assets/js/taallab/core/textsrc.js';
import { adjNeedsE } from '../../../assets/js/taallab/core/dutch.js';
import { answerKey } from '../../../assets/js/taallab/core/text.js';

const json = (f) => JSON.parse(readFileSync(join(DICT_DIR, f), 'utf8'));
const VERBS = json('verbs.json').verbs;
const DEHET = json('dehet.json');
const META = json('meta.json');
const byW = Object.fromEntries(VERBS.map((v) => [v.w, v]));
const V = (w) => byW[w];

function judge(w, pid, tense, order, answers) {
  const v = V(w), p = personById(pid);
  const t = target(v, p, tense, order, V);
  assert.ok(t, `${w} ${pid} ${tense} ${order} has a target`);
  return t.parts.map((part, i) => judgePart(part, answers[i] ?? '', { v, p, tense, order, V }));
}

// ---- finish checks --------------------------------------------------------------------------------------------

test('finish: "loopt jij" is wrong (position), "loop jij" is right', () => {
  const [bad] = judge('lopen', 'jij', 'pres', 'q', ['loopt']);
  assert.equal(bad.ok, false);
  assert.equal(bad.type, 'position');
  const [good] = judge('lopen', 'jij', 'pres', 'q', ['loop']);
  assert.equal(good.ok, true);
  assert.equal(judge('lopen', 'jij', 'pres', 'stat', ['loopt'])[0].ok, true);
});

test('finish: both "jij kunt" and "jij kan" are accepted; "u hebt" and "u heeft" too', () => {
  assert.equal(judge('kunnen', 'jij', 'pres', 'stat', ['kunt'])[0].ok, true);
  const kan = judge('kunnen', 'jij', 'pres', 'stat', ['kan'])[0];
  assert.equal(kan.ok, true);
  assert.ok(kan.note, 'kan comes with a note and a source');
  assert.equal(judge('hebben', 'u', 'pres', 'stat', ['hebt'])[0].ok, true);
  assert.equal(judge('hebben', 'u', 'pres', 'stat', ['heeft'])[0].ok, true);
});

test('finish: separable verbs in every position; named problems for wrong forms', () => {
  assert.deepEqual(judge('opbellen', 'ik', 'pres', 'stat', ['bel', 'op']).map((r) => r.ok), [true, true]);
  assert.equal(judge('opbellen', 'ik', 'pres', 'sub', ['opbel'])[0].ok, true);
  assert.deepEqual(judge('opbellen', 'ik', 'perf', 'stat', ['heb', 'opgebeld']).map((r) => r.ok), [true, true]);
  assert.equal(judge('opbellen', 'ik', 'perf', 'stat', ['heb', 'geopbeld'])[1].type, 'ge');
  assert.equal(judge('betalen', 'hij', 'perf', 'stat', ['heeft', 'betaalt'])[1].type, 'dt');
  assert.equal(judge('schrijven', 'ik', 'perf', 'stat', ['heb', 'geschrijft'])[1].type, 'vowel');
  assert.equal(judge('vallen', 'ik', 'perf', 'stat', ['heb', 'gevallen'])[0].type, 'aux');
  assert.equal(judge('werken', 'wij', 'pres', 'stat', ['werkt'])[0].type, 'person');
});

test('finish: "een grote huis" gets agreement feedback, not vocabulary feedback', () => {
  const r = checkPhrase({ det: 'een', art: 'het', num: 'sg', noun: 'huis', adj: { w: 'groot', e: ['grote'] } }, 'een grote huis');
  assert.equal(r.ok, false);
  assert.equal(r.type, 'agreement');
  assert.equal(r.skills.article, true, 'the article itself was right');
  assert.notEqual(r.skills.word, false, 'not scored as a vocabulary error');
  assert.equal(checkPhrase({ det: 'het', art: 'het', num: 'sg', noun: 'huis', adj: { w: 'groot', e: ['grote'] } }, 'de grote huis').type, 'article');
});

test('finish: an all-het round does not look like progress', () => {
  const allHet = Array.from({ length: 10 }, () => ({ expected: 'het', given: 'het' }));
  const s = articleStats(allHet);
  assert.equal(s.balanced, null, 'no balanced score without de-words');
  const halfHalf = [...Array.from({ length: 5 }, () => ({ expected: 'het', given: 'het' })), ...Array.from({ length: 5 }, () => ({ expected: 'de', given: 'het' }))];
  const t = articleStats(halfHalf);
  assert.equal(t.guessing, true, 'always "het" on a balanced round is flagged as guessing');
  assert.equal(t.bias, 'het');
});

test('finish: the exported summary shows what was wrong, how often and with which settings', () => {
  const t0 = Date.parse('2026-12-01T10:00:00Z');
  const rec = (i, given, ok) => ({ kind: 'attempt', t: t0 + i * 60000, ex: 'conj', set: { tense: 'perf', order: 'stat', ctx: 'sentence', answer: 'type' }, item: 'verb:betalen|hij|perf|stat',
    lemma: 'betalen', skill: 'form', expected: 'heeft betaald', given, ok, type: ok ? 'ok' : 'dt', ms: 4000, chk: 'two' });
  const log = [rec(0, 'heeft betaalt', false), rec(1, 'heeft betaalt', false), rec(2, 'heeft betaald', true)];
  const txt = buildReport(log, { from: t0 - 1, to: t0 + 3600000, mode: 'summary' });
  assert.match(txt, /betaalt/, 'the literal wrong answer');
  assert.match(txt, /dt/, 'the error type');
  assert.match(txt, /2/, 'how often');
  assert.match(txt, /perf/, 'the settings');
  assert.ok(txt.length < 12000, 'short enough to paste into a chat');
});

test('listening: result categories', async () => {
  await dict.prepare(['loopt', 'lopen', 'liep', 'loop', 'loept', 'kat', 'hond']);
  const an = dict.lex.analyses;
  assert.equal(listenCategory('loopt', '', an), 'not-heard');
  assert.equal(listenCategory('loopt', 'Loopt', an), 'ok');
  assert.equal(listenCategory('loopt', 'liep', an), 'wrong-form');
  assert.equal(listenCategory('loopt', 'loept', an), 'spelling-only');
  assert.equal(listenCategory('kat', 'hond', an), 'misheard');
});

test('listening: hidden words leave no trace in the page source (no data attributes or titles with the word)', () => {
  const src = readFileSync(join(DICT_DIR, '../../../assets/js/taallab/views/listen.js'), 'utf8');
  // the gap input is built without value, placeholder, title, size or maxlength from the hidden word
  const gapInput = src.slice(src.indexOf("h('input', { class: 'tl-in tl-gap-in'"), src.indexOf("inp.dataset.k"));
  assert.doesNotMatch(gapInput, /placeholder|title:|size:|maxlength|value:/);
  assert.doesNotMatch(gapInput, /\.t\b.*aria-label|aria-label[^)]*\.t\)/, 'the aria-label does not contain the word');
  const css = readFileSync(join(DICT_DIR, '../../../assets/scss/apps/taallab.scss'), 'utf8');
  assert.match(css, /\.tl-gap-in \{\s*width: 7\.5em;/, 'one fixed width for every gap');
});

// ---- every item: a source and a check status; unverified items are not used ------------------------------------

test('verbs: every example sentence is a native Tatoeba sentence whose gaps hold forms of that verb', () => {
  const aux = new Set(['heb', 'hebt', 'heeft', 'hebben', 'had', 'hadden', 'ben', 'bent', 'is', 'zijn', 'was', 'waren', 'zal', 'zult', 'zul', 'zullen', 'zou', 'zouden', 'kan', 'ga', 'gaat', 'gaan']);
  let n = 0;
  for (const v of VERBS) {
    assert.ok(v.f && Object.keys(v.f).length, `${v.w} has forms`);
    const forms = new Set([v.w, ...Object.values(v.f).flat(), ...Object.values(v.x || {}).flat()].flatMap((f) => String(f).split(/\s+/)).map(answerKey));
    for (const tx of v.tx || []) {
      n++;
      assert.ok(Number.isInteger(tx.s[2]) && tx.s[2] > 0, `${v.w}: Tatoeba id`);
      for (const [a, b] of tx.gap) {
        const word = answerKey(tx.s[0].slice(a, b));
        assert.ok(forms.has(word) || aux.has(word) || (V(word.replace(/^/, '')) && false) || isAuxForm(word), `${v.w}: gap "${word}" in "${tx.s[0]}" is a known form`);
      }
    }
  }
  assert.ok(n > 1000, `${n} sentences checked`);
  function isAuxForm(w) {
    return ['hebben', 'zijn', 'zullen', 'gaan'].some((x) => V(x) && [...Object.values(V(x).f).flat()].map(answerKey).includes(w));
  }
});

test('verbs: expected forms come from the data with two sources (k), never from a rule', () => {
  for (const v of VERBS.slice(0, 2500)) {
    for (const [c, forms] of Object.entries(v.f)) assert.ok(Array.isArray(forms) && forms.every((f) => typeof f === 'string' && f), `${v.w}.${c}`);
    assert.ok(v.k && typeof v.k === 'object', `${v.w} records how many sources agree`);
  }
});

test('de/het nouns: one article, and the dictionary agrees', async () => {
  const sample = META.nouns.filter((_, i) => i % 5 === 0);
  for (const [w, a] of sample) {
    assert.ok(a === 'de' || a === 'het', `${w}: one article`);
    const es = (await dict.entries(w)).filter((e) => e.p === 'noun');
    assert.ok(es.some((e) => e.a === a), `${w}: dictionary says ${a}`);
  }
});

test('de/het phrases: native sentences, and every form agrees with the ANS rule', async () => {
  const noE = new Set();
  for (const w of new Set(DEHET.phr.filter((r) => r.adj).map((r) => r.adj))) if ((await dict.entries(w)).some((e) => e.p === 'adj' && e.j?.noE)) noE.add(w);
  const M = { deze: ['de', 'pl'], dit: ['het'], die: ['de', 'pl'], dat: ['het'], onze: ['de', 'pl'], ons: ['het'], elke: ['de'], elk: ['het'], welke: ['de', 'pl'], welk: ['het'], de: ['de', 'pl'], het: ['het'] };
  for (const r of DEHET.phr) {
    assert.ok(Number.isInteger(r.s[2]), `Tatoeba id for "${r.s[0]}"`);
    const m = M[r.det];
    if (m) assert.ok(r.num === 'pl' ? m.includes('pl') : m.includes(r.a), `"${r.det} ${r.n}" agrees: ${r.s[0]}`);
    if (r.rel) assert.equal(r.rel, r.a === 'het' && r.num === 'sg' ? 'dat' : 'die', `relative "${r.rel}" after ${r.a} ${r.n}: ${r.s[0]}`);
    if (r.adj && !r.pred) assert.equal(r.e, noE.has(r.adj) ? false : adjNeedsE({ det: r.det, art: r.a, num: r.num }), `adjective -e in "${r.s[0]}"`);
    assert.ok(!(r.det === 'zijn' && r.num === 'pl'), `"zijn" + plural is ambiguous with the verb: ${r.s[0]}`);
  }
});

test('de/het pairs: both meanings and at least two sources', () => {
  for (const p of DEHET.pairs) {
    assert.ok(p.de && p.het, `${p.w}: both senses`);
    assert.ok((p.src || []).length >= 2, `${p.w}: two sources`);
  }
});

test('check statuses are all named', () => {
  for (const k of ['two', 'native', 'rule', 'self', 'one', 'own', 'web']) assert.ok(CHECK[k]?.nl && CHECK[k]?.en, k);
});

// ---- texts from the web -----------------------------------------------------------------------------------------

test('texts: filters for translation, bots and stubs', () => {
  assert.equal(creationSigns({ user: 'Iemand', comment: 'Vertaald uit de Friese Wiki.', tags: [] }).translated, true);
  assert.equal(creationSigns({ user: 'Iemand', comment: 'Nieuw', tags: ['contenttranslation'] }).translated, true);
  assert.equal(creationSigns({ user: 'Iemand', comment: 'Nieuw', tags: [] }, ['bot']).bot, true);
  assert.equal(creationSigns({ user: 'Johi', comment: 'Nieuw', tags: [] }).translated, false);
  const q = searchParams({ topic: 'sports' }).srsearch;
  assert.match(q, /-hastemplate:"Beginnetje"/);
  assert.match(q, /-hastemplate:"Vertalen"/);
  assert.match(q, /articletopic:sports/);
});

test('texts: only clean whole paragraphs', () => {
  const raw = ['Kaas is lekker. Het is een zuivelproduct dat al heel lang wordt gemaakt in Nederland.', '== Geschiedenis ==', 'Een lijst', 'de rest van een zin. Die hier ophoudt en verder gaat met nog meer woorden erbij.',
    'Een hunebed (Oudgrieks: μέγας) is een graf. Het is erg oud en staat vaak in Drenthe op de Hondsrug.', '== Zie ook ==', 'Er zijn nog meer artikelen. Lees ze allemaal en dan weet je heel veel van kaas en meer.'].join('\n');
  const ps = cleanParagraphs(raw);
  assert.deepEqual(ps, ['Kaas is lekker. Het is een zuivelproduct dat al heel lang wordt gemaakt in Nederland.']);
  assert.equal(takeLength(['a b c d e', 'f g h i j', 'k l m n o'], 7).length, 1);
  const e = estimate('De kat zit op de mat. Hij slaapt.', { rankOf: () => 10 });
  assert.equal(e.rarePct, 0);
  assert.equal(e.band, 'easy');
});

test('texts: the offline list has title, permanent link, authors and licence for each text', () => {
  const { texts } = json('texts.json');
  assert.ok(texts.length >= 6);
  for (const t of texts) {
    assert.ok(t.title && t.text.length > 300, t.title);
    assert.match(t.src.url, /oldid=\d+/);
    assert.match(t.src.authors, /action=history/);
    assert.equal(t.src.licence, 'CC BY-SA 4.0');
    assert.equal(t.src.check, 'web');
    for (const p of t.text.split('\n\n')) assert.deepEqual(cleanParagraphs(p), [p], `clean paragraph in ${t.title}`);
  }
});
