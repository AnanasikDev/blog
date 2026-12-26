// Taallab — the dictionary: small JSON shards fetched when needed, kept in memory (and by the service worker).
//
//   const d = createDict({ load: (path) => fetch(base + path).then((r) => r.json()) })
//   await d.entries('huis')     → [{ w, p, g[], a, pl[], dim[], v{}, ipa, au[], fr, tx[], x[], fm }]
//   await d.analyses('huizen')  → [['huis', 'pl']]
//   await d.has('opbellen')     → true
//   await d.near('schrijfen')   → ['schrijven', ...]
//   await d.english('pay')      → [['betalen', 'to give money ...'], 'afrekenen', ...]
//   d.coreOf('huizen')          → [{ l: 'huis', p: 'noun', c: 'pl', a: '' }] from the preloaded frequent-word index
// Data comes from Wiktionary, Tatoeba and FrequencyWords: see meta.json "sources" and tools/taallab/README.md.

import { fold, norm } from './core/text.js';
import { nearest } from './core/validate.js';

// Windows cannot have files named con, prn, aux, nul: build_dict.py writes those shards as con_.json etc.
const RESERVED = new Set(['con', 'prn', 'aux', 'nul']);

export function createDict({ load }) {
  let meta = null, metaP = null, core = null, coreP = null, rank = null;
  const shards = new Map(); // `${sub}/${key}` → Promise<object>
  const shardSets = {};

  async function getMeta() {
    if (meta) return meta;
    metaP = metaP || load('meta.json').then((m) => {
      meta = m;
      for (const [sub, keys] of Object.entries(m.shards)) shardSets[sub] = new Set(keys);
      return m;
    });
    return metaP;
  }

  function keyFor(sub, word) {
    const f = fold(word).replace(/[^a-z]/g, '');
    const set = shardSets[sub];
    const k3 = f.slice(0, 3), k2 = f.slice(0, 2);
    if (k3.length === 3 && set.has(k3)) return k3;
    if (k2.length === 2 && set.has(k2)) return k2;
    const pad = (k2 + '__').slice(0, 2);
    if (set.has(pad)) return pad;
    const p3 = (k3 + '___').slice(0, 3);
    if (set.has(p3)) return p3;
    return set.has('_') ? '_' : null;
  }

  async function shard(sub, word) {
    await getMeta();
    const k = keyFor(sub, word);
    if (!k) return {};
    const id = `${sub}/${k}`;
    if (!shards.has(id)) {
      const p = load(`${sub}/${RESERVED.has(k) ? k + '_' : k}.json`).catch((err) => { shards.delete(id); throw err; });
      shards.set(id, p);
    }
    return shards.get(id);
  }

  const lower = (w) => norm(w);

  async function entries(word) {
    const w = String(word || '').trim();
    if (!w) return [];
    const s = await shard('e', w);
    return s[w] || s[lower(w)] || [];
  }

  async function analyses(word) {
    const w = lower(word);
    if (!w) return [];
    const s = await shard('f', w);
    return s[w] || [];
  }

  async function has(word) {
    return (await entries(word)).length > 0;
  }

  // All forms of a lemma with their codes: { huizen: 'pl', huisje: 'dim' }
  function formsOf(entry) {
    const out = {};
    if (!entry) return out;
    for (const part of (entry.fm || '').split('|')) {
      if (!part) continue;
      const i = part.lastIndexOf(':');
      out[part.slice(0, i)] = part.slice(i + 1);
    }
    return out;
  }

  // Suggestions for a word that is not in the dictionary: same first letters, edit distance ≤ 2.
  async function near(word) {
    const w = lower(word);
    if (w.length < 3) return [];
    const [se, sf] = await Promise.all([shard('e', w), shard('f', w)]);
    const keys = [...Object.keys(se), ...Object.keys(sf)];
    // typos in the first letters land in another shard: also try the shard of the word with one letter less
    const out = nearest(w, keys, w.length > 6 ? 2 : 1);
    if (out.length < 2 && w.length > 4) {
      const alt = w.slice(0, 2) + w.slice(3);
      const s2 = await shard('e', alt);
      for (const k of nearest(w, Object.keys(s2), 2)) if (!out.includes(k)) out.push(k);
    }
    return out.slice(0, 4);
  }

  async function english(word) {
    const w = lower(word).replace(/^to\s+/, '');
    const s = await shard('en', w);
    return s[w] || s[`to ${w}`] || [];
  }

  // ---- core: the 20,000 most frequent word forms, loaded once for instant colouring --------------------

  async function loadCore() {
    if (core) return core;
    coreP = coreP || load('core.json').then((c) => {
      core = c;
      // core.json lists the forms most frequent first: the position is the frequency rank
      let i = 0;
      rank = new Map();
      for (const k of Object.keys(c)) rank.set(k, i++);
      return c;
    });
    return coreP;
  }

  function coreOf(word) {
    if (!core) return null;
    const v = core[lower(word)];
    if (!v) return null;
    return v.split('|').map((x) => {
      const [l, p, c, a] = x.split(':');
      return a === undefined ? { l, p, c: '', a: c } : { l, p, c, a };
    });
  }

  // Sync facts for check.js about words already fetched: call prepare(words) first.
  const prepared = new Map();
  async function prepare(words) {
    await Promise.all(words.filter(Boolean).map(async (w) => {
      const k = lower(w);
      if (prepared.has(k)) return;
      const an = await analyses(k);
      const es = await entries(k);
      const list = an.map(([l, c]) => ({ l, c, tags: codeTags(c) }));
      for (const e of es) list.push({ l: e.w, c: '', tags: [], pos: e.p, g: e.g?.[0] });
      // glosses of the lemmas, for "vergoten = form of vergieten (to shed)"
      for (const a of list) {
        if (!a.g) { const le = await entries(a.l); a.g = le[0]?.g?.[0]; a.pos = a.pos || le[0]?.p; }
      }
      prepared.set(k, list);
    }));
    return lex;
  }
  const lex = { analyses: (w) => prepared.get(lower(w)) || [] };

  const rankOf = (word) => (rank ? rank.get(lower(word)) ?? Infinity : Infinity);

  return { getMeta, entries, analyses, has, near, english, formsOf, loadCore, coreOf, rankOf, prepare, lex, keyFor, shard };
}

// Form codes (build_dict.py) back to the tags check.js understands.
export function codeTags(c) {
  return {
    pp: ['participle', 'past'], past: ['past', 'singular'], pastPl: ['past', 'plural'], pres1: ['present', 'first-person', 'singular'],
    pres2: ['present', 'second-person', 'singular'], pres3: ['present', 'third-person', 'singular'], presPl: ['present', 'plural'],
    inf: ['infinitive'], pl: ['plural'], dim: ['diminutive'], dimPl: ['diminutive', 'plural'], comp: ['comparative'], sup: ['superlative'],
    adjE: ['attributive'], imp: ['imperative'],
  }[c] || [];
}

export const CODE_NAMES = {
  pp: { nl: 'voltooid deelwoord', en: 'past participle' }, past: { nl: 'verleden tijd', en: 'past tense' },
  pastPl: { nl: 'verleden tijd meervoud', en: 'past plural' }, pres1: { nl: 'ik-vorm', en: 'I-form' },
  pres2: { nl: 'jij-vorm', en: 'you-form' }, pres3: { nl: 'hij-vorm', en: 'he-form' }, presPl: { nl: 'meervoud', en: 'plural' },
  inf: { nl: 'hele werkwoord', en: 'infinitive' }, pl: { nl: 'meervoud', en: 'plural' }, dim: { nl: 'verkleinwoord', en: 'diminutive' },
  dimPl: { nl: 'verkleinwoord meervoud', en: 'diminutive plural' }, comp: { nl: 'vergrotende trap', en: 'comparative' },
  sup: { nl: 'overtreffende trap', en: 'superlative' }, adjE: { nl: 'met -e', en: 'with -e' }, imp: { nl: 'gebiedende wijs', en: 'imperative' },
  compE: { nl: 'vergrotende trap met -e', en: 'comparative with -e' }, supE: { nl: 'overtreffende trap met -e', en: 'superlative with -e' },
  prp: { nl: 'onvoltooid deelwoord', en: 'present participle' }, alt: { nl: 'andere spelling', en: 'other spelling' },
};
