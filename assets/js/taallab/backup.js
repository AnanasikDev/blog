// Taallab — backup and restore. A backup is one .zip file: backup.json (words, review history, settings, texts)
// and media/ (pictures, drawings, recordings). Restore replaces everything or merges (newer version of a word wins).

import { zipSync, unzipSync, strToU8, strFromU8 } from './vendor/fflate.js';
import * as db from './store/db.js';
import { backupManifest, readManifest } from './core/exporters.js';

export async function makeBackup(appVersion = '') {
  const [entries, log, kv, texts, media] = await Promise.all([db.getAll('entries'), db.getAll('log'), db.kvAll(), db.getAll('texts'), db.getAll('media')]);
  // snapshots of old data models stay in the database but not in every backup
  for (const k of Object.keys(kv)) if (k.startsWith('snapshot:')) delete kv[k];
  const manifest = backupManifest({ entries, log, kv, texts, media, appVersion });
  const files = { 'backup.json': strToU8(JSON.stringify(manifest)) };
  for (const m of media) files[`media/${m.id}`] = [new Uint8Array(await m.blob.arrayBuffer()), { level: 0 }];
  const zip = zipSync(files, { level: 6 });
  return { blob: new Blob([zip], { type: 'application/zip' }), counts: manifest.counts };
}

export async function readBackup(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let manifest, files = {};
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { // "PK": zip
    files = unzipSync(bytes);
    if (!files['backup.json']) throw new Error('Geen backup.json in dit zip-bestand.');
    manifest = JSON.parse(strFromU8(files['backup.json']));
  } else {
    manifest = JSON.parse(new TextDecoder().decode(bytes));
  }
  const m = readManifest(manifest);
  const media = m.media.map((x) => {
    const b = files[x.file];
    return b ? { id: x.id, type: x.type, name: x.name, size: x.size, blob: new Blob([b], { type: x.type }), created: x.created || 0 } : null;
  }).filter(Boolean);
  return { ...m, mediaRecords: media, missingMedia: m.media.length - media.length };
}

export async function restoreBackup(data, mode = 'replace') {
  if (mode === 'replace') {
    await db.replaceAll({ entries: data.entries, log: data.log, kv: data.kv, texts: data.texts, media: data.mediaRecords });
    return { entries: data.entries.length, media: data.mediaRecords.length };
  }
  // merge: words by id (newer "updated" wins), history added when it is not there yet, texts and media by id
  const cur = new Map((await db.getAll('entries')).map((e) => [e.id, e]));
  const put = data.entries.filter((e) => !cur.has(e.id) || (e.updated || 0) > (cur.get(e.id).updated || 0));
  await db.putMany('entries', put);
  const have = new Set((await db.getAll('log')).map((l) => `${l.t}|${l.id || ''}|${l.skill || ''}|${l.kind}`));
  await db.putMany('log', data.log.filter((l) => !have.has(`${l.t}|${l.id || ''}|${l.skill || ''}|${l.kind}`)).map((l) => { const r = { ...l }; delete r.n; return r; }));
  await db.putMany('texts', data.texts);
  const curMedia = new Set((await db.getAll('media')).map((m) => m.id));
  await db.putMany('media', data.mediaRecords.filter((m) => !curMedia.has(m.id)));
  return { entries: put.length, media: data.mediaRecords.length };
}
