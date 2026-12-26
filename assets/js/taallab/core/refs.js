// Taallab — references for every grammar rule and tip the app shows. Each rule names its source; the app links it.
// ANS = Algemene Nederlandse Spraakkunst, online edition by the Instituut voor de Nederlandse Taal (e-ans.ivdnt.org).
// Every link below was opened and read while writing the rule texts (December 2026).

const ANS = 'https://e-ans.ivdnt.org/topics/pid/';

export const REFS = {
  presens: { sec: 'ANS 2.3.2.8.ii', pid: 'ans0203020802lingtopic', nl: 'Tegenwoordige tijd: stam, stam + t, hele werkwoord', en: 'Present tense: stem, stem + t, infinitive' },
  stam: { sec: 'ANS 2.3.2.3', pid: 'ans02030203lingtopic', nl: 'De stam en de spelling van de stam', en: 'The stem and how it is spelled' },
  pp: { sec: 'ANS 2.3.2.7', pid: 'ans02030207lingtopic', nl: 'Het voltooid deelwoord (ge-, -t/-d, scheidbaar)', en: 'The past participle' },
  imperfectum: { sec: 'ANS 2.3.2.8.iii', pid: 'ans0203020803lingtopic', nl: 'De verleden tijd', en: 'The simple past' },
  kofschip: { sec: 'ANS 1.4.5.1', pid: 'topic-15820319481616995', nl: '’t kofschip: -te/-de en -t/-d', en: '’t kofschip: -te/-de and -t/-d' },
  irregular: { sec: 'ANS 2.3.5', pid: 'ans020305lingtopic', nl: 'Lijsten van onregelmatige werkwoorden', en: 'Lists of irregular verbs' },
  auxZijn: { sec: 'ANS 2.3.2.8.iv.a', pid: 'ans020302080401lingtopic', nl: 'Voltooide tijd met zijn', en: 'Perfect with zijn' },
  auxHebben: { sec: 'ANS 2.3.2.8.iv.b', pid: 'ans020302080402lingtopic', nl: 'Voltooide tijd met hebben', en: 'Perfect with hebben' },
  auxBoth: { sec: 'ANS 2.3.2.8.iv.c', pid: 'ans020302080403lingtopic', nl: 'Werkwoorden met hebben én zijn', en: 'Verbs with both hebben and zijn' },
  pron2: { sec: 'ANS 5.2.4.1', pid: 'ans05020401lingtopic', nl: 'jij, je, u, jullie', en: 'Second-person pronouns' },
  hebben: { sec: 'ANS 2.3.6.1', pid: 'ans02030601lingtopic', nl: 'hebben', en: 'hebben' },
  kunnen: { sec: 'ANS 2.3.6.2', pid: 'ans02030602lingtopic', nl: 'kunnen', en: 'kunnen' },
  mogen: { sec: 'ANS 2.3.6.3', pid: 'ans02030603lingtopic', nl: 'mogen', en: 'mogen' },
  willen: { sec: 'ANS 2.3.6.4', pid: 'ans02030604lingtopic', nl: 'willen', en: 'willen' },
  zijn: { sec: 'ANS 2.3.6.5', pid: 'ans02030605lingtopic', nl: 'zijn', en: 'zijn' },
  zullen: { sec: 'ANS 2.3.6.6', pid: 'ans02030606lingtopic', nl: 'zullen', en: 'zullen' },
  genusInl: { sec: 'ANS 3.3.1', pid: 'ans030301lingtopic', nl: 'Genus: alleen bij enkelvoudige zelfstandige naamwoorden', en: 'Gender: only for singular nouns' },
  genus: { sec: 'ANS 3.3.2.1', pid: 'ans03030201lingtopic', nl: 'De- en het-woorden: ongeveer 75% de, 25% het', en: 'de- and het-words: about 75% de, 25% het' },
  deVorm: { sec: 'ANS 3.3.2.2.i', pid: 'ans0303020201lingtopic', nl: 'Meestal de-woorden: vormen', en: 'Mostly de-words: forms' },
  deBetekenis: { sec: 'ANS 3.3.2.2.ii', pid: 'ans0303020202lingtopic', nl: 'Meestal de-woorden: betekenissen', en: 'Mostly de-words: meanings' },
  hetVorm: { sec: 'ANS 3.3.2.3.i', pid: 'ans0303020301lingtopic', nl: 'Het-woorden: vormen', en: 'het-words: forms' },
  hetBetekenis: { sec: 'ANS 3.3.2.3.ii', pid: 'ans0303020302lingtopic', nl: 'Het-woorden: betekenissen', en: 'het-words: meanings' },
  dehetBetekenis: { sec: 'ANS 3.3.2.4.i', pid: 'ans030302040103lingtopic', nl: 'De en het met een ander betekenis', en: 'de and het with different meanings' },
  dehetZelfde: { sec: 'ANS 3.3.2.4.ii', pid: 'ans0303020402lingtopic', nl: 'De en het zonder betekenisverschil', en: 'de and het, same meaning' },
  adjE: { sec: 'ANS 6.2.1.1', pid: 'topic-17931317753196533', nl: 'Buigings-e: de basisregel', en: 'Adjective -e: the basic rule' },
  adjGeenE: { sec: 'ANS 6.2.1.2', pid: 'topic-10253947196316076', nl: 'Bijvoeglijke naamwoorden die nooit -e krijgen', en: 'Adjectives that never take -e' },
  adjVariatie: { sec: 'ANS 6.2.1.3', pid: 'topic-14757410035459265', nl: 'Variatie in de buigings-e', en: 'Variation in the -e' },
  trappen: { sec: 'ANS 6.2.4.1.1', pid: 'topic-15329066002785769', nl: 'Vergrotende en overtreffende trap', en: 'Comparative and superlative' },
  aanwijzend: { sec: 'ANS 5.6.2', pid: 'ans050602lingtopic', nl: 'deze/dit, die/dat', en: 'deze/dit, die/dat' },
  betrekkelijk: { sec: 'ANS 5.8.3.1', pid: 'ans05080301lingtopic', nl: 'die/dat na een de- of het-woord', en: 'die/dat after a de- or het-word' },
  bezittelijk: { sec: 'ANS 5.5.5.1', pid: 'ans05050501lingtopic', nl: 'ons/onze', en: 'ons/onze' },
  elk: { sec: 'ANS 5.9.2.3.i', pid: 'ans0509020301lingtopic', nl: 'elk/elke, ieder/iedere', en: 'elk/elke, ieder/iedere' },
  welk: { sec: 'ANS 5.7.3.1', pid: 'ans05070301lingtopic', nl: 'welk/welke', en: 'welk/welke' },
  verwijzen: { sec: 'ANS 5.2.5.2.1', pid: 'ans0502050201lingtopic', nl: 'hij/hem/het voor dingen', en: 'hij/hem/het for things' },
  hetVerwijst: { sec: 'ANS 5.2.5.2.2', pid: 'ans0502050202lingtopic', nl: 'Het gebruik van het', en: 'Uses of het' },
  plaats2: { sec: 'ANS 21.2.2.1', pid: 'ans21020201lingtopic', nl: 'Mededelende zin: persoonsvorm op plaats 2', en: 'Statement: finite verb second' },
  vraag: { sec: 'ANS 21.2.3.1', pid: 'ans21020301lingtopic', nl: 'Ja/nee-vraag: persoonsvorm eerst', en: 'Yes/no question: finite verb first' },
  bijzin: { sec: 'ANS 21.2.4.1', pid: 'ans21020401lingtopic', nl: 'Bijzin: persoonsvorm achteraan', en: 'Subordinate clause: finite verb last' },
  eerstePlaats: { sec: 'ANS 21.3.1.1', pid: 'ans21030101lingtopic', nl: 'Wat op de eerste plaats kan staan (ook een bijzin)', en: 'What can stand in first position (also a clause)' },
};

export const refUrl = (id) => (REFS[id] ? ANS + REFS[id].pid : null);

// { id, label, url } for rendering a link
export function ref(id, lang = 'nl') {
  const r = REFS[id];
  if (!r) return null;
  return { id, label: `${r.sec} · ${lang === 'en' ? r.en : r.nl}`, short: r.sec, url: ANS + r.pid };
}

// External links for a word (dictionaries we may link to but not copy from).
export const WORD_LINKS = (w) => [
  { label: 'Woordenlijst (Taalunie)', url: `https://woordenlijst.org/zoeken/?q=${encodeURIComponent(w)}` },
  { label: 'nl.wiktionary', url: `https://nl.wiktionary.org/wiki/${encodeURIComponent(w)}` },
  { label: 'en.wiktionary', url: `https://en.wiktionary.org/wiki/${encodeURIComponent(w)}#Dutch` },
];
