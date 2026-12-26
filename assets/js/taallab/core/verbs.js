// Taallab — verb forms from the checked data (verbs.json / dictionary v.f), and feedback that names the problem.
//
// Data per verb: f = forms two sources agree on (taught and expected), x = forms one source gives that OpenTaal
// spells (accepted, not taught), n = usage notes with source ("jij:kan" → [text, section, url]).
// Cells: ik, jij (jij before the verb), jijInv (jij/je after the verb), u, hij, pl, ps (past sg), ppl (past pl),
// pp, and for separable verbs sub_ik, sub_jij, sub_hij, sub_pl, sub_ps, sub_ppl (the form in a subordinate clause).
// Nothing here builds a form by rule: if the data lacks a cell, the item is left out.

import { answerKey } from './text.js';
import { weakForms, unstressedPrefix } from './dutch.js';

// ANS 2.3.2.8.ii (presens) and 5.2.4.1: which cell each person uses.
export const PERSONS = [
  { id: 'ik', nl: 'ik', pr: ['ik'], pres: 'ik', past: 'ps', sub: 'sub_ik', aux: 'ik' },
  { id: 'jij', nl: 'jij / je', pr: ['jij', 'je'], pres: 'jij', inv: 'jijInv', past: 'ps', sub: 'sub_jij', aux: 'jij', auxInv: 'jijInv' },
  { id: 'u', nl: 'u', pr: ['u'], pres: 'u', past: 'ps', sub: null, aux: 'u' },
  { id: 'hij', nl: 'hij', pr: ['hij'], pres: 'hij', past: 'ps', sub: 'sub_hij', aux: 'hij' },
  { id: 'zij', nl: 'zij / ze (zij alleen)', en: 'she', pr: ['zij', 'ze'], pres: 'hij', past: 'ps', sub: 'sub_hij', aux: 'hij' },
  { id: 'het', nl: 'het', pr: ['het'], pres: 'hij', past: 'ps', sub: 'sub_hij', aux: 'hij' },
  { id: 'wij', nl: 'wij / we', pr: ['wij', 'we'], pres: 'pl', past: 'ppl', sub: 'sub_pl', aux: 'pl', plural: true },
  { id: 'jullie', nl: 'jullie', pr: ['jullie'], pres: 'pl', past: 'ppl', sub: 'sub_pl', aux: 'pl', plural: true },
  { id: 'zij-pl', nl: 'zij / ze (meer mensen)', en: 'they', pr: ['zij', 'ze'], pres: 'pl', past: 'ppl', sub: 'sub_pl', aux: 'pl', plural: true },
];
export const personById = (id) => PERSONS.find((p) => p.id === id);

export const TENSES = {
  pres: { nl: 'tegenwoordige tijd (nu)', short: 'nu', en: 'present' },
  past: { nl: 'verleden tijd (toen)', short: 'toen', en: 'simple past' },
  perf: { nl: 'voltooide tijd (heb/ben + deelwoord)', short: 'voltooid', en: 'perfect' },
  fut_g: { nl: 'toekomst met gaan', short: 'gaan + …', en: 'future with gaan' },
  fut_s: { nl: 'toekomst met zullen', short: 'zullen + …', en: 'future with zullen' },
  fut_p: { nl: 'toekomst: tegenwoordige tijd + tijdwoord (morgen …)', short: 'morgen + nu-vorm', en: 'future: present + time word' },
};
export const ORDERS = {
  stat: { nl: 'gewone zin (ik loop)', en: 'statement', ref: 'plaats2' },
  q: { nl: 'vraag (loop jij?)', en: 'question', ref: 'vraag' },
  inv: { nl: 'inversie (morgen loop ik)', en: 'inversion', ref: 'plaats2' },
  sub: { nl: 'bijzin (… dat ik loop)', en: 'subordinate clause', ref: 'bijzin' },
};

const list = (x) => (x == null ? [] : [].concat(x));

// The verified forms of a cell, and the one-source forms that are also accepted.
export function cell(v, c) {
  return { expected: list(v?.f?.[c]), accepted: list(v?.x?.[c]) };
}

// The cell a person uses in present tense, given the word order. jij/je after the verb uses jijInv (ANS 2.3.2.8.ii).
export function presCell(p, order) {
  if (order === 'sub') return p.sub;
  if ((order === 'q' || order === 'inv') && p.inv) return p.inv;
  return p.pres;
}

// A note from the data for this person + form ("jij:kan" → informal in NL), or the ANS note on jullie + stem + t.
export function noteFor(v, p, form, { order } = {}) {
  const k = `${p.id === 'zij' || p.id === 'het' ? 'hij' : p.id === 'wij' || p.id === 'zij-pl' ? 'pl' : p.id}:${form}`;
  const n = v?.n?.[k];
  if (n) return { nl: n[0], src: n[1], url: n[2] };
  if (p.id === 'jullie' && order !== 'q' && order !== 'inv' && order !== 'sub' && list(v?.f?.hij).includes(form)) {
    return { nl: `jullie ${form}: komt voor, maar is weinig gebruikelijk.`, src: 'ANS 2.3.2.8.ii', url: 'https://e-ans.ivdnt.org/topics/pid/ans0203020802lingtopic' };
  }
  return null;
}

// Extra accepted answers that the ANS allows: jullie + the hij-form when jullie stands before the verb.
function extraFor(v, p, order, tense) {
  if (p.id === 'jullie' && tense === 'pres' && (order === 'stat' || !order)) return list(v?.f?.hij);
  return [];
}

// Auxiliaries come from the data of hebben, zijn, gaan, zullen themselves.
export function auxForms(V, auxVerb, p, order) {
  const a = V(auxVerb);
  if (!a) return { expected: [], accepted: [] };
  const c = order === 'q' || order === 'inv' ? (p.auxInv || p.aux) : p.aux;
  return cell(a, c);
}

// Everything the answer for one person / tense / order may be. V(lemma) gives the verb data of another verb.
// Returns { parts: [{ role, expected:[...], accepted:[...] }], tense, order, person, aux? } or null when the data lacks
// a form. Parts: 'fin' (finite verb), 'part' (separated particle), 'aux' + 'pp' (perfect), 'aux' + 'inf' (future).
export function target(v, p, tense, order, V) {
  const sep = v.sep || '';
  const ok = (x) => x && x.expected.length;
  if (tense === 'pres' || tense === 'past' || tense === 'fut_p') {
    const t = tense === 'past' ? 'past' : 'pres';
    let c;
    if (order === 'sub') c = sep ? (t === 'past' ? (p.plural ? 'sub_ppl' : 'sub_ps') : p.sub) : (t === 'past' ? p.past : p.pres);
    else c = t === 'past' ? p.past : presCell(p, order);
    if (!c) return null;
    const fin = cell(v, c);
    if (!ok(fin)) return null;
    fin.accepted = [...fin.accepted, ...extraFor(v, p, order, t)];
    // in a main clause the particle of a separable verb is split off: "bel … op"
    if (sep && order !== 'sub') {
      const strip = (x) => x.replace(new RegExp(`\\s+${sep}$`), '');
      return { tense, order, person: p.id, cell: c, parts: [
        { role: 'fin', expected: fin.expected.map(strip), accepted: fin.accepted.map(strip) },
        { role: 'part', expected: [sep], accepted: [] }] };
    }
    return { tense, order, person: p.id, cell: c, parts: [{ role: 'fin', ...fin }] };
  }
  if (tense === 'perf') {
    const pp = cell(v, 'pp');
    if (!ok(pp) || !v.aux) return null;
    const auxV = v.aux === 'z' ? ['zijn'] : v.aux === 'hz' ? ['hebben', 'zijn'] : ['hebben'];
    const a = { expected: [], accepted: [] };
    for (const av of auxV) { const f = auxForms(V, av, p, order); a.expected.push(...f.expected); a.accepted.push(...f.accepted); }
    if (!a.expected.length) return null;
    return { tense, order, person: p.id, aux: v.aux, parts: [{ role: 'aux', ...a }, { role: 'pp', ...pp }] };
  }
  if (tense === 'fut_g' || tense === 'fut_s') {
    const a = auxForms(V, tense === 'fut_g' ? 'gaan' : 'zullen', p, order);
    if (!a.expected.length) return null;
    return { tense, order, person: p.id, parts: [{ role: 'aux', ...a }, { role: 'inf', expected: [v.w], accepted: [] }] };
  }
  return null;
}

// Check one part. Returns { ok, exact, note?, type?, nl?, en? }. type names the problem for the log and the table:
// stem | ending | vowel | dt | ge | aux | person | tense | position | spelling | other
export function judgePart(part, given, ctx) {
  const g = answerKey(given);
  const exp = part.expected.map(answerKey), acc = part.accepted.map(answerKey);
  if (exp.includes(g)) {
    const note = ctx.v && ctx.p ? noteFor(ctx.v, ctx.p, g, ctx) : null;
    return { ok: true, exact: true, note };
  }
  if (acc.includes(g)) {
    const note = ctx.v && ctx.p ? noteFor(ctx.v, ctx.p, g, ctx) : null;
    return { ok: true, exact: false, note: note || { nl: `Ook goed. Het meest gebruikt: ${part.expected[0]}.`, src: '' } };
  }
  return { ok: false, ...diagnose(part, g, ctx) };
}

// Name the problem. ctx: { v, p, tense, order, V }.
export function diagnose(part, g, ctx) {
  const { v, p, V } = ctx;
  const want = part.expected[0] || '';
  const w = answerKey(want);
  const res = (type, nl, en) => ({ type, nl, en, expected: want });
  if (!g) return res('other', `Het antwoord is: ${want}.`, `The answer is: ${want}.`);

  if (part.role === 'aux') {
    const other = ctx.tense === 'perf' ? (v.aux === 'z' ? 'hebben' : 'zijn') : null;
    if (other && V && Object.values(V(other)?.f || {}).flat().map(answerKey).includes(g)) {
      return res('aux', `Hulpwerkwoord: ${v.w} gaat met ${v.aux === 'z' ? 'zijn' : 'hebben'}: ${want}.`, `Auxiliary: ${v.w} takes ${v.aux === 'z' ? 'zijn' : 'hebben'}: ${want}.`);
    }
  }
  // a real form of this verb, but of another cell: person, tense or word order
  const cells = Object.entries(v?.f || {}).filter(([, fs]) => fs.map(answerKey).includes(g)).map(([c]) => c);
  if (cells.length && part.role !== 'pp') {
    if (ctx.p?.id === 'jij' && (ctx.order === 'q' || ctx.order === 'inv') && cells.includes('jij')) {
      return res('position', `Staat jij/je achter het werkwoord, dan valt de -t weg: ${want} jij.`, `When jij/je comes after the verb, drop the -t: ${want} jij.`);
    }
    if (ctx.p?.id === 'jij' && ctx.order !== 'q' && ctx.order !== 'inv' && cells.includes('jijInv') && !cells.includes('jij')) {
      return res('position', `Staat jij vóór het werkwoord, dan is het stam + t: jij ${want}.`, `When jij comes before the verb: stem + t: jij ${want}.`);
    }
    const pastCells = ['ps', 'ppl', 'sub_ps', 'sub_ppl'];
    const isPast = ctx.tense === 'past';
    if (cells.some((c) => pastCells.includes(c)) !== isPast && !cells.some((c) => (isPast ? pastCells : ['ik', 'jij', 'jijInv', 'u', 'hij', 'pl']).includes(c))) {
      return res('tense', `Verkeerde tijd: hier de ${isPast ? 'verleden' : 'tegenwoordige'} tijd: ${want}.`, `Wrong tense: here the ${isPast ? 'past' : 'present'}: ${want}.`);
    }
    if (cells.includes('pp') && part.role === 'fin') return res('tense', `Dat is het voltooid deelwoord. Hier: ${want}.`, `That is the past participle. Here: ${want}.`);
    return res('person', `Vorm van een andere persoon. Bij ${ctx.p?.nl || ''}: ${want}.`, `Form for another person. With ${ctx.p?.en || ctx.p?.nl || ''}: ${want}.`);
  }
  if (part.role === 'pp' || part.role === 'fin') {
    const wk = weakForms(v.w, { separable: v.sep || null });
    const isPP = part.role === 'pp';
    const weak = isPP ? wk.pp : null;
    if (isPP && weak && g === answerKey(weak) && g !== w) {
      return res('vowel', `${v.w} is onregelmatig: niet ${g}, maar ${want}. Leer de rij.`, `${v.w} is irregular: not ${g} but ${want}. Learn the series.`);
    }
    if (!isPP && ctx.tense === 'past' && [wk.pastSg, wk.pastPl].map(answerKey).includes(g) && g !== w) {
      return res('vowel', `${v.w} is onregelmatig in de verleden tijd: ${want}.`, `${v.w} is irregular in the past: ${want}.`);
    }
    if (isPP) {
      if (g === 'ge' + w && unstressedPrefix(v.sep ? v.w.slice(v.sep.length) : v.w)) {
        return res('ge', `Geen ge- na ${unstressedPrefix(v.sep ? v.w.slice(v.sep.length) : v.w)}-: ${want}.`, `No ge- after an unstressed prefix: ${want}.`);
      }
      if (w.startsWith('ge') && g === w.slice(2)) return res('ge', `Het deelwoord krijgt ge-: ${want}.`, `The participle takes ge-: ${want}.`);
      if (v.sep && g === 'ge' + v.sep + w.slice(v.sep.length + 2)) return res('ge', `Scheidbaar: ge- komt na ${v.sep}: ${want}.`, `Separable: ge- goes after ${v.sep}: ${want}.`);
      if (/^ge/.test(g) && /^ge/.test(w) && /e[nt]?$/.test(w) && /[dt]$/.test(g) && /en$/.test(w)) {
        return res('vowel', `${v.w} is onregelmatig: ${want}.`, `${v.w} is irregular: ${want}.`);
      }
    }
    if (g.length === w.length && g.slice(0, -1) === w.slice(0, -1) && /[dt]$/.test(g) && /[dt]$/.test(w)) {
      return res('dt', `d/t: ${want}.`, `d/t: ${want}.`);
    }
    if (g.length > 2 && w.startsWith(g.slice(0, -1)) && Math.abs(g.length - w.length) <= 2 && g.slice(0, 3) === w.slice(0, 3)) {
      return res('ending', `De uitgang klopt niet: ${want}.`, `The ending is wrong: ${want}.`);
    }
    const vow = (s) => s.replace(/[aeiouy]+/g, 'V');
    if (vow(g) === vow(w)) return res('stem', `De stam klopt niet (klinker): ${want}.`, `The stem is wrong (vowel): ${want}.`);
  }
  return res('other', `Het antwoord is: ${want}.`, `The answer is: ${want}.`);
}

export const PROBLEM_NAMES = {
  stem: { nl: 'stam', en: 'stem' },
  ending: { nl: 'uitgang', en: 'ending' },
  vowel: { nl: 'klinkerwissel (onregelmatig)', en: 'vowel change (irregular)' },
  dt: { nl: 'd/t', en: 'd/t' },
  ge: { nl: 'ge-', en: 'ge-' },
  aux: { nl: 'hulpwerkwoord', en: 'auxiliary' },
  person: { nl: 'persoon', en: 'person' },
  tense: { nl: 'tijd', en: 'tense' },
  position: { nl: 'plaats (jij na het werkwoord)', en: 'position (jij after the verb)' },
  spelling: { nl: 'spelling', en: 'spelling' },
  other: { nl: 'anders', en: 'other' },
};

// Verb class filters (dictionary data only).
export function verbKinds(v) {
  const k = new Set();
  k.add(v.t === 'wk' ? 'regular' : 'irregular');
  if (v.modal) k.add('modal');
  if (v.sep) k.add('separable');
  if (v.refl) k.add('reflexive');
  if (v.aux === 'z') k.add('zijn');
  else if (v.aux === 'hz') { k.add('zijn'); k.add('hebben'); }
  else k.add('hebben');
  return k;
}
