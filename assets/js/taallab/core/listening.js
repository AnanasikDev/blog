// Taallab — what kind of listening mistake a typed word is. analyses(w) → [{ l: lemma, c: code }] (dict.lex.analyses).
//   ok            the word as spoken (capitals and accents aside: answerKey)
//   not-heard     nothing typed
//   wrong-form    another form of the same word (lopen / loopt / liep)
//   spelling-only not a known word, and close to the right one (1 letter, or 2 in a word over 5 letters)
//   misheard      anything else: another real word, or far off
import { answerKey, editDistance } from './text.js';

export function listenCategory(want, given, analyses) {
  const g = answerKey(given || ''), w = answerKey(want);
  if (!g) return 'not-heard';
  if (g === w) return 'ok';
  const lw = analyses(w).map((a) => a.l), lg = analyses(g).map((a) => a.l);
  if (lg.length && lw.some((l) => lg.includes(l))) return 'wrong-form';
  if (!lg.length && editDistance(g, w, 3) <= (w.length > 5 ? 2 : 1)) return 'spelling-only';
  return 'misheard';
}
