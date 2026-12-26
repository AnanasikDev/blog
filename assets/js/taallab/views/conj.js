// Taallab — verb conjugation. One person at a time or all persons; in a real sentence (default) or in a short frame;
// present, past, perfect and three ways to talk about the future; statement, question, inversion and subordinate
// clause. Forms come from the checked verb data (core/verbs.js); sentences are by native speakers (Tatoeba).
// Every answer goes into the learning log.

import { h, btn, clear, icon, append, toast } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { answerKey } from '../core/text.js';
import { PERSONS, personById, TENSES, ORDERS, target, judgePart, PROBLEM_NAMES, verbKinds } from '../core/verbs.js';
import { loadExtra } from '../core/extra.js';
import { itemFooter } from '../ui/report.js';
import { ref } from '../core/refs.js';
import { tatoebaAudio } from '../audio.js';
import * as db from '../store/db.js';

const DEFAULTS = {
  count: 25, tenses: ['pres'], orders: ['stat', 'q'], persons: PERSONS.map((p) => p.id), kinds: [], source: 'all',
  mode: 'one', ctx: 'sentence', answer: 'type', timer: 0, n: 12, translation: true,
};
const PRESETS = [
  { id: 'snel', nl: 'Snel beginnen', en: 'Quick start', set: { count: 15, tenses: ['pres'], orders: ['stat', 'q'], n: 10, source: 'all', kinds: [] } },
  { id: 'gisteren', nl: 'Vertellen over gisteren', en: 'Talking about yesterday', set: { count: 50, tenses: ['perf', 'past'], orders: ['stat', 'inv'], persons: ['ik', 'wij', 'hij', 'zij'], n: 12, source: 'all', kinds: [] } },
  { id: 'fouten', nl: 'Mijn fouten', en: 'My mistakes', set: { source: 'mistakes', n: 12 } },
];
const KIND_NAMES = {
  regular: ['regelmatig', 'regular'], irregular: ['onregelmatig', 'irregular'], modal: ['modaal (kunnen, moeten …)', 'modal'],
  separable: ['scheidbaar (opbellen)', 'separable'], reflexive: ['wederkerend (zich …)', 'reflexive'], hebben: ['met hebben', 'with hebben'], zijn: ['met zijn', 'with zijn'],
};
const TIME_WORD = { pres: 'Nu', past: 'Gisteren', perf: 'Gisteren', fut_g: 'Morgen', fut_s: 'Morgen', fut_p: 'Morgen' };
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// which person a Tatoeba sentence uses
function personOfTx(tx) {
  const pr = String(tx.pr || '').toLowerCase();
  if (tx.p === 'ik' || tx.p === 'jij' || tx.p === 'u') return tx.p;
  if (tx.p === 'hij') return pr === 'het' ? 'het' : pr === 'zij' || pr === 'ze' ? 'zij' : 'hij';
  if (tx.p === 'pl') return pr === 'jullie' ? 'jullie' : pr === 'wij' || pr === 'we' ? 'wij' : 'zij-pl';
  return null;
}

export function conjView(app) {
  const el = h('section', { class: 'tl-view tl-conj' });
  let data = null, by = null, V = null;
  let S = { ...DEFAULTS };
  let round = null;
  let keyHandler = null;
  const onKey = (e) => keyHandler && keyHandler(e);
  document.addEventListener('keydown', onKey);

  init();

  async function init() {
    const last = await app.bank.kvGet('conjLast');
    if (last) S = { ...DEFAULTS, ...last };
    setup();
  }

  async function ensureData() {
    if (data) return true;
    clear(el).append(h('div', { class: 'tl-card' }, h('p', {}, L('Werkwoorden laden…', 'Loading verbs…'))));
    try {
      const d = await loadExtra(app, 'verbs.json');
      if (!d) { setup(); return false; }
      data = d.verbs;
      by = new Map(data.map((v) => [v.w, v]));
      V = (w) => by.get(w);
      return true;
    } catch (err) {
      clear(el).append(h('div', { class: 'tl-card tl-err' }, h('p', {}, L('De werkwoorden konden niet laden: ', 'Could not load the verbs: '), String(err.message || err))));
      return false;
    }
  }

  // ---- settings ------------------------------------------------------------------------------------------------
  function setup() {
    keyHandler = null;
    const chk = (list, id, label) => h('label', { class: 'tl-chip' }, h('input', { type: 'checkbox', checked: S[list].includes(id), onchange: (e) => {
      S[list] = e.target.checked ? [...new Set([...S[list], id])] : S[list].filter((x) => x !== id);
    } }), ' ', label);
    const radio = (key, val, label) => h('label', { class: 'tl-chip' }, h('input', { type: 'radio', name: `conj-${key}`, checked: S[key] === val, onchange: () => { S[key] = val; } }), ' ', label);
    const countOut = h('output', {}, S.count >= 2500 ? L('alle', 'all') : String(S.count));
    const slider = h('input', { type: 'range', min: 5, max: 300, step: 5, value: Math.min(S.count, 300), 'aria-label': L('Aantal werkwoorden', 'Number of verbs'),
      oninput: (e) => { S.count = Number(e.target.value); countOut.textContent = String(S.count); } });
    const presetsSaved = h('div', { class: 'tl-row tl-wrap' });
    app.bank.kvGet('conjPresets').then((ps) => (ps || []).forEach((p, i) => presetsSaved.append(
      btn(p.name, () => { S = { ...DEFAULTS, ...p.set }; setup(); }, 'tl-btn--small'),
      btn(icon('x', 12), async () => { const all = (await app.bank.kvGet('conjPresets')) || []; all.splice(i, 1); await app.bank.kvSet('conjPresets', all); setup(); }, 'tl-btn--tiny tl-btn--quiet', { title: L('Verwijder', 'Delete'), 'aria-label': L('Verwijder', 'Delete') }))));
    clear(el).append(
      h('div', { class: 'tl-card tl-stack' },
        h('h2', { class: 'tl-h2' }, LH('Werkwoorden vervoegen', 'Verb conjugation')),
        h('div', { class: 'tl-row tl-wrap' },
          ...PRESETS.map((p) => btn(L(p.nl, p.en), () => { S = { ...S, ...p.set }; start(); }, p.id === 'snel' ? 'tl-btn--primary' : '')),
          btn(LH('Zwakke plekken', 'Weak spots'), weakTable, 'tl-btn--quiet')),
        presetsSaved),
      h('details', { class: 'tl-card tl-settings', open: true },
        h('summary', {}, LH('Instellingen', 'Settings')),
        h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Tijd', 'Tense')),
          h('div', { class: 'tl-row tl-wrap' }, Object.entries(TENSES).map(([k, t]) => chk('tenses', k, L(t.nl, t.en))))),
        h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Zinsvolgorde', 'Word order')),
          h('div', { class: 'tl-row tl-wrap' }, Object.entries(ORDERS).map(([k, o]) => chk('orders', k, L(o.nl, o.en)))),
          h('small', { class: 'tl-muted' }, L('Bijzin alleen met nu en toen. ', 'Subordinate clause only with present and past. '), refA('plaats2'), ' ', refA('vraag'), ' ', refA('bijzin'))),
        h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Personen', 'Persons')),
          h('div', { class: 'tl-row tl-wrap' }, PERSONS.map((p) => chk('persons', p.id, p.nl)))),
        h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Welke werkwoorden', 'Which verbs')),
          h('div', { class: 'tl-row tl-wrap' }, radio('source', 'all', L('meest gebruikte', 'most frequent')), radio('source', 'bank', L('uit mijn woordenbank', 'from my word bank')), radio('source', 'mistakes', L('mijn fouten', 'my mistakes'))),
          h('div', { class: 'tl-row tl-wrap tl-slider' }, h('label', {}, L('Aantal: ', 'How many: '), countOut), slider,
            ...[15, 25, 50, 100].map((n) => btn(String(n), () => { S.count = n; slider.value = n; countOut.textContent = String(n); }, 'tl-btn--tiny')),
            btn(L('alle', 'all'), () => { S.count = 2500; slider.value = 300; countOut.textContent = L('alle', 'all'); }, 'tl-btn--tiny')),
          h('small', { class: 'tl-muted' }, L('Gerangschikt naar hoe vaak het hele werkwoord voorkomt (alle vormen samen).', 'Ranked by how often the whole verb occurs (all forms together).')),
          h('div', { class: 'tl-row tl-wrap' }, Object.entries(KIND_NAMES).map(([k, [nl, en]]) => chk('kinds', k, L(nl, en)))),
          h('small', { class: 'tl-muted' }, L('Niets aangevinkt = alle soorten.', 'Nothing ticked = all kinds.'))),
        h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Vorm', 'Format')),
          h('div', { class: 'tl-row tl-wrap' }, radio('mode', 'one', L('één persoon per keer', 'one person at a time')), radio('mode', 'all', L('alle gekozen personen (rijtje)', 'all chosen persons (table)'))),
          h('div', { class: 'tl-row tl-wrap' }, radio('ctx', 'sentence', L('in een zin (echte zinnen)', 'in a sentence (real sentences)')), radio('ctx', 'frame', L('kaal (ik ___)', 'bare (ik ___)'))),
          h('div', { class: 'tl-row tl-wrap' }, radio('answer', 'type', L('typen', 'type')), radio('answer', 'choose', L('kiezen', 'choose'))),
          h('div', { class: 'tl-row tl-wrap' }, L('Tijdslimiet: ', 'Timer: '), radio('timer', 0, L('uit', 'off')), radio('timer', 20, '20 s'), radio('timer', 10, '10 s')),
          h('div', { class: 'tl-row tl-wrap' }, L('Per ronde: ', 'Per round: '), radio('n', 8, '8'), radio('n', 12, '12'), radio('n', 20, '20'))),
        h('div', { class: 'tl-row tl-wrap' },
          btn(LH('Start', 'Start'), () => start(), 'tl-btn--primary'),
          btn(LH('Bewaar als preset', 'Save as preset'), async () => {
            const name = prompt(L('Naam van deze preset:', 'Name for this preset:'));
            if (!name) return;
            const all = (await app.bank.kvGet('conjPresets')) || [];
            all.push({ name: name.slice(0, 40), set: { ...S } });
            await app.bank.kvSet('conjPresets', all);
            setup();
          }, 'tl-btn--quiet'))));
  }

  function refA(id) {
    const r = ref(id, app.lang());
    return r ? h('a', { href: r.url, target: '_blank', rel: 'noopener', class: 'tl-ref', title: r.label }, r.short) : null;
  }

  // ---- building a round ----------------------------------------------------------------------------------------
  async function verbPool() {
    let pool = data.filter((v) => !app.reports.isHidden(`verb:${v.w}`));
    if (S.kinds.length) pool = pool.filter((v) => { const k = verbKinds(v); return S.kinds.some((x) => k.has(x)); });
    if (S.source === 'bank') {
      const mine = new Set(app.bank.all().filter((e) => e.pos === 'verb').map((e) => (e.lemma || e.nl).toLowerCase()));
      pool = pool.filter((v) => mine.has(v.w));
    } else if (S.source === 'mistakes') {
      const wrong = new Set((await mistakes()).map((r) => r.lemma));
      pool = pool.filter((v) => wrong.has(v.w));
    }
    return pool.sort((a, b) => (a.r || 1e9) - (b.r || 1e9)).slice(0, S.count);
  }

  async function mistakes() {
    const all = await db.getAll('log');
    return all.filter((l) => l.kind === 'attempt' && l.ex === 'conj' && !l.ok);
  }

  function combos(focus = null) {
    const out = [];
    for (const t of S.tenses) for (const o of S.orders) {
      if (o === 'sub' && !['pres', 'past'].includes(t)) continue;
      for (const p of S.persons) if (!focus || focus.has(`${t}|${p}|${o}`)) out.push([t, o, p]);
    }
    return out;
  }

  function makeItem(v, t, o, pid) {
    const p = personById(pid);
    const tg = target(v, p, t === 'fut_p' ? 'pres' : t, o, V);
    if (!tg) return null;
    tg.tense = t;
    const key = `verb:${v.w}|${pid}|${t}|${o}`;
    if (app.reports.isHidden(key)) return null;
    const src = [{ name: 'en.wiktionary', url: `https://en.wiktionary.org/wiki/${encodeURIComponent(v.w)}#Dutch` },
      { name: 'nl.wiktionary', url: `https://nl.wiktionary.org/wiki/${encodeURIComponent(v.w)}` }];
    // a native sentence with exactly this tense, order and person, when wanted and available
    if (S.ctx === 'sentence' && t !== 'fut_p') {
      const txs = shuffle((v.tx || []).filter((x) => x.t === t && x.o === o && personOfTx(x) === pid && !app.reports.isHidden(`sent:${x.s[2]}`)));
      for (const tx of txs) {
        const spans = tx.gap.slice().sort((a, b) => a[0] - b[0]);
        if (spans.length !== tg.parts.length) continue;
        const said = spans.map(([a, b]) => tx.s[0].slice(a, b));
        // the sentence's own words must be among the checked or accepted forms, else the sentence is not used
        if (!said.every((w, i) => [...tg.parts[i].expected, ...tg.parts[i].accepted].map(answerKey).includes(answerKey(w)))) continue;
        const user = app.meta?.tatoebaUsers?.[tx.s[3]] || '';
        return { v, t, o, p, tg, key, sent: tx.s[0], en: tx.s[1], sid: tx.s[2], audio: tx.s[4] || 0, spans, said, check: 'native',
          src: [{ name: `Tatoeba #${tx.s[2]}${user ? ' · ' + user : ''}`, url: `https://tatoeba.org/sentences/show/${tx.s[2]}` }, ...src] };
      }
      if (S.ctx === 'sentence' && !S.allowFrames) return null;
    }
    return { v, t, o, p, tg, key, frame: true, check: 'rule', src, refs: [o === 'sub' ? 'bijzin' : o === 'q' ? 'vraag' : 'plaats2', 'presens'] };
  }

  async function start(focus = null) {
    if (!(await ensureData())) return;
    await app.bank.kvSet('conjLast', S);
    if (!S.tenses.length) S.tenses = ['pres'];
    if (!S.orders.length) S.orders = ['stat'];
    if (!S.persons.length) S.persons = ['ik'];
    let pool = await verbPool();
    let cs = combos(focus?.cells);
    if (S.source === 'mistakes' && !focus) {
      const ms = await mistakes();
      const cells = new Set(ms.map((r) => `${r.set?.tense}|${r.item?.split('|')[1]}|${r.set?.order}`));
      const c2 = [...cells].map((c) => c.split('|')).filter(([t, p, o]) => t && p && o);
      if (c2.length) cs = c2.map(([t, p, o]) => [t, o, p]);
    }
    if (focus?.verbs?.size) { const mine = data.filter((v) => focus.verbs.has(v.w) && !app.reports.isHidden(`verb:${v.w}`)); pool = [...mine, ...pool.filter((v) => !focus.verbs.has(v.w))].slice(0, Math.max(mine.length, S.count)); }
    if (!pool.length || !cs.length) {
      clear(el).append(h('div', { class: 'tl-card tl-stack' }, h('p', {}, S.source === 'mistakes' ? L('Nog geen fouten bij werkwoorden. Mooi!', 'No verb mistakes yet.') : L('Geen werkwoorden met deze instellingen.', 'No verbs with these settings.')),
        btn(LH('Terug', 'Back'), setup)));
      return;
    }
    const items = [];
    const tries = S.n * 40;
    const usedVerb = new Map();
    for (let k = 0; k < tries && items.length < (S.mode === 'all' ? Math.max(3, Math.round(S.n / 3)) : S.n); k++) {
      const v = pick(pool.slice(0, Math.max(5, S.count)));
      if ((usedVerb.get(v.w) || 0) >= 2) continue;
      const [t, o, p] = pick(cs);
      if (S.mode === 'all') {
        const save = S.ctx; S.ctx = 'frame';
        const frames = S.persons.map((pid) => makeItem(v, t, o, pid)).filter(Boolean);
        S.ctx = save;
        if (frames.length >= 2 && !items.some((x) => x.rows && x.rows[0].v.w === v.w && x.rows[0].t === t)) { items.push({ rows: frames }); usedVerb.set(v.w, (usedVerb.get(v.w) || 0) + 1); }
      } else {
        const it = makeItem(v, t, o, p) || (S.ctx === 'sentence' ? makeFrameFallback(v, t, o, p) : null);
        if (!it || items.some((x) => x.key === it.key)) continue;
        items.push(it);
        usedVerb.set(v.w, (usedVerb.get(v.w) || 0) + 1);
      }
    }
    if (!items.length) {
      clear(el).append(h('div', { class: 'tl-card tl-stack' }, h('p', {}, L('Geen oefeningen gevonden met deze instellingen. Kies meer werkwoorden, tijden of personen.', 'No items found with these settings. Choose more verbs, tenses or persons.')),
        btn(LH('Terug', 'Back'), setup)));
      return;
    }
    round = { items, i: 0, results: [] };
    show();
  }

  // When no native sentence exists for this combination, a frame is used and marked as such.
  function makeFrameFallback(v, t, o, p) {
    const save = S.ctx; S.ctx = 'frame';
    const it = makeItem(v, t, o, p);
    S.ctx = save;
    return it ? { ...it, noSentence: true } : null;
  }

  // ---- one item ---------------------------------------------------------------------------------------------------
  function header() {
    const n = round.items.length;
    return h('div', { class: 'tl-progress' },
      h('div', { class: 'tl-progress-track' }, h('div', { class: 'tl-progress-bar', style: { width: `${(round.i / n) * 100}%` } })),
      h('span', { class: 'tl-progress-t' }, `${round.i + 1} / ${n}`),
      btn(L('Stop', 'Stop'), () => results(true), 'tl-btn--small tl-btn--quiet'));
  }

  function tenseLabel(it) {
    return h('p', { class: 'tl-conj-task' },
      h('strong', { lang: 'nl' }, it.v.w), it.v.g ? h('span', { class: 'tl-muted', lang: 'en' }, ` (${it.v.g.split(/[;,]/)[0]})`) : null, ' · ',
      h('span', { class: 'tl-tense' }, L(TENSES[it.t].nl, TENSES[it.t].en)), ' · ', L(ORDERS[it.o].nl, ORDERS[it.o].en));
  }

  function inputFor(label) {
    return h('input', { class: 'tl-in tl-gap-in', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, lang: 'nl', 'aria-label': label, size: 10 });
  }

  // frame: the inputs in their place ("___ jij ___?")
  function frameView(it, inputs) {
    const pr = it.p.pr[0];
    const prLabel = it.p.id === 'zij' ? h('span', {}, 'zij', h('small', { class: 'tl-muted' }, L(' (één)', ' (she)'))) : it.p.id === 'zij-pl' ? h('span', {}, 'zij', h('small', { class: 'tl-muted' }, L(' (meer)', ' (they)'))) : pr;
    const [a, b] = inputs;
    const time = it.t === 'fut_p' ? ' morgen' : '';
    const parts = {
      stat: [prLabel, ' ', a, b ? [' ', b] : null, time],
      q: [a, ' ', prLabel, b ? [' ', b] : null, time, '?'],
      inv: [TIME_WORD[it.t], ' ', a, ' ', prLabel, b ? [' ', b] : null],
      sub: ['… dat ', prLabel, time, ' ', a, b ? [' ', b] : null],
    }[it.o];
    return h('p', { class: 'tl-conj-frame', lang: 'nl' }, parts);
  }

  function sentenceView(it, inputs) {
    const out = [];
    let pos = 0;
    it.spans.forEach(([s, e], k) => { out.push(it.sent.slice(pos, s), inputs[k]); pos = e; });
    out.push(it.sent.slice(pos));
    return h('p', { class: 'tl-conj-sent', lang: 'nl' }, out);
  }

  function choices(it) {
    // the right answer plus real forms of the same verb that are wrong here (other person, tense or position)
    const right = it.tg.parts.map((p) => p.expected[0]).join(' … ');
    const ok = new Set([right, ...combosOf(it.tg.parts)].map(answerKey));
    const f = it.v.f || {};
    const pool = new Set();
    const alt = (cellNames) => cellNames.map((c) => (f[c] || [])[0]).filter(Boolean);
    if (it.tg.parts.length === 1) alt(['ik', 'jij', 'jijInv', 'hij', 'pl', 'ps', 'ppl', 'pp', 'sub_ik', 'sub_hij']).forEach((x) => pool.add(x));
    else if (it.tg.parts[0].role === 'aux') {
      const aux = it.tg.parts[0].expected[0], pp = it.tg.parts[1].expected[0];
      const otherAux = it.t === 'perf' ? (it.v.aux === 'z' ? (V('hebben')?.f?.[it.p.aux] || [])[0] : (V('zijn')?.f?.[it.p.aux] || [])[0]) : null;
      if (otherAux && it.v.aux !== 'hz') pool.add(`${otherAux} … ${pp}`);
      for (const c of ['ik', 'hij', 'pl']) { const a2 = (V(it.t === 'perf' ? (it.v.aux === 'z' ? 'zijn' : 'hebben') : it.t === 'fut_g' ? 'gaan' : 'zullen')?.f?.[c] || [])[0]; if (a2) pool.add(`${a2} … ${pp}`); }
      if (it.t === 'perf') for (const c of ['ps', 'hij']) if (f[c]) pool.add(`${aux} … ${f[c][0]}`);
    } else {
      for (const c of ['ik', 'jij', 'jijInv', 'hij', 'pl', 'ps', 'ppl']) if (f[c]) pool.add(f[c][0].split(' ')[0] + ` … ${it.v.sep}`);
    }
    const wrong = shuffle([...pool].filter((x) => !ok.has(answerKey(x)))).slice(0, 3);
    return shuffle([right, ...wrong]);
  }
  function combosOf(parts) {
    if (parts.length === 1) return [...parts[0].expected, ...parts[0].accepted];
    const out = [];
    for (const a of [...parts[0].expected, ...parts[0].accepted]) for (const b of [...parts[1].expected, ...parts[1].accepted]) out.push(`${a} … ${b}`);
    return out;
  }

  function show() {
    if (round.i >= round.items.length) return results();
    const it = round.items[round.i];
    if (it.rows) return showRows(it);
    const t0 = Date.now();
    let guessed = false, done = false, timerId = null;
    const hints = [];
    const inputs = it.tg.parts.map((p, k) => inputFor(`${L('antwoord', 'answer')} ${k + 1}`));
    const fb = h('div', { class: 'tl-feedback-slot', role: 'status', 'aria-live': 'polite' });
    const guessBtn = btn(LH('Ik gok', "I'm guessing"), () => { guessed = !guessed; guessBtn.classList.toggle('tl-on', guessed); guessBtn.setAttribute('aria-pressed', String(guessed)); }, 'tl-btn--small', { 'aria-pressed': 'false' });
    const timerOut = S.timer ? h('span', { class: 'tl-timer' }, icon('timer', 14), ` ${S.timer}`) : null;
    let body;
    if (S.answer === 'choose') {
      const opts = choices(it);
      const blanks = it.tg.parts.map(() => h('span', { class: 'tl-gap-blank' }, '___'));
      body = h('div', { class: 'tl-stack' },
        it.frame ? frameView(it, blanks) : sentenceView(it, blanks),
        h('div', { class: 'tl-row tl-wrap tl-row--center' }, opts.map((o, k) => btn(o, () => submit(o.split(' … ')), 'tl-btn--choice', { title: String(k + 1) }))));
    } else {
      body = h('form', { class: 'tl-stack', onsubmit: (e) => { e.preventDefault(); submit(inputs.map((x) => x.value)); } },
        it.frame ? frameView(it, inputs) : sentenceView(it, inputs),
        h('div', { class: 'tl-row tl-wrap' }, btn(LH('Controleer', 'Check'), null, 'tl-btn--primary', { type: 'submit' }), guessBtn,
          btn(LH('Weet ik niet', "Don't know"), () => submit(inputs.map(() => '')), 'tl-btn--small tl-btn--quiet'),
          btn(LH('Eerste letter', 'First letter'), () => { hints.push('first'); const k = inputs.findIndex((x) => !x.value); const j = k < 0 ? 0 : k; inputs[j].value = it.tg.parts[j].expected[0][0]; inputs[j].focus(); }, 'tl-btn--small tl-btn--quiet')));
    }
    clear(el).append(header(), h('div', { class: 'tl-card tl-qcard tl-stack' },
      h('div', { class: 'tl-row tl-row--between' }, tenseLabel(it), timerOut),
      body,
      !it.frame && S.translation && it.en ? h('p', { class: 'tl-muted', lang: 'en' }, it.en) : null,
      it.noSentence ? h('p', { class: 'tl-muted' }, h('small', {}, L('Geen echte zin gevonden voor deze combinatie: kaal schema.', 'No real sentence for this combination: bare frame.'))) : null,
      fb,
      itemFooter(app, footItem(it), { onHidden: () => { round.items.splice(round.i, 1); show(); } })));
    setTimeout(() => inputs[0]?.focus(), 30);
    if (S.answer === 'choose') keyHandler = (e) => { if (done) { if (e.key === 'Enter') { e.preventDefault(); nextItem(); } return; } const n = Number(e.key); const bs = el.querySelectorAll('.tl-btn--choice'); if (n >= 1 && n <= bs.length) bs[n - 1].click(); };
    else keyHandler = (e) => { if (done && e.key === 'Enter' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); nextItem(); } };
    if (S.timer) {
      let left = S.timer;
      timerId = setInterval(() => { left--; if (timerOut) timerOut.lastChild.textContent = ` ${left}`; if (left <= 0) { clearInterval(timerId); if (!done) submit(inputs.map((x) => x.value), true); } }, 1000);
    }

    async function submit(given, timedOut = false) {
      if (done) return;
      done = true;
      clearInterval(timerId);
      inputs.forEach((x) => { x.disabled = true; });
      el.querySelectorAll('.tl-btn--choice').forEach((b) => { b.disabled = true; });
      const ctx = { v: it.v, p: it.p, tense: it.t === 'fut_p' ? 'pres' : it.t, order: it.o, V };
      const res = it.tg.parts.map((part, k) => judgePart(part, given[k] || '', ctx));
      const ok = res.every((r) => r.ok);
      const firstBad = res.find((r) => !r.ok);
      const ms = Date.now() - t0;
      const expected = it.tg.parts.map((p) => p.expected[0]).join(' … ');
      await app.logAttempt({ ex: 'conj', set: { tense: it.t, order: it.o, ctx: it.frame ? 'frame' : 'sentence', answer: S.answer, timer: S.timer || undefined },
        item: it.key, lemma: it.v.w, skill: 'form', sent: it.sent, sid: it.sid, expected, given: given.join(' … ').trim(), ok, type: ok ? 'ok' : firstBad?.type || 'other',
        guess: guessed, hints, ms, chk: it.check, src: it.src.map((s) => s.name), timedOut: timedOut || undefined });
      round.results.push({ it, ok, type: ok ? 'ok' : firstBad?.type, given });
      inputs.forEach((x, k) => x.classList.add(res[k].ok ? 'tl-right' : 'tl-wrong'));
      const filled = it.frame ? null : fill(it, it.tg.parts.map((p, k) => (res[k].ok ? given[k] : p.expected[0])));
      const notes = res.map((r) => r.note).filter(Boolean);
      if (it.t === 'perf' && it.v.aux === 'hz' && it.v.auxN) notes.push({ nl: it.v.auxN, src: it.v.auxR?.[0], url: it.v.auxR?.[1] });
      append(fb, h('div', { class: ['tl-feedback', ok ? 'tl-feedback--ok' : 'tl-feedback--bad'] },
        h('p', {}, ok ? [icon('check'), L(' Goed!', ' Right!'), guessed ? L(' (gegokt)', ' (guessed)') : ''] :
          [h('strong', {}, `${PROBLEM_NAMES[firstBad.type] ? L(PROBLEM_NAMES[firstBad.type].nl, PROBLEM_NAMES[firstBad.type].en) : ''}: `), app.lang() === 'en' ? firstBad.en : firstBad.nl]),
        !ok ? h('p', { lang: 'nl' }, L('Goed: ', 'Right: '), h('strong', {}, filled || frameAnswer(it))) : null,
        ...notes.map((n) => h('p', { class: 'tl-muted' }, n.nl, n.url ? [' ', h('a', { href: n.url, target: '_blank', rel: 'noopener' }, n.src)] : null)),
        h('div', { class: 'tl-row tl-wrap' },
          btn([icon('speaker', 14), LH(' Luister', ' Listen')], () => listen(it, filled), 'tl-btn--small'),
          btn(LH('Volgende', 'Next'), nextItem, 'tl-btn--primary'))));
      fb.querySelector('.tl-btn--primary')?.focus();
    }
  }

  function frameAnswer(it) {
    const pr = it.p.pr[0];
    const [a, b] = it.tg.parts.map((p) => p.expected[0]);
    const time = it.t === 'fut_p' ? ' morgen' : '';
    return { stat: `${pr} ${a}${b ? ' ' + b : ''}${time}`, q: `${a} ${pr}${b ? ' ' + b : ''}${time}?`, inv: `${TIME_WORD[it.t]} ${a} ${pr}${b ? ' ' + b : ''}`, sub: `… dat ${pr}${time} ${a}${b ? ' ' + b : ''}` }[it.o];
  }

  function fill(it, words) {
    let out = '', pos = 0;
    it.spans.forEach(([s, e], k) => { out += it.sent.slice(pos, s) + (words[k] || ''); pos = e; });
    return out + it.sent.slice(pos);
  }

  function listen(it, filled) {
    if (it.audio) app.playExternal(tatoebaAudio(it.audio), filled || it.sent);
    else app.say(filled || frameAnswer(it));
  }

  function footItem(it) {
    return { key: it.frame ? it.key : `sent:${it.sid}`, kind: 'conj', text: it.frame ? `${it.v.w}: ${frameAnswer(it)}` : it.sent,
      expected: it.tg.parts.map((p) => p.expected[0]).join(' … '), src: it.src, check: it.check, refs: it.refs };
  }

  function nextItem() { keyHandler = null; round.i++; show(); }

  // ---- all persons at once -------------------------------------------------------------------------------------
  function showRows(item) {
    const rows = item.rows;
    const it0 = rows[0];
    const t0 = Date.now();
    let done = false;
    const inputsPer = rows.map((it) => it.tg.parts.map(() => inputFor(it.p.nl)));
    const fb = h('div', { role: 'status', 'aria-live': 'polite' });
    const form = h('form', { class: 'tl-stack', onsubmit: (e) => { e.preventDefault(); check(); } },
      h('table', { class: 'tl-conj-table' }, h('tbody', {}, rows.map((it, k) => h('tr', {}, h('td', {}, frameView(it, inputsPer[k])))))),
      h('div', { class: 'tl-row' }, btn(LH('Controleer alles', 'Check all'), null, 'tl-btn--primary', { type: 'submit' })));
    clear(el).append(header(), h('div', { class: 'tl-card tl-qcard tl-stack' }, tenseLabel(it0), form, fb,
      itemFooter(app, { key: `verb:${it0.v.w}`, kind: 'conj', text: it0.v.w, src: it0.src, check: 'rule', refs: ['presens'] }, { onHidden: () => { round.items.splice(round.i, 1); show(); } })));
    setTimeout(() => inputsPer[0][0]?.focus(), 30);
    keyHandler = (e) => { if (done && e.key === 'Enter' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); nextItem(); } };
    async function check() {
      if (done) return;
      done = true;
      let allOk = true;
      const ms = Math.round((Date.now() - t0) / rows.length);
      for (let k = 0; k < rows.length; k++) {
        const it = rows[k];
        const given = inputsPer[k].map((x) => x.value);
        const ctx = { v: it.v, p: it.p, tense: it.t === 'fut_p' ? 'pres' : it.t, order: it.o, V };
        const res = it.tg.parts.map((part, j) => judgePart(part, given[j] || '', ctx));
        const ok = res.every((r) => r.ok);
        allOk = allOk && ok;
        const bad = res.find((r) => !r.ok);
        inputsPer[k].forEach((x, j) => { x.disabled = true; x.classList.add(res[j].ok ? 'tl-right' : 'tl-wrong'); });
        const tr = form.querySelectorAll('tr')[k];
        if (!ok) tr.append(h('td', { class: 'tl-bad' }, h('strong', { lang: 'nl' }, frameAnswer(it)), ' ', h('small', {}, L(PROBLEM_NAMES[bad.type]?.nl || '', PROBLEM_NAMES[bad.type]?.en || ''))));
        else if (res.some((r) => r.note)) tr.append(h('td', { class: 'tl-muted' }, h('small', {}, res.find((r) => r.note).note.nl)));
        await app.logAttempt({ ex: 'conj', set: { tense: it.t, order: it.o, ctx: 'frame', answer: 'type', mode: 'all' }, item: it.key, lemma: it.v.w, skill: 'form',
          expected: it.tg.parts.map((p) => p.expected[0]).join(' … '), given: given.join(' … ').trim(), ok, type: ok ? 'ok' : bad?.type || 'other', ms, chk: 'rule', src: it.src.map((s) => s.name) });
        round.results.push({ it, ok, type: ok ? 'ok' : bad?.type, given });
      }
      append(fb, h('div', { class: ['tl-feedback', allOk ? 'tl-feedback--ok' : 'tl-feedback--bad'] },
        h('p', {}, allOk ? L('Alles goed!', 'All right!') : L('Kijk naar de rode vakjes.', 'Look at the red boxes.')),
        btn(LH('Volgende', 'Next'), nextItem, 'tl-btn--primary')));
      fb.querySelector('.tl-btn--primary').focus();
    }
  }

  // ---- results and weak spots ----------------------------------------------------------------------------------------
  function results(stopped = false) {
    keyHandler = null;
    const rs = round?.results || [];
    const ok = rs.filter((r) => r.ok).length;
    const types = {};
    for (const r of rs) if (!r.ok) types[r.type] = (types[r.type] || 0) + 1;
    clear(el).append(h('div', { class: 'tl-card tl-stack' },
      h('h2', { class: 'tl-h2' }, stopped ? L('Gestopt', 'Stopped') : L('Klaar', 'Done')),
      h('p', {}, L(`${ok} van ${rs.length} goed.`, `${ok} of ${rs.length} right.`)),
      Object.keys(types).length ? h('ul', {}, Object.entries(types).sort((a, b) => b[1] - a[1]).map(([t, n]) => h('li', {}, `${L(PROBLEM_NAMES[t]?.nl || t, PROBLEM_NAMES[t]?.en || t)}: ${n}×`))) : null,
      rs.filter((r) => !r.ok).length ? h('ul', { class: 'tl-conj-wrong', lang: 'nl' }, rs.filter((r) => !r.ok).map((r) => h('li', {}, h('s', {}, r.given.join(' ').trim() || '∅'), ' → ', h('strong', {}, r.it.frame ? frameAnswer(r.it) : r.it.tg.parts.map((p) => p.expected[0]).join(' … ')), h('small', { class: 'tl-muted' }, ` (${r.it.v.w}, ${L(TENSES[r.it.t].short, TENSES[r.it.t].en)})`)))) : null,
      h('div', { class: 'tl-row tl-wrap' },
        btn(LH('Nog een ronde', 'Another round'), () => start(), 'tl-btn--primary'),
        btn(LH('Zwakke plekken', 'Weak spots'), weakTable),
        btn(LH('Instellingen', 'Settings'), setup, 'tl-btn--quiet'))));
  }

  async function weakTable() {
    if (!(await ensureData())) return;
    const all = (await db.getAll('log')).filter((l) => l.kind === 'attempt' && l.ex === 'conj');
    const cell = new Map(), verbs = new Map();
    for (const l of all) {
      const pid = String(l.item || '').split('|')[1];
      const k = `${l.set?.tense}|${pid}|${l.set?.order}`;
      const c = cell.get(k) || { n: 0, ok: 0, types: {} };
      c.n++; if (l.ok) c.ok++; else c.types[l.type] = (c.types[l.type] || 0) + 1;
      cell.set(k, c);
      if (!l.ok) verbs.set(l.lemma, (verbs.get(l.lemma) || 0) + 1);
    }
    const weak = [...cell].filter(([, c]) => c.n >= 2 && c.ok / c.n < 0.7);
    const tenses = Object.keys(TENSES).filter((t) => [...cell.keys()].some((k) => k.startsWith(t + '|')));
    const orders = Object.keys(ORDERS);
    const sum = (t, pid) => { let n = 0, ok = 0; for (const o of orders) { const c = cell.get(`${t}|${pid}|${o}`); if (c) { n += c.n; ok += c.ok; } } return { n, ok }; };
    clear(el).append(h('div', { class: 'tl-card tl-stack' },
      h('h2', { class: 'tl-h2' }, LH('Zwakke plekken', 'Weak spots')),
      all.length ? h('div', { class: 'tl-scroll-x' }, h('table', { class: 'tl-weak-table' },
        h('thead', {}, h('tr', {}, h('th', {}, ''), PERSONS.map((p) => h('th', { scope: 'col' }, p.nl)))),
        h('tbody', {}, tenses.map((t) => h('tr', {}, h('th', { scope: 'row' }, L(TENSES[t].short, TENSES[t].en)),
          PERSONS.map((p) => { const s = sum(t, p.id); const r = s.n ? s.ok / s.n : null; return h('td', { class: [r != null && r < 0.7 && s.n >= 2 && 'tl-weak', r === 1 && 'tl-strong'] }, s.n ? `${s.ok}/${s.n}` : '·'); })))))) :
        h('p', { class: 'tl-muted' }, L('Nog geen antwoorden.', 'No answers yet.')),
      h('p', { class: 'tl-muted' }, L('Vakje = goed / gevraagd, alle zinsvolgordes samen. Zwak: minder dan 70% goed bij minstens 2 keer.', 'Cell = right / asked, all word orders together. Weak: under 70% right with at least 2 answers.')),
      weak.length ? h('ul', {}, weak.map(([k, c]) => { const [t, pid, o] = k.split('|'); return h('li', {}, `${L(TENSES[t]?.short || t, TENSES[t]?.en || t)} · ${personById(pid)?.nl || pid} · ${L(ORDERS[o]?.nl || o, ORDERS[o]?.en || o)}: ${c.ok}/${c.n}`,
        Object.keys(c.types).length ? h('small', { class: 'tl-muted' }, ` — ${Object.entries(c.types).map(([ty, n]) => `${L(PROBLEM_NAMES[ty]?.nl || ty, PROBLEM_NAMES[ty]?.en || ty)} ${n}×`).join(', ')}`) : null); })) : null,
      verbs.size ? h('p', {}, L('Werkwoorden met fouten: ', 'Verbs with mistakes: '), h('span', { lang: 'nl' }, [...verbs].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([w, n]) => `${w} (${n})`).join(', '))) : null,
      h('div', { class: 'tl-row tl-wrap' },
        weak.length ? btn(LH('Oefen alleen deze', 'Practise only these'), () => {
          const cells = new Set(weak.map(([k]) => k));
          const [ts, os, ps] = [new Set(), new Set(), new Set()];
          for (const k of cells) { const [t, p, o] = k.split('|'); ts.add(t); ps.add(p); os.add(o); }
          S = { ...S, tenses: [...ts], orders: [...os], persons: [...ps], source: 'all' };
          start({ cells, verbs: new Set(verbs.keys()) });
        }, 'tl-btn--primary') : null,
        btn(LH('Terug', 'Back'), setup, 'tl-btn--quiet'))));
  }

  return { el, dispose: () => document.removeEventListener('keydown', onKey) };
}
