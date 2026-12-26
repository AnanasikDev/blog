// Taallab — the word bank's data model, skills and migrations. No DOM: tested in Node.
//
// An entry is one thing you learn: a word, a chunk ("in ieder geval"), a reaction ("laat maar") or a sentence.
//   { id, nl, lemma, kind, pos, tr, art, pl, dim, vf, ctx[], own[], img, draw, audio, memory, emotion, funny,
//     tags[], list, source, importKey, notes, created, updated, skills{}, stats{}, deleted }
// Skills are scheduled separately (see fsrs.js): a word can be strong in meaning and weak in forms.

import { newCard } from './fsrs.js';
import { norm, hash } from './text.js';

export const SCHEMA = 2;

export const KINDS = ['word', 'chunk', 'reaction', 'sentence'];

export const SKILLS = {
  meaning: { nl: 'betekenis', en: 'meaning' },
  artpl: { nl: 'de/het en meervoud', en: 'article & plural' },
  forms: { nl: 'vormen', en: 'forms' },
  ear: { nl: 'herkennen op gehoor', en: 'by ear' },
  use: { nl: 'zelf gebruiken', en: 'use in a sentence' },
};

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Which skills make sense for this entry.
export function skillsFor(e) {
  const s = ['meaning', 'use'];
  if (e.pos === 'noun' && (e.art || e.pl)) s.push('artpl');
  if ((e.pos === 'verb' && e.vf && (e.vf.pp || e.vf.ps)) || (e.pos === 'adj' && e.vf && e.vf.comp)) s.push('forms');
  s.push('ear');
  return s;
}

// New skills start staggered: meaning first, production and forms a bit later, by ear after that.
const STAGGER = { meaning: 0, use: 0, artpl: 1, forms: 1, ear: 2 };

export function ensureSkills(e, now = Date.now()) {
  e.skills = e.skills || {};
  for (const s of skillsFor(e)) {
    if (!e.skills[s]) e.skills[s] = { ...newCard(now), due: now + STAGGER[s] * 3600000 };
  }
  return e;
}

// Splits "de hond" into article + word; keeps "het" alone as is.
export function splitArticle(text) {
  const m = norm(text).match(/^(de|het|de\/het)\s+(.+)$/);
  return m ? { art: m[1], word: m[2] } : { art: '', word: norm(text) };
}

export function guessKind(nl) {
  const n = norm(nl).replace(/^(de|het)\s+/, '');
  const words = n.split(/\s+/).filter(Boolean);
  if (words.length === 1) return 'word';
  if (/[.!?]$/.test(String(nl).trim()) && words.length >= 4) return 'sentence';
  return 'chunk';
}

// A new entry with defaults. Fields given win.
export function makeEntry(fields = {}, now = Date.now()) {
  const nl = String(fields.nl ?? '').trim();
  const { art, word } = splitArticle(nl);
  const e = {
    id: newId(),
    nl,
    lemma: fields.lemma ?? (word || null),
    kind: fields.kind || guessKind(nl),
    pos: '',
    tr: '',
    art: art || '',
    pl: '',
    dim: '',
    vf: null,
    ctx: [],
    own: [],
    img: null, draw: null, audio: null,
    memory: '', emotion: '', funny: '',
    tags: [],
    list: 'main',
    source: '',
    importKey: null,
    notes: '',
    created: now,
    updated: now,
    skills: {},
    stats: { right: 0, wrong: 0, guessed: 0, lastWrong: 0, errors: {} },
    seen: [],
    deleted: 0,
    ...fields,
  };
  if (art && !fields.art) e.art = art;
  return ensureSkills(e, now);
}

// Context: where you met it. src: { type: 'video'|'text'|'import'|'manual'|'dict', ref, title, url, t }
export function addContext(e, text, src = {}, now = Date.now()) {
  const t = String(text || '').trim();
  if (!t) return e;
  e.ctx = e.ctx || [];
  if (!e.ctx.some((c) => norm(c.text) === norm(t))) e.ctx.push({ text: t, src, added: now });
  e.updated = now;
  return e;
}

// Identity for "the same word": lemma (or text) + kind. Used for duplicates and merges.
export const dupKey = (e) => `${e.kind}:${norm(e.lemma || splitArticle(e.nl).word)}`;

// Merges b into a (a keeps its id and schedule; the stronger state per skill wins; lists are joined).
export function mergeEntries(a, b, now = Date.now()) {
  const m = { ...a };
  for (const k of ['tr', 'pos', 'art', 'pl', 'dim', 'memory', 'emotion', 'funny', 'notes', 'img', 'draw', 'audio', 'source']) {
    if (!m[k] && b[k]) m[k] = b[k];
  }
  if (b.tr && a.tr && norm(a.tr) !== norm(b.tr) && !norm(a.tr).includes(norm(b.tr))) m.tr = `${a.tr}; ${b.tr}`;
  if (!m.vf && b.vf) m.vf = b.vf;
  m.ctx = [...(a.ctx || [])];
  for (const c of b.ctx || []) if (!m.ctx.some((x) => norm(x.text) === norm(c.text))) m.ctx.push(c);
  m.own = [...new Set([...(a.own || []), ...(b.own || [])])];
  m.tags = [...new Set([...(a.tags || []), ...(b.tags || [])])];
  m.skills = { ...(b.skills || {}), ...(a.skills || {}) };
  for (const [s, c] of Object.entries(b.skills || {})) {
    const ac = a.skills?.[s];
    if (ac && c && (c.reps || 0) > (ac.reps || 0)) m.skills[s] = c;
  }
  const sa = a.stats || {}, sb = b.stats || {};
  m.stats = {
    right: (sa.right || 0) + (sb.right || 0),
    wrong: (sa.wrong || 0) + (sb.wrong || 0),
    guessed: (sa.guessed || 0) + (sb.guessed || 0),
    lastWrong: Math.max(sa.lastWrong || 0, sb.lastWrong || 0),
    errors: { ...(sb.errors || {}) },
  };
  for (const [k, v] of Object.entries(sa.errors || {})) m.stats.errors[k] = (m.stats.errors[k] || 0) + v;
  m.updated = now;
  return ensureSkills(m, now);
}

// Stable key for an imported row, so importing the same file again updates instead of adding.
export function importKeyFor(source, row) {
  if (row.guid) return `guid:${row.guid}`;
  return `${source}:${hash(norm(row.nl) + '|' + norm(row.tr || ''))}`;
}

// ---- filters used by the bank --------------------------------------------------------------------------

const WEEK = 7 * 86400000;
export const FILTERS = {
  all: { nl: 'alles', en: 'all', test: () => true },
  noArticle: { nl: 'nog geen de/het', en: 'no article yet', test: (e) => e.pos === 'noun' && !e.art },
  noForms: { nl: 'geen werkwoordsvormen', en: 'no verb forms', test: (e) => e.pos === 'verb' && !(e.vf && e.vf.pp) },
  noAudio: { nl: 'geen eigen audio', en: 'no own audio', test: (e) => !e.audio },
  oftenWrong: { nl: 'vaak fout', en: 'often wrong', test: (e) => (e.stats?.wrong || 0) >= 3 && (e.stats.wrong / Math.max(1, e.stats.wrong + e.stats.right)) >= 0.34 },
  thisWeek: { nl: 'deze week toegevoegd', en: 'added this week', test: (e, now = Date.now()) => now - e.created < WEEK },
  noTranslation: { nl: 'zonder vertaling', en: 'no translation', test: (e) => !e.tr },
};

// ---- migrations ------------------------------------------------------------------------------------------
// Each step takes an entry of version v-1 and returns version v. Unknown fields are kept, nothing is dropped.

const STEPS = {
  // 1 → 2: "ctx" was a single string, skills had no "use"; stats gained "errors".
  2: (e) => {
    const out = { ...e };
    if (typeof out.ctx === 'string') out.ctx = out.ctx ? [{ text: out.ctx, src: { type: 'manual' }, added: out.created || 0 }] : [];
    out.ctx = out.ctx || [];
    out.stats = { right: 0, wrong: 0, guessed: 0, lastWrong: 0, errors: {}, ...(out.stats || {}) };
    out.seen = out.seen || [];
    out.list = out.list || 'main';
    return out;
  },
};

export function migrateEntry(e, from) {
  let out = e;
  for (let v = (from || 1) + 1; v <= SCHEMA; v++) if (STEPS[v]) out = STEPS[v](out);
  return ensureSkills(out, out.created || Date.now());
}
