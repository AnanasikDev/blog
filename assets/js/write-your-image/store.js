// What WriteYourImage keeps in this browser (nothing leaves it):
//   localStorage  wyi:v1:code       the program in the editor
//                 wyi:v1:settings   canvas size, layout, export choices
//   IndexedDB     writeyourimage / images   pictures you added (name, type, bytes)

const KEY = 'wyi:v1:';

export const local = {
  get(name, fallback = null) {
    try {
      const v = localStorage.getItem(KEY + name);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(name, value) {
    try { localStorage.setItem(KEY + name, JSON.stringify(value)); return true; } catch { return false; }
  },
  remove(name) { try { localStorage.removeItem(KEY + name); } catch { /* private mode */ } },
};

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('This browser does not keep files for pages (IndexedDB is off).')); return; }
      const r = indexedDB.open('writeyourimage', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('images', { keyPath: 'name' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('Could not open the picture store'));
    });
  }
  return dbp;
}
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('images', mode);
    const req = fn(t.objectStore('images'));
    t.oncomplete = () => resolve(req && req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage was refused (is the disk full?)'));
  });
};

export const images = {
  // -> [{ name, type, size, added }]
  async list() {
    const all = await tx('readonly', (s) => s.getAll());
    return (all || []).map(({ name, type, size, added }) => ({ name, type, size, added })).sort((a, b) => a.name.localeCompare(b.name));
  },
  async get(name) { return tx('readonly', (s) => s.get(name)); },
  async put(name, blob) {
    const buf = await blob.arrayBuffer();
    return tx('readwrite', (s) => s.put({ name, type: blob.type, size: buf.byteLength, added: Date.now(), data: buf }));
  },
  async remove(name) { return tx('readwrite', (s) => s.delete(name)); },
};

// a name not used yet: photo.jpg, photo-2.jpg, …
export function freeName(name, taken) {
  const clean = name.replace(/["\\\n]/g, '').trim() || 'picture';
  if (!taken.has(clean)) return clean;
  const m = /^(.*?)(\.[^.]*)?$/.exec(clean);
  for (let i = 2; ; i++) {
    const n = `${m[1]}-${i}${m[2] || ''}`;
    if (!taken.has(n)) return n;
  }
}
