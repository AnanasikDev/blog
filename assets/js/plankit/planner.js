// PlanKit — the planner: a week of days one after another, each with its tasks, overview and
// note, then the week overview; or the whole week as one sortable list. The pool sits on the
// right. Everything stays editable; edits update rows and overviews in place, while adding,
// moving, filtering and sorting rebuild the lists.

import { h, btn, isoDate, shiftDate } from './dom.js';
import {
  STATUSES, PRIORITIES, SORTS, actual, deviation, summarize, topCategory, fmtTime,
  matches, sortItems, emptyFilter, filterCount, mondayOf, weekDates, weekNumber, parseTime, normTask,
} from './model.js';
import { SETTINGS, POOL, dayPath, weekPath, json, readDay, readPool, readWeek, readSettings } from './data.js';
import { dot, prioPicker, catSelect, statusCell, timeInput, devCell, overview, closePopup, titleField, fitAll, fitHeight } from './ui.js';

export const UI_KEY = 'plankit:ui';
const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fmt = (iso, o) => toDate(iso).toLocaleDateString(undefined, o);
const short = (iso) => fmt(iso, { weekday: 'short', day: 'numeric' });

function loadUi() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(UI_KEY) || '{}'); } catch { /* ignore */ }
  return {
    monday: mondayOf(isoDate()),
    mode: saved.mode === 'list' ? 'list' : 'days',
    sort: SORTS.some((s) => s.id === saved.sort) ? saved.sort : '',
    dir: saved.dir === -1 ? -1 : 1,
    poolSort: SORTS.some((s) => s.id === saved.poolSort) ? saved.poolSort : 'prio',
    filter: emptyFilter(),
    showFilters: false,
    openNotes: new Set(), // task ids with their notes open
    allNotes: false,      // open every task that has notes
    lastCat: '',
  };
}
const saveUi = (u) => { try { localStorage.setItem(UI_KEY, JSON.stringify({ mode: u.mode, sort: u.sort, dir: u.dir, poolSort: u.poolSort })); } catch { /* ignore */ } };

export async function planner(ctx) {
  const { store } = ctx;
  const ui = (ctx.state.planner ??= loadUi());
  const dates = weekDates(ui.monday);
  const [settingsText, poolText, weekText, ...dayTexts] = await Promise.all([
    store.read(SETTINGS), store.read(POOL), store.read(weekPath(ui.monday)), ...dates.map((d) => store.read(dayPath(d)))]);
  const settings = readSettings(settingsText);
  const cats = settings.categories;
  const pool = readPool(poolText);
  const week = readWeek(weekText, ui.monday);
  const days = new Map(dates.map((d, i) => [d, readDay(dayTexts[i], d)]));
  const today = isoDate();

  // ---- saving and moving -------------------------------------------------------------------

  const list = (key) => (key === 'pool' ? pool.tasks : days.get(key).tasks);
  function save(key) {
    if (key === 'pool') ctx.queue(POOL, () => json({ tasks: pool.tasks }));
    else if (key === 'week') ctx.queue(weekPath(week.week), () => json(week));
    else { const day = days.get(key); ctx.queue(dayPath(key), () => json(day)); }
  }
  const lists = () => [['pool', pool.tasks], ...[...days].map(([d, day]) => [d, day.tasks])];
  const keyOf = (t) => lists().find(([, l]) => l.includes(t))?.[0];

  function move(t, fromKey, toKey, index) {
    const from = list(fromKey), to = list(toKey);
    const i = from.indexOf(t);
    if (i < 0) return;
    from.splice(i, 1);
    if (index == null || index < 0) index = to.length;
    else if (from === to && index > i) index--; // the list got shorter above the drop point
    to.splice(Math.min(index, to.length), 0, t);
    if (toKey === 'pool') stopTimer(t);
    save(fromKey);
    if (toKey !== fromKey) save(toKey);
    renderAll();
  }

  function remove(t, key) {
    if (t.text.trim() && !confirm(`Delete “${t.text.trim()}”?`)) return;
    const l = list(key);
    l.splice(l.indexOf(t), 1);
    save(key);
    renderAll();
  }

  // ---- timers: one at a time; the running one keeps its start time in the file ---------------

  function stopTimer(t) {
    if (!t.timer) return;
    t.spent += Math.max(0, Math.round((Date.now() - t.timer) / 60000));
    t.timer = null;
    save(keyOf(t));
    refreshers.get(t)?.();
  }
  function startTimer(t) {
    for (const [, l] of lists()) for (const x of l) if (x !== t) stopTimer(x);
    t.timer = Date.now();
    if (t.status === 'todo' || t.status === 'postponed') t.status = 'progress';
    save(keyOf(t));
  }
  let resizeT = 0;
  const onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(() => { fitAll(content); fitAll(side); }, 150); };
  window.addEventListener('resize', onResize);

  const ticker = setInterval(() => {
    let any = false;
    for (const [, l] of lists()) for (const t of l) if (t.timer) { any = true; refreshers.get(t)?.(); }
    if (any) renderStats();
  }, 15000);

  // ---- drag and drop -----------------------------------------------------------------------------

  let drag = null;
  function draggable(handle, row, t, key) {
    handle.draggable = true;
    handle.addEventListener('dragstart', (e) => {
      closePopup();
      drag = { t, key };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', t.text);
      e.dataTransfer.setDragImage(row, 16, 16);
      row.classList.add('pk-dragging');
    });
    handle.addEventListener('dragend', () => { drag = null; row.classList.remove('pk-dragging'); });
  }
  // Dropping on a day or the pool. In manual order it lands before the row under the pointer.
  function dropZone(el, key, manual) {
    el.addEventListener('dragover', (e) => { if (!drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('pk-drop'); });
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('pk-drop'); });
    el.addEventListener('drop', (e) => {
      if (!drag) return;
      e.preventDefault();
      el.classList.remove('pk-drop');
      let index = null;
      if (manual()) {
        const under = [...el.querySelectorAll('[data-row]')].find((r) => { const b = r.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
        if (under) index = list(key).indexOf(under.__t);
      }
      move(drag.t, drag.key, key, index);
    });
  }

  // ---- a task row in the grid ---------------------------------------------------------------------

  const refreshers = new Map(); // task -> refresh computed cells
  const visibleDates = () => dates.filter((d, i) => i < 5 || settings.weekend || days.get(d).tasks.length || days.get(d).note);

  function taskRow(t, key, inList) {
    const row = h('div', { class: ['pk-trow', inList && 'pk-trow--list'], 'data-row': '' });
    row.__t = t;
    const changed = (what) => {
      if (what === 'status' && t.timer && !['todo', 'progress', 'partial'].includes(t.status)) stopTimer(t);
      save(key);
      refresh();
      renderStats();
    };
    const handle = h('span', { class: 'pk-handle', title: 'Drag to another day, to another place in the list, or to the pool' }, '⠿');
    draggable(handle, row, t, key);
    const title = titleField(t, () => save(key));
    let daySel = null;
    if (inList) {
      daySel = h('select', { class: 'pk-in pk-daysel', 'aria-label': 'Day', title: 'Move to another day' },
        visibleDates().map((d) => h('option', { value: d }, short(d))));
      daySel.value = key;
      daySel.addEventListener('change', () => move(t, key, daySel.value));
    }
    const status = statusCell(t, changed);
    const est = timeInput(() => t.est, (v) => { t.est = v; changed(); }, 'Expected', 'pk-est');
    const act = timeInput(() => actual(t), (v) => { t.spent = v; if (t.timer) t.timer = Date.now(); changed(); }, 'Actual', 'pk-act');
    const timer = h('button', { type: 'button', class: 'pk-timer' });
    timer.addEventListener('click', () => { if (t.timer) stopTimer(t); else startTimer(t); refresh(); status.refresh(); renderStats(); });
    const dev = h('span', { class: 'pk-devwrap' });

    // Expectation (before) and reflection (after), in a panel under the row.
    const notesBtn = h('button', { type: 'button', class: 'pk-notes-btn' }, '✎');
    const panel = h('div', { class: 'pk-tnotes' });
    const hasNotes = () => !!(t.expect.trim() || t.reflect.trim());
    const paintNotes = () => {
      notesBtn.classList.toggle('pk-has', hasNotes());
      notesBtn.title = hasNotes() ? [t.expect && `Expected: ${t.expect}`, t.reflect && `Reflection: ${t.reflect}`].filter(Boolean).join('\n\n') : 'Add an expectation or reflection';
      notesBtn.setAttribute('aria-expanded', String(!panel.hidden));
    };
    const note = (field, label, placeholder) => {
      const a = h('textarea', { class: 'pk-in pk-fit', rows: 2, placeholder, 'aria-label': label });
      a.value = t[field];
      a.addEventListener('input', () => { t[field] = a.value; fitHeight(a); save(key); paintNotes(); });
      return h('label', { class: 'pk-tnote' }, h('span', { class: 'pk-label' }, label), a);
    };
    panel.append(note('expect', 'Expectation', 'Before: what do you expect?'), note('reflect', 'Reflection', 'After: how did it go?'));
    panel.hidden = !(ui.openNotes.has(t.id) || (ui.allNotes && hasNotes()));
    notesBtn.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      panel.hidden ? ui.openNotes.delete(t.id) : ui.openNotes.add(t.id);
      paintNotes();
      fitAll(panel);
      if (!panel.hidden) panel.querySelector(t.expect && !t.reflect ? '.pk-tnote:last-child textarea' : 'textarea').focus();
    });
    paintNotes();

    function refresh() {
      row.dataset.st = t.status;
      row.classList.toggle('pk-running', !!t.timer);
      act.refresh();
      status.refresh();
      timer.textContent = t.timer ? '■' : '▶';
      timer.title = t.timer ? `Stop the timer (started ${new Date(t.timer).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })})` : 'Start a timer: adds to Actual when stopped';
      timer.setAttribute('aria-label', t.timer ? 'Stop timer' : 'Start timer');
      dev.replaceChildren(devCell(deviation(t), t.est));
    }
    refreshers.set(t, refresh);
    row.append(...[handle, prioPicker(t, changed), title, notesBtn, daySel, catSelect(t, cats, () => { ui.lastCat = t.cat; changed(); }), status, est, act, timer, dev,
      btn('×', () => remove(t, key), 'pk-x', { title: 'Delete', 'aria-label': 'Delete' })].filter(Boolean));
    refresh();
    return [row, panel];
  }

  function headRow(inList) {
    const col = (label, key, cls = '') => {
      if (!key) return h('span', { class: cls }, label);
      const on = ui.sort === key;
      return h('button', { type: 'button', class: ['pk-th', cls, on && 'pk-on'], title: `Sort by ${label.toLowerCase()}`, onclick: () => {
        if (!on) { ui.sort = key; ui.dir = 1; } else if (ui.dir === 1) ui.dir = -1; else ui.sort = '';
        saveUi(ui); renderToolbar(); renderContent();
      } }, label, on ? (ui.dir === 1 ? ' ↓' : ' ↑') : '');
    };
    return h('div', { class: ['pk-trow', 'pk-thead', inList && 'pk-trow--list'] },
      h('span'), col('P', 'prio', 'pk-c'), col('Task', 'text'), h('span'), inList ? col('Day', '') : null, col('Category', 'cat'), col('Status', 'status'),
      col('Expected', 'est', 'pk-r'), col('Actual', 'spent', 'pk-r'), h('span'), col('Deviation', 'dev', 'pk-r'), h('span'));
  }

  const view = (tasks) => sortItems(tasks.filter((t) => matches(t, ui.filter)).map((t) => ({ t })), ui.sort, ui.dir, cats).map((x) => x.t);

  // ---- toolbar ---------------------------------------------------------------------------------------

  const toolbar = h('div', { class: 'pk-toolbar' });
  const content = h('div', { class: 'pk-content' });

  function renderToolbar() {
    const shown = visibleDates();
    const goWeek = (m) => { ui.monday = m; ctx.rerender(); };
    const search = h('input', { type: 'search', class: 'pk-in pk-search', placeholder: 'Search tasks', 'aria-label': 'Search tasks', value: ui.filter.q });
    let deb = 0;
    search.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => { ui.filter.q = search.value; renderContent(); renderPool(); filterBtn.textContent = filterLabel(); }, 150); });
    const filterLabel = () => `Filter${filterCount(ui.filter) ? ` (${filterCount(ui.filter)})` : ''}`;
    const filterBtn = btn(filterLabel(), () => { ui.showFilters = !ui.showFilters; renderToolbar(); }, ['pk-btn--small', (ui.showFilters || filterCount(ui.filter)) && 'pk-on'], { 'aria-expanded': String(ui.showFilters) });
    const sortSel = h('select', { class: 'pk-in pk-sortsel', 'aria-label': 'Sort' }, SORTS.map((s) => h('option', { value: s.id }, s.id ? `Sort: ${s.label}` : s.label)));
    sortSel.value = ui.sort;
    sortSel.addEventListener('change', () => { ui.sort = sortSel.value; ui.dir = 1; saveUi(ui); renderToolbar(); renderContent(); });
    const dirBtn = ui.sort ? btn(ui.dir === 1 ? '↓' : '↑', () => { ui.dir = -ui.dir; saveUi(ui); renderToolbar(); renderContent(); }, 'pk-btn--small', { title: 'Reverse the order' }) : null;
    const mode = (id, label) => btn(label, () => { ui.mode = id; saveUi(ui); renderToolbar(); renderContent(); }, ['pk-btn--small', ui.mode === id && 'pk-on'], { 'aria-pressed': String(ui.mode === id) });

    const chip = (set, id, label, color) => btn([color !== undefined ? dot(color) : null, label], () => {
      set.has(id) ? set.delete(id) : set.add(id);
      renderToolbar(); renderContent(); renderPool();
    }, ['pk-chip', set.has(id) && 'pk-on'], { 'aria-pressed': String(set.has(id)) });
    const f = ui.filter;
    const filters = ui.showFilters ? h('div', { class: 'pk-filters' },
      h('div', { class: 'pk-frow' }, h('span', { class: 'pk-label' }, 'Category'), cats.map((c) => chip(f.cats, c.id, c.name, c.color)), chip(f.cats, '', 'None', '')),
      h('div', { class: 'pk-frow' }, h('span', { class: 'pk-label' }, 'Status'), STATUSES.map((s) => chip(f.statuses, s.id, s.label))),
      h('div', { class: 'pk-frow' }, h('span', { class: 'pk-label' }, 'Priority'), PRIORITIES.map((p) => chip(f.prios, p.id, p.label, p.color)), chip(f.prios, '', 'None', '')),
      filterCount(f) ? btn('Clear all filters', () => { ui.filter = emptyFilter(); renderToolbar(); renderContent(); renderPool(); }, 'pk-btn--small pk-btn--quiet') : null) : null;

    toolbar.replaceChildren(...[
      h('div', { class: 'pk-trow-1' },
        btn('‹', () => goWeek(shiftDate(ui.monday, -7)), 'pk-btn--icon', { title: 'Previous week', 'aria-label': 'Previous week' }),
        h('h3', { class: 'pk-h3 pk-weeklabel' }, `Week ${weekNumber(ui.monday)}`, h('span', { class: 'pk-muted-i' }, ` · ${fmt(shown[0], { day: 'numeric', month: 'short' })} – ${fmt(shown[shown.length - 1], { day: 'numeric', month: 'short', year: 'numeric' })}`)),
        btn('›', () => goWeek(shiftDate(ui.monday, 7)), 'pk-btn--icon', { title: 'Next week', 'aria-label': 'Next week' }),
        ui.monday === mondayOf(today) ? h('span', { class: 'pk-tag' }, 'This week') : btn('This week', () => goWeek(mondayOf(today)), 'pk-btn--small'),
        h('span', { class: 'pk-spacer' }),
        h('span', { class: 'pk-seg' }, mode('days', 'Days'), mode('list', 'Week list'))),
      h('div', { class: 'pk-trow-2' }, search, filterBtn, sortSel, dirBtn,
        btn('✎ Notes', () => { ui.allNotes = !ui.allNotes; if (!ui.allNotes) ui.openNotes.clear(); renderToolbar(); renderContent(); },
          ['pk-btn--small', ui.allNotes && 'pk-on'], { title: 'Show every expectation and reflection', 'aria-pressed': String(ui.allNotes) })),
      filters].filter(Boolean));
  }

  // ---- days ------------------------------------------------------------------------------------------

  const dayOv = new Map();
  let weekOv = null, listFoot = null, listItems = [];

  function daySection(date) {
    const day = days.get(date);
    const shown = view(day.tasks);
    const grid = h('div', { class: 'pk-grid', role: 'table' }, headRow(false), shown.map((t) => taskRow(t, date, false)));
    const hidden = day.tasks.length - shown.length;

    const text = h('input', { type: 'text', class: 'pk-in pk-grow', placeholder: 'Add a task…', 'aria-label': `New task for ${fmt(date, { weekday: 'long' })}` });
    const cat = h('select', { class: 'pk-in pk-cat', 'aria-label': 'Category' }, [['', '—'], ...cats.map((c) => [c.id, c.name])].map(([v, l]) => h('option', { value: v }, l)));
    cat.value = ui.lastCat;
    const est = h('input', { type: 'text', class: 'pk-in pk-time', placeholder: 'expected', 'aria-label': 'Expected time' });
    const add = h('form', { class: 'pk-add', onsubmit: (e) => {
      e.preventDefault();
      const m = parseTime(est.value);
      if (!text.value.trim()) return;
      if (Number.isNaN(m)) { est.classList.add('pk-bad'); return; }
      ui.lastCat = cat.value;
      day.tasks.push(normTask({ text: text.value.trim(), cat: cat.value, est: m }));
      save(date);
      renderAll();
      content.querySelector(`[data-date="${date}"] .pk-add .pk-grow`)?.focus();
    } }, text, cat, est, h('button', { type: 'submit', class: 'pk-btn pk-btn--primary' }, 'Add'));

    const note = h('textarea', { class: 'pk-in pk-area', rows: 2, placeholder: `Note for ${fmt(date, { weekday: 'long' })} (optional)`, 'aria-label': 'Note for the day' });
    note.value = day.note;
    note.addEventListener('input', () => { day.note = note.value; save(date); });

    const ov = h('div');
    dayOv.set(date, ov);
    const sec = h('section', { class: ['pk-day', date === today && 'pk-today'], 'data-date': date },
      h('header', { class: 'pk-day-h' },
        h('h3', { class: 'pk-h3' }, fmt(date, { weekday: 'long' }), h('span', { class: 'pk-muted-i' }, ` ${fmt(date, { day: 'numeric', month: 'long' })}`)),
        date === today ? h('span', { class: 'pk-tag' }, 'Today') : null),
      grid,
      hidden ? h('p', { class: 'pk-hidden-n' }, `${hidden} more hidden by filters`) : null,
      add, ov, note);
    dropZone(sec, date, () => !ui.sort);
    return sec;
  }

  function weekSection() {
    weekOv = h('div');
    const note = h('textarea', { class: 'pk-in pk-area', rows: 3, placeholder: 'Note for the week (optional)', 'aria-label': 'Note for the week' });
    note.value = week.note;
    note.addEventListener('input', () => { week.note = note.value; save('week'); });
    return h('section', { class: 'pk-day pk-week' }, h('header', { class: 'pk-day-h' }, h('h3', { class: 'pk-h3' }, 'Week overview')), weekOv, note);
  }

  function weekTables() {
    const now = Date.now();
    const shown = visibleDates();
    const all = shown.flatMap((d) => days.get(d).tasks);
    const sum = summarize(all, now);
    const max = settings.weekMax;
    const dayRows = shown.map((d) => {
      const s = summarize(days.get(d).tasks, now), top = topCategory(s);
      return h('tr', null, h('td', null, short(d)), h('td', { class: 'pk-num' }, fmtTime(s.est, '–')), h('td', { class: 'pk-num' }, fmtTime(s.spent, '–')),
        h('td', { class: 'pk-num' }, s.hasDev ? devCell(s.dev, s.est) : '–'), h('td', { class: 'pk-num' }, `${s.status.done || 0}/${s.count}`),
        h('td', null, top ? cats.find((c) => c.id === top.id)?.name ?? '–' : '–'));
    });
    const catRows = [...sum.cats].sort((a, b) => b[1].spent - a[1].spent || b[1].est - a[1].est).map(([id, c]) => {
      const info = cats.find((x) => x.id === id);
      return h('tr', null, h('td', null, dot(info?.color || '#8a8f9c'), ' ', info?.name ?? (id || 'No category')),
        h('td', { class: 'pk-num' }, fmtTime(c.est, '–')), h('td', { class: 'pk-num' }, fmtTime(c.spent, '–')),
        h('td', { class: 'pk-num' }, sum.spent ? `${Math.round((c.spent / sum.spent) * 100)}%` : '–'),
        h('td', { class: 'pk-num' }, `${Math.round((c.spent / max) * 100)}%`), h('td', { class: 'pk-num' }, String(c.n)));
    });
    const th = (...l) => h('thead', null, h('tr', null, l.map((x, i) => h('th', { class: i ? 'pk-num' : '' }, x))));
    return h('div', null,
      overview(all, cats, max, now),
      h('div', { class: 'pk-wtables' },
        h('table', { class: 'pk-table' }, th('Day', 'Planned', 'Spent', 'Deviation', 'Done', 'Mostly'), h('tbody', null, dayRows)),
        h('table', { class: 'pk-table' }, th('Category', 'Planned', 'Spent', 'Share', `of ${fmtTime(max)}`, 'Tasks'), h('tbody', null, catRows))));
  }

  // ---- week list ---------------------------------------------------------------------------------

  function listSection() {
    const shown = visibleDates();
    const items = shown.flatMap((d) => days.get(d).tasks.filter((t) => matches(t, ui.filter)).map((t) => ({ t, d })));
    listItems = sortItems(items, ui.sort, ui.dir, cats);
    const total = shown.reduce((n, d) => n + days.get(d).tasks.length, 0);
    listFoot = h('div', { class: 'pk-listfoot' });
    return h('section', { class: 'pk-day' },
      h('header', { class: 'pk-day-h' }, h('h3', { class: 'pk-h3' }, 'All tasks this week'),
        h('span', { class: 'pk-muted-i' }, total > listItems.length ? `${listItems.length} of ${total} shown` : `${total} tasks`)),
      h('div', { class: 'pk-grid pk-grid--list' }, headRow(true), listItems.map(({ t, d }) => taskRow(t, d, true))),
      listFoot);
  }

  function renderListFoot() {
    if (!listFoot) return;
    const ts = listItems.map((x) => x.t), s = summarize(ts);
    listFoot.replaceChildren(`${ts.length} shown · planned ${fmtTime(s.est, '0m')} · spent ${fmtTime(s.spent, '0m')} · deviation `, s.hasDev ? devCell(s.dev, s.est) : '–');
  }

  // ---- pool --------------------------------------------------------------------------------------

  const side = h('aside', { class: 'pk-card pk-pool' });
  dropZone(side, 'pool', () => !ui.poolSort);

  function poolCard(t) {
    const card = h('div', { class: 'pk-pcard', 'data-row': '' });
    card.__t = t;
    const changed = () => { save('pool'); renderPoolHead(); };
    const handle = h('span', { class: 'pk-handle', title: 'Drag onto a day' }, '⠿');
    draggable(handle, card, t, 'pool');
    const title = titleField(t, () => save('pool'));
    const plan = h('select', { class: 'pk-in pk-plan', 'aria-label': 'Plan on a day', title: 'Plan on a day of this week' },
      h('option', { value: '' }, 'Plan on…'), visibleDates().map((d) => h('option', { value: d }, short(d) + (d === today ? ' (today)' : ''))));
    plan.addEventListener('change', () => { if (plan.value) move(t, 'pool', plan.value); });
    card.append(
      h('div', { class: 'pk-pline' }, handle, prioPicker(t, changed), title, btn('×', () => remove(t, 'pool'), 'pk-x', { title: 'Delete', 'aria-label': 'Delete' })),
      h('div', { class: 'pk-pline pk-pline--2' }, catSelect(t, cats, changed), timeInput(() => t.est, (v) => { t.est = v; changed(); }, 'Expected', 'pk-est'), plan));
    return card;
  }

  const poolHead = h('div', { class: 'pk-pool-h' });
  function renderPoolHead() {
    const est = pool.tasks.reduce((s, t) => s + t.est, 0);
    const sortSel = h('select', { class: 'pk-in pk-sortsel', 'aria-label': 'Sort the pool' },
      SORTS.filter((s) => ['', 'prio', 'est', 'cat', 'text'].includes(s.id)).map((s) => h('option', { value: s.id }, s.label)));
    sortSel.value = ui.poolSort;
    sortSel.addEventListener('change', () => { ui.poolSort = sortSel.value; saveUi(ui); renderPool(); });
    poolHead.replaceChildren(
      h('div', null, h('h3', { class: 'pk-h3' }, 'Pool'), h('span', { class: 'pk-muted-i' }, `${pool.tasks.length} tasks · ${fmtTime(est, '0m')}`)),
      sortSel);
  }

  function renderPool() {
    renderPoolHead();
    const shown = sortItems(pool.tasks.filter((t) => matches(t, ui.filter, false)).map((t) => ({ t })), ui.poolSort, 1, cats).map((x) => x.t);
    const text = h('input', { type: 'text', class: 'pk-in pk-grow', placeholder: 'Add to the pool…', 'aria-label': 'New pool task' });
    const add = h('form', { class: 'pk-add', onsubmit: (e) => {
      e.preventDefault();
      if (!text.value.trim()) return;
      pool.tasks.unshift(normTask({ text: text.value.trim(), cat: ui.lastCat }));
      save('pool');
      renderPool();
      side.querySelector('.pk-add .pk-grow')?.focus();
    } }, text, h('button', { type: 'submit', class: 'pk-btn' }, 'Add'));
    const hidden = pool.tasks.length - shown.length;
    side.replaceChildren(...[poolHead, add,
      h('div', { class: 'pk-plist' }, shown.map(poolCard)),
      hidden ? h('p', { class: 'pk-hidden-n' }, `${hidden} more hidden by filters`) : null,
      h('p', { class: 'pk-hint' }, 'Drag a task by ⠿ onto a day, or back here from a day.')].filter(Boolean));
    requestAnimationFrame(() => fitAll(side));
  }

  // ---- render ------------------------------------------------------------------------------------

  function renderStats() {
    const now = Date.now();
    for (const [d, el] of dayOv) el.replaceChildren(overview(days.get(d).tasks, cats, settings.dayMax, now));
    weekOv?.replaceChildren(weekTables());
    renderListFoot();
  }

  function renderContent() {
    closePopup();
    refreshers.clear();
    dayOv.clear();
    weekOv = listFoot = null;
    if (ui.mode === 'list') content.replaceChildren(listSection(), weekSection());
    else content.replaceChildren(...visibleDates().map(daySection), weekSection());
    renderStats();
    requestAnimationFrame(() => fitAll(content));
  }

  function renderAll() { renderToolbar(); renderContent(); renderPool(); }

  renderAll();
  return {
    el: h('div', { class: 'pk-planner' }, h('div', { class: 'pk-main' }, h('div', { class: 'pk-card pk-tbar' }, toolbar), content), side),
    paths: [SETTINGS, POOL, weekPath(ui.monday), ...dates.map(dayPath)],
    dispose() { clearInterval(ticker); window.removeEventListener('resize', onResize); closePopup(); },
  };
}

