// PlanKit — task and time planning that keeps its data in plain files, with no server.
//
//   <div data-plankit></div>
//   <script src="plankit.js"></script>
//
// or programmatically: PlanKit.mount(element, { theme: 'auto' })
// Storage is explained in store.js, the file layout in data.js, tasks and time in model.js.

import { h, btn, clock, isoDate, download } from './dom.js';
import * as S from './store.js';
import { MANIFEST, OWN_FILES, seed } from './data.js';
import { VIEWS, whereBox, risksBox } from './views.js';
import { UI_KEY } from './planner.js';

const VIEW_KEY = 'plankit:view';
const PREF_KEYS = [VIEW_KEY, UI_KEY]; // localStorage choices that travel in an export
const BACKUP_WARN_DAYS = 7;
const exportKey = (store) => `plankit:export:${store.loc.kind}:${store.loc.name}`;

function createApp(root) {
  let store = null;
  let viewId = localStorage.getItem(VIEW_KEY) || 'planner';
  let shown = null; // { el, paths, dispose? } of the view on screen
  const state = {};  // view state that survives re-renders (week, filters, sort)

  // ---- frame ----------------------------------------------------------------------------------

  const where = h('span', { class: 'pk-where' });
  const status = h('span', { class: 'pk-status', role: 'status' });
  const backup = h('span', { class: 'pk-backup' });
  const focusBtn = btn('Focus', () => setFocus(!document.body.classList.contains('pk-focus')), 'pk-btn--small', { title: 'Hide the site’s side panel (Esc to leave)', 'aria-pressed': 'false' });
  const storageBtn = btn('Storage', () => togglePanel(), 'pk-btn--small', { 'aria-expanded': 'false' });
  const tools = h('div', { class: 'pk-row', hidden: true }, backup, focusBtn, storageBtn);
  const panel = h('section', { class: 'pk-card pk-panel', hidden: true });
  const tabs = h('nav', { class: 'pk-tabs', hidden: true });
  const body = h('div', { class: 'pk-view' });
  root.append(
    h('header', { class: 'pk-head' },
      h('div', { class: 'pk-head-l' }, h('h2', { class: 'pk-title' }, 'PlanKit'), where, status),
      tools),
    panel, tabs, body);

  function setStatus(text, error = false) {
    status.textContent = text;
    status.classList.toggle('pk-err', error);
  }

  function setFocus(on) {
    document.body.classList.toggle('pk-focus', on);
    focusBtn.classList.toggle('pk-on', on);
    focusBtn.setAttribute('aria-pressed', String(on));
    focusBtn.textContent = on ? 'Show panel' : 'Focus';
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('pk-focus') && !e.target.closest?.('input, textarea, select, .pk-pop')) setFocus(false);
  });

  // ---- backups (exports): browser storage has no copy anywhere else ------------------------------

  function renderBackup() {
    if (!store || store.loc.kind !== 'browser') { backup.replaceChildren(); return; }
    const last = Number(localStorage.getItem(exportKey(store))) || 0;
    const days = last ? Math.floor((Date.now() - last) / 86400000) : Infinity;
    const text = !last ? 'Never exported' : days === 0 ? 'Exported today' : `Exported ${days} day${days > 1 ? 's' : ''} ago`;
    backup.replaceChildren(
      h('span', { class: ['pk-backup-t', days >= BACKUP_WARN_DAYS && 'pk-warn'], title: 'Browser storage has no other copy. Export saves one as a file.' }, text),
      btn('Export', exportNow, 'pk-btn--small'));
  }

  async function exportNow() {
    await flush();
    const prefs = {};
    for (const k of PREF_KEYS) { const v = localStorage.getItem(k); if (v != null) prefs[k] = v; }
    download(`plankit-${store.loc.name.replace(/[^\w-]+/g, '_')}-${isoDate()}.json`, await S.exportBundle(store, prefs));
    try { localStorage.setItem(exportKey(store), String(Date.now())); } catch { /* ignore */ }
    renderBackup();
  }

  // ---- saving: per-file debounce, writes one at a time ----------------------------------------

  const pending = new Map(); // path -> () => text
  let timer = 0, saving = null;

  function queue(path, produce) {
    pending.set(path, produce);
    setStatus('Unsaved changes');
    clearTimeout(timer);
    timer = setTimeout(flush, 500);
  }

  async function flush() {
    clearTimeout(timer);
    while (saving) await saving.catch(() => {});
    if (!pending.size || !store) return;
    const batch = [...pending];
    pending.clear();
    setStatus('Saving…');
    const target = store;
    saving = (async () => { for (const [path, produce] of batch) await target.write(path, produce()); })();
    try {
      await saving;
      setStatus(`Saved ${clock()}`);
    } catch (e) {
      for (const [path, produce] of batch) if (!pending.has(path)) pending.set(path, produce);
      setStatus(`Not saved: ${e.message}`, true);
    } finally {
      saving = null;
    }
  }

  document.addEventListener('visibilitychange', () => (document.hidden ? flush() : recheck()));
  window.addEventListener('pagehide', flush);
  window.addEventListener('focus', recheck);

  // Back on the tab: reload the view if one of its files was changed outside the app.
  let checking = false;
  async function recheck() {
    if (!store || !shown || pending.size || saving || checking) return;
    checking = true;
    try {
      for (const p of shown.paths) {
        if (await store.changed(p)) { await renderView(); setStatus(`Reloaded ${p}: it changed outside PlanKit`); return; }
      }
    } catch { /* folder gone or permission dropped: the next save will say so */ }
    finally { checking = false; }
  }

  // ---- views ----------------------------------------------------------------------------------

  function renderTabs() {
    tabs.replaceChildren(...VIEWS.map((v) => btn(v.title, () => { viewId = v.id; localStorage.setItem(VIEW_KEY, v.id); renderTabs(); renderView(); },
      ['pk-tab', v.id === viewId && 'pk-on'], { 'aria-pressed': String(v.id === viewId) })));
  }

  let renderSeq = 0;
  async function renderView() {
    const seq = ++renderSeq;
    await flush();
    const view = VIEWS.find((v) => v.id === viewId) || VIEWS[0];
    try {
      const r = await view.render({ store, queue, flush, setStatus, state, rerender: renderView });
      if (seq !== renderSeq) { r.dispose?.(); return; } // a newer render started meanwhile
      shown?.dispose?.();
      shown = r;
      body.replaceChildren(r.el);
    } catch (e) {
      if (seq !== renderSeq) return;
      shown?.dispose?.();
      shown = null;
      body.replaceChildren(h('section', { class: 'pk-card' }, h('p', { class: 'pk-err' }, `Could not read the files: ${e.message}`),
        btn('Choose storage', () => showSetup(), 'pk-btn--primary')));
    }
  }

  // ---- switching location -------------------------------------------------------------------------

  // Make sure a location holds PlanKit files. False when the user backs out.
  async function prepare(next) {
    if ((await next.read(MANIFEST)) != null) return true;
    if (next.loc.kind === 'folder' && !(await next.isEmpty()) &&
      !confirm(`“${next.loc.name}” already has other files in it. PlanKit will add its own next to them (${OWN_FILES.join(', ')}) and won’t touch anything else.\n\nUse this folder?`)) return false;
    if (store && confirm(`Copy your current files from ${store.label} into ${next.label}?\n\nCancel starts it with sample data instead.`)) await S.copyAll(store, next);
    else await seed(next);
    return true;
  }

  async function use(next) {
    try {
      await flush();
      if (!(await prepare(next))) return;
      await next.remember();
      store = next;
      where.textContent = store.label;
      setStatus(store.loc.kind === 'browser' && !(await S.isPersisted()) ? 'Persistent storage not granted: the browser may clear this when the disk is full' : '');
      panel.hidden = true;
      tools.hidden = false;
      storageBtn.setAttribute('aria-expanded', 'false');
      tabs.hidden = false;
      renderBackup();
      renderTabs();
      await renderView();
    } catch (e) {
      setStatus(`Could not open ${next.label}: ${e.message}`, true);
    }
  }

  const run = (fn) => async () => { try { const s = await fn(); if (s) await use(s); } catch (e) { setStatus(e.message, true); } };

  // The choices: a folder on disk (Chromium) and workspaces in browser storage (everywhere).
  async function chooser() {
    const wrap = h('div', { class: 'pk-choices' });

    wrap.append(h('div', { class: 'pk-choice' },
      h('h3', { class: 'pk-h3' }, 'A folder on this computer'),
      S.canPickFolder
        ? [h('p', { class: 'pk-muted' }, 'Best: a new, empty folder, e.g. Documents/Plans. The page can reach that folder and nothing else. The browser may ask again on later visits.'),
          btn('Pick a folder…', run(S.pickFolder), 'pk-btn--primary')]
        : h('p', { class: 'pk-muted' }, 'Not available in this browser: Firefox and Safari don’t let websites use a folder on disk. It works in Chrome, Edge, Brave and Opera.')));

    if (S.canUseBrowser) {
      const names = await S.browserWorkspaces();
      const name = h('input', { type: 'text', class: 'pk-in', value: names.length ? '' : 'work', placeholder: 'name', 'aria-label': 'Workspace name' });
      const create = h('form', { class: 'pk-add', onsubmit: (e) => {
        e.preventDefault();
        const n = name.value.trim();
        if (!/^[\w\- ]+$/.test(n)) { setStatus('Use letters, digits, spaces, - and _ in the name', true); return; }
        run(() => S.openBrowser(n))();
      } }, name, h('button', { type: 'submit', class: 'pk-btn' }, 'Create'));
      wrap.append(h('div', { class: 'pk-choice' },
        h('h3', { class: 'pk-h3' }, 'Browser storage'),
        h('p', { class: 'pk-muted' }, 'Works in every browser, with no prompts. The files sit inside the browser profile, so Export regularly for a copy you can see. Clearing this site’s data deletes them.'),
        names.length ? h('div', { class: 'pk-chips' }, names.map((n) =>
          btn(n, run(() => S.openBrowser(n)), ['pk-btn--small', store?.loc.kind === 'browser' && store.loc.name === n && 'pk-on']))) : null,
        create));
    }
    return wrap;
  }

  async function togglePanel() {
    if (!panel.hidden) { panel.hidden = true; storageBtn.setAttribute('aria-expanded', 'false'); return; }
    const file = h('input', { type: 'file', multiple: true, accept: '.json,.md,.txt', hidden: true });
    file.addEventListener('change', async () => {
      try {
        await flush();
        const imp = await S.readImport(file.files);
        file.value = '';
        if (!imp.files.length) { setStatus('Nothing to import in that file', true); return; }
        // An export is a whole setup: it replaces what is here, rather than mixing with it.
        const replace = imp.bundles.length > 0;
        if (replace) {
          const b = imp.bundles[imp.bundles.length - 1];
          const when = Number.isNaN(Date.parse(b.exported)) ? '' : `, ${new Date(b.exported).toLocaleString()}`;
          if (!confirm(`Replace everything in ${store.label} with the export${b.from ? ` from ${b.from}` : ''}${when}?\n\n` +
            'Tasks, pool, notes and settings here that aren’t in the export are deleted, sample data included. Export first if you want a copy of what is here now.')) {
            setStatus('Import cancelled');
            return;
          }
        }
        const removed = await S.applyImport(store, imp.files, replace);
        for (const k of PREF_KEYS) if (typeof imp.prefs[k] === 'string') localStorage.setItem(k, imp.prefs[k]);
        if (replace) { viewId = localStorage.getItem(VIEW_KEY) || 'planner'; delete state.planner; renderTabs(); }
        const n = imp.files.length;
        setStatus(`Imported ${n} file${n > 1 ? 's' : ''}${removed.length ? `, removed ${removed.length} old` : ''}`);
        await renderView();
      } catch (e) { setStatus(`Import failed: ${e.message}`, true); }
      file.value = '';
    });
    panel.replaceChildren(
      h('div', { class: 'pk-panel-h' },
        h('div', null, h('span', { class: 'pk-label' }, 'Now using'), ' ', h('strong', null, store.label)),
        h('div', { class: 'pk-row' },
          btn('Export…', exportNow, 'pk-btn--small', { title: 'Download every file as one .json bundle' }),
          btn('Import…', () => file.click(), 'pk-btn--small', { title: 'Load an exported bundle (replaces everything here), or single files (same names are replaced)' }),
          file)),
      h('div', { class: 'pk-info-wrap' }, whereBox(store), risksBox()),
      await chooser(),
      h('div', { class: 'pk-panel-f' },
        btn('Forget this location', async () => {
          await flush();
          await S.forget();
          showSetup();
        }, 'pk-btn--small pk-btn--quiet', { title: 'PlanKit stops opening it automatically. The files stay where they are.' })));
    panel.hidden = false;
    storageBtn.setAttribute('aria-expanded', 'true');
  }

  // ---- first run and reconnect ------------------------------------------------------------------

  function hideApp() {
    shown?.dispose?.();
    shown = null;
    store = null;
    where.textContent = '';
    panel.hidden = tabs.hidden = tools.hidden = true;
  }

  async function showSetup() {
    hideApp();
    body.replaceChildren(h('section', { class: 'pk-card' },
      h('h3', { class: 'pk-h3' }, 'Where should PlanKit keep your files?'),
      h('p', { class: 'pk-muted' }, 'There is no server: your plans are plain files on this computer. PlanKit remembers the place and opens it automatically next time, in this browser.'),
      await chooser()));
  }

  function showReconnect(loc) {
    hideApp();
    body.replaceChildren(h('section', { class: 'pk-card' },
      h('h3', { class: 'pk-h3' }, `Open your folder “${loc.name}”?`),
      h('p', { class: 'pk-muted' }, 'The browser asks before a page can use a folder again. Choose “Allow on every visit” (where offered) to skip this next time.'),
      h('div', { class: 'pk-row' },
        btn(`Open “${loc.name}”`, run(() => S.grant(loc)), 'pk-btn--primary'),
        btn('Choose something else', () => showSetup()))));
  }

  return {
    async start() {
      let r;
      try { r = await S.reopen(); } catch { r = { status: 'none' }; }
      if (r.status === 'ready') await use(r.store);
      else if (r.status === 'needs-permission') showReconnect(r.loc);
      else await showSetup();
      if (!store && r.status === 'ready') await showSetup(); // remembered place could not be opened
    },
  };
}

export function mount(el, opts = {}) {
  if (el.__plankit) return el.__plankit;
  const root = h('div', { class: 'pk', 'data-theme': opts.theme || el.dataset.theme || 'auto' });
  el.replaceChildren(root);
  const app = createApp(root);
  el.__plankit = app;
  app.start();
  return app;
}

function autoMount() { document.querySelectorAll('[data-plankit]').forEach((el) => mount(el)); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount);
else autoMount();

window.PlanKit = { mount };
