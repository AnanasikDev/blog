// Drawing Lab — your imported models, kept in this browser: an IndexedDB database named "drawlab" with
// two stores, "models" (name, tags and settings of each model) and "files" (the original files, byte for
// byte). In Firefox it lives in your profile folder under storage/default/<this site>/idb; clearing this
// site's data (or cookies and site data) deletes it, so keep the original files or use Export.

const DB_NAME = 'drawlab';
let dbp = null;

function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('this browser has no IndexedDB')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('models')) d.createObjectStore('models', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('could not open the database'));
      req.onblocked = () => reject(new Error('the database is open in an older tab of this page; close it and reload'));
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('storage aborted (the disk or the browser’s quota may be full)'));
});
const result = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const fileKey = (id, path) => `${id}/${path}`;

export async function listModels() {
  const d = await db();
  const all = await result(d.transaction('models').objectStore('models').getAll());
  return all.sort((a, b) => (a.added || 0) - (b.added || 0));
}

// meta: { id, name, tags, format, main, files: [{ path, size }], … }; files: [{ path, blob }]
export async function putModel(meta, files) {
  const d = await db();
  const tx = d.transaction(['models', 'files'], 'readwrite');
  tx.objectStore('models').put(meta);
  for (const f of files) tx.objectStore('files').put(f.blob, fileKey(meta.id, f.path));
  await done(tx);
}

export async function updateModel(meta) {
  const d = await db();
  const tx = d.transaction('models', 'readwrite');
  tx.objectStore('models').put(meta);
  await done(tx);
}

export async function getFiles(meta) {
  const d = await db();
  const store = d.transaction('files').objectStore('files');
  const out = new Map();
  for (const f of meta.files) {
    const blob = await result(store.get(fileKey(meta.id, f.path)));
    if (!blob) throw new Error(`the stored copy of ${f.path} is missing`);
    out.set(f.path, blob);
  }
  return out;
}

export async function deleteModel(meta) {
  const d = await db();
  const tx = d.transaction(['models', 'files'], 'readwrite');
  tx.objectStore('models').delete(meta.id);
  for (const f of meta.files) tx.objectStore('files').delete(fileKey(meta.id, f.path));
  await done(tx);
}

// How much this site stores and whether the browser keeps it under storage pressure.
export async function storageState() {
  const s = navigator.storage;
  const out = { usage: null, quota: null, persisted: false };
  if (!s) return out;
  try { const e = await s.estimate(); out.usage = e.usage; out.quota = e.quota; } catch { /* unknown */ }
  try { out.persisted = s.persisted ? await s.persisted() : false; } catch { /* unknown */ }
  return out;
}

// Ask the browser not to clear this site's storage when the disk runs low (Firefox may ask you first).
export async function askPersist() {
  try { return navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch { return false; }
}

export async function sha256(blob) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
