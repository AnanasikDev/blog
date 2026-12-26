// Taallab — the word bank in memory, saved to IndexedDB (db.js) on every change.

import * as db from './db.js';
import { SCHEMA, migrateEntry, makeEntry, mergeEntries, dupKey, ensureSkills } from '../core/model.js';
import { norm } from '../core/text.js';

export const DEFAULT_SETTINGS = {
  lang: 'nl',
  hints: true,
  colors: { dehet: true, verbs: false, status: true, pos: false, order: false },
  audio: { external: null, rate: 1, voice: '' },
  daily: { limit: 20, newLimit: 8 },
  retention: 0.9,
};

export const DEFAULT_LISTS = [
  { id: 'main', name: 'Mijn woorden', mode: 'review' },
];

export async function createBank() {
  const listeners = new Set();
  const emit = (what) => listeners.forEach((fn) => { try { fn(what); } catch (e) { console.error(e); } });

  const kv = await db.kvAll();
  const settings = deepMerge(DEFAULT_SETTINGS, kv.settings || {});
  let lists = kv.lists || DEFAULT_LISTS.map((l) => ({ ...l }));
  const known = new Set(kv.known || []);
  const entries = new Map();

  // load and, when the data model changed, migrate (a copy of the old entries is kept first)
  let raw = await db.getAll('entries');
  const schema = kv.schema || (raw.length ? 1 : SCHEMA);
  if (schema < SCHEMA && raw.length) {
    await db.put('kv', { schema, at: Date.now(), entries: raw }, `snapshot:schema${schema}`);
    raw = raw.map((e) => migrateEntry(e, schema));
    await db.putMany('entries', raw);
  }
  if (kv.schema !== SCHEMA) await db.put('kv', SCHEMA, 'schema');
  for (const e of raw) entries.set(e.id, e);

  const byLemma = new Map(); // norm(lemma) → Set(id)
  const reindex = () => {
    byLemma.clear();
    for (const e of entries.values()) {
      if (e.deleted) continue;
      const k = norm(e.lemma || e.nl);
      if (!byLemma.has(k)) byLemma.set(k, new Set());
      byLemma.get(k).add(e.id);
    }
  };
  reindex();

  const bank = {
    settings, known,
    get lists() { return lists; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    all: () => [...entries.values()].filter((e) => !e.deleted),
    trash: () => [...entries.values()].filter((e) => e.deleted),
    get: (id) => entries.get(id),
    size: () => { let n = 0; for (const e of entries.values()) if (!e.deleted) n++; return n; },
    byLemma: (lemma) => [...(byLemma.get(norm(lemma)) || [])].map((id) => entries.get(id)),

    // 'learning' when in the bank, 'known' when marked known (or the bank entry is strong), else null
    statusOf(lemma) {
      const k = norm(lemma);
      const ids = byLemma.get(k);
      if (ids && ids.size) {
        for (const id of ids) {
          const e = entries.get(id);
          const m = e.skills?.meaning;
          if (m && m.st === 2 && m.s > 21) return 'known';
        }
        return 'learning';
      }
      return known.has(k) ? 'known' : null;
    },

    async save(e) {
      e.updated = Date.now();
      ensureSkills(e, e.updated);
      entries.set(e.id, e);
      await db.put('entries', e);
      reindex();
      emit('entries');
      return e;
    },

    async saveMany(list) {
      const now = Date.now();
      for (const e of list) { e.updated = e.updated || now; ensureSkills(e, now); entries.set(e.id, e); }
      await db.putMany('entries', list);
      reindex();
      emit('entries');
    },

    async add(fields) {
      const e = makeEntry(fields);
      return bank.save(e);
    },

    // Soft delete: entries go to the trash and come back with undo.
    async remove(ids) {
      const now = Date.now();
      const list = ids.map((id) => entries.get(id)).filter(Boolean).map((e) => ({ ...e, deleted: now }));
      await bank.saveMany(list);
      return () => bank.restore(ids);
    },
    async restore(ids) {
      await bank.saveMany(ids.map((id) => entries.get(id)).filter(Boolean).map((e) => ({ ...e, deleted: 0 })));
    },
    async purge(ids) {
      for (const id of ids) { entries.delete(id); await db.del('entries', id); }
      reindex();
      emit('entries');
    },

    async merge(keepId, otherIds) {
      let m = entries.get(keepId);
      for (const id of otherIds) m = mergeEntries(m, entries.get(id));
      await bank.save(m);
      await bank.remove(otherIds);
      return m;
    },

    duplicates() {
      const groups = new Map();
      for (const e of bank.all()) {
        const k = dupKey(e);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(e);
      }
      return [...groups.values()].filter((g) => g.length > 1);
    },

    async setKnown(lemma, on) {
      const k = norm(lemma);
      if (on) known.add(k); else known.delete(k);
      await db.put('kv', [...known], 'known');
      emit('known');
    },

    async saveSettings() { await db.put('kv', settings, 'settings'); emit('settings'); },
    async saveLists(next) { lists = next; await db.put('kv', lists, 'lists'); emit('lists'); },

    kvGet: (k) => db.get('kv', k),
    kvSet: (k, v) => db.put('kv', v, k),

    async log(rec) { await db.put('log', { t: Date.now(), ...rec }); emit('log'); },
    logSince: (t) => db.logSince(t),

    async putMedia(blob, name = '') {
      const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      await db.put('media', { id, type: blob.type, name, size: blob.size, blob, created: Date.now() });
      return id;
    },
    getMedia: (id) => db.get('media', id),
    delMedia: (id) => db.del('media', id),

    texts: () => db.getAll('texts'),
    saveText: (t) => db.put('texts', t),
    delText: (id) => db.del('texts', id),

    async reload() {
      const fresh = await db.getAll('entries');
      entries.clear();
      for (const e of fresh) entries.set(e.id, e);
      const k2 = await db.kvAll();
      Object.assign(settings, deepMerge(DEFAULT_SETTINGS, k2.settings || {}));
      lists = k2.lists || DEFAULT_LISTS.map((l) => ({ ...l }));
      known.clear(); for (const k of k2.known || []) known.add(k);
      reindex();
      emit('all');
    },
  };
  return bank;
}

function deepMerge(base, over) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? deepMerge(base[k], v) : v;
  }
  return out;
}
