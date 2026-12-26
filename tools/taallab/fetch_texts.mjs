// Builds static/taallab/dict/texts.json: the offline fallback texts for "Zoek een tekst". Each one is a few whole
// paragraphs of an nl.wikipedia article that passes the filters of assets/js/taallab/core/textsrc.js, with a
// permanent link (oldid), the authors' history link and the licence (CC BY-SA 4.0).
//
//   node tools/taallab/fetch_texts.mjs [--out static/taallab/dict/texts.json]
//
// Slow on purpose (one request every ~3 s, waiting when the API asks) and with a User-Agent, as the Wikimedia API rules ask.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractParams, firstRevParams, userParams, apiUrl, cleanParagraphs, takeLength, creationSigns, attribution, wordCount, EXCLUDE_TEMPLATES, MIN_WORDS } from '../../assets/js/taallab/core/textsrc.js';

const OUT = resolve(process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'static/taallab/dict/texts.json');
const UA = 'TaallabFallbackBuilder/1.0 (static learning page; one-off build script)';
// Subjects from the Dutch-speaking area: the articles are more likely to have been written in Dutch. Every one is
// still checked like any other text.
const TITLES = ['Goudse kaas', 'Elfstedentocht', 'Afsluitdijk', 'Stroopwafel', 'Deltawerken', 'Koningsdag', 'Hagelslag', 'Waddenzee', 'Sinterklaasfeest', 'Hunebed', 'Windmolen', 'Erwtensoep', 'Delfts aardewerk', 'Fiets'];
const TARGET = 200;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(params, tries = 4) {
  await sleep(3000);
  const r = await fetch(apiUrl(params).replace('&origin=*', ''), { headers: { 'User-Agent': UA } });
  if (r.status === 429 && tries > 0) {
    const wait = Number(r.headers.get('retry-after')) || 60;
    console.log(`  (rate limited, waiting ${wait} s)`);
    await sleep(wait * 1000);
    return get(params, tries - 1);
  }
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
}

const out = [];
for (const title of TITLES) {
  const s = await get({ action: 'query', titles: title, prop: 'info|templates', tltemplates: EXCLUDE_TEMPLATES.map((t) => `Sjabloon:${t}`).join('|'), format: 'json', formatversion: 2 });
  const p = s.query.pages[0];
  if (p.missing) { console.log(`- ${title}: missing`); continue; }
  if (p.templates?.length) { console.log(`- ${title}: excluded template ${p.templates.map((t) => t.title).join(', ')}`); continue; }
  const e = (await get(extractParams(p.pageid))).query.pages[0];
  if (e.pageprops && 'disambiguation' in e.pageprops) { console.log(`- ${title}: disambiguation`); continue; }
  if (wordCount(e.extract) < MIN_WORDS) { console.log(`- ${title}: too short`); continue; }
  const rev = (await get(firstRevParams(p.pageid))).query.pages[0].revisions[0];
  const u = (await get(userParams(rev.user))).query.users?.[0];
  const signs = creationSigns(rev, u?.groups || []);
  if (signs.translated || signs.bot) { console.log(`- ${title}: ${signs.why.join('; ')}`); continue; }
  const paras = takeLength(cleanParagraphs(e.extract), TARGET);
  if (!paras.length) { console.log(`- ${title}: no clean paragraphs`); continue; }
  const src = attribution(e, e.lastrevid);
  out.push({ id: `wp-${p.pageid}-${e.lastrevid}`, title: e.title, text: paras.join('\n\n'), words: wordCount(paras.join(' ')), src: { ...src, created: rev.timestamp, firstEditor: rev.user, fetched: new Date().toISOString().slice(0, 10) } });
  console.log(`+ ${title}: ${out.at(-1).words} words, first edit ${rev.timestamp} by ${rev.user}`);
}
writeFileSync(OUT, JSON.stringify({ note: 'Paragraphs from nl.wikipedia, CC BY-SA 4.0; authors: see each history link. Filters: assets/js/taallab/core/textsrc.js.', texts: out }, null, 1));
console.log(`${out.length} texts → ${OUT}`);
