// Taallab — reading word lists: pasted text, .txt/.md (also Obsidian notes), .csv/.tsv, Anki text exports.
// (.apkg files are read in apkg.js, which hands its notes to the same mapping step.)
//
//   parseFile(name, text) → { format, rows: [{ cells, guid?, tags?, deck? }], header?, html, columns }
//   guessMapping(parsed, scoreDutch, scoreEnglish) → roles per column
//   toCandidates(parsed, roles, source) → [{ nl, tr, notes, ex, tags, art, pl, guid, importKey }]

import { htmlToText, norm } from './text.js';
import { importKeyFor, splitArticle } from './model.js';

export const ROLES = {
  nl: { nl: 'Nederlands', en: 'Dutch' },
  nlLast: { nl: 'Nederlands = laatste regel', en: 'Dutch = last line' },
  tr: { nl: 'Vertaling', en: 'Translation' },
  notes: { nl: 'Notities', en: 'Notes' },
  ex: { nl: 'Voorbeeldzin', en: 'Example' },
  tags: { nl: 'Tags', en: 'Tags' },
  art: { nl: 'de/het', en: 'Article' },
  pl: { nl: 'Meervoud', en: 'Plural' },
  guid: { nl: 'Anki-ID', en: 'Anki ID' },
  ignore: { nl: 'Niet gebruiken', en: 'Ignore' },
};

// ---- CSV with quotes -----------------------------------------------------------------------------------

export function parseDelimited(text, delim) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

function guessDelimiter(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).slice(0, 30);
  let best = null, bestScore = 0;
  for (const d of ['\t', ';', ',', '|']) {
    const counts = lines.map((l) => l.split(d).length - 1);
    const same = counts.filter((c) => c > 0 && c === counts[0]).length;
    const score = same / Math.max(1, lines.length) + (counts[0] > 0 ? 0.01 * (d === '\t' ? 3 : d === ';' ? 2 : 1) : 0);
    if (counts[0] > 0 && score > bestScore) { best = d; bestScore = score; }
  }
  return bestScore >= 0.6 ? best : null;
}

// ---- Anki text export ----------------------------------------------------------------------------------

const SEPARATORS = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ' };

function parseAnkiTxt(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const meta = { html: false, sep: '\t', cols: {} };
  let i = 0;
  for (; i < lines.length && lines[i].startsWith('#'); i++) {
    const m = lines[i].match(/^#([\w ]+):(.*)$/);
    if (!m) continue;
    const k = m[1].trim().toLowerCase(), v = m[2].trim();
    if (k === 'separator') meta.sep = SEPARATORS[v.toLowerCase()] || v;
    else if (k === 'html') meta.html = v === 'true';
    else if (/column$/.test(k)) meta.cols[k.replace(/ column$/, '')] = Number(v) - 1;
    else if (k === 'columns') meta.names = v.split(meta.sep);
    else meta[k] = v;
  }
  const rows = parseDelimited(lines.slice(i).join('\n'), meta.sep);
  const special = new Set(Object.values(meta.cols));
  const out = rows.map((r) => {
    const row = { cells: r.filter((_, j) => !special.has(j)) };
    if (meta.cols.guid != null) row.guid = r[meta.cols.guid];
    if (meta.cols.tags != null) row.tags = (r[meta.cols.tags] || '').split(/\s+/).filter(Boolean);
    if (meta.cols.deck != null) row.deck = r[meta.cols.deck];
    if (meta.cols.notetype != null) row.notetype = r[meta.cols.notetype];
    return row;
  });
  const header = meta.names ? meta.names.filter((_, j) => !special.has(j)) : null;
  return { format: 'anki-txt', rows: out, header, html: meta.html || looksHtml(rows), meta };
}

const looksHtml = (rows) => rows.slice(0, 40).some((r) => r.some((c) => /<(br|div|b|i|span|p|ul|li)\b[^>]*>|&nbsp;/i.test(c)));

// ---- plain text and Markdown ------------------------------------------------------------------------------

const LINE_SEPS = ['\t', ' = ', ' — ', ' – ', ' - ', ' -- ', ' : ', ' -> ', ' → ', ': ', ';'];

export function cleanMarkdown(line) {
  return line
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])[*_]([^*_]+)[*_](?=[^*\w]|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)#[\w/-]+/g, '$1')
    .trim();
}

function parseLines(text, format) {
  let lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  // front matter, code blocks, headings
  if (lines[0] && lines[0].trim() === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) lines = lines.slice(end + 1);
  }
  const rows = [];
  let inCode = false;
  let tableHeader = null;
  for (const raw of lines) {
    const l = raw.trim();
    if (l.startsWith('```')) { inCode = !inCode; continue; }
    if (inCode || !l || /^#{1,6}\s/.test(l) || /^>/.test(l) || /^[-*_]{3,}$/.test(l)) continue;
    if (/^\|.*\|$/.test(l)) {
      const cells = l.slice(1, -1).split('|').map((c) => cleanMarkdown(c));
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      if (!tableHeader) { tableHeader = cells; continue; }
      rows.push({ cells });
      continue;
    }
    const line = cleanMarkdown(l);
    if (!line) continue;
    const sep = LINE_SEPS.find((s) => line.includes(s));
    if (sep) {
      const i = line.indexOf(sep);
      rows.push({ cells: [line.slice(0, i).trim(), line.slice(i + sep.length).trim()] });
    } else rows.push({ cells: [line] });
  }
  return { format, rows, header: tableHeader, html: false };
}

// ---- entry point ------------------------------------------------------------------------------------------

export function parseFile(name, text) {
  const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  const t = String(text ?? '');
  let parsed;
  if (/^#(separator|html|columns|notetype|deck|tags column|guid column):/m.test(t.slice(0, 600))) parsed = parseAnkiTxt(t);
  else if (ext === 'csv' || ext === 'tsv') {
    const d = ext === 'tsv' ? '\t' : guessDelimiter(t) || ',';
    const rows = parseDelimited(t, d).map((cells) => ({ cells }));
    parsed = { format: ext, rows, header: null, html: looksHtml(rows.map((r) => r.cells)) };
  } else if (ext === 'md') parsed = parseLines(t, 'md');
  else {
    const d = guessDelimiter(t);
    if (d === '\t' || (d && ext === 'txt' && d !== '|')) {
      const rows = parseDelimited(t, d).map((cells) => ({ cells }));
      parsed = { format: d === '\t' ? 'tsv' : 'csv', rows, header: null, html: looksHtml(rows.map((r) => r.cells)) };
    } else parsed = parseLines(t, ext === 'txt' ? 'txt' : 'text');
  }
  parsed.columns = Math.max(0, ...parsed.rows.map((r) => r.cells.length));
  // a first row that names the columns
  if (!parsed.header && parsed.rows.length > 1 && isHeaderRow(parsed.rows[0].cells)) {
    parsed.header = parsed.rows[0].cells;
    parsed.rows = parsed.rows.slice(1);
  }
  return parsed;
}

const HEADER_WORDS = /^(front|back|voorkant|achterkant|dutch|nederlands|nl|english|engels|en|word|woord|translation|vertaling|meaning|betekenis|notes?|notities|tags?|example|voorbeeld|article|lidwoord|plural|meervoud|guid|id)$/i;
function isHeaderRow(cells) {
  const named = cells.filter((c) => HEADER_WORDS.test(c.trim())).length;
  return named >= Math.max(1, Math.ceil(cells.length / 2));
}

// Text of a cell, HTML turned into lines when the file has HTML.
export const cellText = (parsed, c) => (parsed.html ? htmlToText(c || '') : String(c || '').trim());

// The Dutch answer "at the very end" of an Anki back: the last line, without a label or arrow.
export function lastLine(text) {
  const lines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return { last: '', rest: '' };
  let last = lines[lines.length - 1].replace(/^(nl|nederlands|dutch|antwoord|answer)\s*[:=]\s*/i, '').replace(/^[→>=-]+\s*/, '').trim();
  return { last, rest: lines.slice(0, -1).join('\n') };
}

// ---- mapping ---------------------------------------------------------------------------------------------

// scoreDutch(text) / scoreEnglish(text): 0..1, how much a short text looks like that language.
export function guessMapping(parsed, scoreDutch, scoreEnglish) {
  const n = parsed.columns;
  const roles = new Array(n).fill('notes');
  const sample = parsed.rows.slice(0, 60);
  const head = (parsed.header || []).map((h) => norm(h));
  const stats = [];
  for (let j = 0; j < n; j++) {
    let nl = 0, en = 0, lastNl = 0, lastEn = 0, multi = 0, len = 0, cnt = 0;
    for (const r of sample) {
      const t = cellText(parsed, r.cells[j]);
      if (!t) continue;
      cnt++;
      len += t.length;
      if (t.includes('\n')) multi++;
      nl += scoreDutch(t); en += scoreEnglish(t);
      const { last } = lastLine(t);
      lastNl += scoreDutch(last); lastEn += scoreEnglish(last);
    }
    const k = Math.max(1, cnt);
    stats.push({ j, nl: nl / k, en: en / k, lastNl: lastNl / k, lastEn: lastEn / k, multi: multi / k, len: len / k, cnt });
  }
  // header names decide when present
  head.forEach((h, j) => {
    if (/^(dutch|nederlands|nl|woord|word)$/.test(h)) roles[j] = 'nl';
    else if (/^(english|engels|en|translation|vertaling|meaning|betekenis)$/.test(h)) roles[j] = 'tr';
    else if (/^tags?$/.test(h)) roles[j] = 'tags';
    else if (/^(example|voorbeeld)$/.test(h)) roles[j] = 'ex';
    else if (/^(article|lidwoord)$/.test(h)) roles[j] = 'art';
    else if (/^(plural|meervoud)$/.test(h)) roles[j] = 'pl';
    else if (/^(guid|id)$/.test(h)) roles[j] = 'guid';
  });
  if (!roles.includes('nl')) {
    // Dutch column: plain Dutch beats "Dutch on the last line of a long back"
    const plain = stats.filter((s) => s.cnt && !s.multi).sort((a, b) => (b.nl - b.en) - (a.nl - a.en))[0];
    const multi = stats.filter((s) => s.cnt && s.multi > 0.3).sort((a, b) => (b.lastNl - b.lastEn) - (a.lastNl - a.lastEn))[0];
    const plainScore = plain ? plain.nl - plain.en : -1;
    const multiScore = multi ? multi.lastNl - multi.lastEn : -1;
    if (multi && multiScore > 0.2 && multiScore > plainScore) roles[multi.j] = 'nlLast';
    else if (plain) roles[plain.j] = 'nl';
    else if (n) roles[0] = 'nl';
  }
  if (!roles.includes('tr')) {
    const free = stats.filter((s) => roles[s.j] === 'notes' && s.cnt).sort((a, b) => (b.en - b.nl) - (a.en - a.nl) || a.len - b.len)[0];
    if (free) roles[free.j] = 'tr';
  }
  return roles;
}

export function toCandidates(parsed, roles, source) {
  const out = [];
  parsed.rows.forEach((r, i) => {
    const c = { row: i, nl: '', tr: '', notes: '', ex: '', tags: [...(r.tags || [])], art: '', pl: '', guid: r.guid || '' };
    roles.forEach((role, j) => {
      const t = cellText(parsed, r.cells[j]);
      if (!t || role === 'ignore') return;
      if (role === 'nlLast') {
        const { last, rest } = lastLine(t);
        c.nl = last;
        if (rest) c.notes = c.notes ? `${c.notes}\n${rest}` : rest;
      } else if (role === 'tags') c.tags.push(...t.split(/[\s,]+/).filter(Boolean));
      else if (role === 'notes') c.notes = c.notes ? `${c.notes}\n${t}` : t;
      else if (role === 'nl' || role === 'tr') c[role] = t.replace(/\n+/g, ' / ');
      else c[role] = t;
    });
    if (!c.nl) return;
    const { art, word } = splitArticle(c.nl);
    if (art && !c.art) c.art = art;
    c.lemma = word;
    c.tags = [...new Set(c.tags)];
    c.importKey = importKeyFor(source, c);
    out.push(c);
  });
  return out;
}

// ---- language guessing helpers (the dictionary gives Dutch words; English needs a small list) ------------

const EN_COMMON = new Set(('the a an of to and in is it you that he was for on are with as i his they be at one have this from or had by ' +
  'word but what some we can out other were all there when up use your how said each she which do their time if will way about many ' +
  'then them write would like so these her long make thing see him two has look more day could go come did number sound no most people ' +
  'my over know water than call first who may down side been now find any new work part take get place made live where after back ' +
  'little only round man year came show every good me give our under name very through just form sentence great think say help low ' +
  'line differ turn cause much mean before move right boy old too same tell does set three want air well also play small end put home ' +
  'read hand port large spell add even land here must big high such follow act why ask men change went light kind off need house ' +
  'picture try us again animal point mother world near build self earth father something synonym synonyms meaning example definition ' +
  'someone somebody anything nothing feeling happy sad angry tired walk run eat drink sleep pay paid buy money car bike forget ' +
  'forgot remember able often always never sometimes usually really quite already still yet because therefore however although')
  .split(' '));

export function englishScore(text) {
  const ws = norm(text).match(/[a-z']+/g) || [];
  if (!ws.length) return 0;
  let hit = 0;
  for (const w of ws) if (EN_COMMON.has(w) || /(ing|tion|ly|ness|ed)$/.test(w) && w.length > 4) hit++;
  return hit / ws.length;
}

// Dutch score from a set of known Dutch word forms (core.json keys).
export function makeDutchScore(isDutchWord) {
  const NL_HINT = /(ij|aa|oo|uu|ee|sch|cht|tje|lijk|heid)/;
  return (text) => {
    const ws = norm(text).match(/[\p{L}']+/gu) || [];
    if (!ws.length) return 0;
    let hit = 0;
    for (const w of ws) {
      if (isDutchWord(w) && !EN_COMMON.has(w)) hit++;
      else if (isDutchWord(w)) hit += 0.4; // words like "is", "in", "kind" are both
      else if (NL_HINT.test(w)) hit += 0.3;
    }
    return Math.min(1, hit / ws.length);
  };
}
