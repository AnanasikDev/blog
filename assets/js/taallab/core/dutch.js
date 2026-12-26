// Taallab — Dutch grammar rules, used only to explain answers. The answers themselves (articles, plurals, verb
// forms, adjective forms) always come from the checked dictionary data, never from these rules.
//
// Every rule names its source (see refs.js; ANS = Algemene Nederlandse Spraakkunst). Where the ANS says "meestal",
// the app says "meestal" too: such a rule is a tendency, and the app only shows it when the data agrees with it.
// An explanation is only shown when the rule gives exactly the form the data has; otherwise the app says the form
// has to be learnt.

const VOWELS = 'aeiouy';
const isV = (c) => VOWELS.includes(c);
const DIPH = ['ij', 'ei', 'ui', 'ou', 'au', 'oe', 'ie', 'eu'];

// ANS 2.3.2.7: no ge- after the unstressed prefixes be-, er-, ge-, her-, ont-, ver-.
export const NO_GE = ['be', 'ge', 'her', 'ont', 'er', 'ver'];

// Separable particles, longest first so "terug" wins over "te". Only used to split a verb the dictionary marks as
// separable (v.sep) or to recognise a learner's form; never to decide that a verb is separable.
export const PARTICLES = ['tegemoet', 'samen', 'terug', 'tegen', 'langs', 'voorbij', 'achter', 'binnen', 'buiten',
  'mee', 'door', 'over', 'onder', 'voor', 'weg', 'toe', 'aan', 'af', 'bij', 'in', 'na', 'om', 'op', 'uit', 'vast',
  'thuis', 'open', 'dicht', 'kapot', 'schoon', 'neer', 'mis', 'los', 'stil', 'goed', 'fout', 'klaar', 'vrij'];

// ANS 2.3.2.7 / 2.3.2.8.iii: -t / -te when the (abstract) stem ends in t, k, f, s, ch or p ('t kofschip).
const KOFSCHIP = ['t', 'k', 'f', 's', 'ch', 'p'];

// Infinitive → stem, following ANS 2.3.2.3: drop -en / -n; komen → kom; gaan → ga, slaan → sla, staan → sta,
// zien → zie, doen → doe, zijn → zij; aa/ee/oo/uu double in a closed syllable (maken → maak) but u before w stays
// single (huwen → huw); no double consonant at the end of a syllable (zitten → zit); v/z → f/s (leven → leef).
// Returns { stem, base }: base is the abstract stem before v → f / z → s, which decides kofschip.
export function stemOf(inf) {
  let w = String(inf).toLowerCase();
  const fixed = { gaan: 'ga', slaan: 'sla', staan: 'sta', zien: 'zie', doen: 'doe', zijn: 'zij', komen: 'kom' };
  if (fixed[w]) return { stem: fixed[w], base: fixed[w] };
  if (w.endsWith('en')) w = w.slice(0, -2);
  else if (w.endsWith('n')) w = w.slice(0, -1);
  let base = w;
  if (w.length > 2 && w.at(-1) === w.at(-2) && !isV(w.at(-1))) { w = w.slice(0, -1); base = w; }
  else {
    const m = w.match(/^(.*?[^aeiouy]|)([aeiou])([^aeiouy]+)$/);
    if (m && m[3].length === 1 && m[3] !== 'w' && !DIPH.some((d) => w.endsWith(d + m[3])) && !(m[2] === 'e' && isUnstressedEnding(w))) {
      w = m[1] + m[2] + m[2] + m[3];
      base = w;
    }
  }
  if (w.endsWith('v')) w = w.slice(0, -1) + 'f';
  else if (w.endsWith('z')) w = w.slice(0, -1) + 's';
  return { stem: w, base };
}

// -el, -er, -en, -em with a schwa: wandelen → wandel, not wandeel.
function isUnstressedEnding(w) {
  return /[^aeiou](el|er|en|em)$/.test(w) && w.length > 4;
}

export function kofschipT(base) {
  const b = base.toLowerCase();
  return KOFSCHIP.some((c) => b.endsWith(c));
}

// The unstressed prefix of a verb (ANS 2.3.2.7), if any. The rest must look like a verb of its own: at least
// 4 letters (not beven = be+ven), no doubled consonant at the start (not bellen), no diphthong across the join.
export function unstressedPrefix(verb) {
  const v = String(verb).toLowerCase();
  return NO_GE.find((p) => {
    if (!v.startsWith(p)) return false;
    const rest = v.slice(p.length);
    if (rest.length < 4) return false;
    if (rest[0] === rest[1] && !/[aeiou]/.test(rest[0])) return false;
    if (p.endsWith('e') && /^[eiu]/.test(rest)) return false;
    return true;
  }) || null;
}

export function splitParticle(inf) {
  const w = inf.toLowerCase();
  for (const p of PARTICLES) if (w.startsWith(p) && w.length > p.length + 3) return { particle: p, verb: w.slice(p.length) };
  return { particle: '', verb: w };
}

// What the regular rule (ANS 2.3.2.7, 2.3.2.8.iii) gives. Used (1) to recognise a learner's form built by this rule
// ("gedrinkt"), and (2) to explain a form only when the data has exactly this form.
export function weakForms(inf, { separable = null } = {}) {
  let particle = '', verb = inf.toLowerCase();
  if (separable) ({ particle, verb } = typeof separable === 'string' ? { particle: separable, verb: verb.slice(separable.length) } : splitParticle(verb));
  const { stem, base } = stemOf(verb);
  const t = kofschipT(base);
  const endsTD = /[td]$/.test(stem);
  const pastSg = stem + (t ? 'te' : 'de');
  const ge = unstressedPrefix(verb) ? '' : 'ge';
  const pp = particle + ge + stem + (endsTD ? '' : t ? 't' : 'd');
  const pres3 = particle ? null : stem + (/t$/.test(stem) ? '' : 't');
  return { stem, base, t, pastSg, pastPl: pastSg + 'n', pp, pres3, ge: !!ge, particle };
}

const sameForm = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

// One-line explanation of a verb form, with its source, or a plain "learn this form" when the rule does not give
// exactly the data's form. kind: 'pp' | 'past' | 'pres3' | 'pres1'; actual: the right form from the data;
// v: dictionary verb data { t, sep, f: { ps, pp, ... }, aux }.
export function explainVerb(inf, kind, actual, v = null) {
  const separable = v?.sep || null;
  const w = weakForms(inf, { separable });
  const f = v?.f || {};
  const ps = (f.ps || [v?.ps])[0], pp = (f.pp || [v?.pp])[0];
  const aux = v ? (v.aux === 'z' ? 'is ' : v.aux === 'hz' ? 'is/heeft ' : 'heeft ') : '';
  const series = ps && pp ? `${inf} – ${ps} – ${aux}${pp}` : null;
  const learn = {
    nl: series ? `Deze vorm volgt de regel niet; leer de rij: ${series}.` : 'Deze vorm volgt de regel niet: leer hem uit je hoofd.',
    en: series ? `This form does not follow the rule; learn the series: ${series}.` : 'This form does not follow the rule: learn it.',
    ref: 'irregular',
  };
  if (kind === 'pp') {
    if (!sameForm(actual, w.pp)) return learn;
    const td = /[td]$/.test(w.stem);
    const suf = td ? '' : w.t ? ' + t' : ' + d';
    const last = lastSound(w.base);
    const why = td ? `de stam eindigt al op ${w.stem.at(-1)}` : w.t ? `${last} zit in ’t kofschip` : `${last} zit niet in ’t kofschip`;
    const whyEn = td ? `the stem already ends in ${w.stem.at(-1)}` : w.t ? `${last} is in ’t kofschip` : `${last} is not in ’t kofschip`;
    const verb = w.particle ? inf.slice(w.particle.length) : inf;
    const pre = `${w.particle ? w.particle + ' + ' : ''}${w.ge ? 'ge + ' : ''}`;
    const noGe = !w.ge ? ` Geen ge-: ${unstressedPrefix(verb)}- is onbeklemtoond.` : '';
    const noGeEn = !w.ge ? ` No ge-: the prefix ${unstressedPrefix(verb)}- is unstressed.` : '';
    const sepNote = w.particle ? ` Scheidbaar: ge- komt na ${w.particle}.` : '';
    const sepNoteEn = w.particle ? ` Separable: ge- goes after ${w.particle}.` : '';
    return {
      nl: `Regelmatig: ${pre}stam ${w.stem}${suf} (${why}).${noGe}${sepNote}`,
      en: `Regular: ${pre}stem ${w.stem}${suf} (${whyEn}).${noGeEn}${sepNoteEn}`,
      ref: 'pp',
    };
  }
  if (kind === 'past') {
    if (w.particle || ![w.pastSg, w.pastPl].some((x) => sameForm(actual, x))) return learn;
    return {
      nl: `Regelmatig: stam ${w.stem} + ${w.t ? 'te(n)' : 'de(n)'} (${lastSound(w.base)} ${w.t ? 'zit' : 'zit niet'} in ’t kofschip).`,
      en: `Regular: stem ${w.stem} + ${w.t ? 'te(n)' : 'de(n)'} (${lastSound(w.base)} ${w.t ? 'is' : 'is not'} in ’t kofschip).`,
      ref: 'imperfectum',
    };
  }
  if (kind === 'pres3') {
    if (!w.pres3 || !sameForm(actual, w.pres3)) return null;
    return { nl: `Hij/zij/het: stam + t (${w.pres3}).`, en: 'He/she/it: stem + t.', ref: 'presens' };
  }
  if (kind === 'pres1') {
    if (w.particle || !sameForm(actual, w.stem)) return null;
    return { nl: `Ik-vorm = de stam (${w.stem}).`, en: `The I-form is the stem (${w.stem}).`, ref: 'presens' };
  }
  return null;
}

function lastSound(base) {
  return base.endsWith('ch') ? 'ch' : base.at(-1);
}

// ---- spelling ----------------------------------------------------------------------------------------------

// If `given` differs from `expected` only in vowel or consonant doubling or ei/ij, au/ou, say what differs.
// Only the open/closed syllable rule is stated as a rule (ANS 2.3.2.3); the rest just names the difference.
export function spellingRule(given, expected) {
  const g = given.toLowerCase(), e = expected.toLowerCase();
  if (g === e) return null;
  const undoubleV = (s) => s.replace(/(aa|ee|oo|uu)(?=[^aeiouy][aeiouy])/g, (m) => m[0]);
  if (undoubleV(g) === e) {
    return { kind: 'open', ref: 'stam', nl: 'aa, ee, oo, uu schrijf je enkel in een open lettergreep (die eindigt op een klinker): ma-ken, le-ven.', en: 'aa, ee, oo, uu are written single in an open syllable (ending in a vowel): ma-ken, le-ven.' };
  }
  for (const v of ['a', 'e', 'o', 'u']) {
    for (let i = 0; i < e.length - 1; i++) {
      if (e[i] === v && e[i + 1] === v && g === e.slice(0, i) + e.slice(i + 1)) {
        return { kind: 'closed', ref: 'stam', nl: `aa, ee, oo, uu schrijf je dubbel in een gesloten lettergreep (die eindigt op een medeklinker): ${expected}.`, en: `aa, ee, oo, uu are written double in a closed syllable (ending in a consonant): ${expected}.` };
      }
    }
  }
  const single = (s) => s.replace(/([^aeiouy])\1/g, '$1');
  if (single(g) === single(e) && g !== e) {
    return { kind: 'double', nl: `Eén of twee medeklinkers: ${expected}.`, en: `One or two consonants: ${expected}.` };
  }
  const sound = (s) => s.replace(/ei/g, 'ij').replace(/au/g, 'ou');
  if (sound(g) === sound(e)) return { kind: 'sound', nl: `ei/ij of au/ou: ${expected}.`, en: `ei/ij or au/ou: ${expected}.` };
  return null;
}

// ---- German interference -------------------------------------------------------------------------------------

// German word → Dutch, for a German speaker who types German by accident. Each pair was checked: the German and
// the Dutch word are both given as translations of one English Wiktionary entry (wiktextract, December 2026).
// German words that are also Dutch words in the OpenTaal list (was, wie, viel, wo, nicht, immer, gut, kommen …) are
// left out: typing them is not necessarily German. Inflected German forms (ist, gesehen) could not be checked
// this way and are left out.
export const GERMAN = {
  und: 'en', ich: 'ik', auch: 'ook', sehr: 'heel / erg', schon: 'al', nur: 'alleen / maar', heute: 'vandaag',
  gestern: 'gisteren', jetzt: 'nu', vielleicht: 'misschien', kino: 'bioscoop', trotz: 'ondanks', lernen: 'leren',
  eigentlich: 'eigenlijk', 'natürlich': 'natuurlijk', kaufen: 'kopen', sprechen: 'spreken', schreiben: 'schrijven',
  bekommen: 'krijgen', 'groß': 'groot', zeit: 'tijd', fragen: 'vragen', machen: 'maken', weil: 'omdat', dass: 'dat',
  aber: 'maar', oder: 'of', wenn: 'als', also: 'dus', 'mädchen': 'meisje', frau: 'vrouw', 'schön': 'mooi',
  bitte: 'alsjeblieft', danke: 'dank je', arbeit: 'werk', fertig: 'klaar', zusammen: 'samen', woche: 'week',
  jahr: 'jaar', tisch: 'tafel', stuhl: 'stoel', brot: 'brood', zeitung: 'krant', buch: 'boek', haus: 'huis',
  'straße': 'straat', zug: 'trein', bahnhof: 'station', trinken: 'drinken', wohnen: 'wonen', gehen: 'gaan',
  sehen: 'zien', 'können': 'kunnen', 'müssen': 'moeten', 'dürfen': 'mogen', fahren: 'rijden', fliegen: 'vliegen',
  spielen: 'spelen', suchen: 'zoeken', finden: 'vinden', bezahlen: 'betalen', einkaufen: 'boodschappen doen',
  'erzählen': 'vertellen', zeigen: 'laten zien', glauben: 'geloven / denken', bleiben: 'blijven',
  verstehen: 'begrijpen / verstaan', vergessen: 'vergeten', gelernt: 'geleerd', gesprochen: 'gesproken',
  jemand: 'iemand', etwas: 'iets', nichts: 'niets', wenig: 'weinig', ganz: 'helemaal', zwischen: 'tussen',
  ohne: 'zonder', durch: 'door', gegen: 'tegen', 'über': 'over', unter: 'onder', neben: 'naast', hinter: 'achter',
  warum: 'waarom', wer: 'wie',
};

// Is `given` a German word? Returns { dutch, nl, en } or null. isDutch(word) can veto (a real Dutch word).
export function germanLeak(given, expected = '', isDutch = () => false) {
  const g = String(given).toLowerCase().trim();
  if (!g || isDutch(g)) return null;
  if (GERMAN[g] && g !== String(expected).toLowerCase()) {
    return { dutch: GERMAN[g], nl: `Dat is Duits (${given}). Nederlands: ${GERMAN[g]}.`, en: `That is German (${given}). Dutch: ${GERMAN[g]}.` };
  }
  // ß: not one word in the OpenTaal list has it
  if (g.includes('ß')) return { dutch: null, nl: 'ß komt in Nederlandse woorden niet voor: dit lijkt Duits.', en: 'ß does not occur in Dutch words: this looks German.' };
  return null;
}

// ---- de / het -----------------------------------------------------------------------------------------------

// ANS 3.3.2.1: about 75% of nouns are de-words, 25% het-words; the rules cover only a small part of the words.
// Form patterns (ANS 3.3.2.2.i "meestal de"; 3.3.2.3.i het). Shown after an answer, and only when this word follows
// the pattern; when it does not, the app says it is an exception.
export const ARTICLE_PATTERNS = [
  { id: 'dim', re: /(je|tje|pje|etje|kje)$/, art: 'het', ref: 'hetVorm', min: 4,
    nl: 'Verkleinwoorden zijn het-woorden (het mannetje, het kopje).', en: 'Diminutives are het-words.' },
  { id: 'heid', re: /heid$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Woorden op -heid zijn meestal de-woorden (de waarheid).', en: 'Words in -heid are mostly de-words.' },
  { id: 'ing', re: /ing$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Woorden op -ing zijn meestal de-woorden (de regering).', en: 'Words in -ing are mostly de-words.' },
  { id: 'nis', re: /nis$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Woorden op -nis zijn meestal de-woorden (de kennis).', en: 'Words in -nis are mostly de-words.' },
  { id: 'ij', re: /ij$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Woorden op -ij zijn meestal de-woorden (de bakkerij).', en: 'Words in -ij are mostly de-words.' },
  { id: 'teit', re: /iteit$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Woorden op -iteit zijn meestal de-woorden (de kwaliteit).', en: 'Words in -iteit are mostly de-words.' },
  { id: 'ie', re: /[^aeiou]ie$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Leenwoorden op -ie zijn meestal de-woorden (de traditie).', en: 'Loanwords in -ie are mostly de-words.' },
  { id: 'theek', re: /theek$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Woorden op -theek zijn meestal de-woorden (de bibliotheek).', en: 'Words in -theek are mostly de-words.' },
  { id: 'tuur', re: /[st]uur$/, art: 'de', ref: 'deVorm', min: 6, nl: 'Woorden op -tuur/-suur zijn meestal de-woorden (de natuur). Maar: het avontuur.', en: 'Words in -tuur/-suur are mostly de-words. But: het avontuur.' },
  { id: 'age', re: /age$/, art: 'de', ref: 'deVorm', min: 5, nl: 'Leenwoorden op -age zijn meestal de-woorden (de garage). Maar: het percentage.', en: 'Loanwords in -age are mostly de-words. But: het percentage.' },
  { id: 'isme', re: /[ia]sme$/, art: 'het', ref: 'hetVorm', min: 6, nl: 'Woorden op -isme en -asme zijn het-woorden (het toerisme).', en: 'Words in -isme / -asme are het-words.' },
  { id: 'ment', re: /ment$/, art: 'het', ref: 'hetVorm', min: 6, nl: 'Woorden op -ment zijn het-woorden (het instrument).', en: 'Words in -ment are het-words.' },
  { id: 'sel', re: /sel$/, art: 'het', ref: 'hetVorm', min: 6, nl: 'Woorden met het achtervoegsel -sel zijn het-woorden (het stelsel). Niet elk woord op -sel heeft dat achtervoegsel: de mossel.', en: 'Words with the suffix -sel are het-words. Not every word ending in -sel has that suffix: de mossel.' },
  { id: 'um', re: /um$/, art: 'het', ref: 'hetVorm', min: 5, nl: 'Latijnse woorden op -um zijn meestal het-woorden (het centrum). Maar: de datum.', en: 'Latin words in -um are mostly het-words. But: de datum.' },
];

// Meaning groups (ANS 3.3.2.2.ii, 3.3.2.3.ii, 3.3.2.1, 3.3.1): for the tips page, never used to decide an answer.
export const ARTICLE_MEANINGS = [
  { art: 'de', ref: 'deBetekenis', nl: 'Personen zijn meestal de-woorden (de leerling). Uitzonderingen: het kind, het mens, het meisje (verkleinwoord).', en: 'People are mostly de-words. Exceptions: het kind, het mens, het meisje.' },
  { art: 'de', ref: 'deBetekenis', nl: 'Dieren zijn meestal de-woorden (de hond). Maar: het rund, het kalf.', en: 'Animals are mostly de-words. But: het rund, het kalf.' },
  { art: 'de', ref: 'deBetekenis', nl: 'Bloemen, bomen, vruchten, jaargetijden, cijfers en letters: meestal de (de roos, de eik, de appel, de zomer, de twee).', en: 'Flowers, trees, fruit, seasons, numbers and letters: mostly de.' },
  { art: 'het', ref: 'hetBetekenis', nl: 'Windrichtingen, metalen, talen en sporten zijn het-woorden (het noorden, het goud, het Nederlands, het voetbal).', en: 'Compass points, metals, languages and sports are het-words.' },
  { art: 'het', ref: 'hetVorm', nl: 'Een heel werkwoord als zelfstandig naamwoord is een het-woord (het eten, het schrijven).', en: 'An infinitive used as a noun is a het-word.' },
  { art: 'de', ref: 'genusInl', nl: 'Het verschil de/het bestaat alleen in het enkelvoud. In het meervoud: de huizen, deze huizen.', en: 'de/het only matters in the singular. Plural: de huizen, deze huizen.' },
  { art: '', ref: 'genus', nl: 'Een samenstelling krijgt in het algemeen het lidwoord van het laatste deel: het huis + de sleutel → de huissleutel.', en: 'A compound generally takes the article of its last part.' },
];

// The pattern a word matches, or null. With `art` (the word's real article from the data): { pattern, fits }.
export function articlePattern(word, art = null) {
  const w = String(word).toLowerCase();
  const p = ARTICLE_PATTERNS.find((x) => w.length >= (x.min || 1) && x.re.test(w)) || null;
  if (!p || art == null) return p;
  return { pattern: p, fits: String(art).split('/').includes(p.art) };
}

// ---- adjectives -----------------------------------------------------------------------------------------------

// ANS 6.2.1.1: an adjective before a noun gets -e, except with a singular het-word that is indefinite: after een,
// no article ("oud ijzer"), or geen, één, genoeg, veel, weinig, wat, een beetje, ieder, elk, enig, menig, zeker,
// zo'n, zulk (een), wat (voor) een, welk. Plural: always -e. ANS 6.2.1.2: some adjectives never get -e (on -en, like
// houten; on a schwa or i/a/o, like oranje, sexy, lila) — data flag noE. ANS 6.2.1.3: some combinations vary.
export const NO_E_DETS = ['', 'een', 'één', 'geen', 'genoeg', 'veel', 'weinig', 'wat', 'ieder', 'elk', 'enig', 'menig',
  'zeker', "zo'n", 'zulk', 'welk'];

export function adjNeedsE({ det = '', art, num = 'sg' }) {
  if (num === 'pl') return true;
  if (art === 'het' && NO_E_DETS.includes(String(det).toLowerCase())) return false;
  return true;
}

// The right form from the data: adj = { w, e: [declined forms], noE }. Never built by rule.
export function adjForm(adj, needE) {
  if (!adj) return null;
  if (!needE || adj.noE) return adj.w;
  return adj.e?.[0] || null;
}

// Why: { nl, en, ref } for the -e in a phrase.
export function explainAdj({ det = '', art, num = 'sg', adj }) {
  if (adj?.noE) return { nl: `${adj.w} krijgt nooit een -e.`, en: `${adj.w} never takes -e.`, ref: 'adjGeenE' };
  if (num === 'pl') return { nl: 'Meervoud: altijd -e.', en: 'Plural: always -e.', ref: 'adjE' };
  const d = det ? `“${det}”` : 'geen lidwoord';
  const dEn = det ? `“${det}”` : 'no article';
  if (art === 'het' && NO_E_DETS.includes(det)) return { nl: `Het-woord, enkelvoud, na ${d}: geen -e (een knap kind).`, en: `het-word, singular, after ${dEn}: no -e.`, ref: 'adjE' };
  if (art === 'het') return { nl: `Het-woord na ${d}: wel -e (het knappe kind). Alleen na een, geen, elk … (onbepaald) valt de -e weg.`, en: `het-word after ${dEn}: -e. Only after een, geen, elk … (indefinite) is there no -e.`, ref: 'adjE' };
  return { nl: 'De-woord: altijd -e (de knappe meester, een knappe meester).', en: 'de-word: always -e.', ref: 'adjE' };
}

// Words that depend on the article (ANS 5.6.2, 5.5.5.1, 5.9.2.3.i, 5.7.3.1, 5.8.3.1): de-word sg, het-word sg, plural.
export const ARTICLE_WORDS = {
  deze: { de: 'deze', het: 'dit', pl: 'deze', ref: 'aanwijzend', en: 'this / these' },
  die: { de: 'die', het: 'dat', pl: 'die', ref: 'aanwijzend', en: 'that / those' },
  onze: { de: 'onze', het: 'ons', pl: 'onze', ref: 'bezittelijk', en: 'our' },
  elke: { de: 'elke', het: 'elk', pl: null, ref: 'elk', en: 'each / every' },
  iedere: { de: 'iedere', het: 'ieder', pl: null, ref: 'elk', en: 'each / every' },
  welke: { de: 'welke', het: 'welk', pl: 'welke', ref: 'welk', en: 'which' },
  rel: { de: 'die', het: 'dat', pl: 'die', ref: 'betrekkelijk', en: 'who / which / that (relative)' },
};

// ---- word order ------------------------------------------------------------------------------------------------

// ANS 21.2.2.1: in a statement the finite verb is in position 2; when position 1 holds something other than the
// subject (daarom, morgen, a clause), the subject comes after the verb. "dus" is left out: it can also join two
// main clauses without inversion. This list only recognises a wrong order; it decides nothing on its own.
export const INVERSION_STARTERS = ['daarom', 'toen', 'dan', 'daarna', 'morgen', 'gisteren', 'vandaag', 'nu', 'soms',
  'misschien', 'eigenlijk', 'helaas', 'gelukkig', 'trouwens', 'straks', 'later', 'vroeger', 'meestal', 'altijd', 'hier', 'daar'];
// ANS 21.2.4.1: subordinating conjunctions put the finite verb at the end of their clause.
export const SUBORDINATORS = ['omdat', 'als', 'wanneer', 'dat', 'of', 'hoewel', 'terwijl', 'voordat', 'nadat', 'zodat', 'totdat',
  'sinds', 'zodra', 'doordat', 'tenzij', 'indien', 'ofschoon'];
// Coordinators: the order after them does not change.
export const COORDINATORS = ['en', 'maar', 'want', 'of', 'dus'];

const SUBJECTS = new Set(['ik', 'jij', 'je', 'hij', 'zij', 'ze', 'wij', 'we', 'jullie', 'u', 'het', 'men', 'er', 'dat', 'dit', 'iedereen', 'niemand']);
// Frequent finite verbs, for when the dictionary has not been asked (the caller can pass a better test).
const COMMON_FINITE = new Set(('ben bent is zijn was waren heb hebt heeft hebben had hadden ga gaat gaan ging gingen kan kun kunt kunnen kon konden ' +
  'wil wilt willen wilde wou moet moeten moest mag mogen mocht zal zult zullen zou zouden kom komt komen kwam doe doet doen deed ' +
  'word wordt worden werd blijf blijft blijven bleef zie ziet zien zag weet weten wist vind vindt vinden vond denk denkt denken dacht ' +
  'woon woont wonen werk werkt werken speel speelt spelen kook kookt koken teken tekent tekenen lees leest lezen schrijf schrijft eet eet eten ' +
  'drink drinkt slaap slaapt maak maakt maken neem neemt nemen geef geeft zeg zegt sta staat lig ligt zit zitten zat hoor hoort').split(' '));

// wordOrder('Daarom ik ben moe.') → { fixed: 'Daarom ben ik moe.', rule, ref, nl, en }; null when nothing is wrong.
export function wordOrder(sentence, isFinite = () => false) {
  const s = String(sentence || '');
  const toks = [];
  for (const m of s.matchAll(/[\p{L}\p{M}'’-]+|[,;:]/gu)) toks.push({ t: m[0], i: m.index, w: m[0].toLowerCase(), comma: /^[,;:]$/.test(m[0]) });
  const fin = (w) => !!w && (isFinite(w) || COMMON_FINITE.has(w));
  const subj = (w) => SUBJECTS.has(w);
  const words = toks.filter((t) => !t.comma);
  if (words.length < 3) return null;

  const rebuild = (order) => {
    let out = '', pos = 0;
    order.forEach((src, k) => {
      const slot = words[k];
      let w = src.t;
      if (k === 0 && words[0] !== src) w = w[0].toUpperCase() + w.slice(1);
      else if (k !== 0 && src === words[0] && src.w !== 'ik' && src.t[0] !== src.t[0].toLowerCase() && src.t.slice(1) === src.t.slice(1).toLowerCase()) w = src.w;
      out += s.slice(pos, slot.i) + w;
      pos = slot.i + slot.t.length;
    });
    return out + s.slice(pos);
  };
  const swapped = (a, b) => { const o = words.slice(); [o[a], o[b]] = [o[b], o[a]]; return rebuild(o); };
  const moveToEnd = (from, end) => { const o = words.slice(); const [v] = o.splice(from, 1); o.splice(end, 0, v); return rebuild(o); };
  const wi = (tok) => words.indexOf(tok);

  // 1. a subordinate clause first ("Als het regent, ik blijf thuis"): it fills position 1 (ANS 21.3.1.1)
  const first = words[0].w;
  const comma = toks.findIndex((t) => t.comma);
  if (SUBORDINATORS.includes(first) && comma > 0) {
    const after = toks.slice(comma + 1).filter((t) => !t.comma);
    if (after.length >= 2 && subj(after[0].w) && fin(after[1].w)) {
      const fixed = swapped(wi(after[0]), wi(after[1]));
      return { rule: 'afterClause', ref: 'eerstePlaats', fixed,
        nl: `De ${first}-zin staat op plek 1, dus daarna komt meteen de persoonsvorm (plek 2), dan het onderwerp: ${fixed}`,
        en: `The ${first} clause is in position 1, so the finite verb comes right after it (position 2), then the subject: ${fixed}` };
    }
  }

  // 2. a starter word ("Daarom ik ben moe"): finite verb in position 2, before the subject
  if (INVERSION_STARTERS.includes(first) && subj(words[1].w) && fin(words[2].w)) {
    const fixed = swapped(1, 2);
    return { rule: 'inversion', ref: 'plaats2', fixed,
      nl: `Na “${words[0].t.toLowerCase()}” komt de persoonsvorm op plek 2, vóór het onderwerp: ${fixed}`,
      en: `After “${words[0].t.toLowerCase()}” the finite verb goes in position 2, before the subject: ${fixed}` };
  }

  // 3. omdat / dat / als … in the middle: the finite verb goes to the end of that clause
  for (let k = 0; k < words.length - 3; k++) {
    if (!SUBORDINATORS.includes(words[k].w) || (k === 0 && words[k].w === 'of')) continue;
    if (!subj(words[k + 1].w) || !fin(words[k + 2].w)) continue;
    let end = words.length - 1;
    const nextComma = toks.findIndex((t) => t.comma && t.i > words[k].i);
    if (nextComma >= 0) end = words.findIndex((w) => w.i > toks[nextComma].i) - 1;
    if (end < 0) end = words.length - 1;
    if (end <= k + 2) continue;
    const fixed = moveToEnd(k + 2, end);
    const w = words[k].w;
    return { rule: 'verbFinal', ref: 'bijzin', fixed,
      nl: `Na “${w}” gaat de persoonsvorm naar het eind van de bijzin: ${fixed}${w === 'omdat' ? ' (Met “daarom” blijft hij op plek 2: Daarom ben ik moe.)' : ''}`,
      en: `After “${w}” the finite verb goes to the end of the clause: ${fixed}${w === 'omdat' ? ' (With “daarom” it stays in position 2: Daarom ben ik moe.)' : ''}` };
  }
  return null;
}
