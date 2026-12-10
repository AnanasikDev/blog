// PlanKit — where the files live.
//
// Two kinds of location. Both hand the app a FileSystemDirectoryHandle, so everything above
// this file reads and writes plain files the same way:
//
//   folder   A folder you pick on disk (File System Access API: Chrome, Edge, Brave, Opera).
//            The page can reach that one folder and nothing else. The handle is kept in
//            IndexedDB (cookies can't hold it); the browser may ask again on later visits.
//   browser  A folder inside the browser's own private file system (OPFS). Works in Firefox,
//            no prompts, but the files sit inside the browser profile, not where you choose:
//            Export / Import move them in and out.
//
// The chosen location is remembered in IndexedDB and reopened on the next visit.

import { MANIFEST, isOwn, manifest } from './data.js';

const DB = 'plankit', KV = 'kv', LOC_KEY = 'location', OPFS_DIR = 'plankit';

export const canPickFolder = typeof window.showDirectoryPicker === 'function';
export const canUseBrowser = !!navigator.storage?.getDirectory;

// ---- IndexedDB key/value ---------------------------------------------------------------------

function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(KV);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function kv(mode, fn) {
  const db = await openDb();
  return new Promise((res, rej) => {
    const tx = db.transaction(KV, mode);
    const req = fn(tx.objectStore(KV));
    tx.oncomplete = () => { db.close(); res(req.result); };
    tx.onerror = () => { db.close(); rej(tx.error); };
  });
}

const remember = (loc) => kv('readwrite', (s) => s.put({ kind: loc.kind, name: loc.name, handle: loc.kind === 'folder' ? loc.handle : undefined }, LOC_KEY));
export const forget = () => kv('readwrite', (s) => s.delete(LOC_KEY));

// ---- opening a location ------------------------------------------------------------------------

// On page load: { status: 'ready', store } | { status: 'needs-permission', loc } | { status: 'none' }
export async function reopen() {
  const loc = await kv('readonly', (s) => s.get(LOC_KEY)).catch(() => null);
  if (!loc) return { status: 'none' };
  if (loc.kind === 'folder') {
    if (!loc.handle?.queryPermission) return { status: 'none' };
    const p = await loc.handle.queryPermission({ mode: 'readwrite' });
    return p === 'granted' ? { status: 'ready', store: new Store(loc) } : { status: 'needs-permission', loc };
  }
  if (loc.kind === 'browser' && canUseBrowser) return { status: 'ready', store: await openBrowser(loc.name, false) };
  return { status: 'none' };
}

// Ask again for a remembered folder. Must run inside a click.
export async function grant(loc) {
  const p = await loc.handle.requestPermission({ mode: 'readwrite' });
  if (p !== 'granted') throw new Error('The browser did not allow access to the folder.');
  return new Store(loc);
}

// Let the user pick a folder. Must run inside a click. Resolves to null when cancelled.
export async function pickFolder() {
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: 'plankit', mode: 'readwrite', startIn: 'documents' });
  } catch (e) {
    if (e.name === 'AbortError') return null;
    throw e;
  }
  return new Store({ kind: 'folder', name: handle.name, handle });
}

// A named folder in the browser's private storage ("workspace"). Created when missing.
export async function openBrowser(name, askPersist = true) {
  const root = await navigator.storage.getDirectory();
  const base = await root.getDirectoryHandle(OPFS_DIR, { create: true });
  const handle = await base.getDirectoryHandle(name, { create: true });
  // Without this the browser may clear the storage when the disk gets full. Firefox asks once.
  if (askPersist) await navigator.storage.persist?.().catch(() => false);
  return new Store({ kind: 'browser', name, handle });
}

export async function browserWorkspaces() {
  if (!canUseBrowser) return [];
  try {
    const root = await navigator.storage.getDirectory();
    const base = await root.getDirectoryHandle(OPFS_DIR, { create: true });
    const names = [];
    for await (const [name, handle] of base.entries()) if (handle.kind === 'directory') names.push(name);
    return names.sort();
  } catch {
    return [];
  }
}

export const isPersisted = () => navigator.storage?.persisted?.().catch(() => false) ?? Promise.resolve(false);

// ---- the store: plain files under one directory ---------------------------------------------

const SAFE_PATH = /^[\w\-. ]+(\/[\w\-. ]+)*$/;
export const safePath = (p) => SAFE_PATH.test(p) && !p.split('/').some((s) => s === '.' || s === '..');

export class Store {
  constructor(loc) {
    this.loc = loc;
    this.dir = loc.handle;
    this.seen = new Map(); // path -> lastModified at our last read/write
  }

  get label() { return this.loc.kind === 'folder' ? `Folder “${this.loc.name}”` : `Browser storage · ${this.loc.name}`; }

  remember() { return remember(this.loc); }

  async _parent(path, create) {
    const parts = path.split('/');
    const file = parts.pop();
    let d = this.dir;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create });
    return [d, file];
  }

  async _file(path) {
    const [d, f] = await this._parent(path, false);
    return (await d.getFileHandle(f)).getFile();
  }

  // Text of the file, or null when it doesn't exist.
  async read(path) {
    try {
      const file = await this._file(path);
      this.seen.set(path, file.lastModified);
      return await file.text();
    } catch (e) {
      if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') { this.seen.delete(path); return null; }
      throw e;
    }
  }

  async write(path, text) {
    if (!safePath(path)) throw new Error(`Bad file name: ${path}`);
    const [d, f] = await this._parent(path, true);
    const fh = await d.getFileHandle(f, { create: true });
    const w = await fh.createWritable(); // written to a temporary file, swapped in on close
    await w.write(text);
    await w.close();
    this.seen.set(path, (await fh.getFile()).lastModified);
  }

  async remove(path) {
    const [d, f] = await this._parent(path, false);
    await d.removeEntry(f);
    this.seen.delete(path);
  }

  // Was the file changed by something else since we last read or wrote it?
  async changed(path) {
    try { return (await this._file(path)).lastModified !== this.seen.get(path); }
    catch { return this.seen.has(path); }
  }

  async isEmpty() {
    for await (const _ of this.dir.keys()) return false; // eslint-disable-line no-unused-vars
    return true;
  }

  // Every file, recursively: [{ path, size, modified }]
  async list(dir = this.dir, prefix = '') {
    const out = [];
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === 'directory') out.push(...await this.list(handle, `${prefix}${name}/`));
      else if (!name.endsWith('.crswap')) { // Chrome's temporary file while a write is open
        const f = await handle.getFile();
        out.push({ path: prefix + name, size: f.size, modified: f.lastModified });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }
}

// ---- export / import / copy ---------------------------------------------------------------------

// A bundle: { plankit, exported, from, files: { path: text }, prefs: { localStorage key: value } }.
// Only PlanKit's own files go in (a picked folder may hold other things). prefs are the view and
// sort choices the browser keeps in localStorage, so they move along with the data.
const ownList = async (store) => (await store.list()).filter((f) => isOwn(f.path));

export async function exportBundle(store, prefs = {}) {
  const files = {};
  for (const f of await ownList(store)) files[f.path] = await store.read(f.path);
  return JSON.stringify({ plankit: 1, exported: new Date().toISOString(), from: store.label, files, prefs }, null, 2);
}

// Reads chosen files: PlanKit export bundles, or plain files (written under their own names).
// → { files: [[path, text]], bundles: [{ from, exported }], prefs }
export async function readImport(fileList) {
  const out = { files: [], bundles: [], prefs: {} };
  for (const file of fileList) {
    const text = await file.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* not JSON */ }
    if (j && j.plankit && j.files && typeof j.files === 'object') {
      out.bundles.push({ from: String(j.from ?? ''), exported: String(j.exported ?? '') });
      out.files.push(...Object.entries(j.files).filter(([p]) => isOwn(p)));
      if (j.prefs && typeof j.prefs === 'object') Object.assign(out.prefs, j.prefs);
    } else out.files.push([file.name, text]);
  }
  out.files = out.files.filter(([p, c]) => typeof c === 'string' && safePath(p));
  return out;
}

// Writes the files. With replace, PlanKit's own files that aren't among them are deleted
// afterwards (sample data, days the export doesn't have), so nothing old is mixed in.
// Returns the paths deleted.
export async function applyImport(store, files, replace) {
  for (const [path, text] of files) await store.write(path, text);
  const removed = [];
  if (replace) {
    const keep = new Set(files.map(([p]) => p));
    for (const f of await ownList(store)) if (!keep.has(f.path)) { await store.remove(f.path); removed.push(f.path); }
  }
  if ((await store.read(MANIFEST)) == null) await store.write(MANIFEST, manifest()); // else it'd be re-seeded on the next open
  return removed;
}

export async function copyAll(from, to) {
  for (const f of await ownList(from)) await to.write(f.path, await from.read(f.path));
}
