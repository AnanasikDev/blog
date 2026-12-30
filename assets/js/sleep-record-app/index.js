// sleep-record-app — a daily sleep diary in three parts (wake-up, morning, evening), copied as plain text to paste
// into a chat for sleep feedback. Static: no server. Entries are kept in this browser (localStorage), one per date,
// and saved on every change. One part is shown at a time; the three buttons at the top switch between them.
//
//   {{< sleep-record-app >}}   →   <div data-sleep-record></div>

const STORE = 'sleep-record-app:v1:';
const TAB_KEY = 'sleep-record-app:tab';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const ROUTINE = ['Breathing / silence', 'Meditation', 'Movement / exercise', 'Reading', 'Journaling'];
const OUTDOORS = ['I went for a walk', 'I have been outside', 'I haven\'t been outside'];

// ---- the form, as data ---------------------------------------------------------------------------------------

const SECTIONS = [
  {
    id: 'wake', no: '01', title: 'Wake-up', when: 'right after waking',
    intro: 'Fill in right after waking.',
    fields: [
      { id: 'wakeTime', type: 'time', label: 'Time of wake-up' },
      { id: 'entry', type: 'entry', label: 'Entry time', hint: 'Set when you start this part; change it if needed.' },
      { id: 'sleepLatency', type: 'minutes', label: 'Time to fall asleep last night', unit: 'min' },
      { id: 'awakenings', type: 'count', label: 'Night awakenings', unit: 'times' },
      { id: 'awakeningsNote', type: 'text', label: 'Awakenings: when, how long, why', copyLabel: 'Awakening details', rows: 2, optional: true },
      { id: 'quality', type: 'scale', label: 'Perceived sleep quality' },
      { id: 'energy', type: 'scale', label: 'Initial physical energy' },
      { id: 'clarity', type: 'scale', label: 'Initial mental clarity' },
      { id: 'notes', type: 'text', label: 'Initial observations', rows: 3 },
    ],
  },
  {
    id: 'morning', no: '02', title: 'Morning recovery', when: '30–60 min after waking',
    intro: 'Complete 30–60 minutes after waking. Capture how your body and mind respond to the morning.',
    fields: [
      { id: 'entry', type: 'entry', label: 'Entry timestamp', hint: 'Record actual submission time, not the planned reminder time.' },
      { type: 'heading', label: 'Subjective recovery measurements', hint: '1 = very poor / very low, 10 = excellent / very high. Sleepiness is reversed: 10 = extremely sleepy.' },
      { id: 'energy', type: 'scale', label: 'Physical energy' },
      { id: 'clarity', type: 'scale', label: 'Mental clarity' },
      { id: 'mood', type: 'scale', label: 'Mood' },
      { id: 'freshness', type: 'scale', label: 'Physical freshness / restoration' },
      { id: 'motivation', type: 'scale', label: 'Motivation' },
      { id: 'sleepiness', type: 'scale', label: 'Sleepiness', reversed: true },
      { id: 'hydration', type: 'choice', label: 'Morning hydration', hint: 'Water only. How much have you drunk since waking?',
        options: ['Nothing yet', 'A sip / a few sips', 'One glass', 'More than one glass'] },
      { type: 'heading', label: 'Movement and daylight' },
      { id: 'sun', type: 'choice', label: 'Sun', options: ['Sun is up', 'Sun not up yet'] },
      { id: 'outside', type: 'choice', label: 'Outdoors', options: OUTDOORS },
      { id: 'routine', type: 'routine', label: 'Miracle Morning routine', hint: 'Select everything you\'ve completed so far.', options: ROUTINE },
      { id: 'notes', type: 'text', label: 'Morning notes', rows: 3 },
    ],
  },
  {
    id: 'evening', no: '03', title: 'Evening', when: 'before bed',
    intro: 'Record the daily factors that may influence tonight\'s sleep.',
    fields: [
      { id: 'caffeine', type: 'text', label: 'Caffeine (type, quantity and time)', rows: 2 },
      { id: 'exercise', type: 'text', label: 'Exercise and physical activity', rows: 2 },
      { id: 'daylight', type: 'text', label: 'Daylight and outdoor exposure', rows: 2 },
      { id: 'meals', type: 'text', label: 'Meals and dinner timing', rows: 2 },
      { id: 'stress', type: 'scale', label: 'Stress' },
      { id: 'workload', type: 'scale', label: 'Workload' },
      { id: 'notes', type: 'text', label: 'Evening routine and other observations', rows: 3 },
    ],
  },
];

// ---- small helpers -----------------------------------------------------------------------------------------

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const SVG = 'http://www.w3.org/2000/svg';
function svg(d, size = 22) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'sr-ico');
  for (const p of [].concat(d)) {
    const e = document.createElementNS(SVG, 'path');
    e.setAttribute('d', p); e.setAttribute('fill', 'none'); e.setAttribute('stroke', 'currentColor');
    e.setAttribute('stroke-width', '1.8'); e.setAttribute('stroke-linecap', 'round'); e.setAttribute('stroke-linejoin', 'round');
    s.append(e);
  }
  return s;
}
// one line drawing per routine practice
const ROUTINE_ICONS = {
  'Breathing / silence': ['M3 9h10a3 3 0 1 0-3-3', 'M3 13h15a3 3 0 1 1-3 3', 'M3 17h6'],
  Meditation: ['M12 5.5a2 2 0 1 0 0 .01', 'M12 9v5', 'M5 18c2-1 4.5-1.5 7-1.5s5 .5 7 1.5', 'M8 12.5 12 14l4-1.5'],
  'Movement / exercise': ['M14 4.5a1.6 1.6 0 1 0 0 .01', 'M9 20l3-5 3 2v4', 'M12 15l1-5-3 1-2 3', 'M13 10l3 2 3-1'],
  Reading: ['M3 6c3-1 6-1 9 1v12c-3-2-6-2-9-1z', 'M21 6c-3-1-6-1-9 1v12c3-2 6-2 9-1z'],
  Journaling: ['M15 4l5 5L9 20H4v-5z', 'M13 6l5 5'],
};
const CHECK = 'M5 12.5 10 17l9-10';

const pad = (n) => String(n).padStart(2, '0');
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dateStr(new Date());
const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// "YYYY-MM-DD" read as a local date (new Date("2026-12-30") would be UTC midnight)
function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
const weekday = (s) => { const d = parseDate(s); return d ? DAYS[d.getDay()] : ''; };
function addDays(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); }
let uid = 0;
const nextId = (p) => `sr-${p}-${++uid}`;

// ---- storage (this browser only) ----------------------------------------------------------------------------

// Older entries had a separate "I went for a walk" checkbox; it is now one of the Outdoors answers.
function upgrade(rec) {
  const m = rec.morning;
  if (m && 'walk' in m) {
    if (m.walk) m.outside = 'I went for a walk'; // otherwise keep the old Outside answer
    delete m.walk;
  }
  return rec;
}
function load(date) {
  try { return upgrade(JSON.parse(localStorage.getItem(STORE + date)) || {}); } catch { return {}; }
}
function save(date, rec) {
  const empty = SECTIONS.every((s) => !hasData(s, rec[s.id]));
  try {
    if (empty) localStorage.removeItem(STORE + date);
    else localStorage.setItem(STORE + date, JSON.stringify(rec));
    return true;
  } catch { return false; }
}
function savedDates() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORE) && parseDate(k.slice(STORE.length))) out.push(k.slice(STORE.length));
    }
  } catch { /* storage blocked */ }
  return out.sort();
}
function getPref(k) { try { return localStorage.getItem(k); } catch { return null; } }
function setPref(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

const isSet = (v) => v != null && v !== '' && !(Array.isArray(v) && !v.length) && v !== false;
const answerable = (s) => s.fields.filter((f) => f.id && f.type !== 'entry' && !f.optional);
function hasData(section, values) {
  if (!values) return false;
  return section.fields.some((f) => f.id && f.type !== 'entry' && isSet(values[f.id]));
}
function filledCount(section, values) {
  const fs = answerable(section);
  return { n: fs.filter((f) => isSet((values || {})[f.id])).length, of: fs.length };
}

// ---- the text that is copied --------------------------------------------------------------------------------

function fieldText(f, v) {
  switch (f.type) {
    case 'scale': return isSet(v) ? `${v}/10${f.reversed ? ' (10 = extremely sleepy)' : ''}` : null;
    case 'minutes': return isSet(v) ? `${v} min` : null;
    case 'count': return isSet(v) ? String(v) : null;
    case 'routine': return isSet(v) ? `${v.join(', ')} (${v.length} of ${f.options.length})` : null;
    case 'text': return isSet(v) ? String(v).trim().replace(/\n+/g, '\n  ') : null;
    default: return isSet(v) ? String(v) : null;
  }
}

function sectionLines(s, vals) {
  const L = [`${s.no} · ${s.title}`];
  for (const f of s.fields) {
    if (!f.id) continue;
    const t = fieldText(f, vals[f.id]);
    if (f.type === 'routine') { L.push(`${f.label}: ${t || 'none'}`); continue; }
    if (t == null) { if (!f.optional) L.push(`${f.label}: (not recorded)`); continue; }
    L.push(`${f.copyLabel || f.label}: ${t}`);
  }
  return L;
}

// One day; only = a section id to copy just that part.
export function recordText(date, rec, only = null) {
  const L = [`Sleep record: ${date} (${weekday(date)})`];
  let any = false;
  for (const s of SECTIONS) {
    if (only && s.id !== only) continue;
    const vals = rec[s.id] || {};
    if (!hasData(s, vals)) continue;
    any = true;
    L.push('', ...sectionLines(s, vals));
  }
  return any ? L.join('\n') : '';
}

export function allText(dates, get) {
  const days = dates.map((d) => recordText(d, get(d))).filter(Boolean);
  if (!days.length) return '';
  const head = `Sleep records: ${days.length} day${days.length > 1 ? 's' : ''} (${dates[0]} to ${dates.at(-1)})`;
  return [head, ...days].join('\n\n————————\n\n');
}

// ---- the page -----------------------------------------------------------------------------------------------

export function mount(el, opts = {}) {
  if (el.dataset.mounted) return;
  el.dataset.mounted = '1';
  const root = h('div', { class: 'sr', 'data-theme': opts.theme || el.dataset.theme || 'auto' });
  el.append(root);

  let date = todayStr();
  let rec = load(date);
  let tab = SECTIONS.some((s) => s.id === getPref(TAB_KEY)) ? getPref(TAB_KEY) : 'wake';

  const status = h('span', { class: 'sr-status', role: 'status' });
  const dateIn = h('input', { type: 'date', class: 'sr-in sr-date', value: date, required: true, 'aria-label': 'Date' });
  const dow = h('span', { class: 'sr-dow' });
  const savedSel = h('select', { class: 'sr-in sr-saved', 'aria-label': 'Saved days' });
  const tabs = h('div', { class: 'sr-tabs', role: 'tablist', 'aria-label': 'Parts of the record' });
  const panel = h('div', { class: 'sr-panel', role: 'tabpanel' });
  const out = h('textarea', { class: 'sr-in sr-out', rows: 8, readOnly: true, 'aria-label': 'Text that will be copied' });
  const copyMsg = h('span', { class: 'sr-copymsg', role: 'status' });
  const copyAllBtn = h('button', { type: 'button', class: 'sr-btn', onclick: () => copy('all') });

  function persist() {
    const ok = save(date, rec);
    status.textContent = ok ? `Saved in this browser · ${nowTime()}` : 'Could not save: browser storage is blocked or full.';
    status.classList.toggle('sr-err', !ok);
    refreshSaved();
    refreshTabs();
    out.value = recordText(date, rec, tab);
    copyMsg.textContent = '';
  }

  function refreshSaved() {
    const ds = savedDates().reverse();
    savedSel.replaceChildren(h('option', { value: '' }, ds.length ? `Saved days (${ds.length})` : 'No saved days'),
      ...ds.map((d) => h('option', { value: d, selected: d === date }, `${d} · ${weekday(d)}`)));
    copyAllBtn.textContent = `Copy everything saved${ds.length ? ` (${ds.length} day${ds.length > 1 ? 's' : ''})` : ''}`;
  }

  function refreshTabs() {
    tabs.replaceChildren(...SECTIONS.map((s) => {
      const c = filledCount(s, rec[s.id]);
      const on = s.id === tab;
      const state = c.n === 0 ? 'empty' : c.n === c.of ? 'complete' : `${c.n} of ${c.of}`;
      return h('button', { type: 'button', role: 'tab', class: `sr-tab${on ? ' sr-on' : ''}${c.n === c.of ? ' sr-done' : ''}`,
        'aria-selected': on ? 'true' : 'false', onclick: () => openTab(s.id) },
        h('span', { class: 'sr-tab-no' }, c.n === c.of ? svg(CHECK, 18) : s.no),
        h('span', { class: 'sr-tab-txt' }, h('span', { class: 'sr-tab-title' }, s.title), h('span', { class: 'sr-tab-sub' }, state)));
    }));
  }

  function openTab(id) {
    tab = id;
    setPref(TAB_KEY, id);
    renderPanel();
    refreshTabs();
    root.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function setDate(d) {
    if (!parseDate(d)) return;
    date = d;
    dateIn.value = d;
    rec = load(d);
    render();
  }

  dateIn.addEventListener('change', () => setDate(dateIn.value));
  savedSel.addEventListener('change', () => { if (savedSel.value) setDate(savedSel.value); });

  function render() {
    dow.textContent = weekday(date);
    renderPanel();
    refreshTabs();
    refreshSaved();
    status.textContent = Object.keys(rec).length ? 'Saved entry loaded.' : '';
  }

  function renderPanel() {
    const i = SECTIONS.findIndex((s) => s.id === tab);
    const s = SECTIONS[i];
    const next = SECTIONS[i + 1];
    panel.replaceChildren(section(s),
      h('section', { class: 'sr-card sr-final' },
        h('div', { class: 'sr-row sr-wrap' },
          h('button', { type: 'button', class: 'sr-btn sr-btn--primary', onclick: () => copy('section') }, `Copy this section (${s.no} ${s.title})`),
          copyAllBtn),
        copyMsg,
        h('details', { class: 'sr-preview' }, h('summary', {}, 'Show the text of this section'), out),
        h('div', { class: 'sr-row sr-wrap sr-between sr-foot' },
          next ? h('button', { type: 'button', class: 'sr-btn sr-btn--quiet', onclick: () => openTab(next.id) }, `Next: ${next.no} ${next.title} →`) : h('span'),
          h('button', { type: 'button', class: 'sr-btn sr-btn--quiet sr-btn--small', onclick: clearDay }, 'Clear this day')),
        h('p', { class: 'sr-small' }, 'Entries are saved only in this browser, one per date. Your phone and your laptop each keep their own; nothing is sent anywhere. Clearing site data in the browser deletes them.')));
    out.value = recordText(date, rec, tab);
    copyMsg.textContent = '';
  }

  function section(s) {
    const vals = (rec[s.id] = rec[s.id] || {});
    // the entry time is set the first time anything in this part is filled in
    const touch = () => {
      const ef = s.fields.find((f) => f.type === 'entry');
      if (ef && !vals[ef.id]) { vals[ef.id] = nowTime(); const inp = sec.querySelector('[data-entry]'); if (inp) inp.value = vals[ef.id]; }
      persist();
    };
    const sec = h('section', { class: 'sr-card', 'aria-labelledby': `sr-h-${s.id}` },
      h('h2', { class: 'sr-h2', id: `sr-h-${s.id}` }, h('span', { class: 'sr-no' }, s.no), ' · ', s.title),
      h('p', { class: 'sr-intro' }, s.intro),
      s.fields.map((f) => field(f, vals, touch, persist)));
    return sec;
  }

  function field(f, vals, touch, persistOnly) {
    const id = nextId(f.id || 'h');
    const hint = f.hint ? h('small', { class: 'sr-hint' }, f.hint) : null;
    switch (f.type) {
      case 'heading':
        return h('div', { class: 'sr-subhead' }, h('h3', { class: 'sr-h3' }, f.label), hint);
      case 'time':
      case 'entry': {
        const inp = h('input', { id, type: 'time', class: 'sr-in sr-time', value: vals[f.id] || '', 'data-entry': f.type === 'entry' ? '' : null,
          oninput: (e) => { vals[f.id] = e.target.value; f.type === 'entry' ? persistOnly() : touch(); } });
        const now = h('button', { type: 'button', class: 'sr-btn sr-btn--small', onclick: () => { inp.value = nowTime(); vals[f.id] = inp.value; f.type === 'entry' ? persistOnly() : touch(); } }, 'Now');
        return h('div', { class: 'sr-field' }, h('label', { for: id, class: 'sr-label' }, f.label), hint, h('div', { class: 'sr-row' }, inp, now));
      }
      case 'minutes':
      case 'count': {
        const inp = h('input', { id, type: 'number', inputMode: 'numeric', min: 0, max: f.type === 'count' ? 50 : 600, step: 1, class: 'sr-in sr-num', value: vals[f.id] ?? '',
          oninput: (e) => { const v = e.target.value; vals[f.id] = v === '' ? '' : Math.max(0, Math.round(Number(v))); touch(); } });
        const quick = f.type === 'minutes' ? [5, 10, 15, 20, 30, 45, 60] : [0, 1, 2, 3, 4];
        return h('div', { class: 'sr-field' }, h('label', { for: id, class: 'sr-label' }, f.label), hint,
          h('div', { class: 'sr-row sr-wrap' }, inp, h('span', { class: 'sr-unit' }, f.unit),
            quick.map((q) => h('button', { type: 'button', class: 'sr-chip', onclick: () => { inp.value = q; vals[f.id] = q; touch(); } }, String(q)))));
      }
      case 'scale': {
        // starts "not set": an untouched slider is not copied as 5
        const v = vals[f.id];
        const outEl = h('output', { class: 'sr-val', for: id }, isSet(v) ? `${v}/10` : '–/10');
        const range = h('input', { id, type: 'range', min: 1, max: 10, step: 1, value: isSet(v) ? v : 5, class: 'sr-range' + (isSet(v) ? '' : ' sr-unset'),
          oninput: (e) => { vals[f.id] = Number(e.target.value); outEl.textContent = `${vals[f.id]}/10`; range.classList.remove('sr-unset'); clearBtn.hidden = false; touch(); } });
        // a tap on the middle of an unset slider gives no input event: count it as 5
        range.addEventListener('pointerup', () => { if (!isSet(vals[f.id])) range.dispatchEvent(new Event('input')); });
        const clearBtn = h('button', { type: 'button', class: 'sr-clear', hidden: !isSet(v), 'aria-label': `Clear ${f.label}`, title: 'Clear',
          onclick: () => { delete vals[f.id]; range.value = 5; range.classList.add('sr-unset'); outEl.textContent = '–/10'; clearBtn.hidden = true; persistOnly(); } }, '×');
        return h('div', { class: 'sr-field sr-scale' },
          h('div', { class: 'sr-row sr-between' }, h('label', { for: id, class: 'sr-label' }, f.label), h('span', { class: 'sr-row' }, outEl, clearBtn)),
          range,
          h('div', { class: 'sr-ends', 'aria-hidden': 'true' }, h('span', {}, '1'), h('span', {}, '10')));
      }
      case 'choice': {
        const name = nextId('c');
        return h('fieldset', { class: 'sr-field sr-fs' }, h('legend', { class: 'sr-label' }, f.label), hint,
          h('div', { class: 'sr-opts' }, f.options.map((o) => h('label', { class: 'sr-opt' },
            h('input', { type: 'radio', name, value: o, checked: vals[f.id] === o, onchange: () => { vals[f.id] = o; touch(); },
              // a second tap on the chosen option clears the answer
              onclick: (e) => { if (e.target.dataset.was === '1') { e.target.checked = false; delete vals[f.id]; e.target.dataset.was = ''; persistOnly(); } },
              onpointerdown: (e) => { e.target.dataset.was = e.target.checked ? '1' : ''; } }),
            h('span', {}, o)))));
      }
      case 'routine':
        return routineField(f, vals, touch);
      case 'text':
        return h('div', { class: 'sr-field' }, h('label', { for: id, class: 'sr-label' }, f.label), hint,
          h('textarea', { id, class: 'sr-in sr-text', rows: f.rows || 2, value: vals[f.id] || '', oninput: (e) => { vals[f.id] = e.target.value; touch(); } }));
      default:
        return null;
    }
  }

  // Miracle Morning: a tile per practice, today's progress, and the last 7 days from the saved entries.
  function routineField(f, vals, touch) {
    const box = h('div', { class: 'sr-routine' });
    const draw = () => {
      const done = new Set(vals[f.id] || []);
      const n = done.size;
      const tiles = f.options.map((o) => h('button', { type: 'button', class: `sr-tile${done.has(o) ? ' sr-on' : ''}`, 'aria-pressed': done.has(o) ? 'true' : 'false',
        onclick: () => {
          done.has(o) ? done.delete(o) : done.add(o);
          vals[f.id] = f.options.filter((x) => done.has(x));
          touch();
          draw();
        } },
        svg(ROUTINE_ICONS[o] || CHECK, 26), h('span', { class: 'sr-tile-label' }, o), h('span', { class: 'sr-tile-mark', 'aria-hidden': 'true' }, done.has(o) ? svg(CHECK, 16) : '')));
      const segs = h('div', { class: 'sr-segs', role: 'img', 'aria-label': `${n} of ${f.options.length} done` },
        f.options.map((o) => h('span', { class: `sr-seg${done.has(o) ? ' sr-on' : ''}` })));
      // last 7 days up to the shown date; the shown date uses what is on screen now
      const days = Array.from({ length: 7 }, (_, k) => addDays(date, k - 6));
      const doneOn = (d) => new Set(d === date ? vals[f.id] || [] : load(d).morning?.[f.id] || []);
      const sets = days.map(doneOn);
      const grid = h('table', { class: 'sr-week' },
        h('caption', {}, 'Last 7 days'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'sr-vh' }, 'Practice')),
          days.map((d) => h('th', { scope: 'col', class: d === date ? 'sr-today' : '' }, weekday(d).slice(0, 2), h('br'), h('small', {}, d.slice(8)))),
          h('th', { scope: 'col' }, '/7'))),
        h('tbody', {}, f.options.map((o) => h('tr', {},
          h('th', { scope: 'row' }, svg(ROUTINE_ICONS[o] || CHECK, 16), h('span', { class: 'sr-week-name' }, o)),
          sets.map((s, k) => h('td', { class: `${s.has(o) ? 'sr-on' : ''}${days[k] === date ? ' sr-today' : ''}`, title: `${days[k]} · ${o}: ${s.has(o) ? 'done' : 'not done'}` },
            h('span', { class: 'sr-dot' }), h('span', { class: 'sr-vh' }, s.has(o) ? 'done' : 'not done'))),
          h('td', { class: 'sr-week-n' }, String(sets.filter((s) => s.has(o)).length))))),
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Total'),
          sets.map((s, k) => h('td', { class: days[k] === date ? 'sr-today' : '' }, String(s.size))), h('td'))));
      box.replaceChildren(
        h('div', { class: 'sr-row sr-between' }, h('span', { class: 'sr-label' }, f.label), h('span', { class: 'sr-val' }, `${n}/${f.options.length}`)),
        f.hint ? h('small', { class: 'sr-hint' }, f.hint) : null,
        segs,
        h('div', { class: 'sr-tiles' }, tiles),
        h('div', { class: 'sr-scroll-x' }, grid));
    };
    draw();
    return h('div', { class: 'sr-field' }, box);
  }

  async function writeClipboard(text) {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* not allowed here: fall back */ }
    if (!ok) {
      const ta = h('textarea', { class: 'sr-offscreen', readOnly: true, value: text });
      root.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    return ok;
  }

  async function copy(what) {
    let text, label;
    if (what === 'section') {
      const s = SECTIONS.find((x) => x.id === tab);
      text = recordText(date, rec, tab);
      label = `${s.no} ${s.title} of ${date}`;
      if (!text) { copyMsg.textContent = 'Nothing filled in yet in this section.'; return; }
    } else {
      const ds = savedDates();
      text = allText(ds, (d) => (d === date ? rec : load(d)));
      label = `${ds.length} saved day${ds.length === 1 ? '' : 's'}`;
      if (!text) { copyMsg.textContent = 'Nothing saved yet.'; return; }
    }
    const ok = await writeClipboard(text);
    if (!ok) { out.value = text; out.closest('details').open = true; out.focus(); out.select(); }
    copyMsg.textContent = ok ? `Copied: ${label}.` : 'Could not copy automatically: the text is selected below, copy it by hand.';
    copyMsg.classList.toggle('sr-err', !ok);
  }

  function clearDay() {
    if (!confirm(`Delete everything filled in for ${date} (${weekday(date)}), all three parts? This cannot be undone.`)) return;
    try { localStorage.removeItem(STORE + date); } catch { /* ignore */ }
    rec = {};
    render();
    status.textContent = 'Day cleared.';
  }

  root.append(
    h('header', { class: 'sr-head' },
      h('h1', { class: 'sr-title' }, 'Sleep record'),
      h('div', { class: 'sr-row sr-wrap' }, h('label', { class: 'sr-row' }, h('span', { class: 'sr-label' }, 'Date'), dateIn), dow,
        h('button', { type: 'button', class: 'sr-btn sr-btn--small', onclick: () => setDate(todayStr()) }, 'Today'), savedSel),
      status),
    tabs,
    panel);
  render();
}

function autoMount() { document.querySelectorAll('[data-sleep-record]').forEach((el) => mount(el)); }
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount);
  else autoMount();
}
