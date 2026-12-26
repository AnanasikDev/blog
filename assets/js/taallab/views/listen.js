// Taallab — listen and fill in. A text is read aloud sentence by sentence; a share of the words is hidden and becomes
// a gap (or, at 100%, the whole sentence is typed as dictation). Nothing on the page gives a hidden word away: gaps
// have one width, there are no colour layers, no dictionary and no word highlight while it is hidden, and titles stay
// hidden until the end. Results: not heard / misheard / right word, wrong form / spelling only. Missed words are kept
// with their sentence and offered again. Every gap is one record in the learning log.

import { h, btn, clear, icon, append, toast } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { sentences, tokenize, answerKey, editDistance } from '../core/text.js';
import * as audio from '../audio.js';
import { listenCategory } from '../core/listening.js';

// Choice lists for "what is hidden" — selections, not grammar claims.
const SMALL = new Set(('er al van uit toe aan op in te om af bij nog wel toch maar even dan ook zo hier daar met voor naar niet geen zich me mij je ze we ' +
  'hem haar hun ons u nu net pas wat die dat dit deze waar of als en door over na tot sinds').split(' '));
const ARTICLES = new Set(['de', 'het', 'een']);
const MODES = [
  ['random', 'willekeurig', 'random'], ['small', 'kleine woordjes (voorzetsels, voornaamwoorden, er, nog, wel …)', 'small words (prepositions, pronouns, er, nog, wel …)'],
  ['verbs', 'werkwoordsvormen', 'verb forms'], ['endings', 'lidwoorden en -e', 'articles and -e endings'],
  ['separable', 'scheidbare werkwoorden (belt … op)', 'separable verbs (belt … op)'], ['weak', 'mijn zwakke woorden', 'my weak words'],
];
const MISSED_KEY = 'listenMissed';

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// text: { id, title, text, src? } — or { id: 'missed', items: [{ sent, w }] } to practise missed words again
export function listenView(app, text, { onExit } = {}) {
  const el = h('section', { class: 'tl-listen' });
  const S = { hidePct: 30, mode: 'random', per: 'sentence', highlight: true, ...(app.bank.settings.listen || {}) };
  const aud = app.bank.settings.audio;
  let sents = [];         // [{ text, toks, gaps:[tokenIndex], plays, hints:Set, t0, done }]
  let playing = false, cur = 0, stopFlag = false;
  let weakWords = new Set();
  let lex = null;

  setup();

  // ---- settings screen ----------------------------------------------------------------------------------------
  function setup() {
    stopAll();
    const pctOut = h('output', {}, `${S.hidePct}%`);
    const voices = audio.dutchVoices();
    clear(el).append(h('div', { class: 'tl-card tl-stack' },
      h('h2', { class: 'tl-h2' }, LH('Luisteren en invullen', 'Listen and fill in')),
      h('p', { class: 'tl-muted' }, L('De tekst wordt voorgelezen door de computerstem van je apparaat (geen echte spreker). Een deel van de woorden is verborgen: luister en typ ze.',
        'The text is read by your device’s computer voice (not a real speaker). Part of the words are hidden: listen and type them.')),
      h('label', { class: 'tl-row tl-slider' }, L('Verborgen: ', 'Hidden: '), pctOut,
        h('input', { type: 'range', min: 0, max: 100, step: 10, value: S.hidePct, oninput: (e) => { S.hidePct = Number(e.target.value); pctOut.textContent = `${S.hidePct}%`; } })),
      h('small', { class: 'tl-muted' }, L('Bij 100% typ je hele zinnen (dictee).', 'At 100% you type whole sentences (dictation).')),
      h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Wat wordt verborgen', 'What is hidden')),
        h('div', { class: 'tl-row tl-wrap' }, MODES.map(([id, nl, en]) => h('label', { class: 'tl-chip' }, h('input', { type: 'radio', name: 'ls-mode', checked: S.mode === id, onchange: () => { S.mode = id; } }), ' ', L(nl, en))))),
      h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Controleren', 'Checking')),
        h('div', { class: 'tl-row tl-wrap' },
          h('label', { class: 'tl-chip' }, h('input', { type: 'radio', name: 'ls-per', checked: S.per === 'sentence', onchange: () => { S.per = 'sentence'; } }), L(' per zin', ' per sentence')),
          h('label', { class: 'tl-chip' }, h('input', { type: 'radio', name: 'ls-per', checked: S.per === 'end', onchange: () => { S.per = 'end'; } }), L(' aan het eind', ' at the end')))),
      h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Stem', 'Voice')),
        voices.length ? h('select', { class: 'tl-in', onchange: (e) => { aud.voice = e.target.value; app.bank.saveSettings(); } },
          voices.map((v) => h('option', { value: v.name, selected: v.name === aud.voice }, `${v.name} (${v.lang}) — ${L('computerstem', 'synthetic')}`)))
          : h('p', { class: 'tl-warn' }, L('Geen Nederlandse computerstem gevonden op dit apparaat. Installeer er een in je systeem (zie Meer → Instellingen → Geluid).', 'No Dutch computer voice on this device. Install one in your system (see More → Settings → Sound).')),
        h('p', { class: 'tl-muted' }, h('small', {}, L('Een stem die in de browser zelf draait (zonder systeemstem) zit er nog niet in: die moet als groot bestand van een andere site komen. Zie het rapport.', 'A voice that runs inside the browser (without a system voice) is not included yet: it would have to come as a large file from another site.')))),
      h('label', { class: 'tl-check-row' }, h('input', { type: 'checkbox', checked: S.highlight, onchange: (e) => { S.highlight = e.target.checked; } }), L(' Markeer de zin die wordt voorgelezen', ' Highlight the sentence being read')),
      h('div', { class: 'tl-row' }, btn(LH('Start', 'Start'), start, 'tl-btn--primary'), onExit ? btn(LH('Terug', 'Back'), () => { stopAll(); onExit(); }, 'tl-btn--quiet') : null)));
  }

  async function start() {
    app.bank.settings.listen = { hidePct: S.hidePct, mode: S.mode, per: S.per, highlight: S.highlight };
    app.bank.saveSettings();
    const raw = text.items ? text.items.map((x) => x.sent) : text.text.split(/\n+/).flatMap((p) => sentences(p.trim())).filter(Boolean);
    const words = [...new Set(raw.flatMap((s) => tokenize(s).filter((t) => t.w).map((t) => t.t.toLowerCase())))];
    clear(el).append(h('div', { class: 'tl-card' }, L('Voorbereiden…', 'Preparing…')));
    lex = await app.dict.prepare(words).catch(() => app.dict.lex);
    if (S.mode === 'weak') weakWords = await weakSet();
    sents = [];
    for (let si = 0; si < raw.length; si++) {
      const toks = tokenize(raw[si]);
      const sep = S.mode === 'separable' ? await separableParts(toks) : new Set();
      const s = { text: raw[si], toks, sep, plays: 0, hints: new Set(), t0: 0, done: false, si };
      s.gaps = pickGaps(s);
      sents.push(s);
    }
    render();
  }

  // Indexes of particles split off from their verb: "ik bel je morgen op". A word counts only when particle + the
  // lemma of an earlier finite verb in the same sentence is itself a verb in the dictionary data (opbellen).
  async function separableParts(toks) {
    const out = new Set();
    const ws = toks.map((t, k) => (t.w ? k : -1)).filter((k) => k >= 0);
    for (const k of ws) {
      const p = toks[k].t.toLowerCase();
      if (p.length > 6) continue;
      for (const j of ws) {
        if (j >= k) break;
        for (const a of lex.analyses(toks[j].t)) {
          if (!/^(pres|past)/.test(a.c || '')) continue;
          const es = await app.dict.entries(p + a.l).catch(() => []);
          if (es.some((e) => e.p === 'verb' || e.p === 'v')) { out.add(k); break; }
        }
        if (out.has(k)) break;
      }
    }
    return out;
  }

  async function weakSet() {
    const missed = ((await app.bank.kvGet(MISSED_KEY)) || []).map((m) => m.w);
    const bankWeak = app.bank.all().filter((e) => (e.stats?.wrong || 0) > (e.stats?.right || 0)).map((e) => (e.lemma || e.nl).toLowerCase());
    return new Set([...missed, ...bankWeak]);
  }

  function eligible(s, k) {
    const w = s.toks[k].t.toLowerCase();
    const an = lex ? lex.analyses(w) : [];
    switch (S.mode) {
      case 'small': return SMALL.has(w);
      case 'verbs': return an.some((a) => ['pres1', 'pres2', 'pres3', 'presPl', 'past', 'pastPl', 'pp', 'inf'].includes(a.c));
      case 'endings': return ARTICLES.has(w) || an.some((a) => a.c === 'adjE');
      case 'separable': return s.sep.has(k);
      case 'weak': return weakWords.has(w) || an.some((a) => weakWords.has(a.l));
      default: return true;
    }
  }

  function pickGaps(s) {
    const { toks, si } = s;
    if (text.items) {
      const want = text.items[si].w;
      return toks.map((t, k) => (t.w && answerKey(t.t) === want ? k : -1)).filter((k) => k >= 0).slice(0, 1);
    }
    const cands = toks.map((t, k) => (t.w && eligible(s, k) ? k : -1)).filter((k) => k >= 0);
    if (S.hidePct >= 100) return toks.map((t, k) => (t.w ? k : -1)).filter((k) => k >= 0);
    const n = Math.round((cands.length * S.hidePct) / 100);
    return shuffle(cands.slice()).slice(0, n).sort((a, b) => a - b);
  }

  // ---- the text with gaps --------------------------------------------------------------------------------------
  function render() {
    const dictation = S.hidePct >= 100 && !text.items;
    const body = h('div', { class: 'tl-listen-body', lang: 'nl' });
    sents.forEach((s) => body.append(sentenceRow(s, dictation)));
    const rate = h('select', { class: 'tl-in tl-in--small', 'aria-label': L('Snelheid', 'Speed'), onchange: (e) => { aud.rate = Number(e.target.value); app.bank.saveSettings(); } },
      [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2].map((r) => h('option', { value: r, selected: Math.abs(r - aud.rate) < 0.01 }, `${r}×`)));
    const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.1, value: aud.volume ?? 1, 'aria-label': L('Volume', 'Volume'), oninput: (e) => { aud.volume = Number(e.target.value); app.bank.saveSettings(); } });
    const playAllBtn = btn([icon('play', 16), LH(' Alles', ' All')], () => (playing ? pause() : playFrom(cur)), 'tl-btn--small tl-btn--primary');
    const bar = h('div', { class: 'tl-listen-bar', role: 'toolbar', 'aria-label': L('Afspelen', 'Playback') },
      btn(icon('prev', 16), () => { cur = Math.max(0, cur - 1); playOne(cur); }, 'tl-btn--small', { title: L('Vorige zin', 'Previous sentence'), 'aria-label': L('Vorige zin', 'Previous sentence') }),
      playAllBtn,
      btn(icon('repeat', 16), () => playOne(cur), 'tl-btn--small', { title: L('Herhaal zin', 'Repeat sentence'), 'aria-label': L('Herhaal zin', 'Repeat sentence') }),
      btn(icon('next', 16), () => { cur = Math.min(sents.length - 1, cur + 1); playOne(cur); }, 'tl-btn--small', { title: L('Volgende zin', 'Next sentence'), 'aria-label': L('Volgende zin', 'Next sentence') }),
      btn(LH('Selectie', 'Selection'), playSelection, 'tl-btn--small tl-btn--quiet', { title: L('Lees de selectie hardop', 'Read the selection aloud') }),
      h('label', {}, L('Snelheid ', 'Speed '), rate), h('label', {}, L('Volume ', 'Volume '), vol));
    bar._playAll = playAllBtn;
    clear(el).append(
      h('div', { class: 'tl-row tl-row--between' }, btn(['← ', L('Stoppen', 'Stop')], () => finish(true), 'tl-btn--small tl-btn--quiet'),
        h('span', { class: 'tl-muted' }, text.items ? L('Gemiste woorden', 'Missed words') : L('Luistertekst', 'Listening text'), ` · ${S.hidePct}% · ${L(MODES.find((m) => m[0] === S.mode)[1], MODES.find((m) => m[0] === S.mode)[2])}`)),
      bar,
      h('div', { class: 'tl-card tl-listen-card' }, body,
        h('p', { class: 'tl-keys' }, L('Enter = volgende gat · Ctrl+Enter = controleer zin · Alt+P = speel zin · Alt+L = langzamer', 'Enter = next gap · Ctrl+Enter = check sentence · Alt+P = play sentence · Alt+L = slower'))),
      h('div', { class: 'tl-row tl-wrap' },
        S.per === 'end' || dictation ? btn(LH('Controleer alles', 'Check all'), () => finish(false), 'tl-btn--primary') : btn(LH('Klaar', 'Done'), () => finish(false), 'tl-btn--primary'),
        !text.items && !dictation ? btn(LH('Andere gaten', 'Other gaps'), () => { stopAll(); sents.forEach((s) => { Object.assign(s, { done: false, results: null, plays: 0, t0: 0 }); s.hints.clear(); s.gaps = pickGaps(s); }); render(); }, 'tl-btn--quiet') : null));
    el.querySelector('.tl-gap-in, .tl-dict-in')?.focus();
  }

  function sentenceRow(s, dictation) {
    const row = h('div', { class: 'tl-listen-row', 'data-si': s.si });
    const content = h('p', { class: 'tl-listen-sent' });
    s.inputs = [];
    if (dictation) {
      const ta = h('textarea', { class: 'tl-in tl-dict-in', rows: 2, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, lang: 'nl', 'aria-label': L(`zin ${s.si + 1}`, `sentence ${s.si + 1}`) });
      ta.addEventListener('keydown', (e) => keyIn(e, s, ta));
      s.inputs.push(ta);
      content.append(ta);
    } else {
      s.toks.forEach((t, k) => {
        if (s.gaps.includes(k)) {
          const inp = h('input', { class: 'tl-in tl-gap-in', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, lang: 'nl',
            'aria-label': L(`gat ${s.inputs.length + 1} in zin ${s.si + 1}`, `gap ${s.inputs.length + 1} in sentence ${s.si + 1}`) });
          inp.dataset.k = k;
          inp.addEventListener('keydown', (e) => keyIn(e, s, inp));
          inp.addEventListener('focus', () => { cur = s.si; s.last = inp; });
          s.inputs.push(inp);
          content.append(inp);
        } else content.append(t.t);
      });
    }
    const hintBtns = h('span', { class: 'tl-listen-hints' },
      btn(icon('play', 14), () => playOne(s.si), 'tl-btn--tiny', { title: L('Speel deze zin (Alt+P)', 'Play this sentence (Alt+P)'), 'aria-label': L('Speel deze zin', 'Play this sentence') }),
      s.inputs.length ? btn(LH('nog eens', 'again'), () => { s.hints.add('again'); playOne(s.si); }, 'tl-btn--tiny tl-btn--quiet') : null,
      s.inputs.length ? btn(LH('langzamer', 'slower'), () => { s.hints.add('slow'); playOne(s.si, 0.7); }, 'tl-btn--tiny tl-btn--quiet') : null,
      !dictation && s.inputs.length ? btn(LH('1e letter', '1st letter'), () => {
        const inp = (s.last && !s.last.disabled ? s.last : null) || s.inputs.find((x) => !x.value && !x.disabled);
        if (!inp) return;
        s.hints.add('first');
        inp.value = s.toks[Number(inp.dataset.k)].t[0];
        inp.focus();
      }, 'tl-btn--tiny tl-btn--quiet') : null,
      S.per === 'sentence' && (s.inputs.length || dictation) ? btn(LH('Controleer', 'Check'), () => checkSentence(s), 'tl-btn--tiny') : null);
    s.row = row;
    row.append(content, hintBtns, h('div', { class: 'tl-listen-fb' }));
    return row;
  }

  function keyIn(e, s, inp) {
    if (e.altKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); playOne(s.si); return; }
    if (e.altKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); s.hints.add('slow'); playOne(s.si, 0.7); return; }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!s.done) checkSentence(s); return; }
    if (e.key === 'Enter' && inp.tagName === 'INPUT') {
      e.preventDefault();
      const all = [...el.querySelectorAll('.tl-gap-in:not([disabled])')];
      const i = all.indexOf(inp);
      if (i >= 0 && i < all.length - 1) {
        const nxt = all[i + 1];
        if (S.per === 'sentence' && !s.inputs.includes(nxt) && !s.done) checkSentence(s);
        nxt.focus();
      } else if (S.per === 'sentence' && !s.done) checkSentence(s);
    }
  }

  // ---- playback -------------------------------------------------------------------------------------------------
  function mark(si, on) {
    if (!S.highlight) return;
    const r = sents[si]?.row;
    if (r) r.classList.toggle('tl-speaking', on);
  }
  async function playOne(si, rateMul = 1) {
    stopAll();
    const s = sents[si];
    if (!s) return;
    cur = si;
    s.plays++;
    if (!s.t0) s.t0 = Date.now();
    mark(si, true);
    await audio.speak(s.text, { rate: aud.rate * rateMul, voice: aud.voice, volume: aud.volume ?? 1 });
    mark(si, false);
  }
  async function playFrom(si) {
    stopFlag = false;
    playing = true;
    setPlayBtn();
    for (let i = si; i < sents.length && !stopFlag; i++) {
      cur = i;
      const s = sents[i];
      s.plays++;
      if (!s.t0) s.t0 = Date.now();
      mark(i, true);
      await audio.speak(s.text, { rate: aud.rate, voice: aud.voice, volume: aud.volume ?? 1 });
      mark(i, false);
    }
    playing = false;
    setPlayBtn();
  }
  // Web Speech cannot pause reliably everywhere: pause stops after the current sentence is cut, play starts it again.
  function pause() { stopFlag = true; audio.stop(); playing = false; setPlayBtn(); }
  function stopAll() { stopFlag = true; audio.stop(); playing = false; el.querySelectorAll('.tl-speaking').forEach((x) => x.classList.remove('tl-speaking')); setPlayBtn(); }
  function setPlayBtn() {
    const b = el.querySelector('.tl-listen-bar')?._playAll;
    if (b) clear(b).append(icon(playing ? 'pause' : 'play', 16), playing ? L(' Pauze', ' Pause') : L(' Alles', ' All'));
  }
  function playSelection() {
    const sel = String(window.getSelection?.() || '').trim();
    if (!sel) { toast(app.root, L('Selecteer eerst een stuk tekst (zichtbare woorden).', 'Select some (visible) text first.')); return; }
    stopAll();
    audio.speak(sel, { rate: aud.rate, voice: aud.voice, volume: aud.volume ?? 1 });
  }

  // ---- checking -------------------------------------------------------------------------------------------------
  async function judgeWord(want, given) {
    await app.dict.prepare([answerKey(given || ''), answerKey(want)].filter(Boolean));
    return listenCategory(want, given, app.dict.lex.analyses);
  }

  // align typed words to the sentence's words (dictation): edit distance over words
  function align(want, got) {
    const n = want.length, m = got.length;
    const d = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const sub = answerKey(want[i - 1]) === answerKey(got[j - 1]) ? 0 : editDistance(answerKey(want[i - 1]), answerKey(got[j - 1]), 3) <= 2 ? 0.5 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + sub);
    }
    const out = new Array(n).fill('');
    let i = n, j = m;
    while (i > 0 && j > 0) {
      const sub = answerKey(want[i - 1]) === answerKey(got[j - 1]) ? 0 : editDistance(answerKey(want[i - 1]), answerKey(got[j - 1]), 3) <= 2 ? 0.5 : 1;
      if (d[i][j] === d[i - 1][j - 1] + sub) { out[i - 1] = got[j - 1]; i--; j--; } else if (d[i][j] === d[i - 1][j] + 1) i--; else j--;
    }
    return out;
  }

  async function checkSentence(s) {
    if (s.done) return;
    s.done = true;
    const fb = s.row.querySelector('.tl-listen-fb');
    const ms = s.t0 ? Date.now() - s.t0 : null;
    const results = [];
    if (s.inputs[0]?.tagName === 'TEXTAREA') {
      const wantToks = s.toks.filter((t) => t.w).map((t) => t.t);
      const got = align(wantToks, tokenize(s.inputs[0].value).filter((t) => t.w).map((t) => t.t));
      for (let k = 0; k < wantToks.length; k++) results.push({ want: wantToks[k], given: got[k], type: await judgeWord(wantToks[k], got[k]) });
      s.inputs[0].disabled = true;
    } else {
      for (const inp of s.inputs) {
        const want = s.toks[Number(inp.dataset.k)].t;
        const type = await judgeWord(want, inp.value);
        results.push({ want, given: inp.value, type });
        inp.disabled = true;
        inp.classList.add(type === 'ok' ? 'tl-right' : type === 'spelling-only' ? 'tl-almost' : 'tl-wrong');
        if (type !== 'ok') inp.after(h('span', { class: 'tl-gap-answer' }, want));
      }
    }
    const missed = [];
    for (const r of results) {
      const ok = r.type === 'ok';
      const key = answerKey(r.want), an = app.dict.lex.analyses(key);
      const lem = (an.find((a) => a.l === key) || an.find((a) => !a.c) || an[0])?.l || key; // the word itself first: "in", not "innen"
      await app.logAttempt({ ex: 'listen', set: { hide: S.mode, hidePct: S.hidePct, per: S.per, dictation: S.hidePct >= 100 || undefined }, item: `listen:${text.id}:${s.si}:${answerKey(r.want)}`,
        lemma: lem, skill: 'heard', sent: s.text, sid: text.src?.url || text.id, expected: r.want, given: r.given || '', ok, type: ok ? 'ok' : r.type, hints: [...s.hints], ms,
        chk: text.src?.check || 'own', listen: { plays: s.plays, rate: aud.rate, hidePct: S.hidePct } });
      if (!ok) missed.push({ w: answerKey(r.want), sent: s.text, textId: text.id, type: r.type, t: Date.now() });
    }
    if (missed.length) {
      const all = (await app.bank.kvGet(MISSED_KEY)) || [];
      await app.bank.kvSet(MISSED_KEY, [...all, ...missed].slice(-300));
    } else if (text.items) {
      // answered right in a "missed words" round: take it off the list
      const all = (await app.bank.kvGet(MISSED_KEY)) || [];
      const done = new Set(results.map((r) => `${answerKey(r.want)}|${s.text}`));
      await app.bank.kvSet(MISSED_KEY, all.filter((m) => !done.has(`${m.w}|${m.sent}`)));
    }
    const NAMES = { 'not-heard': L('niet gehoord', 'not heard'), misheard: L('verkeerd gehoord', 'misheard'), 'wrong-form': L('goed woord, verkeerde vorm', 'right word, wrong form'), 'spelling-only': L('alleen spelling', 'spelling only') };
    const bad = results.filter((r) => r.type !== 'ok');
    append(fb, bad.length
      ? h('p', { class: 'tl-bad' }, h('span', { lang: 'nl' }, s.text), h('br'), bad.map((r, i) => [i ? ' · ' : '', h('strong', { lang: 'nl' }, r.want), ` (${NAMES[r.type]}${r.given ? `: ${r.given}` : ''})`]))
      : h('p', { class: 'tl-ok' }, icon('check'), results.length ? L(' Alles goed.', ' All right.') : ''));
    s.results = results;
  }

  async function finish(stopped) {
    stopAll();
    if (!stopped || sents.some((s) => s.inputs?.some((x) => x.value))) for (const s of sents) if (!s.done && (s.inputs?.length)) await checkSentence(s);
    const all = sents.flatMap((s) => s.results || []);
    const by = {};
    for (const r of all) by[r.type] = (by[r.type] || 0) + 1;
    const NAMES = { ok: L('goed', 'right'), 'not-heard': L('niet gehoord', 'not heard'), misheard: L('verkeerd gehoord', 'misheard'), 'wrong-form': L('goed woord, verkeerde vorm', 'right word, wrong form'), 'spelling-only': L('alleen spelling', 'spelling only') };
    const missedNow = all.filter((r) => r.type !== 'ok');
    clear(el).append(h('div', { class: 'tl-card tl-stack' },
      h('h2', { class: 'tl-h2' }, L('Uitslag', 'Result')),
      text.title ? h('p', { class: 'tl-muted' }, L('Tekst: ', 'Text: '), text.title, text.src?.url ? [' · ', h('a', { href: text.src.url, target: '_blank', rel: 'noopener' }, text.src.name || 'bron')] : null) : null,
      all.length ? h('ul', {}, Object.entries(by).map(([k, n]) => h('li', {}, `${NAMES[k] || k}: ${n}`))) : h('p', {}, L('Niets ingevuld.', 'Nothing filled in.')),
      missedNow.length ? h('p', { lang: 'nl' }, L('Gemist: ', 'Missed: '), missedNow.map((r) => r.want).join(', ')) : null,
      h('p', { class: 'tl-muted' }, L('Gemiste woorden staan met hun zin klaar om opnieuw te oefenen.', 'Missed words are kept with their sentence to practise again.')),
      h('div', { class: 'tl-row tl-wrap' },
        btn(LH('Opnieuw, andere gaten', 'Again, other gaps'), () => setup(), 'tl-btn--primary'),
        btn(LH('Gemiste woorden oefenen', 'Practise missed words'), () => practiseMissed(app, el, onExit)),
        onExit ? btn(LH('Terug naar de tekst', 'Back to the text'), () => { stopAll(); onExit(); }, 'tl-btn--quiet') : null)));
  }

  return { el, dispose: stopAll };
}

// A round with the missed words of earlier listening, each in its own sentence.
export async function practiseMissed(app, container, onExit) {
  const all = (await app.bank.kvGet(MISSED_KEY)) || [];
  if (!all.length) { toast(app.root, L('Geen gemiste woorden.', 'No missed words.')); return; }
  const seen = new Set();
  const items = [];
  for (const m of all.slice().reverse()) { const k = `${m.w}|${m.sent}`; if (seen.has(k)) continue; seen.add(k); items.push({ sent: m.sent, w: m.w }); if (items.length >= 10) break; }
  const v = listenView(app, { id: 'missed', title: '', items }, { onExit });
  clear(container).append(v.el);
}
