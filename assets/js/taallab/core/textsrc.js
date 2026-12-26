// Taallab — finding a Dutch text online: the checks, without the network. Used by views/texts.js (in the browser)
// and tools/taallab/fetch_texts.mjs (the fallback list), so both apply the same filters.
//
// Source: nl.wikipedia via its public API (CORS with origin=*). Licence CC BY-SA 4.0: title, link, authors (history)
// and licence are shown with every text. Filters:
//   - search excludes pages with the templates Beginnetje (stub), Vertalen (asks for translation help), Zwakke
//     vertaling (weak translation from English), Wiu (needs work) and Dp (disambiguation), and pages under MIN_WORDS;
//   - the first revision must not carry a Content Translation tag (contenttranslation, contenttranslation-v2,
//     sectiontranslation …) or an edit summary that speaks of translating, and must not be made by a bot account.
// Passing these filters is not proof that a text was written in Dutch: the app says "no sign of translation found".

export const WIKI_API = 'https://nl.wikipedia.org/w/api.php';
export const WIKI_HOST = 'nl.wikipedia.org';
export const LICENCE = { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.nl' };
export const EXCLUDE_TEMPLATES = ['Beginnetje', 'Vertalen', 'Zwakke vertaling', 'Wiu', 'Dp'];
export const MIN_WORDS = 250;

// articletopic: keywords of the search engine (each checked against nl.wikipedia: an unknown one gives a warning)
export const TOPICS = [
  ['', 'alles', 'anything'],
  ['history', 'geschiedenis', 'history'],
  ['geographical', 'plaatsen en landen', 'places'],
  ['food-and-drink', 'eten en drinken', 'food and drink'],
  ['sports', 'sport', 'sport'],
  ['music', 'muziek', 'music'],
  ['visual-arts', 'kunst', 'art'],
  ['literature', 'boeken', 'books'],
  ['films', 'film', 'film'],
  ['technology', 'techniek', 'technology'],
  ['transportation', 'verkeer en vervoer', 'transport'],
  ['earth-and-environment', 'natuur en milieu', 'nature'],
  ['space', 'ruimte', 'space'],
  ['medicine-and-health', 'gezondheid', 'health'],
  ['society', 'samenleving', 'society'],
];

export function searchParams({ topic = '', offset = 0 } = {}) {
  const q = [topic ? `articletopic:${topic}` : '', ...EXCLUDE_TEMPLATES.map((t) => `-hastemplate:"${t}"`), '-intitle:Lijst'].filter(Boolean).join(' ');
  return { action: 'query', list: 'search', srsearch: q, srsort: 'random', srlimit: 20, srnamespace: 0, srprop: 'wordcount', sroffset: offset, format: 'json', formatversion: 2, origin: '*' };
}
export const extractParams = (pageid) => ({ action: 'query', pageids: pageid, prop: 'extracts|info|pageprops', explaintext: 1, exsectionformat: 'wiki', inprop: 'url', format: 'json', formatversion: 2, origin: '*' });
export const firstRevParams = (pageid) => ({ action: 'query', pageids: pageid, prop: 'revisions', rvdir: 'newer', rvlimit: 1, rvprop: 'user|comment|tags|timestamp', format: 'json', formatversion: 2, origin: '*' });
export const userParams = (user) => ({ action: 'query', list: 'users', ususers: user, usprop: 'groups', format: 'json', formatversion: 2, origin: '*' });
export const apiUrl = (params) => `${WIKI_API}?${new URLSearchParams(params)}`;

const CT_TAG = /translation/i;
const TRANSLATE_WORDS = /vertaa?l|translat|overgenomen|uit het (engels|duits|frans)|from (en|de|fr)\b|\b(en|de|fr)\.wikipedia|[[:](en|de|fr):/i;
// A sign that the article started as a translation or was made by a bot. Returns { translated, bot, why }.
export function creationSigns(rev, groups = []) {
  const tags = rev?.tags || [];
  const why = [];
  const translated = tags.some((t) => CT_TAG.test(t)) || TRANSLATE_WORDS.test(rev?.comment || '');
  if (tags.some((t) => CT_TAG.test(t))) why.push(`tag ${tags.filter((t) => CT_TAG.test(t)).join(', ')}`);
  if (TRANSLATE_WORDS.test(rev?.comment || '')) why.push(`summary "${rev.comment}"`);
  const bot = groups.includes('bot') || /bot$|bot\b/i.test(rev?.user || '');
  if (bot) why.push(`made by ${rev.user}`);
  return { translated, bot, why };
}

// Plain text with "== Kop ==" lines → clean whole paragraphs: no headings, lists, tables, captions, formulas,
// coordinates or reference debris. A paragraph must be at least 2 sentences and end with . ! or ?.
const STOP_SECTIONS = /^(zie ook|externe links?|bronnen?|referenties|noten|literatuur|bronvermelding|voetnoten|discografie|filmografie|bibliografie|lijst)/i;
export function cleanParagraphs(extract) {
  const out = [];
  let skip = false;
  for (const raw of String(extract || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const head = line.match(/^=+\s*(.*?)\s*=+$/);
    if (head) { skip = STOP_SECTIONS.test(head[1]); continue; }
    if (skip) continue;
    if (!/[.!?]["”’)]?$/.test(line)) continue;              // lists, captions, table rows
    if (!/^[\p{Lu}\d"“'‘(]/u.test(line)) continue;            // the rest of a list item or a cut sentence
    if (/[{}|\\^_]|\[\d+\]|https?:/.test(line)) continue;     // markup, formulas, refs
    if ((line.match(/\d/g) || []).length > line.length * 0.12) continue; // number-heavy (results, data)
    if ((line.match(/\(/g) || []).length > 3) continue;
    if (/\bIPA\b|[\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}]/u.test(line)) continue; // pronunciation, other scripts
    const words = line.split(/\s+/).length;
    const sents = line.split(/(?<=[.!?])\s+(?=[A-Z"“'‘(])/).length;
    if (words < 12 || sents < 2) continue;
    out.push(line.replace(/\s{2,}/g, ' '));
  }
  return out;
}

export const wordCount = (s) => (String(s).match(/[\p{L}\d'’-]+/gu) || []).length;

// Whole paragraphs from the start until the target length is reached; never cuts a paragraph. Returns the paragraphs
// whose total is closest to the target (at least one).
export function takeLength(paras, target) {
  let best = [], bestDiff = Infinity, acc = [], n = 0;
  for (const p of paras) {
    acc = [...acc, p];
    n += wordCount(p);
    const d = Math.abs(n - target);
    if (d < bestDiff) { best = acc; bestDiff = d; }
    if (n >= target) break;
  }
  return best;
}

// Difficulty estimate: share of words outside the 10,000 most frequent word forms (names left out), average sentence
// length, share of words in your word bank. Bands are an app heuristic, not a CEFR level, set so that they split
// encyclopedia texts (nearly all hard for a learner): "easier" means easier than most Wikipedia articles.
export function estimate(text, { rankOf = () => Infinity, known = () => false } = {}) {
  const sents = String(text).split(/(?<=[.!?])\s+/).filter(Boolean);
  let words = 0, rare = 0, knownN = 0, counted = 0;
  for (const s of sents) {
    const ws = s.match(/[\p{L}'’-]+/gu) || [];
    ws.forEach((w, i) => {
      words++;
      if (i > 0 && /^\p{Lu}/u.test(w)) return; // a name in the middle of a sentence
      counted++;
      if (rankOf(w.toLowerCase()) >= 10000) rare++;
      if (known(w.toLowerCase())) knownN++;
    });
  }
  const avgLen = sents.length ? words / sents.length : 0;
  const rarePct = counted ? Math.round((rare / counted) * 100) : 0;
  const knownPct = counted ? Math.round((knownN / counted) * 100) : 0;
  const band = rarePct <= 16 && avgLen <= 15 ? 'easy' : rarePct >= 22 || avgLen >= 21 ? 'hard' : 'mid';
  return { words, sentences: sents.length, avgLen: Math.round(avgLen * 10) / 10, rarePct, knownPct, band };
}
export const BANDS = { easy: ['makkelijker', 'easier'], mid: ['gemiddeld', 'medium'], hard: ['moeilijker', 'harder'] };

export function attribution(page, revid) {
  const title = page.title;
  const url = `https://${WIKI_HOST}/w/index.php?title=${encodeURIComponent(title.replace(/ /g, '_'))}&oldid=${revid || page.lastrevid}`;
  return { name: 'nl.wikipedia', title, url, page: page.fullurl || `https://${WIKI_HOST}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
    authors: `https://${WIKI_HOST}/w/index.php?title=${encodeURIComponent(title.replace(/ /g, '_'))}&action=history`,
    licence: LICENCE.name, licenceUrl: LICENCE.url, check: 'web' };
}

// News and other sites: links only (their texts may not be copied into the app). Paste what you read yourself.
export const LINK_SITES = [
  { name: 'NOS Nieuws', url: 'https://nos.nl/' },
  { name: 'NOS Jeugdjournaal', url: 'https://jeugdjournaal.nl/', note: ['eenvoudiger nieuws', 'simpler news'] },
  { name: 'VRT NWS', url: 'https://www.vrt.be/vrtnws/nl/' },
  { name: 'Wablieft', url: 'https://www.wablieft.be/', note: ['nieuws in duidelijke taal (België)', 'news in plain language (Belgium)'] },
  { name: 'WikiKids', url: 'https://wikikids.nl/', note: ['encyclopedie voor kinderen; geen API-toegang getest, daarom alleen een link', 'children’s encyclopedia; API access could not be tested, so a link only'] },
];
