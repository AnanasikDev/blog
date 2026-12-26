// Taallab — reading Anki packages (.apkg / .colpkg): notes, field names, decks, media and review state.
// Needs sql.js (SQLite in WebAssembly, ~700 KB) and fzstd for newer packages; both are loaded only when you
// import an .apkg, from this site (static/taallab/vendor/).

import { unzipSync, strFromU8 } from './vendor/fflate.js';

let sqlP = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Kon ${src} niet laden`));
    document.head.append(s);
  });
}

async function sqlJs(base) {
  if (!sqlP) {
    sqlP = (async () => {
      if (!window.initSqlJs) await loadScript(`${base}vendor/sql-wasm.js`);
      return window.initSqlJs({ locateFile: (f) => `${base}vendor/${f}` });
    })();
  }
  return sqlP;
}

async function zstd(base, bytes) {
  if (!window.fzstd) await loadScript(`${base}vendor/fzstd.js`);
  return window.fzstd.decompress(bytes);
}

const isZstd = (b) => b && b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;

// Minimal protobuf reading for the "media" index of new packages: repeated { 1: name, 2: size, 3: sha1, 255: legacy name }
function readVarint(buf, pos) {
  let x = 0, shift = 0, b;
  do { b = buf[pos++]; x += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
  return [x, pos];
}
function protoFields(buf) {
  const out = [];
  let pos = 0;
  while (pos < buf.length) {
    let key; [key, pos] = readVarint(buf, pos);
    const field = Math.floor(key / 8), wire = key & 7;
    if (wire === 0) { let v; [v, pos] = readVarint(buf, pos); out.push([field, v]); }
    else if (wire === 2) { let len; [len, pos] = readVarint(buf, pos); out.push([field, buf.subarray(pos, pos + len)]); pos += len; }
    else if (wire === 5) { pos += 4; } else if (wire === 1) { pos += 8; } else break;
  }
  return out;
}
function mediaMapFromProto(buf) {
  const map = {};
  let i = 0;
  for (const [f, v] of protoFields(buf)) {
    if (f !== 1) continue;
    let name = '', legacy = null;
    for (const [ff, vv] of protoFields(v)) {
      if (ff === 1) name = new TextDecoder().decode(vv);
      if (ff === 255) legacy = vv;
    }
    map[String(legacy ?? i)] = name;
    i++;
  }
  return map;
}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', opus: 'audio/ogg', webm: 'audio/webm' };

// Returns { notetypes: [{ id, name, fields[] }], notes: [{ guid, mid, fields[], tags[], deck, card }], media: { name: Blob }, crt }
export async function readApkg(file, base) {
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  let colBytes = files['collection.anki21b'];
  if (colBytes) colBytes = await zstd(base, colBytes);
  else colBytes = files['collection.anki21'] || files['collection.anki2'];
  if (!colBytes) throw new Error('Geen Anki-collectie gevonden in dit bestand.');
  const SQL = await sqlJs(base);
  const db = new SQL.Database(colBytes);
  const q = (sql) => { const r = db.exec(sql); return r.length ? r[0].values : []; };
  const has = (t) => q(`SELECT name FROM sqlite_master WHERE type='table' AND name='${t}'`).length > 0;

  // note types and field names
  const notetypes = new Map();
  if (has('notetypes') && has('fields')) {
    for (const [id, name] of q('SELECT id, name FROM notetypes')) notetypes.set(String(id), { id: String(id), name, fields: [] });
    for (const [ntid, ord, name] of q('SELECT ntid, ord, name FROM fields ORDER BY ntid, ord')) notetypes.get(String(ntid))?.fields.push(name);
  }
  if (!notetypes.size) {
    const models = JSON.parse(q('SELECT models FROM col')[0]?.[0] || '{}');
    for (const m of Object.values(models)) notetypes.set(String(m.id), { id: String(m.id), name: m.name, fields: m.flds.sort((a, b) => a.ord - b.ord).map((f) => f.name) });
  }
  // decks
  const decks = new Map();
  if (has('decks')) for (const [id, name] of q('SELECT id, name FROM decks')) decks.set(String(id), String(name).replace(/\x1f/g, '::'));
  else {
    const dj = JSON.parse(q('SELECT decks FROM col')[0]?.[0] || '{}');
    for (const d of Object.values(dj)) decks.set(String(d.id), d.name);
  }
  const crt = Number(q('SELECT crt FROM col')[0]?.[0] || 0);

  // the first card of each note: its deck and review state
  const cards = new Map();
  for (const [nid, did, ord, type, queue, due, ivl, factor, reps, lapses] of q('SELECT nid, did, ord, type, queue, due, ivl, factor, reps, lapses FROM cards ORDER BY nid, ord')) {
    if (!cards.has(String(nid))) cards.set(String(nid), { did: String(did), ord, type, queue, due, ivl, factor, reps, lapses });
  }
  const revlog = new Map();
  if (has('revlog')) {
    for (const [id, cid, ease, ivl, time, type] of q('SELECT r.id, c.nid, r.ease, r.ivl, r.time, r.type FROM revlog r JOIN cards c ON c.id = r.cid ORDER BY r.id')) {
      const k = String(cid);
      if (!revlog.has(k)) revlog.set(k, []);
      revlog.get(k).push({ t: Number(id), ease, ivl, time, type });
    }
  }
  const notes = q('SELECT id, guid, mid, flds, tags FROM notes').map(([id, guid, mid, flds, tags]) => {
    const card = cards.get(String(id)) || null;
    return {
      id: String(id), guid, mid: String(mid), fields: String(flds).split('\x1f'), tags: String(tags).trim().split(/\s+/).filter(Boolean),
      deck: card ? decks.get(card.did) || '' : '', card, revlog: revlog.get(String(id)) || [],
    };
  });
  db.close();

  // media
  const media = {};
  let map = {};
  if (files.media) {
    let mb = files.media;
    if (isZstd(mb)) mb = await zstd(base, mb);
    try { map = JSON.parse(strFromU8(mb)); } catch { map = mediaMapFromProto(mb); }
  }
  for (const [k, name] of Object.entries(map)) {
    let bytes = files[k];
    if (!bytes) continue;
    if (isZstd(bytes)) bytes = await zstd(base, bytes);
    const ext = (name.split('.').pop() || '').toLowerCase();
    media[name] = new Blob([bytes], { type: MIME[ext] || 'application/octet-stream' });
  }
  return { notetypes: [...notetypes.values()], notes, media, crt };
}

// Anki's state of a review card → our card state for one skill (approximate: interval as stability).
export function cardToState(card, crt) {
  if (!card || card.type !== 2 || !card.ivl || card.ivl <= 0) return null;
  const DAY = 86400000;
  const due = (crt + card.due * 86400) * 1000;
  const s = Math.max(1, card.ivl);
  const ease = (card.factor || 2500) / 1000;
  const d = Math.min(10, Math.max(1, 11 - (ease - 1.3) * 5)); // ease 1.3 → 10 (hard), 3.1 → 1 (easy)
  return { st: 2, due, s, d, reps: card.reps || 0, lapses: card.lapses || 0, last: due - s * DAY };
}

// Plain-text cells for the importer (HTML kept; [sound:] and <img> are noted for media).
export function apkgToParsed(pkg) {
  // the most used note type decides the columns
  const count = new Map();
  for (const n of pkg.notes) count.set(n.mid, (count.get(n.mid) || 0) + 1);
  const mainMid = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const nt = pkg.notetypes.find((t) => t.id === mainMid) || { name: '?', fields: [] };
  const rows = pkg.notes.filter((n) => n.mid === mainMid).map((n) => ({
    cells: n.fields, guid: n.guid, tags: n.tags, deck: n.deck, card: n.card, revlog: n.revlog,
    sounds: [...n.fields.join(' ').matchAll(/\[sound:([^\]]+)\]/g)].map((m) => m[1]),
    images: [...n.fields.join(' ').matchAll(/<img[^>]+src=["']?([^"' >]+)/g)].map((m) => decodeURIComponent(m[1])),
  }));
  for (const r of rows) r.cells = r.cells.map((c) => c.replace(/\[sound:[^\]]+\]/g, '').replace(/<img[^>]*>/g, ''));
  return {
    format: 'apkg', rows, header: nt.fields, html: true, columns: nt.fields.length,
    other: pkg.notes.length - rows.length, notetype: nt.name, crt: pkg.crt, media: pkg.media,
  };
}
