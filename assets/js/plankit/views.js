// PlanKit — the views besides the planner: notes, files (and where they are), settings.
// Each returns { el, paths }: paths are rechecked for outside changes on tab focus.

import { h, btn, newId, bytes } from './dom.js';
import { NOTES, SETTINGS, json, readSettings } from './data.js';
import { planner } from './planner.js';

const isFirefox = /firefox/i.test(navigator.userAgent);

// ---- where the files are, and what can delete them --------------------------------------------

export function whereBox(store) {
  if (store.loc.kind === 'folder') {
    return h('div', { class: 'pk-info' },
      h('h3', { class: 'pk-h3' }, 'Where are the files?'),
      h('p', null, `In the folder “${store.loc.name}” that you picked. Browsers never tell a web page the full path or let it open Explorer, so PlanKit only knows the folder’s name. The folder picker opens in the same place next time, which shows you where it is.`));
  }
  if (!isFirefox) {
    return h('div', { class: 'pk-info' },
      h('h3', { class: 'pk-h3' }, 'Where are the files?'),
      h('p', null, 'Inside this browser’s profile, in its own internal format: there is no folder with readable files. Use Export for a readable copy.'));
  }
  // Firefox names the folder after the site: https://host:port → https+++host+port
  const dir = `storage\\default\\${location.origin.replace(/[:/]/g, '+')}\\fs`;
  const copy = (text) => btn('Copy', (e) => { navigator.clipboard?.writeText(text); e.currentTarget.textContent = 'Copied'; }, 'pk-btn--small');
  return h('div', { class: 'pk-info' },
    h('h3', { class: 'pk-h3' }, 'Where are the files?'),
    h('p', null, 'Inside your Firefox profile. A web page can’t open Explorer, so here is the way:'),
    h('ol', null,
      h('li', null, 'Type ', h('code', null, 'about:profiles'), ' in the address bar ', copy('about:profiles'), ' (pages aren’t allowed to link there).'),
      h('li', null, 'At the profile marked “in use”, next to ', h('b', null, 'Root Directory'), ', click ', h('b', null, 'Open Folder'), '.'),
      h('li', null, 'Inside it, go to ', h('code', null, dir), ' ', copy(dir))),
    h('p', { class: 'pk-muted' }, 'You’ll see Firefox’s own database (metadata.sqlite) and files with internal names, not tasks.json and notes.md: Firefox doesn’t keep them as readable files. Export is the readable copy. A Firefox container tab has its own separate storage (a folder with ^userContextId=… in its name).'));
}

export function risksBox() {
  if (!isFirefox) return null;
  return h('details', { class: 'pk-info' },
    h('summary', null, h('b', null, 'Is my data safe in Firefox’s browser storage?')),
    h('p', null, 'Safe from:'),
    h('ul', null,
      h('li', null, 'Firefox updates, restarts and reboots.'),
      h('li', null, 'Clearing history or cache, as long as “Cookies and site data” is unticked. Firefox clears cookies and site data together, so “just cookies” takes this too.'),
      h('li', null, 'Low disk space, once Firefox has allowed persistent storage (PlanKit asks when you create the storage).')),
    h('p', null, 'Deleted by:'),
    h('ul', null,
      h('li', null, h('b', null, 'Clear recent history'), ' or ', h('b', null, 'Clear data'), ' with “Cookies and site data” ticked (it often is by default).'),
      h('li', null, h('b', null, 'Delete cookies and site data when Firefox is closed'), ' (Settings → Privacy). If you use it, add an exception for this site under “Manage Exceptions…”.'),
      h('li', null, h('b', null, 'Forget About This Site'), ' in the history, and Settings → Cookies and Site Data → Manage Data.'),
      h('li', null, h('b', null, 'Refresh Firefox'), ', a new profile or reinstalling with the profile removed: site storage isn’t carried over.'),
      h('li', null, 'Cleaner tools (CCleaner and similar) that wipe browser data.')),
    h('p', null, 'Not lost, but out of sight:'),
    h('ul', null,
      h('li', null, 'Storage belongs to the exact address. ', h('code', null, 'localhost:1313'), ', another port, or the live site each have their own; so does a container tab. Moving the site to a new address means Export, then Import there.'),
      h('li', null, 'Private windows can’t use it at all.'),
      h('li', null, 'Firefox Sync doesn’t sync it to your other computers.')),
    h('p', null, h('b', null, 'What protects you: '), 'Export regularly. PlanKit shows how long ago the last export was and warns after a week.'));
}

// ---- notes -----------------------------------------------------------------------------------------

async function notes(ctx) {
  const area = h('textarea', { class: 'pk-in pk-area pk-area--big', spellcheck: true, 'aria-label': 'Notes' });
  area.value = (await ctx.store.read(NOTES)) ?? '';
  area.addEventListener('input', () => ctx.queue(NOTES, () => area.value));
  return { el: h('section', { class: 'pk-card' }, h('p', { class: 'pk-muted' }, `Saved as ${NOTES}, plain Markdown.`), area), paths: [NOTES] };
}

// ---- files -----------------------------------------------------------------------------------------

async function files(ctx) {
  const all = await ctx.store.list();
  const pre = h('pre', { class: 'pk-pre', hidden: true });
  let open = null;
  const rows = all.map((f) => {
    const tr = h('tr', { class: 'pk-file', tabindex: '0' },
      h('td', null, f.path), h('td', { class: 'pk-num' }, bytes(f.size)),
      h('td', { class: 'pk-num' }, new Date(f.modified).toLocaleString()));
    const show = async () => {
      open?.classList.remove('pk-on');
      if (open === tr) { open = null; pre.hidden = true; return; }
      open = tr;
      tr.classList.add('pk-on');
      pre.textContent = (await ctx.store.read(f.path)) ?? '';
      pre.hidden = false;
    };
    tr.addEventListener('click', show);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') show(); });
    return tr;
  });
  return {
    el: h('div', null,
      h('section', { class: 'pk-card' },
        h('p', { class: 'pk-muted' }, ctx.store.loc.kind === 'folder'
          ? 'Real files in the folder you picked. Edit them in any editor: PlanKit reloads them when you come back to this tab.'
          : 'What PlanKit has stored. Click a file to see its contents.'),
        h('table', { class: 'pk-table' },
          h('thead', null, h('tr', null, h('th', null, 'File'), h('th', { class: 'pk-num' }, 'Size'), h('th', { class: 'pk-num' }, 'Modified'))),
          h('tbody', null, rows)),
        pre),
      h('section', { class: 'pk-card' }, whereBox(ctx.store), risksBox())),
    paths: [],
  };
}

// ---- settings ----------------------------------------------------------------------------------------

async function settings(ctx) {
  const s = readSettings(await ctx.store.read(SETTINGS));
  const save = () => ctx.queue(SETTINGS, () => json(s));

  const hours = (key, label) => {
    const i = h('input', { type: 'number', class: 'pk-in pk-hours', min: '0.5', max: '168', step: '0.5', 'aria-label': label });
    i.value = String(s[key] / 60);
    i.addEventListener('change', () => {
      const v = Number(i.value);
      if (!(v > 0 && v <= 168)) { i.value = String(s[key] / 60); return; }
      s[key] = Math.round(v * 60);
      save();
    });
    return h('label', { class: 'pk-field' }, h('span', null, label), i, h('span', { class: 'pk-muted-i' }, 'hours'));
  };
  const weekend = h('input', { type: 'checkbox', class: 'pk-check', checked: s.weekend });
  weekend.addEventListener('change', () => { s.weekend = weekend.checked; save(); });

  const list = h('div', { class: 'pk-cats' });
  function renderCats() {
    list.replaceChildren(...s.categories.map((c) => {
      const color = h('input', { type: 'color', class: 'pk-color', value: c.color, 'aria-label': `Colour of ${c.name}` });
      color.addEventListener('input', () => { c.color = color.value; save(); });
      const name = h('input', { type: 'text', class: 'pk-in', value: c.name, 'aria-label': 'Category name' });
      name.addEventListener('input', () => { c.name = name.value; save(); });
      return h('div', { class: 'pk-catrow' }, color, name, h('code', { class: 'pk-muted-i', title: 'Stored in the task files; stays the same when you rename' }, c.id),
        btn('×', () => {
          if (!confirm(`Remove the category “${c.name}”? Tasks in it keep it and show it as removed.`)) return;
          s.categories = s.categories.filter((x) => x !== c);
          save();
          renderCats();
        }, 'pk-x', { title: 'Remove', 'aria-label': 'Remove' }));
    }));
  }
  renderCats();
  const addName = h('input', { type: 'text', class: 'pk-in', placeholder: 'New category', 'aria-label': 'New category' });
  const add = h('form', { class: 'pk-add', onsubmit: (e) => {
    e.preventDefault();
    const name = addName.value.trim();
    if (!name) return;
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '') || newId();
    while (s.categories.some((c) => c.id === id)) id += '2';
    s.categories.push({ id, name, color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0') });
    addName.value = '';
    save();
    renderCats();
  } }, addName, h('button', { type: 'submit', class: 'pk-btn' }, 'Add'));

  return {
    el: h('section', { class: 'pk-card pk-settings' },
      h('h3', { class: 'pk-h3' }, 'Time'),
      h('div', { class: 'pk-row' }, hours('weekMax', 'Week maximum'), hours('dayMax', 'Day maximum')),
      h('label', { class: 'pk-field' }, weekend, h('span', null, 'Always show Saturday and Sunday (they show anyway when they have tasks)')),
      h('h3', { class: 'pk-h3' }, 'Categories'),
      list, add),
    paths: [SETTINGS],
  };
}

export const VIEWS = [
  { id: 'planner', title: 'Planner', render: planner, wide: true },
  { id: 'notes', title: 'Notes', render: notes },
  { id: 'files', title: 'Files', render: files },
  { id: 'settings', title: 'Settings', render: settings },
];
