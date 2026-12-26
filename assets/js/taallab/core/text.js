// Taallab — text helpers: normalising, tokenising, edit distance. No DOM, runs in Node for tests.

// Lower case, typographic quotes made plain, spaces collapsed. Keeps accents (één, café).
export function norm(s) {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/[\u2018\u2019\u02BC`´]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Without accents too: for search, shard keys and "only an accent differs" checks.
export const fold = (s) => norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Key for comparing answers: normalised, outer punctuation and a leading article dropped when asked.
export function answerKey(s, { dropArticle = false } = {}) {
  let k = norm(s).replace(/^[\s.,!?;:"()]+|[\s.,!?;:"()]+$/g, '');
  if (dropArticle) k = k.replace(/^(de|het|een|'t)\s+/, '');
  return k;
}

// A word: letters/digits, joined by inner apostrophes or hyphens (auto's, zo'n, Noord-Holland),
// or a clipped 's / 't / 'n / 'k ('s ochtends, 't is).
const WORD_RE = /(?<![\p{L}\p{N}])['\u2019][stnk](?![\p{L}\p{N}])|[\p{L}\p{M}\p{N}]+(?:['\u2019-][\p{L}\p{M}\p{N}]+)*/gu;

// Splits text into tokens: { t: text, w: true for words, i: start offset }. Joining all t gives the text back.
export function tokenize(text) {
  const s = String(text ?? '');
  const out = [];
  let last = 0;
  for (const m of s.matchAll(WORD_RE)) {
    if (m.index > last) out.push({ t: s.slice(last, m.index), w: false, i: last });
    out.push({ t: m[0], w: true, i: m.index });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ t: s.slice(last), w: false, i: last });
  return out;
}

export const words = (text) => tokenize(text).filter((t) => t.w).map((t) => t.t);

// Sentences, roughly: split after . ! ? … followed by space and a capital, digit or quote, and on newlines.
export function sentences(text) {
  return String(text ?? '')
    .split(/(?<=[.!?…])\s+(?=["'“‘(]?[\p{Lu}\d])|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Damerau-Levenshtein (optimal string alignment): a swap of two letters counts as one edit.
export function editDistance(a, b, max = Infinity) {
  a = String(a); b = String(b);
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length, m = b.length;
  let prev2 = null, prev = Array.from({ length: m + 1 }, (_, j) => j), cur;
  for (let i = 1; i <= n; i++) {
    cur = [i];
    let rowMin = i;
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[m];
}

// Where two strings differ, as a list of { op: '=', '-', '+', t } chunks (word or letter level).
export function diff(a, b) {
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out = [];
  const push = (op, t) => { const last = out[out.length - 1]; if (last && last.op === op) last.t.push(t); else out.push({ op, t: [t] }); };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { push('=', a[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { push('-', a[i]); i++; }
    else { push('+', b[j]); j++; }
  }
  while (i < n) push('-', a[i++]);
  while (j < m) push('+', b[j++]);
  return out;
}

export const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Strips HTML to text, keeping line breaks from <br>, <div>, <p>, <li>.
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<\s*\/?\s*(br|div|p|li|h\d|tr|ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n');
}

// Stable short hash (FNV-1a, 32 bit) as base36: ids derived from content.
export function hash(s) {
  let h = 0x811c9dc5;
  const str = String(s);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
