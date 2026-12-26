// Taallab — de/het round: 12 nouns, always half de and half het, so guessing one article shows up as guessing.
// Uses your own nouns first (weakest article skill first), then frequent nouns from the dictionary.

import { h, btn, clear, icon, append } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { articleStats } from '../core/check.js';
import { articlePattern } from '../core/dutch.js';
import { applyAnswer } from '../core/review.js';
import { entryFields } from '../ui/dictpanel.js';

const RECENT_KEY = 'taallab:dehet-recent';
const ROUND = 12;

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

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
  // own nouns: weakest article skill first (half of the round at most)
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

export function dehetView(app) {
  const el = h('section', { class: 'tl-view tl-dehet' });
  let items = [], i = 0, answers = [], guessed = false, waiting = false;
  let keyHandler = null;
  const onKey = (e) => keyHandler && keyHandler(e);
  document.addEventListener('keydown', onKey);

  start();

  function start() {
    const levelTop = 700;
    const pool = (app.meta?.nouns || []).slice(0, levelTop).map(([word, art, pl]) => ({ word, art, pl, src: 'dict' }));
    const bankNouns = app.bank.all().filter((e) => e.pos === 'noun' && (e.art === 'de' || e.art === 'het')).map((e) => ({
      word: e.lemma || e.nl.replace(/^(de|het)\s+/i, ''), art: e.art, pl: e.pl, id: e.id, src: 'bank',
      strength: e.skills?.artpl?.st ? e.skills.artpl.s : null,
    }));
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { /* */ }
    items = pickRound(bankNouns, pool, { recent });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([...items.map((x) => x.word), ...recent].slice(0, 60))); } catch { /* */ }
    i = 0; answers = [];
    if (items.length < 4) {
      clear(el).append(h('div', { class: 'tl-card' }, h('p', {}, L('Het woordenboek is nog niet geladen. Probeer het zo opnieuw.', 'The dictionary has not loaded yet. Try again in a moment.'))));
      return;
    }
    show();
  }

  function show() {
    if (i >= items.length) return results();
    guessed = false; waiting = false;
    const it = items[i];
    const guessBtn = btn(LH('Ik gok', "I'm guessing"), () => { guessed = !guessed; guessBtn.classList.toggle('tl-on', guessed); guessBtn.setAttribute('aria-pressed', String(guessed)); }, 'tl-btn--small', { 'aria-pressed': 'false', title: 'G' });
    const fb = h('div', { class: 'tl-dehet-fb', role: 'status', 'aria-live': 'polite' });
    const choose = (a) => answer(a, fb);
    clear(el).append(
      h('div', { class: 'tl-progress' }, h('div', { class: 'tl-progress-track' }, h('div', { class: 'tl-progress-bar', style: { width: `${(i / items.length) * 100}%` } })), h('span', { class: 'tl-progress-t' }, `${i + 1} / ${items.length}`),
        btn(L('Stop', 'Stop'), () => results(true), 'tl-btn--small tl-btn--quiet')),
      h('div', { class: 'tl-card tl-qcard tl-center' },
        h('p', { class: 'tl-muted' }, L('de of het?', 'de or het?')),
        h('p', { class: 'tl-q-word tl-q-word--huge', lang: 'nl' }, it.word),
        h('div', { class: 'tl-row tl-row--center' },
          btn('de', () => choose('de'), 'tl-btn--big tl-btn--art', { title: 'D / ←' }),
          btn('het', () => choose('het'), 'tl-btn--big tl-btn--art', { title: 'H / →' })),
        h('div', { class: 'tl-row tl-row--center' }, guessBtn, btn(LH('Weet ik niet', "Don't know"), () => choose(''), 'tl-btn--small tl-btn--quiet', { title: '?' })),
        fb,
        h('p', { class: 'tl-keys' }, L('Toetsen: D of ← = de · H of → = het · G = ik gok · ? = weet ik niet', 'Keys: D or ← = de · H or → = het · G = guessing · ? = don’t know'))));
    keyHandler = (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (waiting) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); i++; show(); } return; }
      const k = e.key.toLowerCase();
      if (k === 'd' || e.key === 'ArrowLeft') choose('de');
      else if (k === 'h' || e.key === 'ArrowRight') choose('het');
      else if (k === 'g') guessBtn.click();
      else if (e.key === '?') choose('');
    };
  }

  async function answer(a, fb) {
    if (waiting) return;
    waiting = true;
    const it = items[i];
    const ok = a === it.art;
    answers.push({ expected: it.art, given: a, guessed, word: it.word, item: it });
    app.bank.log({ kind: 'dehet', expected: it.art, given: a, guessed, nl: it.word });
    if (it.id) {
      const e = app.bank.get(it.id);
      if (e?.skills?.artpl) {
        const { entry } = applyAnswer(e, 'artpl', a ? { ok, type: ok ? 'ok' : 'article', expected: it.art, given: a } : { ok: false, type: 'unknown' }, { guessed, card: 'dehet' });
        app.bank.save(entry);
      }
    }
    el.querySelectorAll('.tl-btn--art').forEach((b) => { b.disabled = true; b.classList.toggle('tl-right', b.textContent === it.art); b.classList.toggle('tl-wrong', b.textContent === a && !ok); });
    const pat = articlePattern(it.word);
    if (ok && !guessed) {
      fb.append(h('p', { class: 'tl-ok' }, icon('check'), ` ${it.art} ${it.word}`));
      setTimeout(() => { if (items[i] === it) { i++; show(); } }, 700);
    } else {
      append(fb,
        h('p', { class: ok ? 'tl-ok' : 'tl-bad' }, ok ? L('Goed gegokt: ', 'Lucky guess: ') : a ? L('Nee: ', 'No: ') : '', h('strong', { lang: 'nl' }, `${it.art} ${it.word}`), it.pl ? h('span', { class: 'tl-muted' }, ` · de ${it.pl}`) : null),
        pat ? h('p', { class: 'tl-muted' }, (app.lang() === 'en' ? pat.en : pat.nl) + (pat.art !== it.art ? L(' Dit woord is een uitzondering.', ' This word is an exception.') : '')) : null,
        btn(LH('Volgende', 'Next'), () => { i++; show(); }, 'tl-btn--primary'));
      fb.querySelector('.tl-btn--primary').focus();
    }
  }

  function results(stopped = false) {
    keyHandler = null;
    const s = articleStats(answers);
    const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
    const wrong = answers.filter((a) => a.given !== a.expected);
    const verdict = s.total < 6
      ? L('Te weinig antwoorden om iets te zeggen.', 'Too few answers to say anything.')
      : s.guessing
        ? L('Dit lijkt op gokken: met de helft de en de helft het haal je 50% door altijd hetzelfde te kiezen. Dit telt niet als vooruitgang.', 'This looks like guessing: with half de and half het, always picking one gives 50%. Not counted as progress.')
        : s.balanced >= 0.85 ? L('Sterk: je kent de meeste lidwoorden echt.', 'Strong: you really know most articles.')
          : L('Je weet al een deel. Let op de woorden hieronder.', 'You know part of them. Look at the words below.');
    clear(el).append(h('div', { class: 'tl-card' },
      h('h2', { class: 'tl-h2' }, stopped ? LH('Gestopt', 'Stopped') : LH('Uitslag', 'Result')),
      h('div', { class: 'tl-dehet-stats' },
        stat(L('de goed', 'de right'), `${s.de.ok} / ${s.de.n}`, pct(s.accDe), 'de'),
        stat(L('het goed', 'het right'), `${s.het.ok} / ${s.het.n}`, pct(s.accHet), 'het'),
        stat(L('jij koos het', 'you chose het'), `${s.saidHet} / ${s.saidHet + s.saidDe}`, '', '')),
      h('p', { class: s.guessing || s.bias ? 'tl-warn' : '' }, verdict,
        s.bias && !s.guessing ? L(` Je kiest vaak “${s.bias}” als je het niet weet.`, ` You often choose “${s.bias}” when unsure.`) : ''),
      s.guessed ? h('p', { class: 'tl-muted' }, L(`${s.guessed} keer “ik gok” gekozen: die tellen niet als gekend.`, `${s.guessed} answers marked as guesses: not counted as known.`)) : null,
      wrong.length ? h('div', {}, h('h3', { class: 'tl-h3' }, L('Deze nog oefenen', 'Practise these')),
        h('ul', { class: 'tl-wronglist' }, wrong.map((a) => h('li', {}, h('span', { class: ['tl-art', `tl-art--${a.expected}`] }, a.expected), ' ', h('strong', { lang: 'nl' }, a.word),
          a.item.src === 'dict' && !app.bank.byLemma(a.word).length ? btn([icon('plus'), L(' bewaar', ' save')], async (ev) => {
            const e = (await app.dict.entries(a.word)).find((x) => x.p === 'noun');
            if (e) await app.bank.add({ ...entryFields(e), source: 'de/het-ronde' });
            ev.currentTarget.replaceWith(h('span', { class: 'tl-ok' }, icon('check')));
          }, 'tl-btn--tiny tl-btn--quiet') : null)))) : null,
      h('div', { class: 'tl-row' }, btn(L('Nog een ronde', 'Another round'), start, 'tl-btn--primary'), btn(L('Naar vandaag', 'Back to today'), () => app.go('vandaag')))));
  }

  function stat(label, n, pct, art) {
    return h('div', { class: ['tl-stat', art && `tl-stat--${art}`] }, h('span', { class: 'tl-stat-n' }, pct || n), h('span', { class: 'tl-stat-l' }, label, pct ? ` (${n})` : ''));
  }

  return { el, dispose: () => document.removeEventListener('keydown', onKey) };
}
