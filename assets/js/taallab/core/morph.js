// Taallab — finding the dictionary word behind a word in a sentence.
//   geschreven → schrijven, kinderen → kind, mooiere → mooi
//   "Hij belt me straks op": belt or op → opbellen
//   fietssleutel → fiets + sleutel
// dict is async: { entries(lemma) → [entry], analyses(form) → [[lemma, code]], has(lemma) → bool }

import { tokenize, norm } from './text.js';
import { PARTICLES, SUBORDINATORS, COORDINATORS } from './dutch.js';

const CLAUSE_END = /[.!?;:,()"“”]|\s[-–—]\s/;

// The clause around token i: from the last boundary before it to the next one.
export function clauseAround(tokens, i) {
  let a = i, b = i;
  while (a > 0) {
    const t = tokens[a - 1];
    if (!t.w && CLAUSE_END.test(t.t)) break;
    if (t.w && a - 1 !== i && (SUBORDINATORS.includes(norm(t.t)) || (COORDINATORS.includes(norm(t.t)) && norm(t.t) !== 'of'))) { a--; break; }
    a--;
  }
  while (b < tokens.length - 1) {
    const t = tokens[b + 1];
    if (!t.w && CLAUSE_END.test(t.t)) break;
    if (t.w && (SUBORDINATORS.includes(norm(t.t)) || COORDINATORS.includes(norm(t.t)))) break;
    b++;
  }
  return [a, b];
}

const VERB_CODES = new Set(['pres1', 'pres2', 'pres3', 'presPl', 'past', 'pastPl', 'imp', 'inf']);
// "belt" is pres3 and also an imperative; in a text the present is far more likely, so imperatives come last
const CODE_ORDER = ['pres3', 'pres1', 'pres2', 'presPl', 'past', 'pastPl', 'inf', 'imp'];
const byCode = (x, y) => CODE_ORDER.indexOf(x[1]) - CODE_ORDER.indexOf(y[1]);

// All readings of the word at token index i, best first:
// [{ lemma, code, why: 'form'|'lemma'|'separable'|'phrase'|'compound', parts? }]
export async function lookupAt(text, index, dict, { selection = null } = {}) {
  const tokens = typeof text === 'string' ? tokenize(text) : text;
  const tok = tokens[index];
  if (!tok || !tok.w) return [];
  const w = norm(tok.t);
  const out = [];
  const seen = new Set();
  const add = (r) => { const k = r.lemma + '|' + r.why; if (!seen.has(k)) { seen.add(k); out.push(r); } };

  // a selection of several words: the phrase itself first
  if (selection && selection.trim().includes(' ')) {
    const p = norm(selection).replace(/[.,!?;:]+$/, '');
    if (await dict.has(p)) add({ lemma: p, code: '', why: 'phrase' });
  }

  // separable verbs: a particle and a verb form in the same clause
  const [a, b] = clauseAround(tokens, index);
  const clause = [];
  for (let k = a; k <= b; k++) if (tokens[k].w) clause.push({ k, w: norm(tokens[k].t) });
  const isParticle = PARTICLES.includes(w);
  const own = await dict.analyses(w);
  if (isParticle) {
    for (const c of clause) {
      if (c.k === index) continue;
      for (const [l, code] of (await dict.analyses(c.w)).slice().sort(byCode)) {
        if (!VERB_CODES.has(code)) continue;
        const cand = w + l;
        if (await dict.has(cand)) add({ lemma: cand, code, why: 'separable', parts: [c.w, w] });
      }
      // (not when the joined word is just a form of another verb: "opbelt" is a form of opbellen)
      if ((await dict.has(w + c.w)) && !(await dict.analyses(w + c.w)).length) {
        // the verb in the clause is an infinitive-like stem (rare): "op" + "bellen"
        const es = await dict.entries(w + c.w);
        if (es.some((e) => e.p === 'verb' && norm(e.w) === w + c.w)) add({ lemma: w + c.w, code: 'inf', why: 'separable', parts: [c.w, w] });
      }
    }
  } else {
    const verbReadings = own.filter(([, code]) => VERB_CODES.has(code)).sort(byCode);
    if ((await dict.has(w)) && (await dict.entries(w)).some((e) => e.p === 'verb')) verbReadings.push([w, 'inf']);
    for (const [l, code] of verbReadings) {
      for (const c of clause) {
        if (c.k <= index || !PARTICLES.includes(c.w)) continue;
        const cand = c.w + l;
        if (await dict.has(cand)) add({ lemma: cand, code, why: 'separable', parts: [w, c.w] });
      }
    }
  }

  // the word itself, then what it is a form of
  if (await dict.has(w)) add({ lemma: w, code: '', why: 'lemma' });
  const cap = tok.t[0] !== tok.t[0].toLowerCase() ? tok.t : null;
  if (cap && index > 0 && (await dict.has(cap))) add({ lemma: cap, code: '', why: 'lemma' });
  for (const [l, code] of own) add({ lemma: l, code, why: 'form' });

  // compounds when nothing else is known
  if (!out.length) {
    const parts = await splitCompound(w, dict);
    if (parts) add({ lemma: w, code: '', why: 'compound', parts });
  }
  return out;
}

const LINKS = ['', 's', 'e', 'en'];

// fietssleutel → ['fiets', 'sleutel']; the head (last part) can itself be a form (sleutels).
// Tries the longest head first; returns null when no split is found.
export async function splitCompound(word, dict, depth = 0) {
  const w = norm(word);
  if (w.length < 6 || depth > 2) return null;
  for (let i = 3; i <= w.length - 3; i++) {
    const head = w.slice(i);
    let headOk = await dict.has(head);
    if (!headOk) headOk = (await dict.analyses(head)).length > 0;
    if (!headOk) continue;
    const left = w.slice(0, i);
    for (const link of LINKS) {
      if (link && !left.endsWith(link)) continue;
      const base = link ? left.slice(0, -link.length) : left;
      if (base.length < 3) continue;
      if (await dict.has(base)) return [base + (link ? `(${link})` : ''), head].map((x) => x);
      // a verb stem as the first part: schrijfmachine → schrijven
      const stemVerbs = [base + 'en', base.replace(/f$/, 'v') + 'en', base.replace(/s$/, 'z') + 'en'];
      for (const v of stemVerbs) if (await dict.has(v)) return [`${base} (${v})`, head];
      const deeper = await splitCompound(base, dict, depth + 1);
      if (deeper) return [...deeper, head];
    }
  }
  return null;
}
