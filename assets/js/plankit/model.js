// PlanKit — tasks, time and summaries. No DOM here.
//
// A task, the same shape in a day file and in the pool:
//   { id, text, cat, prio, status, pct, est, spent, timer }
//   cat     category id from settings ('' = none)
//   prio    'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | '' (most to least important)
//   status  'todo' | 'progress' | 'partial' | 'done' | 'postponed' | 'cancelled'
//   pct     how much is done, for 'partial'
//   est     expected minutes          spent   actual minutes (without a running timer)
//   timer   epoch ms when its timer was started, or null
//   expect  free text written before: what you expect      reflect  free text after: how it went

import { newId, isoDate, shiftDate } from './dom.js';

export const STATUSES = [
  { id: 'todo', label: 'To do' },
  { id: 'progress', label: 'In progress' },
  { id: 'partial', label: 'Partial' },
  { id: 'done', label: 'Done' },
  { id: 'postponed', label: 'Postponed' },
  { id: 'cancelled', label: 'Cancelled' },
];
export const statusLabel = (id) => STATUSES.find((s) => s.id === id)?.label ?? id;

export const PRIORITIES = [
  { id: 'red', label: 'Red', color: '#e5484d' },
  { id: 'orange', label: 'Orange', color: '#f2771a' },
  { id: 'yellow', label: 'Yellow', color: '#e2b203' },
  { id: 'green', label: 'Green', color: '#30a46c' },
  { id: 'teal', label: 'Teal', color: '#12a5a0' },
  { id: 'blue', label: 'Blue', color: '#4a6fe3' },
];
export const prioRank = (id) => { const i = PRIORITIES.findIndex((p) => p.id === id); return i < 0 ? PRIORITIES.length : i; };
export const prioColor = (id) => PRIORITIES.find((p) => p.id === id)?.color ?? '';

export const DEFAULT_SETTINGS = {
  weekMax: 35 * 60, // minutes
  dayMax: 7 * 60,
  weekend: false,   // show Saturday and Sunday even when empty
  categories: [
    { id: 'planning', name: 'Planning', color: '#8e7cc3' },
    { id: 'rest', name: 'Rest', color: '#9aa3b2' },
    { id: 'project', name: 'Project', color: '#4c8bf5' },
    { id: 'research', name: 'Research', color: '#1fa39a' },
    { id: 'docs', name: 'Docs', color: '#d99a2b' },
    { id: 'helping', name: 'Helping', color: '#e0765a' },
    { id: 'lecture', name: 'Lecture', color: '#c060b0' },
    { id: 'selfstudy', name: 'Self-study', color: '#5fae4e' },
  ],
};

// ---- normalising what comes out of a file (also reads the first PoC's { done, min }) ---------

const num = (v) => Math.max(0, Math.round(Number(v) || 0));

export function normTask(t = {}) {
  const status = STATUSES.some((s) => s.id === t.status) ? t.status : t.done ? 'done' : 'todo';
  return {
    id: t.id || newId(),
    text: String(t.text ?? ''),
    cat: String(t.cat ?? ''),
    prio: PRIORITIES.some((p) => p.id === t.prio) ? t.prio : '',
    status,
    pct: Math.min(100, num(t.pct)),
    est: num(t.est ?? t.min),
    spent: num(t.spent),
    timer: Number.isFinite(t.timer) && t.timer > 0 ? t.timer : null,
    expect: String(t.expect ?? ''),
    reflect: String(t.reflect ?? ''),
  };
}

export function normSettings(s = {}) {
  const d = DEFAULT_SETTINGS;
  const cats = Array.isArray(s.categories) && s.categories.length
    ? s.categories.filter((c) => c && c.id).map((c) => ({ id: String(c.id), name: String(c.name ?? c.id), color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#888888' }))
    : d.categories.map((c) => ({ ...c }));
  return { weekMax: num(s.weekMax ?? d.weekMax) || d.weekMax, dayMax: num(s.dayMax ?? d.dayMax) || d.dayMax, weekend: !!s.weekend, categories: cats };
}

// ---- time ------------------------------------------------------------------------------------

// Minutes from "90", "45m", "1h", "1h30", "1h 30m", "1.5h", "1:30", "2 hours". '' = 0, NaN when invalid.
export function parseTime(input) {
  const s = String(input).trim().toLowerCase().replace(',', '.');
  if (!s) return 0;
  let m = s.match(/^(\d+):([0-5]\d)$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*(?:m(?:in(?:utes?|s)?)?)?)?$/);
  if (!m || (m[1] === undefined && m[2] === undefined)) return NaN;
  return Math.round((m[1] ? Number(m[1]) * 60 : 0) + (m[2] ? Number(m[2]) : 0));
}

export function fmtTime(min, zero = '') {
  if (!min) return zero;
  const hh = Math.floor(min / 60), mm = min % 60;
  return hh ? (mm ? `${hh}h ${mm}m` : `${hh}h`) : `${mm}m`;
}

export function fmtDelta(d) {
  if (d == null) return '';
  if (d === 0) return '±0';
  return (d > 0 ? '+' : '−') + fmtTime(Math.abs(d));
}

// ---- per task --------------------------------------------------------------------------------

export const actual = (t, now = Date.now()) => t.spent + (t.timer ? Math.max(0, Math.floor((now - t.timer) / 60000)) : 0);

// Actual minus expected, where that means something:
//   done: against the whole estimate; partial: against the share done;
//   to do / in progress: only once it is already over; postponed / cancelled: none.
export function deviation(t, now) {
  const a = actual(t, now);
  if (!t.est && !a) return null;
  switch (t.status) {
    case 'done': return a - t.est;
    case 'partial': return a - Math.round((t.est * t.pct) / 100);
    case 'todo': case 'progress': return a > t.est ? a - t.est : null;
    default: return null;
  }
}

// Counted as planned: everything but postponed and cancelled tasks.
export const isPlanned = (t) => t.status !== 'postponed' && t.status !== 'cancelled';

// ---- summaries -------------------------------------------------------------------------------

export function summarize(tasks, now = Date.now()) {
  const s = { count: tasks.length, est: 0, spent: 0, dev: 0, hasDev: false, status: {}, cats: new Map() };
  for (const t of tasks) {
    const a = actual(t, now), d = deviation(t, now);
    if (isPlanned(t)) s.est += t.est;
    s.spent += a;
    if (d != null) { s.dev += d; s.hasDev = true; }
    s.status[t.status] = (s.status[t.status] || 0) + 1;
    const c = s.cats.get(t.cat) || { est: 0, spent: 0, n: 0 };
    if (isPlanned(t)) c.est += t.est;
    c.spent += a;
    c.n++;
    s.cats.set(t.cat, c);
  }
  return s;
}

// The category with the most time spent (or planned, when nothing is spent yet).
export function topCategory(sum) {
  const key = sum.spent ? 'spent' : 'est';
  let best = null;
  for (const [id, c] of sum.cats) if (c[key] > 0 && (!best || c[key] > best.v)) best = { id, v: c[key] };
  return best && { id: best.id, share: best.v / sum[key], by: key };
}

// ---- filter and sort -------------------------------------------------------------------------

export const emptyFilter = () => ({ q: '', cats: new Set(), statuses: new Set(), prios: new Set() });
export const filterCount = (f) => f.cats.size + f.statuses.size + f.prios.size + (f.q.trim() ? 1 : 0);

export function matches(t, f, withStatus = true) {
  if (f.q.trim() && ![t.text, t.expect, t.reflect].some((x) => x.toLowerCase().includes(f.q.trim().toLowerCase()))) return false;
  if (f.cats.size && !f.cats.has(t.cat)) return false;
  if (f.prios.size && !f.prios.has(t.prio)) return false;
  if (withStatus && f.statuses.size && !f.statuses.has(t.status)) return false;
  return true;
}

const STATUS_ORDER = ['progress', 'partial', 'todo', 'postponed', 'done', 'cancelled'];

// Sort keys. The first direction is the useful one: most important / biggest first.
export const SORTS = [
  { id: '', label: 'Manual order' },
  { id: 'prio', label: 'Priority', get: (t) => prioRank(t.prio) },
  { id: 'est', label: 'Expected', get: (t) => -t.est },
  { id: 'spent', label: 'Actual', get: (t, now) => -actual(t, now) },
  { id: 'dev', label: 'Deviation', get: (t, now) => -(deviation(t, now) ?? -Infinity) },
  { id: 'status', label: 'Status', get: (t) => STATUS_ORDER.indexOf(t.status) },
  { id: 'cat', label: 'Category', get: (t, now, cats) => { const i = cats.findIndex((c) => c.id === t.cat); return i < 0 ? 999 : i; } },
  { id: 'text', label: 'Title', get: (t) => t.text.toLowerCase() },
];

// Stable sort of items ({ t, ... }) by a key; dir 1 = the useful direction, -1 = reversed.
export function sortItems(items, key, dir, cats, now = Date.now()) {
  const s = SORTS.find((x) => x.id === key);
  if (!s?.get) return items;
  const keyed = items.map((it, i) => ({ it, i, k: s.get(it.t, now, cats) }));
  keyed.sort((a, b) => (a.k < b.k ? -dir : a.k > b.k ? dir : a.i - b.i));
  return keyed.map((x) => x.it);
}

// ---- weeks -----------------------------------------------------------------------------------

export function mondayOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(d - ((date.getDay() + 6) % 7));
  return isoDate(date);
}

export const weekDates = (monday) => Array.from({ length: 7 }, (_, i) => shiftDate(monday, i));

// ISO 8601 week number.
export function weekNumber(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
}
