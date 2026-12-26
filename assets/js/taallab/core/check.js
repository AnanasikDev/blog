// Taallab — answer checking. Judges meaning and form separately and names the kind of error.
//
// check({ expected, given, lemma, kind, lex }) → result
//   expected  the right answer, or a list of accepted answers ("betaald" or ["fiets", "rijwiel"])
//   given     what was typed
//   lemma     the dictionary word the answer is a form of (betalen), if known
//   kind      what the expected form is: 'pp' | 'past' | 'pres3' | 'pres1' | 'plural' | 'dim' | 'inf' | 'word'
//   lex       prepared dictionary facts (sync): { analyses(word) → [{ l, pos, tags, g }] }, see dict.js
//   verb      the dictionary's verb data for the lemma ({ t, ps, pp, aux, sep }), for explanations
//
// result: { ok, type, expected, given, nl, en, lemma, givenLemma }
//   type: ok | accent | form | spelling | confusion | german | meaning | unknown
//   ok is true for ok and accent (accent-only differences are accepted, with a note).

import { answerKey, fold, editDistance } from './text.js';
import { explainVerb, spellingRule, germanLeak, weakForms, stemOf, wordOrder } from './dutch.js';

export const ERROR_TYPES = {
  form: { nl: 'vorm', en: 'form' },
  spelling: { nl: 'spelling', en: 'spelling' },
  confusion: { nl: 'ander bestaand woord', en: 'another real word' },
  german: { nl: 'Duits', en: 'German' },
  meaning: { nl: 'betekenis', en: 'meaning' },
  article: { nl: 'de/het', en: 'de/het' },
  order: { nl: 'woordvolgorde', en: 'word order' },
  orderAlt: { nl: 'andere volgorde (goed)', en: 'other order (right)' },
  agreement: { nl: 'overeenkomst (de/het, -e)', en: 'agreement (de/het, -e)' },
  unknown: { nl: 'weet ik niet', en: "don't know" },
  // listening
  phrase: { nl: 'onbekende uitdrukking', en: 'unknown phrase' },
  glued: { nl: 'aan elkaar geplakt', en: 'glued words' },
  small: { nl: 'klein woordje', en: 'small word' },
};

const TAG_NAMES = {
  pp: { nl: 'voltooid deelwoord', en: 'past participle' },
  past: { nl: 'verleden tijd', en: 'past tense' },
  pres3: { nl: 'hij-vorm (tegenwoordige tijd)', en: 'he-form (present)' },
  pres1: { nl: 'ik-vorm', en: 'I-form' },
  pres2: { nl: 'jij-vorm', en: 'you-form' },
  presPl: { nl: 'meervoud (wij/jullie/zij)', en: 'plural (we/you/they)' },
  inf: { nl: 'hele werkwoord', en: 'infinitive' },
  plural: { nl: 'meervoud', en: 'plural' },
  dim: { nl: 'verkleinwoord', en: 'diminutive' },
  comp: { nl: 'vergrotende trap', en: 'comparative' },
  sup: { nl: 'overtreffende trap', en: 'superlative' },
  adjE: { nl: 'bijvoeglijk naamwoord met -e', en: 'adjective with -e' },
  sg: { nl: 'enkelvoud', en: 'singular' },
};

// wiktextract tags → our short form names
export function kindFromTags(tags = []) {
  const t = new Set(tags);
  if (t.has('participle') && t.has('past')) return 'pp';
  if (t.has('past') && !t.has('participle')) return 'past';
  if (t.has('present') && t.has('third-person') && t.has('singular')) return 'pres3';
  if (t.has('present') && t.has('second-person') && t.has('singular')) return 'pres2';
  if (t.has('present') && t.has('first-person') && t.has('singular')) return 'pres1';
  if (t.has('present') && t.has('plural')) return 'presPl';
  if (t.has('infinitive')) return 'inf';
  if (t.has('diminutive')) return 'dim';
  if (t.has('plural')) return 'plural';
  if (t.has('comparative')) return 'comp';
  if (t.has('superlative')) return 'sup';
  if (t.has('inflection-of') || t.has('attributive')) return 'adjE';
  return null;
}

export const tagName = (k, lang = 'nl') => (TAG_NAMES[k] ? TAG_NAMES[k][lang] : k);

const VERB_KINDS = new Set(['pp', 'past', 'pres3', 'pres1', 'pres2', 'presPl']);

export function check({ expected, given, lemma = null, kind = 'word', lex = null, verb = null }) {
  const accepted = [].concat(expected).filter((x) => x != null && String(x).trim());
  const g = answerKey(given);
  const main = accepted[0] || '';
  const base = { expected: main, given: String(given ?? '').trim(), lemma, kind };

  if (!g) return { ...base, ok: false, type: 'unknown', nl: `Het antwoord is: ${main}.`, en: `The answer is: ${main}.` };

  for (const a of accepted) {
    if (answerKey(a) === g) return { ...base, expected: a, ok: true, type: 'ok', nl: 'Goed!', en: 'Right!' };
  }
  for (const a of accepted) {
    if (fold(a) === fold(g)) return { ...base, expected: a, ok: true, type: 'accent', nl: `Goed, let op de accenten: ${a}.`, en: `Right, mind the accents: ${a}.` };
  }

  // word order: the same words in another order ("Daarom ik ben moe" for "Daarom ben ik moe")
  const sortedWords = (x) => answerKey(x).split(/\s+/).sort().join(' ');
  if (/\s/.test(g)) {
    const same = accepted.find((a) => sortedWords(a) === sortedWords(g));
    if (same) {
      const isFinite = (w) => !!lex && lex.analyses(w).some((a) => ['pres1', 'pres2', 'pres3', 'presPl', 'past', 'pastPl'].includes(a.c));
      const o = wordOrder(String(given), isFinite);
      // Only a clear rule break (verb second, verb last in a subordinate clause) is marked wrong. Another order can be
      // correct Dutch too (Morgen ga ik / Ik ga morgen): accept it and say so, so a correct answer is never rejected.
      if (!o) {
        return { ...base, expected: same, ok: true, type: 'orderAlt',
          nl: `Goed gerekend: andere volgorde dan verwacht (${same}). Beide kunnen goed zijn.`,
          en: `Counted as right: another order than expected (${same}). Both can be correct.` };
      }
      return { ...base, expected: same, ok: false, type: 'order', nl: o.nl, en: o.en, rule: o.rule, ref: o.ref };
    }
  }

  // the closest accepted answer is the one we talk about
  const target = accepted.slice().sort((x, y) => editDistance(answerKey(x), g) - editDistance(answerKey(y), g))[0] || main;
  const t = answerKey(target);
  const r = { ...base, expected: target, ok: false };
  const analyses = lex ? lex.analyses(g) : [];
  const sameLemma = lemma && analyses.find((a) => a.l === lemma);
  const why = explainExpected(target, lemma, kind, verb);

  // 1. German: in the list, or German letters
  const ger = germanLeak(g, t, () => analyses.length > 0);
  if (ger && !sameLemma) {
    return { ...r, type: 'german', nl: `${ger.nl} Hier: ${target}.`, en: `${ger.en} Here: ${target}.` };
  }

  // 2. a real form of the right word, in the wrong place: "betaalt" for "betaald"
  if (sameLemma) {
    const k = kindFromTags(sameLemma.tags);
    const said = k ? ` (${tagName(k)})` : '';
    const saidEn = k ? ` (${tagName(k, 'en')})` : '';
    const need = kind && TAG_NAMES[kind] ? `${tagName(kind)} ` : '';
    const needEn = kind && TAG_NAMES[kind] ? `${tagName(kind, 'en')} ` : '';
    return {
      ...r, type: 'form', givenLemma: lemma,
      nl: `Goed woord, verkeerde vorm. ${g}${said} is een vorm van ${lemma}; hier is de ${need}nodig: ${target}.${why ? ' ' + why.nl : ''}`,
      en: `Right word, wrong form. ${g}${saidEn} is a form of ${lemma}; here you need the ${needEn}${target}.${why ? ' ' + why.en : ''}`,
    };
  }

  // 3. spelling rule (open/closed syllable, double consonant, ei/ij)
  const sp = spellingRule(g, t);

  // 4. another real word
  if (analyses.length && !sp) {
    const other = analyses[0];
    const d = editDistance(g, t, 3);
    const otherDesc = describeAnalysis(other);
    if (d <= 2 || g.slice(0, 3) === t.slice(0, 3)) {
      return {
        ...r, type: 'confusion', givenLemma: other.l,
        nl: `${g} bestaat, maar is een ander woord: ${otherDesc.nl}. Hier: ${target}.${why ? ' ' + why.nl : ''}`,
        en: `${g} is a real word, but a different one: ${otherDesc.en}. Here: ${target}.${why ? ' ' + why.en : ''}`,
      };
    }
    return {
      ...r, type: 'meaning', givenLemma: other.l,
      nl: `Ander woord: ${otherDesc.nl}. Hier: ${target}.`,
      en: `A different word: ${otherDesc.en}. Here: ${target}.`,
    };
  }

  // 5. not a real word, close to the answer
  const d = editDistance(g, t, 6);
  const built = lemma && VERB_KINDS.has(kind) ? builtWrongly(g, t, lemma, kind, verb) : null;
  if (built) return { ...r, type: 'form', ...built };
  const inflected = kind && kind !== 'word' && kind !== 'inf' && kind !== 'sg';
  const nearForm = d <= 2 || (lemma && editDistance(g, t, 6) <= Math.max(2, Math.floor(t.length / 3)) && g.slice(0, 2) === t.slice(0, 2));
  if (inflected && nearForm) {
    const need = cap(TAG_NAMES[kind] ? tagName(kind) : 'vorm');
    const needEn = cap(TAG_NAMES[kind] ? tagName(kind, 'en') : 'form');
    return {
      ...r, type: 'form',
      nl: `${lemma ? `Goed woord (${lemma}), verkeerde vorm. ` : 'Bijna: verkeerde vorm. '}${need}: ${target}.${why ? ' ' + why.nl : sp ? ' ' + sp.nl : ''}`,
      en: `${lemma ? `Right word (${lemma}), wrong form. ` : 'Almost: wrong form. '}${needEn}: ${target}.${why ? ' ' + why.en : sp ? ' ' + sp.en : ''}`,
    };
  }
  if (sp) return { ...r, type: 'spelling', nl: `Spelling: ${target}. ${sp.nl}`, en: `Spelling: ${target}. ${sp.en}` };
  if (d <= (t.length > 6 ? 2 : 1)) return { ...r, type: 'spelling', nl: `Bijna, spelling: ${target}.`, en: `Almost, spelling: ${target}.` };
  return { ...r, type: 'meaning', nl: `Het antwoord is: ${target}.`, en: `The answer is: ${target}.` };
}

const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);

// Why the expected form looks like it does (verbs), as { nl, en } or null.
function explainExpected(target, lemma, kind, verb) {
  if (!lemma || !VERB_KINDS.has(kind)) return null;
  try { return explainVerb(lemma, kind, answerKey(target), verb); } catch { return null; }
}

// Recognise a form built by the wrong rule: "gedrinkt" (weak rule on a strong verb), "gebetaald" (ge- after be-),
// "betaalt" for "betaald" (t/d), "gelezd" (t/d on a strong verb). Returns { nl, en } or null.
function builtWrongly(g, t, lemma, kind, verb) {
  const w = weakForms(lemma, { separable: verb?.sep || null });
  if (kind === 'pp') {
    if (g === w.pp && g !== t) {
      return { nl: `Goed werkwoord (${lemma}), verkeerde vorm: ${g} is de regel voor zwakke werkwoorden. ${lemma} is sterk: ${t}.`, en: `Right verb (${lemma}), wrong form: ${g} follows the weak rule. ${lemma} is strong: ${t}.` };
    }
    const geWeak = 'ge' + stemOf(lemma).stem;
    if (g.startsWith(geWeak) && g !== t && t !== w.pp) {
      return { nl: `Goed werkwoord (${lemma}), verkeerde vorm: ${lemma} is sterk, dus geen ge + stam + t/d. Voltooid deelwoord: ${t}.`, en: `Right verb (${lemma}), wrong form: ${lemma} is strong. Past participle: ${t}.` };
    }
    if (w.particle && t.startsWith(w.particle + 'ge') && g === 'ge' + w.particle + t.slice(w.particle.length + 2)) {
      return { nl: `Goed werkwoord (${lemma}), verkeerde vorm: ${t}. Scheidbaar werkwoord: ge- komt tussen ${w.particle} en de stam.`, en: `Right verb (${lemma}), wrong form: ${t}. Separable verb: ge- goes between ${w.particle} and the stem.` };
    }
    if (!w.ge && g === 'ge' + t) {
      return { nl: `Goed werkwoord, maar geen ge-: ${t}. Na be-, ge-, her-, ont-, er-, ver- komt er geen ge- bij.`, en: `Right verb, but no ge-: ${t}. Verbs starting with be-, ge-, her-, ont-, er-, ver- get no ge-.` };
    }
    if (/[td]$/.test(g) && /[td]$/.test(t) && g.slice(0, -1) !== t.slice(0, -1) && editDistance(g, t) <= 2 && t === w.pp) {
      const why = explainVerb(lemma, 'pp', t, verb);
      return { nl: `Goed werkwoord (${lemma}), verkeerde vorm: ${t}. ${why.nl}`, en: `Right verb (${lemma}), wrong form: ${t}. ${why.en}` };
    }
    if (g.slice(0, -1) === t.slice(0, -1) && /[td]$/.test(g) && /[td]$/.test(t)) {
      const why = explainVerb(lemma, 'pp', t, verb);
      return { nl: `Goed werkwoord (${lemma}), d/t-fout: ${t}. ${why.nl}`, en: `Right verb (${lemma}), d/t error: ${t}. ${why.en}` };
    }
  }
  if (kind === 'past' && (g === w.pastSg || g === w.pastPl) && g !== t) {
    return { nl: `Goed werkwoord (${lemma}), maar ${lemma} is sterk of onregelmatig: ${t}.`, en: `Right verb (${lemma}), but it is strong/irregular: ${t}.` };
  }
  return null;
}

function describeAnalysis(a) {
  const k = kindFromTags(a.tags || []);
  const gloss = a.g ? ` (${a.g})` : '';
  if (k && a.l && k !== 'inf') return { nl: `${tagName(k)} van ${a.l}${gloss}`, en: `${tagName(k, 'en')} of ${a.l}${gloss}` };
  return { nl: `${a.l}${gloss}`, en: `${a.l}${gloss}` };
}

// ---- de / het -----------------------------------------------------------------------------------------

// expected: 'de' | 'het' | 'de/het' (both are right)
export function checkArticle(expected, given) {
  const e = String(expected).toLowerCase();
  const g = String(given).toLowerCase().trim();
  if (!g) return { ok: false, type: 'unknown' };
  const ok = e.split('/').includes(g);
  return { ok, type: ok ? 'ok' : 'article', expected: e, given: g };
}

// Results of a de/het round: per-article accuracy and whether one article is being guessed.
// answers: [{ expected: 'de'|'het'|'de/het', given, guessed? }]
export function articleStats(answers) {
  const s = { de: { n: 0, ok: 0 }, het: { n: 0, ok: 0 }, saidHet: 0, saidDe: 0, total: 0, ok: 0, guessed: 0 };
  for (const a of answers) {
    const e = String(a.expected);
    const g = String(a.given || '').toLowerCase();
    if (g === 'het') s.saidHet++; else if (g === 'de') s.saidDe++;
    if (a.guessed) s.guessed++;
    s.total++;
    const okA = e.split('/').includes(g);
    if (okA) s.ok++;
    if (e === 'de' || e === 'het') { s[e].n++; if (okA) s[e].ok++; }
  }
  const acc = (x) => (x.n ? x.ok / x.n : null);
  s.accDe = acc(s.de);
  s.accHet = acc(s.het);
  // balanced accuracy: the mean of both; 50% means no knowledge at all, whatever the raw score
  s.balanced = s.de.n && s.het.n ? (s.accDe + s.accHet) / 2 : null;
  const said = s.saidHet + s.saidDe;
  const share = said ? s.saidHet / said : 0.5;
  const trueShare = s.de.n + s.het.n ? s.het.n / (s.de.n + s.het.n) : 0.5;
  s.bias = share - trueShare > 0.25 ? 'het' : trueShare - share > 0.25 ? 'de' : null;
  s.guessing = s.balanced != null && s.de.n >= 3 && s.het.n >= 3 && s.balanced < 0.65;
  return s;
}
