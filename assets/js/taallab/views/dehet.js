// Taallab — de/het in meaning and use. Four parts:
//   Lidwoord     de or het: always half de, half het, so always picking one shows up as guessing
//   Betekenis    words with a different meaning per article (de bal / het bal), both directions, plurals too
//   Woordjes     words that follow the article: deze/dit, die/dat, onze/ons, elke/elk, welke/welk, relative die/dat, hij/het
//   Bijvoeglijk  the -e on adjectives, in five levels (choose → type one form → whole phrase → transform → own sentence)
// Nouns come from the checked lists (two sources agree on one article); phrases are from native speakers' sentences.
// The article of the noun and the agreement (-e, deze/dit …) are scored separately. Every answer is logged.

import { h, btn, clear, icon, append } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { articleStats } from '../core/check.js';
import { articlePattern, ARTICLE_WORDS, adjNeedsE, adjForm, explainAdj, ARTICLE_MEANINGS } from '../core/dutch.js';
import { applyAnswer } from '../core/review.js';
import { checkPhrase } from '../core/agree.js';
import { answerKey } from '../core/text.js';
import { entryFields } from '../ui/dictpanel.js';
import { itemFooter } from '../ui/report.js';
import { loadExtra } from '../core/extra.js';
import { ref } from '../core/refs.js';

const RECENT_KEY = 'taallab:dehet-recent';
const ROUND = 12;
const TABS = [['art', 'Lidwoord', 'Article'], ['pairs', 'Betekenis', 'Meaning'], ['words', 'Woordjes', 'Article words'], ['adj', 'Bijvoeglijk', 'Adjectives']];
const LEVELS = [
  ['choose', 'Kiezen', 'Choose'], ['type', 'Eén vorm typen', 'Type one form'], ['phrase', 'Hele zinsdeel', 'Whole phrase'],
  ['transform', 'Omzetten', 'Transform'], ['own', 'Eigen zin', 'Own sentence'],
];
const DETS = ['de', 'het', 'een', 'geen', 'mijn', 'jouw', 'zijn', 'haar', 'ons', 'onze', 'hun', 'uw', 'deze', 'dit', 'die', 'dat', 'elk', 'elke', 'welk', 'welke', 'ieder', 'iedere'];
const DET_NEEDS = { de: 'de', het: 'het', deze: 'de', dit: 'het', die: 'de', dat: 'het', onze: 'de', ons: 'het', elke: 'de', elk: 'het', welke: 'de', welk: 'het', iedere: 'de', ieder: 'het' };

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Half de, half het; own nouns first (weakest article skill first), then dictionary nouns not seen recently.
export function pickRound(bankNouns, pool, { n = ROUND, recent = [] } = {}) {
  const half = n / 2;
  const recentSet = new Set(recent);
  const out = { de: [], het: [] };
  const take = (art, items) => {
    for (const it of items) {
      if (out[art].length >= half) break;
      if (it.art !== art || out[art].some((x) => x.word === it.word)) continue;
      out[art].push(it);
    }
  };
  const own = bankNouns.slice().sort((a, b) => (a.strength ?? -1) - (b.strength ?? -1));
  take('de', own.slice(0, n));
  take('het', own.slice(0, n));
  out.de = out.de.slice(0, Math.ceil(half / 2) + 1);
  out.het = out.het.slice(0, Math.ceil(half / 2) + 1);
  const fresh = shuffle(pool.filter((p) => !recentSet.has(p.word)));
  take('de', fresh); take('het', fresh);
  take('de', shuffle(pool.slice())); take('het', shuffle(pool.slice()));
  return shuffle([...out.de, ...out.het]);
}

// Take n items, half with key(it) === a and half === b, as far as possible.
export function balanced(items, key, a, b, n) {
  const A = shuffle(items.filter((x) => key(x) === a)), B = shuffle(items.filter((x) => key(x) === b));
  const k = Math.min(Math.floor(n / 2), A.length, B.length);
  return shuffle([...A.slice(0, k), ...B.slice(0, k)]);
}

export function dehetView(app, params = {}) {
  const el = h('section', { class: 'tl-view tl-dehet' });
  let tab = TABS.some((t) => t[0] === params.tab) ? params.tab : 'art';
  let keyHandler = null;
  const onKey = (e) => keyHandler && keyHandler(e);
  document.addEventListener('keydown', onKey);
  let X = null; // dehet.json
  let level = 'choose', morePairs = false, withComp = false;
  let R = null; // current round { items, i, answers }

  showTab(tab);

  function tabsBar() {
    return h('div', { class: 'tl-subtabs', role: 'tablist' }, TABS.map(([id, nl, en]) => h('button', {
      type: 'button', role: 'tab', class: ['tl-subtab', id === tab && 'is-on'], 'aria-selected': String(id === tab), onclick: () => showTab(id),
    }, L(nl, en))));
  }

  async function needX() {
    if (X) return true;
    clear(el).append(tabsBar(), h('div', { class: 'tl-card' }, L('Laden…', 'Loading…')));
    try { X = await loadExtra(app, 'dehet.json'); } catch (err) { X = null; clear(el).append(tabsBar(), h('div', { class: 'tl-card tl-err' }, String(err.message || err))); return false; }
    if (!X) { clear(el).append(tabsBar(), h('div', { class: 'tl-card' }, h('p', {}, L('Niet geladen.', 'Not loaded.')), btn(LH('Opnieuw', 'Try again'), () => showTab(tab)))); return false; }
    return true;
  }

  function refA(id) {
    const r = ref(id, app.lang());
    return r ? h('a', { href: r.url, target: '_blank', rel: 'noopener', class: 'tl-ref', title: r.label }, r.short) : null;
  }

  async function showTab(t) {
    tab = t;
    keyHandler = null;
    if (t === 'art') return startArt();
    if (!(await needX())) return;
    if (t === 'pairs') return introPairs();
    if (t === 'words') return startWords();
    if (t === 'adj') return introAdj();
  }

  // ---- shared round runner ----------------------------------------------------------------------------------------
  function progress() {
    return h('div', { class: 'tl-progress' }, h('div', { class: 'tl-progress-track' }, h('div', { class: 'tl-progress-bar', style: { width: `${(R.i / R.items.length) * 100}%` } })),
      h('span', { class: 'tl-progress-t' }, `${R.i + 1} / ${R.items.length}`), btn(L('Stop', 'Stop'), () => R.done(true), 'tl-btn--small tl-btn--quiet'));
  }
  function runRound(items, render, done) {
    R = { items, i: 0, answers: [], done };
    const step = () => {
      keyHandler = null;
      if (R.i >= R.items.length) return done(false);
      const it = R.items[R.i];
      if (app.reports.isHidden(it.key)) { R.items.splice(R.i, 1); return step(); }
      const card = h('div', { class: 'tl-card tl-qcard tl-stack' });
      clear(el).append(tabsBar(), progress(), card);
      render(it, card, () => { R.i++; step(); });
      card.append(itemFooter(app, it, { onHidden: () => { R.items.splice(R.i, 1); step(); } }));
    };
    step();
  }
  // buttons for a choice, with number keys; resolve(choice, row)
  function choiceRow(options, resolve, cls = 'tl-btn--big tl-btn--art') {
    const row = h('div', { class: 'tl-row tl-row--center tl-wrap' });
    options.forEach((o, k) => row.append(btn(o, () => resolve(o, row), cls, { title: String(k + 1), lang: 'nl' })));
    keyHandler = (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const n = Number(e.key);
      if (n >= 1 && n <= options.length) { e.preventDefault(); resolve(options[n - 1], row); }
    };
    return row;
  }
  function mark(row, right, chosen) {
    row.querySelectorAll('button').forEach((b) => { b.disabled = true; b.classList.toggle('tl-right', answerKey(b.textContent) === answerKey(right)); b.classList.toggle('tl-wrong', b.textContent === chosen && answerKey(chosen) !== answerKey(right)); });
  }
  function nextBtn(next) {
    const b = btn(LH('Volgende', 'Next'), next, 'tl-btn--primary');
    keyHandler = (e) => { if ((e.key === 'Enter' || e.key === ' ') && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); next(); } };
    setTimeout(() => b.focus(), 20);
    return b;
  }
  function guessToggle() {
    const st = { on: false };
    st.btn = btn(LH('Ik gok', "I'm guessing"), () => { st.on = !st.on; st.btn.classList.toggle('tl-on', st.on); st.btn.setAttribute('aria-pressed', String(st.on)); }, 'tl-btn--small', { 'aria-pressed': 'false' });
    return st;
  }
  const tatoebaSrc = (s) => ({ name: `Tatoeba #${s[2]}${app.meta?.tatoebaUsers?.[s[3]] ? ' · ' + app.meta.tatoebaUsers[s[3]] : ''}`, url: `https://tatoeba.org/sentences/show/${s[2]}` });
  const wiktSrc = (w) => [{ name: 'en.wiktionary', url: `https://en.wiktionary.org/wiki/${encodeURIComponent(w)}#Dutch` }, { name: 'nl.wiktionary', url: `https://nl.wiktionary.org/wiki/${encodeURIComponent(w)}` }];

  // ---- 1. Lidwoord ----------------------------------------------------------------------------------------------
  function startArt() {
    const pool = (app.meta?.nouns || []).slice(0, 700).map(([word, art, pl]) => ({ word, art, pl, from: 'dict' }));
    const bankNouns = app.bank.all().filter((e) => e.pos === 'noun' && (e.art === 'de' || e.art === 'het')).map((e) => ({
      word: e.lemma || e.nl.replace(/^(de|het)\s+/i, ''), art: e.art, pl: e.pl, id: e.id, from: 'bank', strength: e.skills?.artpl?.st ? e.skills.artpl.s : null,
    }));
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { /* */ }
    const items = pickRound(bankNouns, pool.filter((p) => !app.reports.isHidden(`noun:${p.word}`)), { recent })
      .map((x) => ({ ...x, key: `noun:${x.word}`, kind: 'dehet', text: x.word, expected: x.art,
        src: x.from === 'bank' ? [{ name: L('jouw woordenlijst', 'your word list') }] : wiktSrc(x.word), check: x.from === 'bank' ? 'own' : 'two' }));
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([...items.map((x) => x.word), ...recent].slice(0, 60))); } catch { /* */ }
    if (items.length < 4) { clear(el).append(tabsBar(), h('div', { class: 'tl-card' }, h('p', {}, L('Het woordenboek is nog niet geladen. Probeer het zo opnieuw.', 'The dictionary has not loaded yet. Try again in a moment.')))); return; }
    runRound(items, renderArt, (stopped) => artResults(stopped));
  }

  function renderArt(it, card, next) {
    const g = guessToggle();
    const t0 = Date.now();
    const fb = h('div', { role: 'status', 'aria-live': 'polite' });
    let row = null;
    const choose = async (a) => {
      if (row.dataset.done) return;
      row.dataset.done = '1';
      keyHandler = null;
      const ok = a === it.art;
      R.answers.push({ expected: it.art, given: a, guessed: g.on, word: it.word, item: it });
      await app.logAttempt({ ex: 'dehet', set: {}, item: it.key, lemma: it.word, skill: 'article', expected: it.art, given: a, ok, type: ok ? 'ok' : a ? 'article' : 'unknown', guess: g.on, ms: Date.now() - t0, chk: it.check, src: it.src.map((s) => s.name) });
      if (it.id) {
        const e = app.bank.get(it.id);
        if (e?.skills?.artpl) app.bank.save(applyAnswer(e, 'artpl', a ? { ok, type: ok ? 'ok' : 'article', expected: it.art, given: a } : { ok: false, type: 'unknown' }, { guessed: g.on, card: 'dehet' }).entry);
      }
      mark(row, it.art, a);
      const pm = articlePattern(it.word, it.art);
      if (ok && !g.on && !pm) { fb.append(h('p', { class: 'tl-ok' }, icon('check'), ` ${it.art} ${it.word}`)); setTimeout(() => { if (R.items[R.i] === it) next(); }, 650); return; }
      append(fb,
        h('p', { class: ok ? 'tl-ok' : 'tl-bad' }, ok ? (g.on ? L('Goed gegokt: ', 'Lucky guess: ') : '') : a ? L('Nee: ', 'No: ') : '', h('strong', { lang: 'nl' }, `${it.art} ${it.word}`), it.pl ? h('span', { class: 'tl-muted' }, ` · de ${[].concat(it.pl)[0]}`) : null),
        pm ? h('p', { class: 'tl-muted' }, L('Tendens: ', 'Tendency: '), app.lang() === 'en' ? pm.pattern.en : pm.pattern.nl, pm.fits ? '' : h('strong', {}, L(' Dit woord is een uitzondering.', ' This word is an exception.')), ' ', refA(pm.pattern.ref)) : null,
        nextBtn(next));
    };
    row = choiceRow(['de', 'het'], (a) => choose(a));
    const base = keyHandler;
    keyHandler = (e) => {
      if (row.dataset.done) return base(e);
      const k = e.key.toLowerCase();
      if (k === 'd' || e.key === 'ArrowLeft') choose('de'); else if (k === 'h' || e.key === 'ArrowRight') choose('het');
      else if (k === 'g') g.btn.click(); else if (e.key === '?') choose(''); else base(e);
    };
    card.classList.add('tl-center');
    card.append(h('p', { class: 'tl-muted' }, L('de of het?', 'de or het?')), h('p', { class: 'tl-q-word tl-q-word--huge', lang: 'nl' }, it.word), row,
      h('div', { class: 'tl-row tl-row--center' }, g.btn, btn(LH('Weet ik niet', "Don't know"), () => choose(''), 'tl-btn--small tl-btn--quiet')), fb,
      h('p', { class: 'tl-keys' }, L('Toetsen: D of ← = de · H of → = het · G = ik gok · ? = weet ik niet', 'Keys: D or ← = de · H or → = het · G = guessing · ? = don’t know')));
  }

  function artResults(stopped) {
    keyHandler = null;
    const answers = R.answers;
    const s = articleStats(answers);
    const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
    const wrong = answers.filter((a) => a.given !== a.expected);
    const verdict = s.total < 6 ? L('Te weinig antwoorden om iets te zeggen.', 'Too few answers to say anything.')
      : s.guessing ? L('Dit lijkt op gokken: met de helft de en de helft het haal je 50% door altijd hetzelfde te kiezen. Dit telt niet als vooruitgang.', 'This looks like guessing: with half de and half het, always picking one gives 50%. Not counted as progress.')
        : L(`Gemiddelde van de-score en het-score: ${pct(s.balanced)}.`, `Mean of the de score and the het score: ${pct(s.balanced)}.`);
    clear(el).append(tabsBar(), h('div', { class: 'tl-card' },
      h('h2', { class: 'tl-h2' }, stopped ? LH('Gestopt', 'Stopped') : LH('Uitslag', 'Result')),
      h('div', { class: 'tl-dehet-stats' },
        stat(L('de goed', 'de right'), `${s.de.ok} / ${s.de.n}`, pct(s.accDe), 'de'),
        stat(L('het goed', 'het right'), `${s.het.ok} / ${s.het.n}`, pct(s.accHet), 'het'),
        stat(L('jij koos het', 'you chose het'), `${s.saidHet} / ${s.saidHet + s.saidDe}`, '', '')),
      h('p', { class: s.guessing || s.bias ? 'tl-warn' : '' }, verdict, s.bias && !s.guessing ? L(` Je kiest vaak “${s.bias}” als je het niet weet.`, ` You often choose “${s.bias}” when unsure.`) : ''),
      s.guessed ? h('p', { class: 'tl-muted' }, L(`${s.guessed} keer “ik gok” gekozen: die tellen niet als gekend.`, `${s.guessed} answers marked as guesses: not counted as known.`)) : null,
      wrong.length ? h('div', {}, h('h3', { class: 'tl-h3' }, L('Deze nog oefenen', 'Practise these')),
        h('ul', { class: 'tl-wronglist' }, wrong.map((a) => h('li', {}, h('span', { class: ['tl-art', `tl-art--${a.expected}`] }, a.expected), ' ', h('strong', { lang: 'nl' }, a.word),
          a.item.from === 'dict' && !app.bank.byLemma(a.word).length ? btn([icon('plus'), L(' bewaar', ' save')], async (ev) => {
            const target = ev.currentTarget;
            const e = (await app.dict.entries(a.word)).find((x) => x.p === 'noun');
            if (e) await app.bank.add({ ...entryFields(e), source: 'de/het-ronde' });
            target.replaceWith(h('span', { class: 'tl-ok' }, icon('check')));
          }, 'tl-btn--tiny tl-btn--quiet') : null)))) : null,
      h('details', {}, h('summary', {}, L('Tendensen (met bron)', 'Tendencies (with source)')),
        h('ul', {}, ARTICLE_MEANINGS.map((m) => h('li', {}, app.lang() === 'en' ? m.en : m.nl, ' ', refA(m.ref))))),
      h('div', { class: 'tl-row' }, btn(L('Nog een ronde', 'Another round'), startArt, 'tl-btn--primary'), btn(L('Naar vandaag', 'Back to today'), () => app.go('vandaag')))));
  }

  function stat(label, n, pct, art) {
    return h('div', { class: ['tl-stat', art && `tl-stat--${art}`] }, h('span', { class: 'tl-stat-n' }, pct || n), h('span', { class: 'tl-stat-l' }, label, pct ? ` (${n})` : ''));
  }

  // ---- 2. Betekenis: de bal / het bal --------------------------------------------------------------------------------
  function pairs() {
    return X.pairs.filter((p) => (morePairs || p.src.includes('ANS 3.3.2.4.i')) && !app.reports.isHidden(`pair:${p.w}`));
  }
  const meaning = (side) => (app.lang() === 'en' ? side.en?.[0] || side.nl?.[0] : side.nl?.[0] || side.en?.[0]) || '?';

  function introPairs() {
    const ps = pairs();
    clear(el).append(tabsBar(), h('div', { class: 'tl-card tl-stack' },
      h('h2', { class: 'tl-h2' }, LH('Eén woord, twee lidwoorden, twee betekenissen', 'One word, two articles, two meanings')),
      h('p', {}, L('Bij deze woorden hoort bij elk lidwoord een andere betekenis, soms ook een ander meervoud: de bal (ballen) – het bal (bals). ', 'For these words each article has its own meaning, sometimes its own plural: de bal (ballen) – het bal (bals). '), refA('dehetBetekenis')),
      h('label', { class: 'tl-check-row' }, h('input', { type: 'checkbox', checked: morePairs, onchange: (e) => { morePairs = e.target.checked; introPairs(); } }),
        L(' Ook paren die niet in de ANS-lijst staan (alleen twee woordenboeken)', ' Also pairs not in the ANS list (two dictionaries only)')),
      h('p', { class: 'tl-muted' }, L(`${ps.length} paren.`, `${ps.length} pairs.`)),
      h('div', { class: 'tl-row' }, btn(LH('Start', 'Start'), startPairs, 'tl-btn--primary')),
      h('details', {}, h('summary', {}, L(`Niet verwarren: ${X.both.length} woorden met twee lidwoorden en dezelfde betekenis`, `Do not confuse: ${X.both.length} words with two articles and the same meaning`)),
        h('p', { class: 'tl-muted' }, L('Hier zijn de én het goed (bv. de/het schilderij). ', 'Here both de and het are right (e.g. de/het schilderij). '), refA('dehetZelfde')),
        h('p', { lang: 'nl' }, X.both.map((b) => b[0]).join(', ')))));
  }

  function startPairs() {
    const ps = shuffle(pairs().slice()).slice(0, 10);
    const items = ps.map((p, i) => {
      const art = i < ps.length / 2 ? 'de' : 'het';
      const q = pickKind(p);
      const src = [...wiktSrc(p.w), ...(p.src.includes('ANS 3.3.2.4.i') ? [{ name: 'ANS 3.3.2.4.i', url: ref('dehetBetekenis').url }] : [])];
      return { key: `pair:${p.w}`, kind: 'pairs', p, q, art, text: `${art} ${p.w}`, expected: q === 'pl' ? p[art].pl[0] : q === 'meaning' ? meaning(p[art]) : art, src, check: 'two' };
    });
    runRound(shuffle(items), renderPair, (stopped) => simpleResults(stopped, 'pairs'));
  }
  function pickKind(p) {
    const plDiff = p.de.pl?.length && p.het.pl?.length && p.de.pl[0] !== p.het.pl[0];
    const ks = ['art', 'meaning', ...(plDiff ? ['pl'] : [])];
    return ks[Math.floor(Math.random() * ks.length)];
  }

  function renderPair(it, card, next) {
    const { p, art } = it;
    const other = art === 'de' ? 'het' : 'de';
    const t0 = Date.now();
    const g = guessToggle();
    const fb = h('div', { role: 'status', 'aria-live': 'polite' });
    const finish = async (ok, given, expected, type, skill) => {
      R.answers.push({ ok, skill, expected: art, given });
      await app.logAttempt({ ex: 'pairs', set: { q: it.q, more: morePairs || undefined }, item: `${it.key}|${art}|${it.q}`, lemma: p.w, skill, expected, given, ok, type: ok ? 'ok' : type, guess: g.on, ms: Date.now() - t0, chk: 'two', src: it.src.map((s) => s.name) });
      const ex = (p[art].tx || [])[0];
      append(fb,
        h('p', { class: ok ? 'tl-ok' : 'tl-bad' }, ok ? L('Goed! ', 'Right! ') : L('Nee. ', 'No. ')),
        h('dl', { class: 'tl-forms' },
          ...[art, other].map((a) => [h('dt', {}, h('span', { class: ['tl-art', `tl-art--${a}`] }, a), ` ${p.w}`), h('dd', {}, meaning(p[a]), p[a].pl?.length ? h('span', { class: 'tl-muted', lang: 'nl' }, ` · ${L('mv.', 'pl.')} de ${p[a].pl.join(' / ')}`) : '')])),
        ex ? h('p', { class: 'tl-muted', lang: 'nl' }, `“${ex[0]}” `, h('a', { href: `https://tatoeba.org/sentences/show/${ex[2]}`, target: '_blank', rel: 'noopener' }, tatoebaSrc(ex).name))
          : p[art].wx?.[0] ? h('p', { class: 'tl-muted', lang: 'nl' }, `“${p[art].wx[0]}” (nl.wiktionary)`) : null,
        nextBtn(next));
    };
    if (it.q === 'art') {
      card.append(h('p', { class: 'tl-muted' }, L(`Welk lidwoord hoort bij deze betekenis van “${p.w}”?`, `Which article goes with this meaning of “${p.w}”?`)),
        h('p', { class: 'tl-q-word' }, meaning(p[art])),
        choiceRow(['de', 'het'], (a, row) => { if (row.dataset.done) return; row.dataset.done = 1; mark(row, art, a); finish(a === art, a, art, 'article', 'article'); }), g.btn, fb);
    } else if (it.q === 'meaning') {
      const opts = shuffle([meaning(p[art]), meaning(p[other])]);
      card.append(h('p', { class: 'tl-muted' }, L('Wat betekent:', 'What does this mean:')), h('p', { class: 'tl-q-word', lang: 'nl' }, `${art} ${p.w}`),
        choiceRow(opts, (o, row) => { if (row.dataset.done) return; row.dataset.done = 1; mark(row, meaning(p[art]), o); finish(o === meaning(p[art]), o, meaning(p[art]), 'meaning', 'meaning'); }, 'tl-btn--choice'), g.btn, fb);
    } else {
      const inp = h('input', { class: 'tl-in', lang: 'nl', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': L('meervoud', 'plural') });
      card.append(h('p', { class: 'tl-muted' }, L('Meervoud van', 'Plural of')), h('p', { class: 'tl-q-word', lang: 'nl' }, `${art} ${p.w}`, h('small', { class: 'tl-muted' }, ` (${meaning(p[art])})`)),
        h('form', { class: 'tl-answer-row', onsubmit: (e) => {
          e.preventDefault(); if (inp.disabled) return; inp.disabled = true;
          const v = answerKey(inp.value).replace(/^de\s+/, '');
          const ok = p[art].pl.map(answerKey).includes(v);
          const wrongSense = !ok && (p[other].pl || []).map(answerKey).includes(v);
          inp.classList.add(ok ? 'tl-right' : 'tl-wrong');
          finish(ok, inp.value, p[art].pl[0], wrongSense ? 'confusion' : 'form', 'plural');
        } }, h('span', {}, 'de '), inp, btn(LH('Controleer', 'Check'), null, 'tl-btn--primary', { type: 'submit' })), fb);
      setTimeout(() => inp.focus(), 30);
    }
  }

  function simpleResults(stopped, ex) {
    keyHandler = null;
    const by = {};
    for (const a of R.answers) { const k = a.skill || 'answer'; by[k] = by[k] || { n: 0, ok: 0 }; by[k].n++; if (a.ok) by[k].ok++; }
    const NAMES = { article: L('lidwoord van het zelfstandig naamwoord', 'noun article'), agreement: L('overeenkomst (-e, deze/dit …)', 'agreement (-e, deze/dit …)'),
      meaning: L('betekenis', 'meaning'), plural: L('meervoud', 'plural'), form: L('vorm', 'form'), free: L('eigen zin (alleen het zinsdeel)', 'own sentence (phrase only)') };
    const sided = R.answers.filter((a) => a.side === 'de' || a.side === 'het' || a.expected === 'de' || a.expected === 'het');
    const side = (a) => a.side || a.expected;
    const de = sided.filter((a) => side(a) === 'de'), het = sided.filter((a) => side(a) === 'het');
    clear(el).append(tabsBar(), h('div', { class: 'tl-card tl-stack' },
      h('h2', { class: 'tl-h2' }, stopped ? LH('Gestopt', 'Stopped') : LH('Uitslag', 'Result')),
      h('ul', {}, Object.entries(by).map(([k, v]) => h('li', {}, `${NAMES[k] || k}: ${v.ok} / ${v.n}`))),
      de.length || het.length ? h('p', { class: 'tl-muted' }, L(`Met de-woorden ${de.filter((a) => a.ok).length}/${de.length} goed, met het-woorden ${het.filter((a) => a.ok).length}/${het.length}.`,
        `With de-words ${de.filter((a) => a.ok).length}/${de.length} right, with het-words ${het.filter((a) => a.ok).length}/${het.length}.`)) : null,
      h('div', { class: 'tl-row' }, btn(L('Nog een ronde', 'Another round'), () => (ex === 'pairs' ? startPairs() : ex === 'words' ? startWords() : startAdj()), 'tl-btn--primary'),
        btn(LH('Terug', 'Back'), () => showTab(tab), 'tl-btn--quiet'))));
  }

  // ---- 3. Woordjes: deze/dit, die/dat, onze/ons, elke/elk, welke/welk, relative die/dat, hij/het ------------------
  function wordItems() {
    const out = [];
    const pairOf = (det) => Object.entries(ARTICLE_WORDS).find(([k, w]) => k !== 'rel' && (w.de === det || w.het === det))?.[1];
    for (const r of X.phr) {
      if (r.pred) continue;
      const s = r.s;
      if (r.rel) {
        // only when die/dat agrees with the noun: after "de tijd", "de conclusie" a following dat is not a relative pronoun
        if (r.rel !== (r.a === 'het' && r.num === 'sg' ? 'dat' : 'die')) continue;
        const span = r.gap.at(-1);
        out.push({ key: `phr:${s[2]}:rel`, kind: 'artword', text: s[0], sent: s[0], en: s[1], span, want: r.rel, opts: ['die', 'dat'], art: r.a, n: r.n, refId: 'betrekkelijk', src: [tatoebaSrc(s), ...wiktSrc(r.n)], check: 'native' });
        continue;
      }
      if (r.num !== 'sg' || r.adj) continue;
      const w = pairOf(r.det);
      if (!w) continue;
      const span = r.gap[0];
      out.push({ key: `phr:${s[2]}:${r.det}`, kind: 'artword', text: s[0], sent: s[0], en: s[1], span, want: s[0].slice(span[0], span[1]), opts: [w.de, w.het], art: r.a, n: r.n, refId: w.ref, src: [tatoebaSrc(s), ...wiktSrc(r.n)], check: 'native' });
    }
    // hij/het: a frame made by the app after the ANS example "Weet je waar mijn boek is? Nee, ik heb het niet gezien."
    const own = new Set(X.phr.filter((r) => ['mijn', 'jouw', 'zijn', 'haar'].includes(r.det) && r.num === 'sg').map((r) => `${r.n}|${r.a}`));
    for (const k of own) {
      const [n, a] = k.split('|');
      out.push({ key: `ref:${n}`, kind: 'artword', frame: true, n, art: a, want: a === 'de' ? 'hij' : 'het', opts: ['hij', 'het'], also: a === 'de' ? ['die'] : ['dat'],
        text: `Weet je waar mijn ${n} is? — Ja, ___ ligt hier.`, refId: a === 'de' ? 'verwijzen' : 'hetVerwijst', src: wiktSrc(n), check: 'self' });
    }
    return out;
  }

  function startWords() {
    const all = wordItems().filter((x) => !app.reports.isHidden(x.key));
    const items = balanced(all, (x) => x.art, 'de', 'het', 12).map((x) => ({ ...x, expected: x.want, refs: [x.refId] }));
    if (!items.length) { clear(el).append(tabsBar(), h('div', { class: 'tl-card' }, L('Geen zinnen gevonden.', 'No sentences found.'))); return; }
    runRound(items, renderWord, (stopped) => simpleResults(stopped, 'words'));
  }

  function renderWord(it, card, next) {
    const t0 = Date.now();
    const g = guessToggle();
    const fb = h('div', { role: 'status', 'aria-live': 'polite' });
    const capLike = (x, like) => (like && like[0] !== like[0].toLowerCase() ? x[0].toUpperCase() + x.slice(1) : x);
    const like = it.frame ? '' : it.sent.slice(it.span[0], it.span[1]);
    const sentence = it.frame ? h('p', { class: 'tl-conj-sent', lang: 'nl' }, `Weet je waar mijn ${it.n} is? — Ja, `, h('span', { class: 'tl-gap-blank' }, '___'), ' ligt hier.')
      : h('p', { class: 'tl-conj-sent', lang: 'nl' }, it.sent.slice(0, it.span[0]), h('span', { class: 'tl-gap-blank' }, '___'), it.sent.slice(it.span[1]));
    const opts = it.opts.map((o) => capLike(o, like));
    const resolve = async (o, row) => {
      if (row.dataset.done) return;
      row.dataset.done = 1;
      const ok = answerKey(o) === answerKey(it.want) || (it.also || []).includes(answerKey(o));
      mark(row, capLike(it.want, like), o);
      R.answers.push({ ok, skill: 'agreement', side: it.art });
      await app.logAttempt({ ex: 'artword', set: { kind: it.frame ? 'hij/het' : it.opts.join('/') }, item: it.key, lemma: it.n, skill: 'agreement', sent: it.frame ? it.text : it.sent,
        expected: it.want, given: o, ok, type: ok ? 'ok' : 'agreement', guess: g.on, ms: Date.now() - t0, chk: it.check, src: it.src.map((s) => s.name) });
      const r = ref(it.refId, app.lang());
      append(fb, h('p', { class: ok ? 'tl-ok' : 'tl-bad' }, ok ? L('Goed. ', 'Right. ') : L('Nee. ', 'No. '),
        h('span', { lang: 'nl' }, h('span', { class: ['tl-art', `tl-art--${it.art}`] }, it.art), ` ${it.n} → ${it.want}`),
        it.frame ? h('span', { class: 'tl-muted' }, L(` (ook goed: ${it.also[0]})`, ` (also right: ${it.also[0]})`)) : null),
        r ? h('p', { class: 'tl-muted' }, h('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.label)) : null,
        it.frame ? h('p', { class: 'tl-muted' }, h('small', {}, L('Zelfgemaakt schema naar een voorbeeld uit de ANS. Bij de-woorden kan in een deel van het taalgebied ook “ze” naar een ding verwijzen.',
          'A frame made by the app after an ANS example. With de-words, in part of the language area “ze” can also refer to a thing.'))) : null,
        nextBtn(next));
    };
    card.append(h('p', { class: 'tl-muted' }, L('Welk woord past?', 'Which word fits?')), sentence,
      it.en ? h('p', { class: 'tl-muted', lang: 'en' }, it.en) : null,
      choiceRow(opts, resolve), g.btn, fb);
  }

  // ---- 4. Bijvoeglijk naamwoord ------------------------------------------------------------------------------------------
  function introAdj() {
    clear(el).append(tabsBar(), h('div', { class: 'tl-card tl-stack' },
      h('h2', { class: 'tl-h2' }, LH('Bijvoeglijk naamwoord: wel of geen -e?', 'Adjective: -e or not?')),
      h('p', { lang: 'nl' }, 'een knap kind · het knappe kind · de knappe meester · knappe kinderen ', refA('adjE'), ' ', refA('adjGeenE'), ' ', refA('adjVariatie')),
      h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Niveau', 'Level')),
        h('div', { class: 'tl-row tl-wrap' }, LEVELS.map(([id, nl, en], k) => h('label', { class: 'tl-chip' }, h('input', { type: 'radio', name: 'adj-level', checked: level === id, onchange: () => { level = id; } }), ` ${k + 1}. ${L(nl, en)}`)))),
      h('label', { class: 'tl-check-row' }, h('input', { type: 'checkbox', checked: withComp, onchange: (e) => { withComp = e.target.checked; } }), L(' Ook vergrotende en overtreffende trap (grotere, grootste)', ' Also comparative and superlative (grotere, grootste)')),
      h('div', { class: 'tl-row' }, btn(LH('Start', 'Start'), startAdj, 'tl-btn--primary'))));
  }

  function adjOf(w) { return X.adjs.find((a) => a.w === w); }
  const spanText = (r, sp) => r.s[0].slice(sp[0], sp[1]);
  const nounSpan = (r) => (r.pred ? r.gap.at(-2) : r.gap.at(-1));

  function startAdj() {
    let items = [];
    const phr = X.phr.filter((r) => r.adj && adjOf(r.adj));
    if (level === 'transform') {
      // a native phrase, then the same words with another word in front (rule ANS 6.2.1.1 on checked words)
      for (const r of shuffle(phr.filter((x) => !x.pred && x.num === 'sg' && x.det))) {
        const adj = adjOf(r.adj);
        const to = r.det === 'een' ? r.a : 'een';
        const want = { det: to, art: r.a, num: 'sg', noun: r.n, adj };
        const form = adjForm(adj, adjNeedsE(want));
        if (!form) continue;
        const from = r.s[0].slice(r.gap[0][0], r.gap.at(-1)[1]);
        items.push({ key: `phr:${r.s[2]}:tr`, kind: 'adj', r, adj, want, from, art: r.a, text: `${from} → ${to} …`, expected: [to, form, r.n].join(' '),
          src: [tatoebaSrc(r.s), ...wiktSrc(r.adj)], check: 'rule', refs: ['adjE'] });
      }
    } else if (level === 'own') {
      const seen = new Set();
      for (const r of shuffle(phr.filter((x) => !x.pred && x.num === 'sg'))) {
        if (seen.has(`${r.n}|${r.adj}`)) continue;
        seen.add(`${r.n}|${r.adj}`);
        items.push({ key: `own:${r.n}:${r.adj}`, kind: 'adj', r, adj: adjOf(r.adj), art: r.a, text: `${r.adj} + ${r.n}`, expected: '', src: wiktSrc(r.n), check: 'own', refs: ['adjE'] });
      }
    } else {
      for (const r of shuffle(phr.filter((x) => level !== 'phrase' || !x.pred))) {
        const adj = adjOf(r.adj);
        const forms = [adj.w, ...(adj.e || [])].map(answerKey);
        const span = r.pred ? r.gap.at(-1) : r.gap.find((sp) => forms.includes(answerKey(spanText(r, sp))));
        if (!span) continue;
        const said = spanText(r, span);
        const want = { det: r.det || '', art: r.a, num: r.num, noun: spanText(r, nounSpan(r)).toLowerCase(), adj, pred: !!r.pred };
        // the sentence must agree with the rule and the data; otherwise it is a variation we do not drill (ANS 6.2.1.3)
        const right = r.pred ? adj.w : adjForm(adj, adjNeedsE(want));
        if (!right || answerKey(right) !== answerKey(said)) continue;
        items.push({ key: `phr:${r.s[2]}:adj`, kind: 'adj', r, adj, want, span, said, art: r.a, text: r.s[0], expected: level === 'phrase' ? [want.det, right, want.noun].filter(Boolean).join(' ') : right,
          src: [tatoebaSrc(r.s), ...wiktSrc(r.adj)], check: 'native', refs: ['adjE'] });
      }
      if (withComp && level !== 'phrase') {
        for (const a of shuffle(X.adjs.filter((x) => x.ce && x.se)).slice(0, 30)) {
          const comp = Math.random() < 0.5;
          items.push({ key: `comp:${a.w}:${comp ? 'c' : 's'}`, kind: 'adj', comp: comp ? 'c' : 's', adj: a, art: Math.random() < 0.5 ? 'de' : 'het',
            text: `${a.w} → ${comp ? L('vergrotende trap', 'comparative') : L('overtreffende trap', 'superlative')}`, expected: comp ? a.ce[0] : a.se[0], src: wiktSrc(a.w), check: 'two', refs: ['trappen'] });
        }
      }
    }
    items = balanced(items, (x) => x.art, 'de', 'het', 12);
    if (!items.length) { clear(el).append(tabsBar(), h('div', { class: 'tl-card' }, L('Geen oefeningen gevonden.', 'No items found.'), btn(LH('Terug', 'Back'), introAdj))); return; }
    runRound(items, renderAdj, (stopped) => simpleResults(stopped, 'adj'));
  }

  function renderAdj(it, card, next) {
    const t0 = Date.now();
    const g = guessToggle();
    const fb = h('div', { role: 'status', 'aria-live': 'polite' });
    const log = async (ok, given, type, skill, extra = {}) => {
      R.answers.push({ ok, skill, side: it.art });
      await app.logAttempt({ ex: 'adj', set: { level, comp: it.comp || undefined }, item: `${it.key}|${level}`, lemma: it.adj.w, skill, sent: it.text, expected: it.expected, given, ok, type: ok ? 'ok' : type,
        guess: g.on, ms: Date.now() - t0, chk: it.check, src: it.src.map((s) => s.name), ...extra });
    };
    const PRED = { nl: 'Na is/zijn (niet vóór een zelfstandig naamwoord): geen -e.', en: 'After is/zijn (not before a noun): no -e.', ref: 'adjE' };
    const why = it.want ? (it.want.pred ? PRED : explainAdj(it.want)) : null;
    const whyP = (res) => { const w = res?.nl ? res : why; return w ? h('p', { class: 'tl-muted' }, app.lang() === 'en' ? w.en : w.nl, ' ', refA(w.ref || 'adjE')) : null; };
    const inputRow = (onCheck, label, size = 14) => {
      const inp = h('input', { class: 'tl-in', lang: 'nl', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': label, size });
      const f = h('form', { class: 'tl-answer-row', onsubmit: (e) => { e.preventDefault(); if (inp.disabled) return; inp.disabled = true; onCheck(inp.value, inp); } },
        inp, btn(LH('Controleer', 'Check'), null, 'tl-btn--primary', { type: 'submit' }), g.btn);
      setTimeout(() => inp.focus(), 30);
      return f;
    };
    if (it.comp) {
      card.append(h('p', { class: 'tl-muted' }, L('Met -e (zoals vóór een de-woord):', 'With -e (as before a de-word):')), h('p', { class: 'tl-q-word', lang: 'nl' }, it.text),
        inputRow(async (v, inp) => {
          const ok = answerKey(v) === answerKey(it.expected);
          inp.classList.add(ok ? 'tl-right' : 'tl-wrong');
          await log(ok, v, 'form', 'form');
          append(fb, h('p', { class: ok ? 'tl-ok' : 'tl-bad' }, ok ? L('Goed: ', 'Right: ') : L('Goed is: ', 'Right: '), h('strong', { lang: 'nl' }, it.expected)), h('p', { class: 'tl-muted' }, refA('trappen')), nextBtn(next));
        }, L('antwoord', 'answer')), fb);
      return;
    }
    if (level === 'choose' || level === 'type') {
      const before = it.text.slice(0, it.span[0]), after = it.text.slice(it.span[1]);
      const sentence = h('p', { class: 'tl-conj-sent', lang: 'nl' }, before, h('span', { class: 'tl-gap-blank' }, '___'), h('small', { class: 'tl-muted' }, ` (${it.adj.w})`), after);
      const done = async (v, ok, type) => {
        await log(ok, v, type, 'agreement');
        append(fb, h('p', { class: ok ? 'tl-ok' : 'tl-bad' }, ok ? L('Goed: ', 'Right: ') : L('Goed is: ', 'Right: '), h('strong', { lang: 'nl' }, it.expected)), whyP(), nextBtn(next));
      };
      card.append(h('p', { class: 'tl-muted' }, L('Vul het bijvoeglijk naamwoord in:', 'Fill in the adjective:')), sentence,
        h('p', { class: 'tl-muted', lang: 'en' }, it.r.s[1]),
        level === 'choose'
          ? choiceRow(shuffle([...new Set([it.adj.w, ...(it.adj.e || []).slice(0, 1)])]), (o, row) => { if (row.dataset.done) return; row.dataset.done = 1; mark(row, it.expected, o); done(o, answerKey(o) === answerKey(it.expected), 'agreement'); }, 'tl-btn--choice')
          : inputRow((v, inp) => {
            const ok = answerKey(v) === answerKey(it.expected);
            const known = [it.adj.w, ...(it.adj.e || [])].map(answerKey).includes(answerKey(v));
            inp.classList.add(ok ? 'tl-right' : 'tl-wrong');
            done(v, ok, known ? 'agreement' : 'spelling');
          }, L('vorm', 'form')),
        level === 'choose' ? g.btn : null, fb);
      return;
    }
    if (level === 'phrase') {
      // the whole noun phrase: article (if any) + adjective + noun; article and agreement are scored apart
      const [a, b] = [it.r.gap[0][0], it.r.gap.at(-1)[1]];
      const hint = [it.want.det ? (['de', 'het'].includes(it.want.det) ? 'de/het' : it.want.det) : '', it.adj.w, it.want.noun].filter(Boolean).join(' + ');
      card.append(h('p', { class: 'tl-muted' }, L('Schrijf het hele zinsdeel:', 'Write the whole phrase:')),
        h('p', { class: 'tl-conj-sent', lang: 'nl' }, it.text.slice(0, a), h('span', { class: 'tl-gap-blank' }, '___'), it.text.slice(b)), h('p', {}, h('small', { class: 'tl-muted', lang: 'nl' }, `(${hint})`)),
        h('p', { class: 'tl-muted', lang: 'en' }, it.r.s[1]),
        inputRow(async (v, inp) => {
          const res = checkPhrase(it.want, v);
          inp.classList.add(res.ok ? 'tl-right' : 'tl-wrong');
          if (res.skills.article !== undefined) R.answers.push({ ok: res.skills.article, skill: 'article', side: it.art });
          await log(res.ok, v, res.type, 'agreement', { skills: res.skills });
          append(fb, h('p', { class: res.ok ? 'tl-ok' : 'tl-bad' }, res.ok ? L('Goed: ', 'Right: ') : '', h('strong', { lang: 'nl' }, res.expected)), !res.ok ? h('p', {}, app.lang() === 'en' ? res.en : res.nl) : null, res.ok ? whyP() : null, nextBtn(next));
        }, L('zinsdeel', 'phrase'), 24), fb);
      return;
    }
    if (level === 'transform') {
      card.append(h('p', { class: 'tl-muted' }, L('Zet om met het nieuwe woord ervoor:', 'Change it with the new word in front:')),
        h('p', { class: 'tl-q-word', lang: 'nl' }, `${it.from} → ${it.want.det} …`),
        inputRow(async (v, inp) => {
          const res = checkPhrase(it.want, v);
          inp.classList.add(res.ok ? 'tl-right' : 'tl-wrong');
          if (res.skills.article !== undefined) R.answers.push({ ok: res.skills.article, skill: 'article', side: it.art });
          await log(res.ok, v, res.type, 'agreement', { skills: res.skills });
          append(fb, h('p', { class: res.ok ? 'tl-ok' : 'tl-bad' }, res.ok ? L('Goed: ', 'Right: ') : '', h('strong', { lang: 'nl' }, res.expected)), !res.ok ? h('p', {}, app.lang() === 'en' ? res.en : res.nl) : null, whyP(), nextBtn(next));
        }, L('zinsdeel', 'phrase'), 24), fb);
      return;
    }
    // own sentence: only the noun phrase inside it is checked
    const ta = h('textarea', { class: 'tl-in', rows: 2, lang: 'nl', spellcheck: false, 'aria-label': L('jouw zin', 'your sentence') });
    card.append(h('p', { class: 'tl-muted' }, L('Schrijf een eigen zin met deze woorden (een lidwoord naar keuze):', 'Write your own sentence with these words (any article):')),
      h('p', { class: 'tl-q-word', lang: 'nl' }, `${it.adj.w} + ${it.r.n}`), ta,
      h('div', { class: 'tl-row' }, btn(LH('Controleer', 'Check'), async () => {
        if (ta.disabled) return;
        ta.disabled = true;
        const toks = answerKey(ta.value).split(/[^\p{L}'-]+/u).filter(Boolean);
        const ni = toks.findIndex((x, i) => x === answerKey(it.r.n) && i > 0);
        let res = null;
        if (ni >= 1) {
          const forms = [it.adj.w, ...(it.adj.e || [])].map(answerKey);
          const ai = forms.includes(toks[ni - 1]) ? ni - 1 : -1;
          const det = ai >= 1 && DETS.includes(toks[ai - 1]) ? toks[ai - 1] : '';
          if (ai >= 0) {
            if (det && DET_NEEDS[det] && DET_NEEDS[det] !== it.r.a) {
              res = { ok: false, type: 'article', skills: { article: false }, nl: `“${det}” past niet bij een ${it.r.a}-woord (${it.r.a} ${it.r.n}).`, en: `“${det}” does not go with a ${it.r.a}-word (${it.r.a} ${it.r.n}).` };
            } else {
              res = checkPhrase({ det, art: it.r.a, num: 'sg', noun: it.r.n, adj: it.adj }, [det, toks[ai], toks[ni]].filter(Boolean).join(' '));
            }
          }
        }
        await log(res ? res.ok : false, ta.value, res ? res.type : 'unchecked', 'free', { free: true });
        append(fb, res ? h('p', { class: res.ok ? 'tl-ok' : 'tl-bad' }, res.ok ? L('Het zinsdeel klopt.', 'The phrase is right.') : app.lang() === 'en' ? res.en : res.nl)
          : h('p', { class: 'tl-muted' }, L(`Ik vond “${it.adj.w} ${it.r.n}” niet direct na elkaar; alleen dat zinsdeel kan ik controleren.`, `I did not find “${it.adj.w} ${it.r.n}” next to each other; I can only check that phrase.`)),
          h('p', { class: 'tl-muted' }, L('Alleen het lidwoord en de -e zijn gecontroleerd, niet de rest van je zin.', 'Only the article and the -e were checked, not the rest of your sentence.')),
          h('p', { class: 'tl-muted' }, refA('adjE')), nextBtn(next));
      }, 'tl-btn--primary')), fb);
    setTimeout(() => ta.focus(), 30);
  }

  return { el, dispose: () => document.removeEventListener('keydown', onKey) };
}
