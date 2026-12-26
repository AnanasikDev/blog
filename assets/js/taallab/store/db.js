// Taallab — IndexedDB, the browser's database for this site. Everything you save lives here, on this device:
//   entries  the word bank            log    reviews, answers and errors (for progress)
//   media    pictures, drawings, recordings (as files)
//   texts    texts you read            kv     settings, lists, backup date
// Clearing site data (cookies and site data for this site) deletes it: make backups (Meer → Back-up).
// Database upgrades only add stores; they never delete your data.

const NAME = 'taallab';
const VERSION = 1;

let dbp = null;

export function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      // version 1
      if (ev.oldVersion < 1) {
        const en = db.createObjectStore('entries', { keyPath: 'id' });
        en.createIndex('importKey', 'importKey', { unique: false });
        const log = db.createObjectStore('log', { keyPath: 'n', autoIncrement: true });
        log.createIndex('t', 't');
        log.createIndex('kind', 'kind');
        db.createObjectStore('media', { keyPath: 'id' });
        db.createObjectStore('texts', { keyPath: 'id' });
        db.createObjectStore('kv');
      }
      // later versions: add stores or indexes here, never delete
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close(); // another tab upgrades: let it
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('De database is in een ander tabblad open. Sluit andere Taallab-tabbladen.'));
  });
  return dbp;
}

const done = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

async function store(name, mode = 'readonly') {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}

export const get = async (s, key) => done((await store(s)).get(key));
export const getAll = async (s) => done((await store(s)).getAll());
export const put = async (s, value, key) => done((await store(s, 'readwrite')).put(value, key));
export const del = async (s, key) => done((await store(s, 'readwrite')).delete(key));
export const clearStore = async (s) => done((await store(s, 'readwrite')).clear());
export const count = async (s) => done((await store(s)).count());

export async function putMany(s, values) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(s, 'readwrite');
    const os = tx.objectStore(s);
    for (const v of values) os.put(v);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function kvAll() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out = {};
    const req = db.transaction('kv').objectStore('kv').openCursor();
    req.onsuccess = () => { const c = req.result; if (c) { out[c.key] = c.value; c.continue(); } else resolve(out); };
    req.onerror = () => reject(req.error);
  });
}

// Log records since a time (newest last)
export async function logSince(t = 0) {
  const s = await store('log');
  return done(s.index('t').getAll(IDBKeyRange.lowerBound(t)));
}

// Replaces everything (restore from backup) in one transaction: all or nothing.
export async function replaceAll({ entries, log, kv, texts, media }) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['entries', 'log', 'kv', 'texts', 'media'], 'readwrite');
    for (const s of ['entries', 'log', 'kv', 'texts', 'media']) tx.objectStore(s).clear();
    for (const e of entries) tx.objectStore('entries').put(e);
    for (const l of log) { const r = { ...l }; delete r.n; tx.objectStore('log').put(r); }
    for (const [k, v] of Object.entries(kv)) tx.objectStore('kv').put(v, k);
    for (const t of texts) tx.objectStore('texts').put(t);
    for (const m of media) tx.objectStore('media').put(m);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Herstellen afgebroken; er is niets veranderd.'));
  });
}
