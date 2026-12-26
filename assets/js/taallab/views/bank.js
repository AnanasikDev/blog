// Taallab — the word bank: search, filter, sort, edit in bulk, merge duplicates, trash with undo.
// Renders 100 rows at a time, so 5,000 words stay fast.

import { h, btn, clear, icon, toast, ask, sheet, debounce } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { FILTERS } from '../core/model.js';
import { strength } from '../core/fsrs.js';
import { norm, fold } from '../core/text.js';
import { strengthBars } from '../ui/editor.js';
import { formsLine } from '../core/exporters.js';

const PAGE = 100;
const SORTS = {
  new: [() => L('nieuwste eerst', 'newest first'), (a, b) => b.created - a.created],
  az: [() => 'A–Z', (a, b) => (a.lemma || a.nl).localeCompare(b.lemma || b.nl, 'nl')],
  weak: [() => L('zwakste eerst', 'weakest first'), (a, b) => minStrength(a) - minStrength(b)],
  wrong: [() => L('vaakst fout', 'most wrong'), (a, b) => (b.stats?.wrong || 0) - (a.stats?.wrong || 0)],
};
function minStrength(e) {
  let m = 2;
  for (const c of Object.values(e.skills || {})) { const r = strength(c); if (r != null && r < m) m = r; }
  return m;
}

export function bankView(app, params = {}) {
  const el = h('section', { class: 'tl-view tl-bank' });
  const st = { q: '', filter: params.filter || 'all', list: '', sort: 'new', shown: PAGE, sel: new Set(), trash: false };
  const off = app.bank.on(() => render());

  const q = h('input', { type: 'search', class: 'tl-in', placeholder: L('Zoek in je woorden…', 'Search your words…'), 'aria-label': L('Zoek', 'Search'), oninput: debounce(() => { st.q = q.value; st.shown = PAGE; render(); }, 150) });
  const filterSel = h('select', { class: 'tl-in', 'aria-label': L('Filter', 'Filter'), onchange: () => { st.filter = filterSel.value; st.shown = PAGE; render(); } },
    Object.entries(FILTERS).map(([k, f]) => h('option', { value: k }, f[app.lang()] || f.nl)));
  filterSel.value = st.filter;
  const listSel = h('select', { class: 'tl-in', 'aria-label': L('Lijst', 'List'), onchange: () => { st.list = listSel.value; render(); } });
  const sortSel = h('select', { class: 'tl-in', 'aria-label': L('Sorteer', 'Sort'), onchange: () => { st.sort = sortSel.value; render(); } },
    Object.entries(SORTS).map(([k, [lab]]) => h('option', { value: k }, lab())));
  const listBox = h('div', { class: 'tl-banklist' });
  const bulk = h('div', { class: 'tl-bulk', hidden: true });
  const head = h('div', { class: 'tl-row tl-row--between' },
    h('h2', { class: 'tl-h2' }, LH('Woorden', 'Words'), h('span', { class: 'tl-count' })),
    h('div', { class: 'tl-row' },
      btn([icon('plus'), L(' Nieuw', ' New')], () => app.editEntry({ nl: '' }), 'tl-btn--primary tl-btn--small'),
      btn(L('Dubbelen', 'Duplicates'), dupes, 'tl-btn--small tl-btn--quiet'),
      btn([icon('trash', 14), h('span', { class: 'tl-trashcount' })], () => { st.trash = !st.trash; st.sel.clear(); render(); }, 'tl-btn--small tl-btn--quiet tl-trashbtn', { title: L('Prullenbak', 'Trash') })));
  el.append(h('div', { class: 'tl-card' }, head,
    h('div', { class: 'tl-bankbar' }, q, filterSel, listSel, sortSel), bulk, listBox));

  render();

  function filtered() {
    const now = Date.now();
    const f = FILTERS[st.filter] || FILTERS.all;
    const needle = fold(st.q.trim());
    let list = st.trash ? app.bank.trash() : app.bank.all();
    list = list.filter((e) => (st.trash || f.test(e, now)) && (!st.list || e.list === st.list) &&
      (!needle || fold(`${e.nl} ${e.tr} ${(e.tags || []).join(' ')} ${e.notes}`).includes(needle)));
    return list.sort(SORTS[st.sort][1]);
  }

  function render() {
    listSel.replaceChildren(h('option', { value: '' }, L('alle lijsten', 'all lists')), ...app.bank.lists.map((l) => h('option', { value: l.id }, l.name)));
    listSel.value = st.list;
    const list = filtered();
    el.querySelector('.tl-count').textContent = ` ${list.length}`;
    const tc = app.bank.trash().length;
    el.querySelector('.tl-trashcount').textContent = st.trash ? L(' terug', ' back') : tc ? ` ${tc}` : '';
    renderBulk(list);
    if (!list.length) {
      clear(listBox).append(h('p', { class: 'tl-empty' }, st.trash ? L('De prullenbak is leeg.', 'The trash is empty.')
        : app.bank.size() ? L('Geen woorden met dit filter.', 'No words match.')
          : L('Nog geen woorden. Klik op een woord in een tekst, zoek er een op (toets /), of importeer je lijst (Meer → Importeren).', 'No words yet. Click a word in a text, look one up (key /), or import your list (More → Import).')));
      return;
    }
    const rows = list.slice(0, st.shown).map((e) => row(e));
    clear(listBox).append(
      h('div', { class: 'tl-bankhead' },
        h('input', { type: 'checkbox', 'aria-label': L('Alles selecteren', 'Select all'), checked: list.length && list.every((e) => st.sel.has(e.id)), onchange: (ev) => { list.forEach((e) => (ev.target.checked ? st.sel.add(e.id) : st.sel.delete(e.id))); render(); } }),
        h('span', {}, L('Nederlands', 'Dutch')), h('span', {}, L('Vertaling', 'Translation')),
        h('span', { title: L('betekenis · de/het · vormen · gehoor · gebruik', 'meaning · article · forms · ear · use') }, L('sterkte', 'strength'))),
      ...rows,
      list.length > st.shown ? btn(L(`Toon meer (${list.length - st.shown})`, `Show more (${list.length - st.shown})`), () => { st.shown += PAGE * 3; render(); }, 'tl-btn--small') : null);
  }

  function row(e) {
    const art = e.pos === 'noun' && e.art ? h('span', { class: ['tl-art', `tl-art--${e.art === 'de/het' ? 'dh' : e.art}`] }, e.art) : null;
    return h('div', { class: ['tl-bankrow', st.sel.has(e.id) && 'tl-selrow'] },
      h('input', { type: 'checkbox', checked: st.sel.has(e.id), 'aria-label': e.nl, onchange: (ev) => { ev.target.checked ? st.sel.add(e.id) : st.sel.delete(e.id); renderBulk(filtered()); ev.target.closest('.tl-bankrow').classList.toggle('tl-selrow', ev.target.checked); } }),
      h('button', { type: 'button', class: 'tl-bankrow-nl', onclick: () => (st.trash ? null : app.editEntry(e)) },
        art, ' ', h('strong', { lang: 'nl' }, e.lemma || e.nl), e.kind !== 'word' ? h('small', { class: 'tl-muted' }, ` ${e.kind}`) : null,
        h('small', { class: 'tl-muted tl-forms-inline' }, formsLine(e) && e.pos === 'verb' ? ` ${formsLine(e)}` : '')),
      h('span', { class: 'tl-bankrow-tr' }, e.tr || h('span', { class: 'tl-muted' }, '—')),
      st.trash ? btn(L('Terugzetten', 'Restore'), () => app.bank.restore([e.id]), 'tl-btn--tiny') : strengthBars(app, e));
  }

  function renderBulk(list) {
    const ids = [...st.sel].filter((id) => list.some((e) => e.id === id));
    bulk.hidden = !ids.length;
    if (!ids.length) return;
    const tagIn = h('input', { class: 'tl-in tl-in--small', placeholder: L('tag', 'tag') });
    const toList = h('select', { class: 'tl-in tl-in--small' }, app.bank.lists.map((l) => h('option', { value: l.id }, l.name)));
    clear(bulk).append(h('strong', {}, L(`${ids.length} geselecteerd`, `${ids.length} selected`)),
      st.trash ? [
        btn(L('Terugzetten', 'Restore'), async () => { await app.bank.restore(ids); st.sel.clear(); }, 'tl-btn--small'),
        btn(L('Definitief verwijderen', 'Delete forever'), async () => {
          if (await ask(app.root, L('Definitief verwijderen?', 'Delete forever?'), L(`${ids.length} woorden en hun herhaalgeschiedenis. Dit kan niet terug (behalve uit een back-up).`, `${ids.length} entries and their review history. This cannot be undone (except from a backup).`), { ok: L('Verwijder', 'Delete'), danger: true })) { await app.bank.purge(ids); st.sel.clear(); }
        }, 'tl-btn--small tl-btn--danger'),
      ] : [
        h('span', { class: 'tl-row' }, tagIn, btn(L('+ tag', '+ tag'), () => bulkEdit(ids, (e) => { const t = tagIn.value.trim(); if (t && !e.tags.includes(t)) e.tags.push(t); }), 'tl-btn--small'),
          btn(L('− tag', '− tag'), () => bulkEdit(ids, (e) => { e.tags = e.tags.filter((x) => x !== tagIn.value.trim()); }), 'tl-btn--small')),
        h('span', { class: 'tl-row' }, toList, btn(L('naar lijst', 'move'), () => bulkEdit(ids, (e) => { e.list = toList.value; }), 'tl-btn--small')),
        btn(L('Exporteer', 'Export'), () => app.go('meer', { tab: 'export', ids }), 'tl-btn--small'),
        btn(L('Oefen nu', 'Practise now'), () => app.go('oefenen', { restart: true, queue: ids.flatMap((id) => { const e = app.bank.get(id); return ['use', 'meaning'].filter((s) => e.skills[s]).slice(0, 1).map((skill) => ({ id, skill })); }) }), 'tl-btn--small'),
        btn([icon('trash', 14), L(' Verwijder', ' Delete')], async () => {
          const undo = await app.bank.remove(ids);
          st.sel.clear();
          toast(app.root, L(`${ids.length} naar de prullenbak.`, `${ids.length} moved to the trash.`), { action: undo, label: L('Ongedaan maken', 'Undo') });
        }, 'tl-btn--small tl-btn--quiet'),
      ],
      btn(L('Selectie wissen', 'Clear selection'), () => { st.sel.clear(); render(); }, 'tl-btn--small tl-btn--quiet'));
  }

  async function bulkEdit(ids, fn) {
    const list = ids.map((id) => structuredClone(app.bank.get(id)));
    list.forEach((e) => { e.tags = e.tags || []; fn(e); });
    await app.bank.saveMany(list);
    toast(app.root, L(`${ids.length} aangepast.`, `${ids.length} updated.`));
  }

  function dupes() {
    const groups = app.bank.duplicates();
    const body = h('div', {});
    const draw = () => {
      const gs = app.bank.duplicates();
      clear(body).append(gs.length ? h('p', {}, L('Woorden die twee keer in je bank staan. Samenvoegen houdt alle zinnen, tags en de sterkste herhaalstand.', 'Words that are in your bank twice. Merging keeps all sentences, tags and the strongest review state.'))
        : h('p', {}, L('Geen dubbelen gevonden.', 'No duplicates found.')),
      gs.map((g) => h('div', { class: 'tl-dupgroup' },
        h('ul', {}, g.map((e) => h('li', {}, h('strong', { lang: 'nl' }, e.nl), ` — ${e.tr || '—'} `, h('small', { class: 'tl-muted' }, `${e.source || ''} ${new Date(e.created).toLocaleDateString()}`)))),
        btn(L('Voeg samen', 'Merge'), async () => { await app.bank.merge(g[0].id, g.slice(1).map((e) => e.id)); draw(); }, 'tl-btn--small'))),
      gs.length > 1 ? btn(L('Alles samenvoegen', 'Merge all'), async () => { for (const g of gs) await app.bank.merge(g[0].id, g.slice(1).map((e) => e.id)); draw(); }, 'tl-btn--primary') : null);
    };
    draw();
    void groups;
    sheet(app.root, { title: L('Dubbelen', 'Duplicates'), body });
  }

  void norm;
  return { el, dispose: off };
}
