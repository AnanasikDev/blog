// Taallab — checking a noun phrase (lidwoord + bijvoeglijk naamwoord + zelfstandig naamwoord) part by part, so an
// article error, an agreement error (-e) and a wrong word are told apart. "een grote huis" → agreement, not vocabulary.

import { answerKey } from './text.js';
import { adjNeedsE, adjForm, explainAdj } from './dutch.js';

// want: { det, art ('de'|'het'), num ('sg'|'pl'), noun (the form used: huis / huizen), adj?: { w, e, noE }, pred? }
// given: the typed phrase. Returns { ok, skills: { article?, agreement?, word? }, type, nl, en, expected, ref }
export function checkPhrase(want, given) {
  const g = answerKey(given).split(/\s+/).filter(Boolean);
  const needE = want.pred ? false : adjNeedsE(want);
  const aForm = want.adj ? (want.pred ? want.adj.w : adjForm(want.adj, needE)) : null;
  const exp = [want.det, aForm, want.noun].filter(Boolean);
  const expected = exp.join(' ');
  const res = { expected, skills: {} };
  if (g.join(' ') === answerKey(expected)) return { ...res, ok: true, type: 'ok', skills: { article: want.det ? true : undefined, agreement: want.adj ? true : undefined } };

  // find the parts in what was typed: last word = noun; a word before it that is a form of the adjective; first = det
  const noun = g.at(-1) || '';
  const forms = want.adj ? [want.adj.w, ...(want.adj.e || [])].map(answerKey) : [];
  const aGiven = want.adj ? g.find((x) => forms.includes(x)) : null;
  const dGiven = want.det && g.length >= exp.length ? g[0] : '';
  const nounOk = noun === answerKey(want.noun);
  const detOk = !want.det || dGiven === answerKey(want.det);
  const adjOk = !want.adj || aGiven === answerKey(aForm);
  const why = want.adj ? explainAdj({ ...want, det: want.det || '' }) : null;

  if (!nounOk && !(want.adj && aGiven && detOk)) {
    return { ...res, ok: false, type: 'meaning', skills: { word: false }, nl: `Het antwoord is: ${expected}.`, en: `The answer is: ${expected}.` };
  }
  if (want.adj && aGiven && !adjOk) {
    // the right adjective, the wrong form: agreement
    const pred = want.pred ? { nl: 'Na is/zijn (niet vóór een zelfstandig naamwoord) krijgt het bijvoeglijk naamwoord geen -e.', en: 'After is/zijn (not before a noun) the adjective takes no -e.' } : null;
    const w = pred || why;
    return { ...res, ok: false, type: 'agreement', skills: { article: want.det ? detOk : undefined, agreement: false },
      nl: `Overeenkomst: ${expected}. ${w?.nl || ''}`, en: `Agreement: ${expected}. ${w?.en || ''}`, ref: why?.ref || 'adjE' };
  }
  if (want.det && !detOk) {
    return { ...res, ok: false, type: 'article', skills: { article: false, agreement: want.adj ? adjOk : undefined },
      nl: `Lidwoord: ${expected}.`, en: `Article: ${expected}.` };
  }
  if (want.adj && !aGiven) {
    return { ...res, ok: false, type: 'meaning', skills: { word: false }, nl: `Het antwoord is: ${expected}.`, en: `The answer is: ${expected}.` };
  }
  return { ...res, ok: false, type: 'spelling', skills: {}, nl: `Spelling: ${expected}.`, en: `Spelling: ${expected}.` };
}
