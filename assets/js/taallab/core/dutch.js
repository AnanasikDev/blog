// Taallab — Dutch grammar rules used for explanations and checks. These rules explain answers;
// the answers themselves (articles, plurals, verb forms) come from the dictionary data.

const VOWELS = 'aeiouy';
const isV = (c) => VOWELS.includes(c);
const DIPH = ['ij', 'ei', 'ui', 'ou', 'au', 'oe', 'ie', 'eu'];

// Unstressed prefixes: no ge- in the participle (vergeten, betaald, ontmoet).
export const NO_GE = ['be', 'ge', 'her', 'ont', 'er', 'ver'];

// Separable particles, longest first so "terug" wins over "te".
export const PARTICLES = ['tegemoet', 'samen', 'terug', 'tegen', 'langs', 'voorbij', 'achter', 'binnen', 'buiten',
  'mee', 'door', 'over', 'onder', 'voor', 'weg', 'toe', 'aan', 'af', 'bij', 'in', 'na', 'om', 'op', 'uit', 'vast',
  'thuis', 'open', 'dicht', 'kapot', 'schoon', 'neer', 'mis', 'los', 'stil', 'goed', 'fout', 'klaar', 'vrij'];

// 't kofschip (and x): a stem ending in one of these gets -t / -te, otherwise -d / -de.
const KOFSCHIP = ['t', 'k', 'f', 's', 'ch', 'p', 'x'];

// Infinitive → stem, with the spelling rules: zitten → zit, maken → maak, leven → leef, reizen → reis.
// Returns { stem, base } where base is the stem before v→f / z→s (needed for the kofschip choice).
export function stemOf(inf) {
  let w = String(inf).toLowerCase();
  if (/^(gaan|staan|slaan|zien|doen)$/.test(w)) return { stem: w.slice(0, -1), base: w.slice(0, -1) };
  if (w.endsWith('en')) w = w.slice(0, -2);
  else if (w.endsWith('n')) w = w.slice(0, -1);
  let base = w;
  // double consonant at the end → single (zitten → zit, bakken → bak)
  if (w.length > 2 && w.at(-1) === w.at(-2) && !isV(w.at(-1))) { w = w.slice(0, -1); base = w; }
  else {
    // open syllable with one vowel → closed syllable with two (maken → maak, lopen → loop)
    const m = w.match(/^(.*?[^aeiouy]|)([aeiou])([^aeiouy]+)$/);
    if (m && m[3].length === 1 && !DIPH.some((d) => w.endsWith(d + m[3])) && !(m[2] === 'e' && isUnstressedEnding(w))) {
      w = m[1] + m[2] + m[2] + m[3];
      base = w;
    }
  }
  if (w.endsWith('v')) w = w.slice(0, -1) + 'f';
  else if (w.endsWith('z')) w = w.slice(0, -1) + 's';
  return { stem: w, base };
}

// -el, -er, -en endings with a schwa: wandelen → wandel, not wandeel; antwoorden is fine anyway.
function isUnstressedEnding(w) {
  return /[^aeiou](el|er|en|em)$/.test(w) && w.length > 4;
}

export function kofschipT(base) {
  const b = base.toLowerCase();
  return KOFSCHIP.some((c) => b.endsWith(c));
}

// The prefix of a verb that takes no ge-, if any (on the part after a separable particle).
// The rest must look like a verb of its own: at least 4 letters (not beven = be+ven), no doubled
// consonant at the start (not bellen), no diphthong across the join (not beuken, geeuwen).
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

// Weak (regular) forms built by rule. For strong verbs the data has the real forms; the rule shows what
// a learner might wrongly build ("gedrinkt").
export function weakForms(inf, { separable = null } = {}) {
  let particle = '', verb = inf.toLowerCase();
  if (separable) ({ particle, verb } = typeof separable === 'string' ? { particle: separable, verb: verb.slice(separable.length) } : splitParticle(verb));
  const { stem, base } = stemOf(verb);
  const t = kofschipT(base);
  const endsTD = /[td]$/.test(stem);
  const pastSg = stem + (t ? 'te' : 'de');
  const ge = unstressedPrefix(verb) ? '' : 'ge';
  const pp = particle + ge + stem + (endsTD ? '' : t ? 't' : 'd');
  return { stem, base, t, pastSg, pastPl: pastSg + 'n', pp, ge: !!ge, particle };
}

// One-line explanation of a verb form: why it looks the way it does.
// kind: 'pp' | 'past' | 'pres3' | 'pres1'; actual: the right form; v: dictionary verb data { t, ps, pp, aux, sep }.
export function explainVerb(inf, kind, actual, v = null) {
  const separable = v?.sep || null;
  const w = weakForms(inf, { separable });
  const strongByData = v && (v.t === 'st' || v.t === 'irr');
  const strongByRule = kind === 'pp' ? actual !== w.pp : kind === 'past' ? ![w.pastSg, w.pastPl].includes(actual) : false;
  const strong = v && v.t ? strongByData && strongByRule : strongByRule;
  const aux = v ? (v.aux === 'z' ? 'is ' : v.aux === 'hz' ? 'is/heeft ' : 'heeft ') : '';
  const parts3 = v && v.ps && v.pp ? `${inf} – ${v.ps} – ${aux}${v.pp}` : null;
  if (kind === 'pp' || kind === 'past') {
    if (strong) {
      return parts3
        ? { nl: `Sterk werkwoord, leer de rij: ${parts3}.`, en: `Strong verb, learn the series: ${parts3}.` }
        : { nl: 'Sterk of onregelmatig werkwoord: deze vorm moet je leren.', en: 'Strong or irregular verb: learn this form.' };
    }
  }
  if (kind === 'pp') {
    const suf = /[td]$/.test(w.stem) ? '' : w.t ? ' + t' : ' + d';
    const why = /[td]$/.test(w.stem) ? `de stam eindigt al op ${w.stem.at(-1)}` : w.t ? `${lastSound(w.base)} zit in ’t kofschip` : `${lastSound(w.base)} zit niet in ’t kofschip`;
    const whyEn = /[td]$/.test(w.stem) ? `the stem already ends in ${w.stem.at(-1)}` : w.t ? `${lastSound(w.base)} is in ’t kofschip` : `${lastSound(w.base)} is not in ’t kofschip`;
    const verb = w.particle ? inf.slice(w.particle.length) : inf;
    const pre = `${w.particle ? w.particle + ' + ' : ''}${w.ge ? 'ge + ' : ''}`;
    const noGe = !w.ge ? ` Geen ge-: ${unstressedPrefix(verb)}- is onbeklemtoond.` : '';
    const noGeEn = !w.ge ? ` No ge-: the prefix ${unstressedPrefix(verb)}- is unstressed.` : '';
    const sepNote = w.particle ? ` Scheidbaar: ge- komt na ${w.particle}.` : '';
    const sepNoteEn = w.particle ? ` Separable: ge- goes after ${w.particle}.` : '';
    return {
      nl: `Zwak werkwoord: ${pre}stam ${w.stem}${suf} (${why}).${noGe}${sepNote}`,
      en: `Weak verb: ${pre}stem ${w.stem}${suf} (${whyEn}).${noGeEn}${sepNoteEn}`,
    };
  }
  if (kind === 'past') {
    return { nl: `Zwak werkwoord: stam ${w.stem} + ${w.t ? 'te(n)' : 'de(n)'} (${lastSound(w.base)} ${w.t ? 'zit' : 'zit niet'} in ’t kofschip).`, en: `Weak verb: stem ${w.stem} + ${w.t ? 'te(n)' : 'de(n)'}.` };
  }
  if (kind === 'pres3') return { nl: `Hij/zij/het: stam + t (${w.stem}${/t$/.test(w.stem) ? '' : 't'}).`, en: `He/she/it: stem + t.` };
  if (kind === 'pres1') return { nl: `Ik-vorm = de stam (${w.stem}).`, en: `The I-form is the stem (${w.stem}).` };
  return null;
}

function lastSound(base) {
  return base.endsWith('ch') ? 'ch' : base.at(-1);
}

// ---- spelling: open and closed syllables --------------------------------------------------------------

// If `given` differs from `expected` only by vowel or consonant doubling, explain the rule.
export function spellingRule(given, expected) {
  const g = given.toLowerCase(), e = expected.toLowerCase();
  if (g === e) return null;
  // maaken for maken: a doubled vowel in an open syllable
  const undoubleV = (s) => s.replace(/(aa|ee|oo|uu)(?=[^aeiouy][aeiouy])/g, (m) => m[0]);
  if (undoubleV(g) === e) return { kind: 'open', nl: 'Open lettergreep (eindigt op een klinker): één letter, bv. sla-pen, ma-ken.', en: 'Open syllable (ends in a vowel): one vowel letter, e.g. sla-pen.' };
  // won for woon: a long vowel in a closed syllable needs two letters
  for (const v of ['a', 'e', 'o', 'u']) {
    for (let i = 0; i < e.length - 1; i++) {
      if (e[i] === v && e[i + 1] === v && g === e.slice(0, i) + e.slice(i + 1)) {
        return { kind: 'closed', nl: `Gesloten lettergreep met een lange klank: twee letters (${expected}).`, en: `Closed syllable with a long vowel: write it twice (${expected}).` };
      }
    }
  }
  // ziten for zitten / zittten: short vowel before an open syllable needs a double consonant
  const single = (s) => s.replace(/([^aeiouy])\1/g, '$1');
  if (single(g) === single(e) && g !== e) {
    return { kind: 'double', nl: 'Korte klank voor een lettergreep: dubbele medeklinker (zit-ten), lange klank: één (ma-ken).', en: 'Short vowel before another syllable: double the consonant (zit-ten).' };
  }
  // ij / ei, au / ou: same sound, two spellings
  const sound = (s) => s.replace(/ei/g, 'ij').replace(/au/g, 'ou');
  if (sound(g) === sound(e)) return { kind: 'sound', nl: 'Zelfde klank, andere spelling: ei/ij en au/ou moet je per woord leren.', en: 'Same sound, different spelling: learn ei/ij and au/ou per word.' };
  return null;
}

// ---- German interference ----------------------------------------------------------------------------

// German words (and German-Dutch blends) a German speaker writes by accident → Dutch.
export const GERMAN = {
  bin: 'ben', bist: 'bent', ist: 'is', sind: 'zijn', und: 'en', ich: 'ik', nicht: 'niet', auch: 'ook', sehr: 'heel / erg',
  schon: 'al', nur: 'alleen / maar', immer: 'altijd', heute: 'vandaag', gestern: 'gisteren', jetzt: 'nu', vielleicht: 'misschien',
  kino: 'bioscoop', trotz: 'ondanks', lernen: 'leren', eigentlich: 'eigenlijk', eigentlijk: 'eigenlijk', natürlich: 'natuurlijk',
  kaufen: 'kopen', sprechen: 'spreken', schreiben: 'schrijven', bekommen: 'krijgen', gross: 'groot', groß: 'groot',
  zeit: 'tijd', fragen: 'vragen', machen: 'maken', gut: 'goed', weil: 'omdat', dass: 'dat', aber: 'maar', oder: 'of',
  wenn: 'als', also: 'dus', mädchen: 'meisje', frau: 'vrouw', schön: 'mooi', bitte: 'alsjeblieft', danke: 'dank je',
  arbeit: 'werk', wichtig: 'belangrijk', fertig: 'klaar', zusammen: 'samen', woche: 'week', jahr: 'jaar', tisch: 'tafel',
  stuhl: 'stoel', brot: 'brood', wasser: 'water', zeitung: 'krant', buch: 'boek', haus: 'huis', strasse: 'straat',
  straße: 'straat', zug: 'trein', bahnhof: 'station', essen: 'eten', trinken: 'drinken', wohnen: 'wonen', gehen: 'gaan',
  kommen: 'komen', sehen: 'zien', wissen: 'weten', können: 'kunnen', müssen: 'moeten', wollen: 'willen', dürfen: 'mogen',
  fahren: 'rijden / gaan', fliegen: 'vliegen', spielen: 'spelen', suchen: 'zoeken', finden: 'vinden', bezahlen: 'betalen',
  einkaufen: 'boodschappen doen', erzählen: 'vertellen', zeigen: 'laten zien', glauben: 'geloven / denken', bleiben: 'blijven',
  verstehen: 'begrijpen / verstaan', vergessen: 'vergeten', geschrieben: 'geschreven', gesehen: 'gezien', gegessen: 'gegeten',
  gelernt: 'geleerd', gemacht: 'gemaakt', gekauft: 'gekocht', gesprochen: 'gesproken', bekommt: 'krijgt', jemand: 'iemand',
  niemand: 'niemand', etwas: 'iets', nichts: 'niets', viel: 'veel', wenig: 'weinig', ganz: 'helemaal', zwischen: 'tussen',
  ohne: 'zonder', durch: 'door', gegen: 'tegen', über: 'over', unter: 'onder', neben: 'naast', hinter: 'achter',
  warum: 'waarom', wie: 'hoe (in het Duits: wie = hoe)', wer: 'wie', wo: 'waar', was: 'wat', welche: 'welke',
};

// Dutch words that look like German or English words but mean something else (false friends).
export const FALSE_FRIENDS = [
  { nl: 'malen', de: 'malen (schilderen)', note: { nl: 'malen = fijnmaken (koffie malen) of zich zorgen maken; tekenen/schilderen = malen in het Duits.', en: 'malen = to grind or to worry; German malen = tekenen/schilderen.' } },
  { nl: 'trots', de: 'trotz', note: { nl: 'trots = proud. Duits trotz = ondanks.', en: 'trots = proud. German trotz = ondanks (despite).' } },
  { nl: 'wie', de: 'wie', note: { nl: 'wie = who. Duits wie = hoe.', en: 'wie = who. German wie = hoe (how).' } },
  { nl: 'bellen', en: 'bell', note: { nl: 'bellen = (op)bellen, telefoneren, of aanbellen.', en: 'bellen = to phone, or ring a doorbell.' } },
  { nl: 'bekomen', de: 'bekommen', note: { nl: 'bekomen = bijkomen (van de schrik). krijgen = Duits bekommen.', en: 'bekomen = to recover; German bekommen = krijgen.' } },
  { nl: 'kosten', note: { nl: 'kosten = cost; proeven = Duits kosten.', en: 'kosten = to cost; German kosten (taste) = proeven.' } },
  { nl: 'winkel', de: 'Winkel', note: { nl: 'winkel = shop. Duits Winkel = hoek.', en: 'winkel = shop. German Winkel = hoek (corner).' } },
  { nl: 'slim', en: 'slim', note: { nl: 'slim = smart. Engels slim = slank/dun.', en: 'slim = clever. English slim = slank.' } },
  { nl: 'eventueel', en: 'eventually', note: { nl: 'eventueel = possibly/if needed. Engels eventually = uiteindelijk.', en: 'eventueel = possibly. English eventually = uiteindelijk.' } },
  { nl: 'brutaal', en: 'brutal', note: { nl: 'brutaal = cheeky, rude. Engels brutal = wreed.', en: 'brutaal = cheeky. English brutal = wreed.' } },
  { nl: 'raar', de: 'rar', note: { nl: 'raar = strange. Duits rar = zeldzaam.', en: 'raar = weird. German rar = zeldzaam (rare).' } },
  { nl: 'enkel', de: 'Enkel', note: { nl: 'enkel = ankle, of: alleen. Duits Enkel = kleinkind.', en: 'enkel = ankle / only. German Enkel = kleinkind.' } },
  { nl: 'bang', note: { nl: 'bang = scared (bang zijn voor). Geen knal.', en: 'bang = afraid.' } },
  { nl: 'durven', de: 'dürfen', note: { nl: 'durven = to dare. Duits dürfen = mogen.', en: 'durven = to dare. German dürfen = mogen (may).' } },
];

// Is `given` a German word or blend? Returns { dutch, nl, en } or null.
export function germanLeak(given, expected = '') {
  const g = String(given).toLowerCase().trim();
  if (!g) return null;
  if (GERMAN[g] && g !== String(expected).toLowerCase()) {
    return { dutch: GERMAN[g], nl: `Dat is Duits (${given}). Nederlands: ${GERMAN[g]}.`, en: `That is German (${given}). Dutch: ${GERMAN[g]}.` };
  }
  if (/[äöüß]/.test(g)) return { dutch: null, nl: 'ä, ö, ü en ß bestaan niet in het Nederlands: dit lijkt Duits.', en: 'ä, ö, ü and ß do not exist in Dutch: this looks German.' };
  if (/lich$/.test(g) && expected && /lijk$/.test(expected.toLowerCase())) return { dutch: expected, nl: 'Duits -lich is in het Nederlands -lijk.', en: 'German -lich is Dutch -lijk.' };
  if (/tz/.test(g)) return { dutch: null, nl: 'tz is Duitse spelling; Nederlands schrijft meestal ts of z.', en: 'tz is German spelling.' };
  return null;
}

// ---- de / het ----------------------------------------------------------------------------------------

// Helpful patterns. Each: test(word) → true, the article, and a short rule with known exceptions.
export const ARTICLE_PATTERNS = [
  { id: 'dim', re: /(je|tje|pje|etje|kje)$/, art: 'het', nl: 'Verkleinwoorden (-je) zijn altijd het.', en: 'Diminutives (-je) are always het.' },
  { id: 'ing', re: /ing$/, art: 'de', nl: '-ing is de (de woning). Uitzondering: het ding.', en: '-ing is de. Exception: het ding.', except: ['ding', 'kring?'] },
  { id: 'heid', re: /heid$/, art: 'de', nl: '-heid is altijd de (de vrijheid).', en: '-heid is always de.' },
  { id: 'tie', re: /(tie|sie)$/, art: 'de', nl: '-tie / -sie is de (de politie, de televisie).', en: '-tie / -sie is de.' },
  { id: 'teit', re: /teit$/, art: 'de', nl: '-teit is de (de universiteit).', en: '-teit is de.' },
  { id: 'ij', re: /(erij|arij)$/, art: 'de', nl: '-erij is de (de bakkerij).', en: '-erij is de.' },
  { id: 'ge', re: /^ge[^aeiou]/, art: 'het', nl: 'Ge- + stam (zonder -te) is vaak het (het gesprek, het gevoel). Niet altijd: de gedachte.', en: 'Ge- nouns are often het. Not always: de gedachte.' },
  { id: 'isme', re: /isme$/, art: 'het', nl: '-isme is het (het toerisme).', en: '-isme is het.' },
  { id: 'ment', re: /ment$/, art: 'het', nl: '-ment is meestal het (het moment, het document).', en: '-ment is usually het.' },
  { id: 'um', re: /um$/, art: 'het', nl: '-um is meestal het (het museum, het centrum).', en: '-um is usually het.' },
  { id: 'inf', re: null, art: 'het', nl: 'Een werkwoord als zelfstandig naamwoord is het (het eten, het leven).', en: 'An infinitive used as a noun is het.' },
  { id: 'people', re: null, art: 'de', nl: 'Mensen en beroepen zijn bijna altijd de (de bakker, de vriendin). Uitzondering: het meisje (-je).', en: 'People and jobs are nearly always de.' },
  { id: 'plural', re: null, art: 'de', nl: 'Alle meervouden zijn de (de huizen).', en: 'All plurals take de.' },
];

export function articlePattern(word) {
  const w = String(word).toLowerCase();
  return ARTICLE_PATTERNS.find((p) => p.re && p.re.test(w) && !(p.except || []).includes(w)) || null;
}

// Adjective ending in phrases: de grote boom, het grote huis, een groot huis.
export function adjectiveForm(adj, article, { definite }) {
  const a = adj.toLowerCase();
  if (article === 'het' && !definite) return a; // een groot huis, geen -e
  return inflectAdj(a);
}

// Rule-based -e form, for hints only (the data wins where it has the form).
// groot → grote, dik → dikke, lief → lieve, boos → boze, half → halve, aardig → aardige, open → open.
export function inflectAdj(a) {
  const w = a.toLowerCase();
  if (/e$/.test(w) || /[^e]en$/.test(w) || /^(open|houten|gouden|zilveren)$/.test(w)) return w;
  if (/(ig|lijk|isch|el|er|em|en|ief)$/.test(w) && !/^[^aeiou]*[aeiou][^aeiou]*$/.test(w)) {
    return (w.endsWith('ief') ? w.slice(0, -1) + 'v' : w) + 'e';
  }
  let m = w.match(/^(.*?)([aeou])\2([^aeiouy])$/); // long vowel written double: groot → grote
  if (m) return m[1] + m[2] + soften(m[3]) + 'e';
  if (/(ie|ij|ei|ui|ou|au|oe|eu|[lr])[fs]$/.test(w)) return w.slice(0, -1) + soften(w.at(-1)) + 'e'; // lief → lieve, half → halve
  if (/[^aeiouy][aeiou][bdfgklmnprst]$/.test(w) || /^[aeiou][bdfgklmnprst]$/.test(w)) return w + w.at(-1) + 'e'; // dik → dikke
  return w + 'e';
}
const soften = (c) => (c === 'f' ? 'v' : c === 's' ? 'z' : c);

// ---- word order ------------------------------------------------------------------------------------

// Words that start a main clause and push the verb to position 2 (inversion).
export const INVERSION_STARTERS = ['daarom', 'dus', 'toen', 'dan', 'daarna', 'morgen', 'gisteren', 'vandaag', 'nu', 'soms',
  'misschien', 'eigenlijk', 'helaas', 'gelukkig', 'trouwens', 'straks', 'later', 'vroeger', 'meestal', 'altijd', 'hier', 'daar'];
// Conjunctions that start a subordinate clause: verb to the end.
export const SUBORDINATORS = ['omdat', 'als', 'wanneer', 'dat', 'of', 'hoewel', 'terwijl', 'voordat', 'nadat', 'zodat', 'totdat',
  'sinds', 'zodra', 'doordat', 'tenzij', 'indien', 'ofschoon'];
// Coordinators: no change in order (want, maar, en, of, dus*).
export const COORDINATORS = ['en', 'maar', 'want', 'of', 'dus'];

const SUBJECTS = new Set(['ik', 'jij', 'je', 'hij', 'zij', 'ze', 'wij', 'we', 'jullie', 'u', 'het', 'men', 'er', 'dat', 'dit', 'iedereen', 'niemand']);
// Frequent finite verbs, for when the dictionary has not been asked (the caller can pass a better test).
const COMMON_FINITE = new Set(('ben bent is zijn was waren heb hebt heeft hebben had hadden ga gaat gaan ging gingen kan kun kunt kunnen kon konden ' +
  'wil wilt willen wilde wou moet moeten moest mag mogen mocht zal zult zullen zou zouden kom komt komen kwam doe doet doen deed ' +
  'word wordt worden werd blijf blijft blijven bleef zie ziet zien zag weet weten wist vind vindt vinden vond denk denkt denken dacht ' +
  'woon woont wonen werk werkt werken speel speelt spelen kook kookt koken teken tekent tekenen lees leest lezen schrijf schrijft eet eet eten ' +
  'drink drinkt slaap slaapt maak maakt maken neem neemt nemen geef geeft zeg zegt sta staat lig ligt zit zitten zat hoor hoort').split(' '));

// Main-clause word order: the finite verb is in position 2; after a subordinating conjunction it goes to the end.
// wordOrder('Daarom ik ben moe.') → { fixed: 'Daarom ben ik moe.', rule: 'inversion', nl, en }; null when nothing is wrong.
// isFinite(word) can use the dictionary; a list of frequent verbs is the fallback.
export function wordOrder(sentence, isFinite = () => false) {
  const s = String(sentence || '');
  const toks = [];
  for (const m of s.matchAll(/[\p{L}\p{M}'’-]+|[,;:]/gu)) toks.push({ t: m[0], i: m.index, w: m[0].toLowerCase(), comma: /^[,;:]$/.test(m[0]) });
  const fin = (w) => !!w && (isFinite(w) || COMMON_FINITE.has(w));
  const subj = (w) => SUBJECTS.has(w);
  const words = toks.filter((t) => !t.comma);
  if (words.length < 3) return null;

  // swap two word tokens, keeping capitals at the start of the sentence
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

  // 1. a subordinate clause first ("Als het regent, ik blijf thuis"): it is position 1, so the verb comes next
  const first = words[0].w;
  const comma = toks.findIndex((t) => t.comma);
  if (SUBORDINATORS.includes(first) && comma > 0) {
    const after = toks.slice(comma + 1).filter((t) => !t.comma);
    if (after.length >= 2 && subj(after[0].w) && fin(after[1].w)) {
      const fixed = swapped(wi(after[0]), wi(after[1]));
      return { rule: 'afterClause', fixed,
        nl: `De ${first}-zin telt als plek 1, dus daarna komt meteen het werkwoord (plek 2), dan pas het onderwerp: ${fixed}`,
        en: `The ${first} clause counts as position 1, so the verb comes right after it (position 2), then the subject: ${fixed}` };
    }
  }

  // 2. a starter word ("Daarom ik ben moe"): verb in position 2, before the subject
  if (INVERSION_STARTERS.includes(first) && subj(words[1].w) && fin(words[2].w)) {
    const fixed = swapped(1, 2);
    return { rule: 'inversion', fixed,
      nl: `Na “${words[0].t.toLowerCase()}” komt het werkwoord op plek 2, vóór het onderwerp: ${fixed} (Net als in het Duits.)`,
      en: `After “${words[0].t.toLowerCase()}” the verb goes in position 2, before the subject: ${fixed} (Same as German.)` };
  }

  // 3. omdat / dat / als … in the middle: the verb goes to the end of that clause
  for (let k = 0; k < words.length - 3; k++) {
    if (!SUBORDINATORS.includes(words[k].w) || (k === 0 && words[k].w === 'of')) continue;
    if (!subj(words[k + 1].w) || !fin(words[k + 2].w)) continue;
    // the clause runs to the next comma or the end
    let end = words.length - 1;
    const nextComma = toks.findIndex((t, j) => t.comma && t.i > words[k].i);
    if (nextComma >= 0) end = words.findIndex((w) => w.i > toks[nextComma].i) - 1;
    if (end < 0) end = words.length - 1;
    if (end <= k + 2) continue;
    const fixed = moveToEnd(k + 2, end);
    const w = words[k].w;
    return { rule: 'verbFinal', fixed,
      nl: `Na “${w}” gaat het werkwoord naar het eind van de zin: ${fixed}${w === 'omdat' ? ' (Met “daarom” blijft het werkwoord op plek 2: Daarom ben ik moe.)' : ''}`,
      en: `After “${w}” the verb goes to the end of the clause: ${fixed}${w === 'omdat' ? ' (With “daarom” the verb stays in position 2: Daarom ben ik moe.)' : ''}` };
  }
  return null;
}
