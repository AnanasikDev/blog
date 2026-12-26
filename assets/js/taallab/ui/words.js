// Taallab — Dutch text where every word can be clicked, with colour layers.
//   renderText(app, text, { src, layers }) → <span class="tl-text">
// Layers (each with a shape, never colour alone; switched per container):
//   dehet   de: solid underline · het: double underline · de/het: dotted underline
//   verbs   verb forms: rounded outline · separable particle: dashed outline, linked to its verb
//   status  learning: yellow band · new: hatched band · known: nothing
//   pos     small label under the word (zn, ww, bn, bw, vz, vnw)
// Clicks are handled once for the whole app (see index.js → onWordClick).

import { h } from './dom.js';
import { tokenize, norm } from '../core/text.js';
import { PARTICLES } from '../core/dutch.js';
import { clauseAround } from '../core/morph.js';

const POS_LABEL = { noun: 'zn', verb: 'ww', adj: 'bn', adv: 'bw', prep: 'vz', pron: 'vnw', det: 'lw', conj: 'vw', article: 'lw', num: 'tw', intj: 'tw!' };
// The most frequent word forms are not marked "new" (they would colour half of every text); "Ken ik al" covers the rest.
const COMMON_FORMS = 2000;
const FUNCTION_POS = new Set(['pron', 'det', 'article', 'conj', 'prep', 'num', 'intj', 'particle', 'contraction']);

export const LAYERS = {
  dehet: { nl: 'de/het', en: 'de/het' },
  verbs: { nl: 'werkwoorden', en: 'verbs' },
  status: { nl: 'ken ik / leer ik / nieuw', en: 'known / learning / new' },
  pos: { nl: 'woordsoort', en: 'word type' },
};

export function layerClasses(layers = {}) {
  return Object.entries(layers).filter(([, on]) => on).map(([k]) => `tl-show-${k}`);
}

// One reading of a token from the preloaded core index (sync); null when not frequent enough.
function coreReading(app, w) {
  const r = app.dict.coreOf(w);
  return r ? r[0] : null;
}

export function renderText(app, text, { src = null, layers = null, cls = '', block = false } = {}) {
  const tokens = tokenize(text);
  const el = h(block ? 'div' : 'span', { class: ['tl-text', cls, ...layerClasses(layers || app.layers())] });
  el._tl = { tokens, text, src };
  tokens.forEach((t, i) => {
    if (!t.w) { el.append(t.t); return; }
    const s = h('span', { class: 'tl-w', dataset: { i } }, t.t);
    el.append(s);
  });
  annotate(app, el);
  return el;
}

// Fills in articles, verbs and status from the core index now, and from the full dictionary for the rest.
export function annotate(app, el) {
  const { tokens } = el._tl;
  const spans = el.querySelectorAll('.tl-w');
  const pending = [];
  for (const s of spans) {
    const i = Number(s.dataset.i);
    const w = norm(tokens[i].t);
    const r = coreReading(app, w);
    if (r) mark(app, s, w, r.l, r.p, r.c, r.a);
    else pending.push([s, w, i]);
  }
  markSeparable(app, el, tokens);
  if (pending.length) {
    (async () => {
      for (const [s, w, i] of pending) {
        if (!s.isConnected) return;
        try {
          const an = await app.dict.analyses(w);
          let l = w, p = '', c = '', a = '';
          if (an.length) {
            [l, c] = an[0];
            const e = (await app.dict.entries(l))[0];
            p = e?.p || ''; a = c === 'dim' ? 'het' : c === 'pl' || c === 'dimPl' ? '' : e?.a || '';
          } else {
            const es = await app.dict.entries(w);
            const e = es.find((x) => x.p === 'noun') || es[0];
            const cap = !e && i > 0 ? (await app.dict.entries(tokens[i].t))[0] : null;
            const ee = e || cap;
            if (ee) { p = ee.p; a = ee.a || ''; l = ee.w; }
          }
          if (p) mark(app, s, w, l, p + (c ? ':' + c : ''), '', a);
        } catch { /* offline: leave it plain */ }
      }
    })();
  }
}

function mark(app, s, w, lemma, pos, code, art) {
  const [p, c0] = String(pos).split(':');
  const c = c0 || code || '';
  s.dataset.l = lemma;
  s.dataset.p = p;
  if (c) s.dataset.c = c;
  s.classList.remove('tl-a-de', 'tl-a-het', 'tl-a-dh', 'tl-v', 'tl-s-learning', 'tl-s-new', 'tl-s-known');
  if (p === 'noun' && art && c !== 'pl' && c !== 'dimPl') s.classList.add(art === 'de' ? 'tl-a-de' : art === 'het' ? 'tl-a-het' : 'tl-a-dh');
  if (p === 'verb') s.classList.add('tl-v');
  if (POS_LABEL[p]) s.dataset.pl = POS_LABEL[p];
  const st = app.bank.statusOf(lemma);
  if (st) s.classList.add(`tl-s-${st}`);
  else if (!FUNCTION_POS.has(p) && p && app.dict.rankOf(w) >= COMMON_FORMS) s.classList.add('tl-s-new');
}

// A particle at the end of a clause with a verb form in it: link both (belt … op).
function markSeparable(app, el, tokens) {
  const spans = el.querySelectorAll('.tl-w');
  const byIndex = new Map([...spans].map((s) => [Number(s.dataset.i), s]));
  for (const [i, s] of byIndex) {
    const w = norm(tokens[i].t);
    if (!PARTICLES.includes(w)) continue;
    const [a, b] = clauseAround(tokens, i);
    // the particle must be the last word of its clause (main clause order) and a verb must come before it
    let last = -1;
    for (let k = a; k <= b; k++) if (tokens[k].w) last = k;
    if (last !== i) continue;
    for (let k = a; k < i; k++) {
      const vs = byIndex.get(k);
      if (!vs || vs.dataset.p !== 'verb') continue;
      const lemma = vs.dataset.l;
      const cand = w + lemma;
      app.dict.has(cand).then((ok) => {
        if (!ok) return;
        const id = `sep${i}`;
        vs.classList.add('tl-v'); vs.dataset.sep = id; vs.dataset.sepL = cand;
        s.classList.add('tl-vp'); s.dataset.sep = id; s.dataset.sepL = cand;
        s.dataset.pl = 'ww';
      }).catch(() => {});
      break;
    }
  }
}

// The sentence around token i (for saving context).
export function sentenceAt(tokens, i) {
  let a = i, b = i;
  while (a > 0 && !(!tokens[a - 1].w && /[.!?…]\s*$|\n/.test(tokens[a - 1].t))) a--;
  while (b < tokens.length - 1 && !(!tokens[b].w && /[.!?…]/.test(tokens[b].t))) b++;
  if (!tokens[b].w) {
    const m = tokens[b].t.match(/^[^.!?…]*[.!?…]+["'”’)]*/);
    return (tokens.slice(a, b).map((t) => t.t).join('') + (m ? m[0] : '')).trim();
  }
  return tokens.slice(a, b + 1).map((t) => t.t).join('').trim();
}
