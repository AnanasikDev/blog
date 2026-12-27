// Drawing Lab — 3D reference shots for drawing practice.
//
//   <div data-drawlab></div>   (the drawlab shortcode adds this and the script)
//
// The left panel picks what to draw (the library with its tags, your own imported models, the model's
// settings, its pose), the middle shows the shot to draw above a free inspect view, the right panel holds
// display, guides, the shot generator and drill mode.
//
// Where things are kept, all in this browser, nothing is sent anywhere:
//   localStorage "drawlab:v1"   settings          localStorage "drawlab:last"   the last shot
//   IndexedDB "drawlab"         imported model files and their names, tags and settings (see library.js)

import { h, btn, rng, newSeed, mmss, downloadBlob, clamp, focalToFov, fovToFocal } from './util.js';
import { slider, seg, check, select, row, hint, pretty, tagEditor, fmtBytes } from './ui.js';
import { MODELS, allTags, sampleParams, buildModel } from './models/index.js';
import { Viewer, MODES } from './viewer.js';
import { attachControls, withLens } from './controls.js';
import { generateShot } from './shot.js';
import * as lib from './library.js';
import {
  parseModel, instantiate, describe, disposeAsset, fromFileList, fromDrop, expandArchives, groupModels,
  autoTags, skeletonTags, extOf, UP_AXES, MANIFEST, MODEL_EXT,
} from './importer.js';
import { zipSync, strToU8 } from '../vendor/three/addons/fflate.module.js';

const KEY = 'drawlab:v1';
const LAST = 'drawlab:last';
const ASPECTS = { '4:3': 4 / 3, '3:2': 1.5, '16:9': 16 / 9, '1:1': 1, '3:4': 0.75, '2:3': 2 / 3 };
const MODE_LABEL = { shaded: 'Shaded', silhouette: 'Silhouette', depth: 'Depth' };
const DRILL_TIMES = [[30, '30 s'], [45, '45 s'], [60, '1 min'], [90, '1.5 min'], [120, '2 min'], [180, '3 min'], [300, '5 min'], [600, '10 min'], [900, '15 min'], [0, 'No limit']];
const SOURCES = [['generated', 'generated', 'Models made by the built-in generators'], ['imported', 'imported', 'Your own model files']];
const KIND_LABEL = { auto: 'Automatic', biped: 'Two legs', quadruped: 'Four legs', hand: 'Hand', generic: 'Other: small random turns', none: 'Do not pose' };
const UP_LABEL = { '+Y': '+Y (usual)', '+Z': '+Z (CAD, 3D printing)', '-Z': '−Z', '+X': '+X', '-X': '−X', '-Y': '−Y (upside down)' };
const SOURCE_TAGS = ['generated', 'imported'];

const DEFAULTS = {
  layout: 'stack', aspect: '4:3', shotMode: 'shaded', inspectMode: 'shaded',
  flat: false, ground: true, fill: 0.7,
  grid: false, gridN: 4, gridSquare: false, horizon: false, groundGrid: false, box: false, guidesOn: 'both',
  elevMin: -10, elevMax: 55, focalMin: 24, focalMax: 135, fillMin: 0.5, fillMax: 0.9, offCenter: 0.6, rollMax: 0,
  randLight: true, street: 0.5, poseMode: 'preset', poseAmount: 0.5,
  tags: [], tagMode: 'any', sources: ['generated', 'imported'], query: '',
  drillCount: 10, drillTime: 60, drillBreak: 5, drillSound: true, drillModes: 'keep',
  siteMeta: {},
  open: { library: true, mine: true, model: true, pose: true, display: true, guides: true, camera: false, shotgen: false, drill: true },
};

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    const out = { ...DEFAULTS, ...s, open: { ...DEFAULTS.open, ...(s.open || {}) } };
    if (out.layout === 'both') out.layout = 'stack';
    if (!Array.isArray(out.sources)) out.sources = [...DEFAULTS.sources];
    return out;
  } catch { return { ...DEFAULTS, open: { ...DEFAULTS.open }, sources: [...DEFAULTS.sources] }; }
}

// Lens slider: 0..1 mapped to 10..300 mm on a log scale.
const tToFocal = (t) => 10 * Math.pow(30, t);
const focalToT = (f) => Math.log(f / 10) / Math.log(30);
const safeName = (s) => String(s).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'model';

// ---- app ----------------------------------------------------------------------------------------------

function createApp(root, siteModels) {
  root.classList.add('dl');
  const S = loadSettings();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* storage full or blocked */ } };

  // the library: generators, models that come with the page, models you imported
  const entries = [
    ...MODELS.map((m) => ({ ...m, source: 'generated' })),
    ...siteModels.map(siteEntry),
  ];

  let cur = null;          // { entry, seed, params, result }
  let shot = null;         // { modelId, seed, params, pose, cam, light }
  let history = [], hi = -1;
  let selected = null;     // joint being posed
  let loadToken = 0;
  let storageError = '';

  // ---- frame ------------------------------------------------------------------------------------------

  const left = h('aside', { class: 'dl-side dl-left' });
  const right = h('aside', { class: 'dl-side dl-right' });
  const main = h('main', { class: 'dl-main' });
  const dropCover = h('div', { class: 'dl-dropcover', hidden: true }, h('div', {}, 'Drop model files, folders or archives to add them to your library'));
  root.append(left, main, right, dropCover);

  const shotCanvas = h('div', { class: 'dl-canvas' });
  const inspCanvas = h('div', { class: 'dl-canvas dl-canvas--live', title: 'Drag: orbit · Right-drag or Shift+drag: pan · Wheel: closer/further · Shift+wheel: lens · Click: pick a joint' });
  const viewer = new Viewer(shotCanvas, inspCanvas);
  viewer.setMode('shot', S.shotMode);
  viewer.setMode('inspect', S.inspectMode);

  const modeSeg = (view) => seg(MODES.map((m) => [m, MODE_LABEL[m]]), S[`${view}Mode`], (m) => {
    S[`${view}Mode`] = m; save(); viewer.setMode(view, m);
  }, 'dl-seg--small');
  const shotModeSeg = modeSeg('shot');
  const inspModeSeg = modeSeg('inspect');
  const lensInfo = h('span', { class: 'dl-vinfo' });
  const shotInfo = h('span', { class: 'dl-vinfo' });
  const shotBox = h('section', { class: 'dl-view' },
    h('header', { class: 'dl-vhead' }, h('strong', {}, 'Shot'), shotInfo, shotModeSeg), shotCanvas);
  const inspBox = h('section', { class: 'dl-view' },
    h('header', { class: 'dl-vhead' }, h('strong', {}, 'Inspect'), lensInfo, inspModeSeg), inspCanvas);
  const views = h('div', { class: 'dl-views' }, shotBox, inspBox);

  const histBack = btn('‹', () => goHistory(-1), 'dl-btn--icon', { title: 'Previous shot (←)' });
  const histFwd = btn('›', () => goHistory(1), 'dl-btn--icon', { title: 'Next shot (→)' });
  const layoutSeg = seg([
    ['stack', 'Stacked', 'Shot above the inspect view'], ['side', 'Side by side', 'Shot and inspect view next to each other'],
    ['shot', 'Shot', 'Only the shot'], ['inspect', 'Inspect', 'Only the inspect view'],
  ], S.layout, (v) => { S.layout = v; save(); layout(); }, 'dl-seg--small');
  const focusBtn = btn('Focus', () => setFocus(!document.body.classList.contains('dl-focus')), 'dl-btn--small', { title: 'Hide the site’s side panel (Esc to leave)' });
  const toolbar = h('div', { class: 'dl-toolbar' },
    h('div', { class: 'dl-tgroup' }, histBack, histFwd),
    h('div', { class: 'dl-tgroup' },
      btn('New shot', () => newShot({}), 'dl-btn--primary', { title: 'Same model, new camera, pose and light (N)' }),
      btn('New model', () => newShot({ newModel: true }), '', { title: 'Another model from the library filter (M)' })),
    h('div', { class: 'dl-tgroup' },
      btn('Reset view', resetView, '', { title: 'Put the inspect camera back on the shot (R)' }),
      btn('Use as shot', useAsShot, '', { title: 'Make the inspect camera the new shot' })),
    h('div', { class: 'dl-tgroup dl-tgroup--end' }, layoutSeg,
      btn('Save PNG', savePng, 'dl-btn--small', { title: 'Download the shot as an image (with guides if shown)' }), focusBtn));
  const drillBar = h('div', { class: 'dl-drillbar', hidden: true });
  const status = h('div', { class: 'dl-status', role: 'status' });
  const summary = h('div', { class: 'dl-summary', hidden: true });
  main.append(toolbar, drillBar, views, status, summary);

  function setFocus(on) {
    document.body.classList.toggle('dl-focus', on);
    focusBtn.classList.toggle('dl-on', on);
    focusBtn.textContent = on ? 'Show panel' : 'Focus';
    layout();
  }

  // replaceChildren without the empty slots that conditional children leave (it would print "null")
  const fill = (el, ...kids) => el.replaceChildren(...kids.filter((k) => k !== null && k !== undefined && k !== false));

  // ---- layout: both views share the shot's aspect ratio ------------------------------------------------

  const aspect = () => ASPECTS[S.aspect] || 4 / 3;
  function layout() {
    const a = aspect();
    shotBox.hidden = S.layout === 'inspect';
    inspBox.hidden = S.layout === 'shot';
    const W = views.clientWidth || main.clientWidth;
    const head = 34, gap = 12;
    const avail = Math.max(240, window.innerHeight - toolbar.offsetHeight - 70);   // the window below the toolbar
    let w;
    if (S.layout === 'stack') {
      // one under the other, each using the full column width (as long as one view still fits in the
      // window's height); the page scrolls to the inspect view
      w = Math.min(W, (avail - head) * a);
    } else if (S.layout === 'side') {
      w = Math.min((W - gap) / 2, (avail - head) * a);
    } else w = Math.min(W, (avail - head) * a);
    views.classList.toggle('dl-stack', S.layout === 'stack');
    w = Math.max(120, Math.floor(w));
    const hgt = Math.floor(w / a);
    viewer.views.shot.resize(w, hgt);
    viewer.views.inspect.resize(w, hgt);
    viewer.requestRender();
  }
  new ResizeObserver(() => layout()).observe(main);
  window.addEventListener('resize', layout);

  // ---- inspect camera ----------------------------------------------------------------------------------

  attachControls(inspCanvas, {
    getCam: () => viewer.views.inspect.cam,
    setCam: (c) => { viewer.setCam('inspect', c); updateLensUi(); },
    getHeight: () => viewer.views.inspect.h,
    onClick: (nx, ny) => {
      if (!cur || !cur.result.rig) return;
      selectJoint(viewer.pickJoint('inspect', nx, ny));
    },
  });

  function resetView() {
    if (!shot) return;
    viewer.setCam('inspect', { ...shot.cam });
    updateLensUi();
  }

  function useAsShot() {
    if (!shot) return;
    const sh = { ...shot, cam: { ...viewer.views.inspect.cam }, pose: cur.result.rig ? cur.result.rig.pose() : {} };
    showShot(sh, { keepInspect: true });
  }

  // ---- loading models ----------------------------------------------------------------------------------

  function matches(e) {
    if (!S.sources.includes(e.source)) return false;
    if (S.query && !e.name.toLowerCase().includes(S.query.toLowerCase())) return false;
    if (!S.tags.length) return true;
    return S.tagMode === 'all' ? S.tags.every((t) => e.tags.includes(t)) : S.tags.some((t) => e.tags.includes(t));
  }
  const filtered = () => entries.filter(matches);

  function pickEntry() {
    const list = filtered();
    const pool = list.length > 1 && cur ? list.filter((e) => e !== cur.entry) : list;
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  }

  async function ensureModel(entry, seed, params, force = false) {
    if (!force && cur && cur.entry === entry && cur.seed === seed && JSON.stringify(cur.params) === JSON.stringify(params)) return true;
    const token = ++loadToken;
    setStatus(`${entry.source === 'imported' ? 'Loading' : 'Building'} ${entry.name}…`);
    let result;
    try { result = await buildModel(entry, seed, params); } catch (err) {
      console.error(err);
      if (token === loadToken) setStatus(`Could not load ${entry.name}: ${err.message || err}`, true);
      return false;
    }
    if (token !== loadToken) return false;
    viewer.setModel(result, entry);
    cur = { entry, seed, params: { ...params }, result };
    selected = null;
    clearStatusError();
    renderModelPanel();
    renderLibrary();
    return true;
  }

  async function showShot(sh, { push = true, keepInspect = false } = {}) {
    const entry = entries.find((e) => e.id === sh.modelId);
    if (!entry) return false;
    if (!(await ensureModel(entry, sh.seed, sh.params))) return false;
    if (cur.result.rig) { cur.result.rig.apply(sh.pose || {}); viewer.refresh(); }
    viewer.setLook({ az: sh.light.az, el: sh.light.el });
    viewer.setCam('shot', sh.cam);
    if (!keepInspect) viewer.setCam('inspect', { ...sh.cam });
    shot = sh;
    if (push) {
      history = history.slice(0, hi + 1);
      history.push(sh);
      if (history.length > 80) history.shift();
      hi = history.length - 1;
    }
    try { localStorage.setItem(LAST, JSON.stringify(sh)); } catch { /* ignore */ }
    renderPosePanel();
    renderLight();
    updateLensUi();
    updateStatus();
    return true;
  }

  async function newShot({ newModel = false, entry = null, seed = null, force = false }) {
    const e = entry || (newModel || !cur ? pickEntry() : cur.entry);
    if (!e) { setStatus('No models match the library filter (check Source and Tags on the left).', true); return false; }
    const sd = seed ?? (entry || newModel || !cur ? newSeed() : cur.seed);
    const params = cur && cur.entry === e && cur.seed === sd ? cur.params : sampleParams(e, sd);
    if (!(await ensureModel(e, sd, params, force))) return false;
    const r = rng(newSeed());
    let pose = {};
    const rig = cur.result.rig;
    if (rig) {
      pose = rig.generate(r, S.poseMode, S.poseAmount);
      rig.apply(pose);
      pose = rig.pose();
      viewer.refresh();
    }
    const { cam, light } = generateShot(viewer.info, { ...S, lightAz: shot ? shot.light.az : 40, lightEl: shot ? shot.light.el : 50 }, r, aspect());
    return showShot({ modelId: e.id, seed: sd, params: { ...params }, pose, cam, light });
  }

  function goHistory(d) {
    const i = hi + d;
    if (i < 0 || i >= history.length) return;
    hi = i;
    showShot(history[i], { push: false });
  }

  // ---- imported models: entries, parsed files kept for a while -----------------------------------------

  const assets = new Map();   // entry id -> Promise<{ scene, clips }>, most recently used last
  function assetFor(e) {
    if (assets.has(e.id)) {
      const p = assets.get(e.id);
      assets.delete(e.id);
      assets.set(e.id, p);
      return p;
    }
    const p = e.readAsset();
    assets.set(e.id, p);
    p.catch(() => assets.delete(e.id));
    while (assets.size > 4) {
      const [k, old] = assets.entries().next().value;
      assets.delete(k);
      if (!cur || cur.entry.id !== k) old.then(disposeAsset, () => {});
    }
    return p;
  }

  function importedEntry(e) {
    const meta = e.meta;
    // (defineProperties keeps the getters live: name and tags change when you edit them)
    return Object.defineProperties(e, Object.getOwnPropertyDescriptors({
      source: 'imported', params: [],
      get name() { return meta.name; },
      get tags() { return meta.tags; },
      get grounded() { return meta.tags.includes('full body') || !meta.tags.some((t) => ['head', 'hand', 'paw'].includes(t)); },
      async load() {
        const asset = await assetFor(e);
        const r = instantiate(asset, { up: meta.up, facing: meta.facing, kind: meta.kind });
        return { root: r.root, rig: r.rig, analysis: r.analysis };
      },
    }));
  }

  // a model from your browser's storage
  function storedEntry(meta) {
    return importedEntry({
      id: `user:${meta.id}`, meta, store: 'user',
      async readAsset() {
        const files = await lib.getFiles(meta);
        return parseWithFiles(meta.format, files, meta.main);
      },
    });
  }

  // a model that comes with the page (a models/ folder next to it); its tags and settings can be changed here too
  function siteEntry(m) {
    const id = `import:${m.url}`;
    const saved = S.siteMeta[id] || {};
    const meta = {
      name: saved.name || m.name, tags: saved.tags || (m.tags && m.tags.length ? m.tags : autoTags(m.url)),
      up: saved.up || (extOf(m.url) === 'stl' ? '+Z' : '+Y'), facing: saved.facing ?? 'auto', kind: saved.kind || 'auto',
      format: extOf(m.url), url: m.url,
    };
    return importedEntry({
      id, meta, store: 'site',
      async readAsset() {
        const res = await fetch(m.url);
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
        const abs = new URL(m.url, location.href);
        return parseModel(meta.format, await res.arrayBuffer(), (uri) => new URL(uri, abs).href);
      },
    });
  }

  async function parseWithFiles(format, files, mainPath) {
    const urls = [];
    const lower = new Map([...files.keys()].map((p) => [p.toLowerCase(), p]));
    const dir = mainPath.includes('/') ? mainPath.slice(0, mainPath.lastIndexOf('/') + 1) : '';
    const resolve = (uri) => {
      let p = dir + decodeURIComponent(uri);
      const parts = [];
      for (const s of p.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
      p = parts.join('/');
      const blob = files.get(p) || files.get(lower.get(p.toLowerCase()));
      if (!blob) return null;
      const u = URL.createObjectURL(blob);
      urls.push(u);
      return u;
    };
    try {
      return await parseModel(format, await files.get(mainPath).arrayBuffer(), resolve);
    } finally { urls.forEach((u) => URL.revokeObjectURL(u)); }
  }

  async function persistMeta(e) {
    if (e.store === 'user') {
      try { await lib.updateModel(e.meta); } catch (err) { setStatus(`Could not save the change: ${err.message || err}`, true); }
    } else {
      const { name, tags, up, facing, kind } = e.meta;
      S.siteMeta[e.id] = { name, tags, up, facing, kind };
      save();
    }
  }

  // ---- library panel ----------------------------------------------------------------------------------------

  const sourceBox = h('div', { class: 'dl-tags' });
  const tagBox = h('div', { class: 'dl-tags' });
  const listBox = h('div', { class: 'dl-list' });
  const libCount = h('span', { class: 'dl-count' });
  const search = h('input', { type: 'search', class: 'dl-text', placeholder: 'Search by name', value: S.query, oninput: () => { S.query = search.value.trim(); save(); renderLibrary(); } });
  const tagModeSeg = seg([['any', 'Any'], ['all', 'All']], S.tagMode, (v) => { S.tagMode = v; save(); renderLibrary(); }, 'dl-seg--small');
  left.append(section('library', 'Library',
    h('div', { class: 'dl-row dl-row--split' }, h('span', { class: 'dl-lab' }, 'Source'), sourceBox),
    h('div', { class: 'dl-row dl-row--split' }, h('span', { class: 'dl-lab' }, 'Tags'), tagModeSeg),
    tagBox,
    search,
    h('div', { class: 'dl-row dl-row--split' }, libCount,
      btn('Clear filter', () => { S.tags = []; S.query = ''; search.value = ''; S.sources = ['generated', 'imported']; save(); renderTags(); renderLibrary(); }, 'dl-btn--small dl-btn--quiet', { title: 'Show every model' })),
    listBox));

  function renderTags() {
    sourceBox.replaceChildren(...SOURCES.map(([v, label, title]) => {
      const on = S.sources.includes(v);
      const n = entries.filter((e) => e.source === v).length;
      return btn(`${label} ${n}`, () => {
        S.sources = on ? S.sources.filter((x) => x !== v) : [...S.sources, v];
        save(); renderTags(); renderLibrary();
      }, ['dl-chip', on && 'dl-on'], { title });
    }));
    const tags = allTags(entries).filter((t) => !SOURCE_TAGS.includes(t));
    S.tags = S.tags.filter((t) => tags.includes(t));
    tagBox.replaceChildren(...tags.map((t) => {
      const on = S.tags.includes(t);
      return btn(t, () => {
        S.tags = on ? S.tags.filter((x) => x !== t) : [...S.tags, t];
        save(); renderTags(); renderLibrary();
      }, ['dl-chip', on && 'dl-on']);
    }));
  }

  function renderLibrary() {
    const list = filtered();
    libCount.textContent = `${list.length} of ${entries.length} models`;
    listBox.replaceChildren(...list.map((e) => h('button', {
      type: 'button', class: ['dl-item', cur && cur.entry === e && 'dl-on'], title: `${e.name}\n${e.tags.join(', ')}`,
      onclick: () => newShot({ entry: e }),
    }, h('span', {}, e.name), h('small', {}, (e.source === 'imported' ? ['own', ...e.tags] : e.tags).filter((t) => t !== 'posable').slice(0, 3).join(' · ')))));
    if (!list.length) listBox.append(h('p', { class: 'dl-empty' }, 'No models match.'));
    updateDrillInfo();
    renderMine();
  }

  // ---- my models panel: import, storage, export, tags for many models at once -------------------------------------

  const accept = [...MODEL_EXT, 'bin', 'zip', 'tar', 'tgz', 'gz'].map((x) => `.${x}`).join(',');
  const filesInput = h('input', { type: 'file', multiple: true, accept, hidden: true, onchange: () => { importItems(fromFileList(filesInput.files)); filesInput.value = ''; } });
  const folderInput = h('input', { type: 'file', multiple: true, webkitdirectory: true, hidden: true, onchange: () => { importItems(fromFileList(folderInput.files)); folderInput.value = ''; } });
  const mineInfo = h('p', { class: 'dl-hint' });
  const report = h('div', { class: 'dl-report', hidden: true });
  const bulkInput = h('input', { type: 'text', class: 'dl-text', placeholder: 'tag' });
  const bulkInfo = h('span', { class: 'dl-count' });
  const mineSec = section('mine', 'My models',
    h('div', { class: 'dl-btnrow' },
      btn('Add files…', () => filesInput.click(), 'dl-btn--small', { title: 'Model files (glb, gltf + bin, obj, fbx, stl) or archives (zip, tar, tar.gz)' }),
      btn('Add a folder…', () => folderInput.click(), 'dl-btn--small', { title: 'Every model file in a folder and its subfolders' }),
      filesInput, folderInput),
    hint('Or drop files, folders or archives anywhere on the app. They are copied into this browser and stay after a reload.'),
    report,
    mineInfo,
    h('div', { class: 'dl-sub' }, 'Tag the imported models shown in the library'),
    h('div', { class: 'dl-btnrow' }, bulkInput,
      btn('Add', () => bulkTag(true), 'dl-btn--small'),
      btn('Remove', () => bulkTag(false), 'dl-btn--small dl-btn--quiet')),
    bulkInfo,
    h('div', { class: 'dl-btnrow' },
      btn('Export all…', exportAll, 'dl-btn--small', { title: 'One .zip with every imported model and its tags; adding that zip again restores them' }),
      btn('Remove all…', removeAll, 'dl-btn--small dl-btn--quiet')));
  left.append(mineSec);

  let storageCache = null;
  async function refreshStorage() { storageCache = await lib.storageState(); renderMine(); }
  function renderMine() {
    const mine = entries.filter((e) => e.store === 'user');
    const bytes = mine.reduce((s, e) => s + (e.meta.size || 0), 0);
    const st = storageCache;
    mineInfo.textContent = storageError
      ? `Browser storage is not available: ${storageError}`
      : `${mine.length} model${mine.length === 1 ? '' : 's'} imported, ${fmtBytes(bytes)} in this browser${st && st.persisted ? ' (kept even when the disk runs low)' : ''}. Clearing this site’s data in the browser removes them; Export makes a copy.`;
    const shown = filtered().filter((e) => e.source === 'imported').length;
    bulkInfo.textContent = `${shown} imported model${shown === 1 ? '' : 's'} shown`;
  }

  async function bulkTag(add) {
    const t = bulkInput.value.trim().toLowerCase();
    if (!t) return;
    const list = filtered().filter((e) => e.source === 'imported');
    for (const e of list) {
      const has = e.meta.tags.includes(t);
      if (add === has) continue;
      e.meta.tags = add ? [...e.meta.tags, t] : e.meta.tags.filter((x) => x !== t);
      await persistMeta(e);
    }
    bulkInput.value = '';
    setStatus(`${add ? 'Added' : 'Removed'} “${t}” ${add ? 'to' : 'from'} ${list.length} model${list.length === 1 ? '' : 's'}.`);
    renderTags(); renderLibrary(); renderModelPanel();
  }

  let importing = false;
  async function importItems(items) {
    if (importing) { setStatus('Still importing the previous files…'); return; }
    if (!items.length) return;
    importing = true;
    const added = [], failed = [], dups = [];
    let skipped = [];
    try {
      const flat = await expandArchives(items, (m) => setStatus(m));
      const grouped = await groupModels(flat);
      skipped = grouped.skipped;
      const models = grouped.models;
      if (!models.length) {
        setStatus('No model files found (glb, gltf, obj, fbx, stl, or archives with them).', true);
        return;
      }
      if (!S.askedPersist) { S.askedPersist = true; save(); lib.askPersist().then(refreshStorage); }
      const known = new Set(entries.filter((e) => e.store === 'user').map((e) => e.meta.hash).filter(Boolean));
      for (let i = 0; i < models.length; i++) {
        const m = models[i];
        setStatus(`Importing ${i + 1} of ${models.length}: ${m.name}…`);
        const mainFile = m.files[0];
        const hash = await lib.sha256(mainFile.blob);
        if (hash && known.has(hash)) { dups.push(m.main); continue; }
        // paths relative to the folder all of the model's files share
        let base = m.dir;
        while (base && !m.files.every((f) => f.path.startsWith(base))) base = base.slice(0, base.slice(0, -1).lastIndexOf('/') + 1);
        const rel = (p) => p.slice(base.length);
        const fileMap = new Map(m.files.map((f) => [rel(f.path), f.blob]));
        const man = m.manifest || {};
        const up = man.up || (m.format === 'stl' ? '+Z' : '+Y');
        let info;
        try {
          const asset = await parseWithFiles(m.format, fileMap, rel(m.main));
          info = describe(asset, { up, kind: man.kind || 'auto', facing: man.facing ?? 'auto' });
          disposeAsset(asset);
        } catch (err) {
          console.error(err);
          failed.push({ path: m.main, why: err.message || String(err) });
          continue;
        }
        const nameTags = autoTags(m.main);
        const meta = {
          id: lib.newId(), name: man.name || m.name,
          tags: man.tags || [...new Set([...nameTags, ...skeletonTags(info, nameTags)])],
          format: m.format, main: rel(m.main), files: m.files.map((f) => ({ path: rel(f.path), size: f.blob.size })),
          size: m.files.reduce((s, f) => s + f.blob.size, 0), hash, added: Date.now(),
          up, facing: man.facing ?? 'auto', kind: man.kind || 'auto', info, from: m.main,
        };
        try {
          await lib.putModel(meta, m.files.map((f) => ({ path: rel(f.path), blob: f.blob })));
        } catch (err) {
          failed.push({ path: m.main, why: `could not store it: ${err.message || err}` });
          break;
        }
        const e = storedEntry(meta);
        entries.push(e);
        added.push(e);
        if (hash) known.add(hash);
      }
    } catch (err) {
      console.error(err);
      setStatus(`Import stopped: ${err.message || err}`, true);
    } finally {
      importing = false;
      showReport(added, dups, failed, skipped);
      if (added.length && !S.sources.includes('imported')) S.sources = [...S.sources, 'imported'];
      save();
      renderTags(); renderLibrary(); refreshStorage();
      if (added.length) await newShot({ entry: added[0] });
    }
  }

  function showReport(added, dups, failed, skipped) {
    const parts = [`${added.length} added`];
    if (dups.length) parts.push(`${dups.length} already in the library`);
    if (failed.length) parts.push(`${failed.length} could not be read`);
    if (skipped.length) parts.push(`${skipped.length} other file${skipped.length === 1 ? '' : 's'} skipped`);
    const problems = [...failed, ...skipped.slice(0, 40)];
    report.hidden = false;
    fill(report,
      h('div', { class: 'dl-row dl-row--split' }, h('strong', {}, `Import: ${parts.join(', ')}`),
        btn('×', () => { report.hidden = true; }, 'dl-btn--small dl-btn--quiet', { title: 'Hide' })),
      problems.length ? h('details', {}, h('summary', {}, 'Details'),
        h('ul', {}, problems.map((p) => h('li', {}, h('code', {}, p.path), `: ${p.why}`)),
          skipped.length > 40 ? h('li', {}, `…and ${skipped.length - 40} more`) : null)) : null,
    );
    setStatus(`Import: ${parts.join(', ')}.`, !added.length && (failed.length > 0));
  }

  async function exportAll() {
    const mine = entries.filter((e) => e.store === 'user');
    if (!mine.length) { setStatus('There are no imported models to export.'); return; }
    setStatus(`Packing ${mine.length} models…`);
    try {
      const files = {};
      const manifest = { app: 'Drawing Lab', version: 1, exported: new Date().toISOString(), models: [] };
      const usedDirs = new Set();
      for (const e of mine) {
        const m = e.meta;
        let d = safeName(m.name), k = 2;
        while (usedDirs.has(d.toLowerCase())) d = `${safeName(m.name)}-${k++}`;
        usedDirs.add(d.toLowerCase());
        const blobs = await lib.getFiles(m);
        for (const f of m.files) files[`${d}/${f.path}`] = [new Uint8Array(await blobs.get(f.path).arrayBuffer()), { level: 0 }];
        manifest.models.push({ main: `${d}/${m.main}`, name: m.name, tags: m.tags, up: m.up, facing: m.facing, kind: m.kind });
      }
      files[MANIFEST] = strToU8(JSON.stringify(manifest, null, 2));
      downloadBlob(`drawlab-models-${new Date().toISOString().slice(0, 10)}.zip`, new Blob([zipSync(files)], { type: 'application/zip' }));
      setStatus(`Exported ${mine.length} models.`);
    } catch (err) {
      setStatus(`Export failed: ${err.message || err}`, true);
    }
  }

  async function removeAll() {
    const mine = entries.filter((e) => e.store === 'user');
    if (!mine.length) return;
    if (!confirm(`Remove all ${mine.length} imported models from this browser? Your original files are not touched.`)) return;
    for (const e of mine) await removeEntry(e, false);
    renderTags(); renderLibrary(); refreshStorage();
    if (!cur || !entries.includes(cur.entry)) newShot({ newModel: true });
  }

  async function removeEntry(e, ask = true) {
    if (ask && !confirm(`Remove “${e.name}” from this browser? The original file is not touched.`)) return false;
    try { await lib.deleteModel(e.meta); } catch (err) { setStatus(`Could not remove it: ${err.message || err}`, true); return false; }
    entries.splice(entries.indexOf(e), 1);
    assets.delete(e.id);
    history = history.filter((s) => s.modelId !== e.id);
    hi = history.length - 1;
    return true;
  }

  async function downloadOriginal(e) {
    const m = e.meta;
    try {
      if (e.store === 'site') { downloadBlob(m.url.split('/').pop(), await (await fetch(m.url)).blob()); return; }
      const blobs = await lib.getFiles(m);
      if (m.files.length === 1) { downloadBlob(m.main.split('/').pop(), blobs.get(m.main)); return; }
      const files = {};
      for (const f of m.files) files[f.path] = [new Uint8Array(await blobs.get(f.path).arrayBuffer()), { level: 0 }];
      downloadBlob(`${safeName(m.name)}.zip`, new Blob([zipSync(files)], { type: 'application/zip' }));
    } catch (err) { setStatus(`Could not read the file: ${err.message || err}`, true); }
  }

  // drag and drop anywhere on the app
  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  root.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; dropCover.hidden = false; });
  root.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  root.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropCover.hidden = true; } });
  root.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0; dropCover.hidden = true;
    let items = [];
    try { items = await fromDrop(e.dataTransfer); } catch (err) { setStatus(`Could not read the dropped files: ${err.message || err}`, true); return; }
    importItems(items);
  });

  // ---- model panel ------------------------------------------------------------------------------------------

  const modelBody = h('div', { class: 'dl-stackcol' });
  left.append(section('model', 'Model', modelBody));
  const fmtNum = (v, step) => (step >= 1 ? String(Math.round(v)) : Number(v).toFixed(step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3));

  function renderModelPanel() {
    if (!cur) { modelBody.replaceChildren(); return; }
    const { entry } = cur;
    if (entry.source === 'imported') { renderImportedPanel(entry); return; }
    const seedIn = h('input', { type: 'number', class: 'dl-num', min: 1, value: cur.seed, onchange: () => {
      const v = Math.max(1, Math.floor(Number(seedIn.value) || 1));
      newShot({ entry, seed: v });
    } });
    let raf = 0;
    const rebuild = () => {
      if (raf) return;
      raf = requestAnimationFrame(async () => {
        raf = 0;
        const params = { ...cur.params };
        const pose = cur.result.rig ? cur.result.rig.pose() : {};
        if (!(await ensureModel(entry, cur.seed, params, true))) return;
        if (cur.result.rig) { cur.result.rig.apply(pose); viewer.refresh(); }
        shot = { ...shot, params: { ...params }, pose: cur.result.rig ? cur.result.rig.pose() : {} };
        if (history[hi]) history[hi] = shot;
        renderPosePanel();
        updateStatus();
      });
    };
    const rows = (entry.params || []).map((p) => {
      if (p.type === 'select') {
        return row(p.label, select(p.options.map((o) => [o, pretty(o)]), cur.params[p.key], (v) => { cur.params[p.key] = v; rebuild(); }));
      }
      const isBool = p.min === 0 && p.max === 1 && p.step === 1;
      if (isBool) return row(p.label, check('', cur.params[p.key] > 0.5, (v) => { cur.params[p.key] = v ? 1 : 0; rebuild(); }));
      return row(p.label, slider({ value: cur.params[p.key], min: p.min, max: p.max, step: p.step, fmt: (v) => fmtNum(v, p.step), onInput: (v) => { cur.params[p.key] = v; rebuild(); } }));
    });
    const kids = [
      h('strong', { class: 'dl-name' }, entry.name),
      row('Seed', seedIn),
      h('div', { class: 'dl-btnrow' }, btn('New variation', () => newShot({ entry }), 'dl-btn--small', { title: 'Same model type with a new seed (new proportions and details)' })),
      ...rows,
    ];
    if (!rows.length) kids.push(hint('This model has no settings.'));
    modelBody.replaceChildren(...kids);
  }

  function renderImportedPanel(entry) {
    const m = entry.meta;
    const reload = async (patch) => {
      Object.assign(m, patch);
      await persistMeta(entry);
      await newShot({ entry, seed: cur.seed, force: true });
    };
    const nameIn = h('input', { type: 'text', class: 'dl-text', value: m.name, onchange: async () => {
      const v = nameIn.value.trim();
      if (!v || v === m.name) { nameIn.value = m.name; return; }
      m.name = v;
      await persistMeta(entry);
      renderLibrary(); updateStatus();
    } });
    const known = allTags(entries).filter((t) => !SOURCE_TAGS.includes(t));
    const tags = tagEditor(m.tags, known, async (next) => {
      m.tags = next;
      await persistMeta(entry);
      renderTags(); renderLibrary(); renderModelPanel();
      viewer.setModel(cur.result, entry);   // standing on the ground or not may have changed
    });
    const info = m.info || {};
    const rig = cur.result.rig;
    const an = cur.result.analysis;
    const found = an ? describeSkeleton(an) : (info.bones ? 'not used' : 'none');
    const facts = [
      `${(m.format || '').toUpperCase()}${m.size ? ` · ${fmtBytes(m.size)}` : ''}`,
      info.tris ? `${info.tris.toLocaleString()} triangles` : null,
      info.bones ? `${info.bones} bones` : null,
      info.clips && info.clips.length ? `${info.clips.length} animation clip${info.clips.length === 1 ? '' : 's'}` : null,
    ].filter(Boolean).join(' · ');
    fill(modelBody,
      row('Name', nameIn),
      h('div', { class: 'dl-sub' }, 'Tags'),
      tags,
      row('Up axis', select(UP_AXES.map((a) => [a, UP_LABEL[a]]), m.up || '+Y', (v) => reload({ up: v }), 'Which way is up in the file. Lying on its side? Try +Z.')),
      row('Faces', select([['auto', 'Automatic'], ['0', 'As in the file'], ['90', 'Turn 90°'], ['180', 'Turn 180°'], ['270', 'Turn 270°']], String(m.facing ?? 'auto'), (v) => reload({ facing: v === 'auto' ? 'auto' : Number(v) }), 'Which way the model faces; automatic uses its skeleton')),
      info.bones || entry.store === 'site' ? row('Skeleton', select(Object.entries(KIND_LABEL), m.kind || 'auto', (v) => reload({ kind: v }), 'What kind of body the bones make; this decides the poses')) : null,
      hint(`${facts}. Skeleton: ${found}${rig && rig.clipCount ? `; poses also come from its animation clips` : ''}.`),
      h('div', { class: 'dl-btnrow' },
        btn(entry.store === 'site' ? 'Download file' : 'Download original', () => downloadOriginal(entry), 'dl-btn--small'),
        entry.store === 'user' ? btn('Remove…', async () => {
          if (!(await removeEntry(entry))) return;
          renderTags(); renderLibrary(); refreshStorage();
          newShot({ newModel: true });
        }, 'dl-btn--small dl-btn--quiet', { title: 'Remove it from this browser' }) : null),
    );
  }

  function describeSkeleton(a) {
    if (a.kind === 'biped') return `two legs${a.arms ? ', arms' : ''}${a.arms && a.arms.L.hand ? ', fingers' : ''}${a.tail.length ? ', tail' : ''}`;
    if (a.kind === 'quadruped') return `four legs${a.tail.length ? ', tail' : ''}`;
    if (a.kind === 'hand') return 'a hand';
    return 'bones without a recognised body (small random turns)';
  }

  // ---- pose panel --------------------------------------------------------------------------------------------

  const poseSec = section('pose', 'Pose', h('div'));
  const poseBody = poseSec.querySelector('.dl-sec-body');
  left.append(poseSec);

  function selectJoint(j) {
    selected = j;
    viewer.setHighlight(j);
    renderPosePanel();
  }

  function poseChanged() {
    viewer.refresh();
    if (shot && cur.result.rig) {
      shot = { ...shot, pose: cur.result.rig.pose() };
      if (history[hi]) history[hi] = shot;
      try { localStorage.setItem(LAST, JSON.stringify(shot)); } catch { /* ignore */ }
    }
  }

  function renderPosePanel() {
    const rig = cur && cur.result.rig;
    poseSec.hidden = !rig;
    if (!rig) return;
    const presets = Object.keys(rig.presets);
    const label = (p) => (/ \(clip\)$/.test(p) ? `▶ ${p.replace(/ \(clip\)$/, '')}` : pretty(p));
    const presetSel = select([['', presets.length ? 'Pose…' : 'No poses'], ...presets.map((p) => [p, label(p)])], '', (v) => {
      if (!v) return;
      rig.apply(rig.expand(rig.presets[v]));
      poseChanged(); renderPosePanel();
    }, 'Poses from the library; ▶ marks moments of the file’s own animations');
    const amount = slider({ value: S.poseAmount, min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`, onInput: (v) => { S.poseAmount = v; save(); } });
    const groups = new Map();
    for (const j of rig.joints) { if (!groups.has(j.group)) groups.set(j.group, []); groups.get(j.group).push(j); }
    const jointSel = h('select', { onchange: () => selectJoint(rig.byName.get(jointSel.value) || null) },
      h('option', { value: '' }, 'Pick a joint (or click the model)'),
      [...groups].map(([g, js]) => h('optgroup', { label: g }, js.map((j) => h('option', { value: j.name }, j.label)))));
    jointSel.value = selected ? selected.name : '';
    const axes = [];
    if (selected) {
      const names = rig.kind ? ['Pitch (X)', 'Turn (Y)', 'Roll (Z)'] : ['Bend (X)', 'Turn (Y)', 'Tilt (Z)'];
      for (let i = 0; i < 3; i++) {
        const [lo, hiL] = selected.limits['xyz'[i]];
        if (lo === hiL) continue;
        axes.push(row(names[i], slider({ value: selected.angles[i], min: lo, max: hiL, step: 1, fmt: (v) => `${v}°`, onInput: (v) => {
          const a = selected.angles.slice(); a[i] = v; rig.set(selected.name, a); poseChanged();
        } })));
      }
      axes.push(h('div', { class: 'dl-btnrow' },
        btn('Zero this joint', () => { rig.set(selected.name, [0, 0, 0]); poseChanged(); renderPosePanel(); }, 'dl-btn--small'),
        btn('Deselect', () => selectJoint(null), 'dl-btn--small dl-btn--quiet')));
    }
    poseBody.replaceChildren(
      presetSel,
      h('div', { class: 'dl-btnrow' },
        btn('Random', () => { rig.apply(rig.generate(rng(newSeed()), 'random', S.poseAmount)); poseChanged(); renderPosePanel(); }, 'dl-btn--small', { title: 'A random natural pose' }),
        btn('Vary', () => { rig.apply(rig.generate(rng(newSeed()), 'preset', S.poseAmount)); poseChanged(); renderPosePanel(); }, 'dl-btn--small', { title: 'A pose from the list, slightly varied' }),
        btn('Reset', () => { rig.reset(); poseChanged(); renderPosePanel(); }, 'dl-btn--small dl-btn--quiet', { title: 'The pose the model was made in' })),
      row('Variation', amount),
      jointSel,
      ...axes,
      hint(rig.kind ? 'Turns are about the model’s own axes: X across it, Y up, Z forward.' : 'Posing changes the shot too: both views show the same model.'),
    );
  }

  // ---- right panel: display, guides, camera, shot generator, drill --------------------------------------

  const lightAz = slider({ value: 40, min: -180, max: 180, step: 1, fmt: (v) => `${v}°`, onInput: (v) => setLight({ az: v }) });
  const lightEl = slider({ value: 50, min: 5, max: 90, step: 1, fmt: (v) => `${v}°`, onInput: (v) => setLight({ el: v }) });
  function setLight(l) {
    if (!shot) return;
    shot = { ...shot, light: { ...shot.light, ...l } };
    if (history[hi]) history[hi] = shot;
    viewer.setLook(l);
    updateStatus();
  }
  function renderLight() { if (shot) { lightAz.set(shot.light.az); lightEl.set(shot.light.el); } }

  viewer.setLook({ flat: S.flat, ground: S.ground, fill: S.fill });
  right.append(section('display', 'Display',
    row('Frame', select(Object.keys(ASPECTS).map((k) => [k, k]), S.aspect, (v) => { S.aspect = v; save(); layout(); })),
    row('Light from', lightAz),
    row('Light height', lightEl),
    row('Fill light', slider({ value: S.fill, min: 0, max: 1.5, step: 0.05, fmt: (v) => v.toFixed(2), onInput: (v) => { S.fill = v; save(); viewer.setLook({ fill: v }); } })),
    h('div', { class: 'dl-checks' },
      check('Ground shadow', S.ground, (v) => { S.ground = v; save(); viewer.setLook({ ground: v }); }),
      check('Flat shading', S.flat, (v) => { S.flat = v; save(); viewer.setLook({ flat: v }); }, 'Show the facets: helps to see planes')),
  ));

  const guideKeys = ['grid', 'gridN', 'gridSquare', 'horizon', 'groundGrid', 'box'];
  const pushGuides = () => viewer.setGuides({ ...Object.fromEntries(guideKeys.map((k) => [k, S[k]])), on: S.guidesOn });
  pushGuides();
  const gset = (k) => (v) => { S[k] = v; save(); pushGuides(); };
  const gridChk = check('Screen grid', S.grid, gset('grid'), 'Lines across the picture, for measuring proportions (G)');
  right.append(section('guides', 'Guides',
    row('Show on', select([['both', 'Both views'], ['shot', 'Shot only'], ['inspect', 'Inspect only']], S.guidesOn, (v) => { S.guidesOn = v; save(); pushGuides(); })),
    h('div', { class: 'dl-checks' }, gridChk, check('Square cells', S.gridSquare, gset('gridSquare'))),
    row('Divisions', slider({ value: S.gridN, min: 2, max: 16, step: 1, onInput: gset('gridN') })),
    h('div', { class: 'dl-checks' },
      check('Horizon', S.horizon, gset('horizon'), 'Eye level: where horizontal lines vanish'),
      check('Ground grid', S.groundGrid, gset('groundGrid'), 'A grid on the ground plane, in perspective'),
      check('Box & vanishing lines', S.box, gset('box'), 'The model’s bounding box, with its edges extended to their vanishing points')),
  ));

  const lensSlider = slider({ value: focalToT(50), min: 0, max: 1, step: 0.001, fmt: (t) => `${Math.round(tToFocal(t))} mm`, onInput: (t) => {
    const c = viewer.views.inspect.cam; if (!c) return;
    viewer.setCam('inspect', withLens(c, focalToFov(tToFocal(t))));
    updateLensUi(false);
  } });
  const rollSlider = slider({ value: 0, min: -45, max: 45, step: 1, fmt: (v) => `${v}°`, onInput: (v) => {
    const c = viewer.views.inspect.cam; if (!c) return;
    viewer.setCam('inspect', { ...c, roll: v });
  } });
  right.append(section('camera', 'Inspect camera',
    row('Lens', lensSlider),
    row('Roll', rollSlider),
    hint('A long lens (100 mm and more) flattens the perspective toward orthographic; a short one (under 24 mm) exaggerates it. The model keeps its size while you change the lens. Shift+wheel over the view does the same.'),
  ));
  function updateLensUi(setSlider = true) {
    const c = viewer.views.inspect.cam;
    if (!c) return;
    const f = fovToFocal(c.fov);
    if (setSlider) { lensSlider.set(clamp(focalToT(f), 0, 1)); rollSlider.set(Math.round(c.roll || 0)); }
    lensInfo.textContent = `${Math.round(f)} mm`;
  }

  const sset = (k) => (v) => { S[k] = v; save(); };
  const pairBox = (label, a, b) => h('div', { class: 'dl-pair' }, h('span', { class: 'dl-lab' }, label),
    h('div', { class: 'dl-pair-in' }, h('small', {}, 'from'), a, h('small', {}, 'to'), b));
  const pair = (label, kMin, kMax, min, max, step, fmt) => {
    const a = slider({ value: S[kMin], min, max, step, fmt, onInput: (v) => { S[kMin] = v; if (S[kMax] < v) { S[kMax] = v; b.set(v); } save(); } });
    const b = slider({ value: S[kMax], min, max, step, fmt, onInput: (v) => { S[kMax] = v; if (S[kMin] > v) { S[kMin] = v; a.set(v); } save(); } });
    return pairBox(label, a, b);
  };
  const deg = (v) => `${v}°`;
  const pct = (v) => `${Math.round(v * 100)}%`;
  const mmT = (t) => `${Math.round(tToFocal(t))} mm`;
  const lensPair = (() => {
    const a = slider({ value: focalToT(S.focalMin), min: 0, max: 1, step: 0.005, fmt: mmT, onInput: (t) => { S.focalMin = tToFocal(t); if (S.focalMax < S.focalMin) { S.focalMax = S.focalMin; b.set(t); } save(); } });
    const b = slider({ value: focalToT(S.focalMax), min: 0, max: 1, step: 0.005, fmt: mmT, onInput: (t) => { S.focalMax = tToFocal(t); if (S.focalMin > S.focalMax) { S.focalMin = S.focalMax; a.set(t); } save(); } });
    return pairBox('Lens', a, b);
  })();
  right.append(section('shotgen', 'Shot generator',
    pair('Camera height', 'elevMin', 'elevMax', -60, 89, 1, deg),
    lensPair,
    pair('Model fills', 'fillMin', 'fillMax', 0.2, 0.98, 0.01, pct),
    row('Off-centre', slider({ value: S.offCenter, min: 0, max: 1, step: 0.05, fmt: pct, onInput: sset('offCenter') })),
    row('Tilt (roll)', slider({ value: S.rollMax, min: 0, max: 30, step: 1, fmt: (v) => `±${v}°`, onInput: sset('rollMax') })),
    row('Street level', slider({ value: S.street, min: 0, max: 1, step: 0.05, fmt: pct, onInput: sset('street') })),
    row('Pose', select([['rest', 'As modelled'], ['preset', 'Pose + variation'], ['random', 'Random natural']], S.poseMode, sset('poseMode'))),
    h('div', { class: 'dl-checks' }, check('Random light', S.randLight, sset('randLight'))),
    hint('Camera height is the angle above (+) or below (−) the model. Street level is the chance that a city shot stands in a street.'),
  ));

  // ---- drill ----------------------------------------------------------------------------------------------

  const drill = { on: false, i: 0, n: 0, phase: 'draw', end: 0, paused: false, left: 0, shots: [], timer: 0 };
  let audio = null;
  const drillInfo = h('span', { class: 'dl-count' });
  right.append(section('drill', 'Drill',
    row('Pictures', slider({ value: S.drillCount, min: 1, max: 40, step: 1, onInput: sset('drillCount') })),
    row('Time each', select(DRILL_TIMES.map(([v, l]) => [String(v), l]), String(S.drillTime), (v) => { S.drillTime = Number(v); save(); })),
    row('Break', select([[0, 'None'], [3, '3 s'], [5, '5 s'], [10, '10 s'], [15, '15 s'], [30, '30 s']].map(([v, l]) => [String(v), l]), String(S.drillBreak), (v) => { S.drillBreak = Number(v); save(); })),
    row('Shot shown as', select([['keep', 'As set now'], ['mix', 'Mixed modes'], ['silhouette', 'Silhouette'], ['depth', 'Depth']], S.drillModes, sset('drillModes'))),
    h('div', { class: 'dl-checks' }, check('Sound when time is up', S.drillSound, sset('drillSound'))),
    h('div', { class: 'dl-row dl-row--split' }, drillInfo, btn('Start drill', startDrill, 'dl-btn--primary')),
    hint('Models come from the library filter (source, tags and search). You can turn the inspect view while the time runs; Reset view brings back the shot.'),
  ));
  function updateDrillInfo() { drillInfo.textContent = `${filtered().length} models match`; }

  function beep() {
    if (!S.drillSound || !audio) return;
    const t = audio.currentTime;
    for (const [dt, f] of [[0, 880], [0.18, 660]]) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.exponentialRampToValueAtTime(0.25, t + dt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.16);
      o.connect(g).connect(audio.destination);
      o.start(t + dt); o.stop(t + dt + 0.2);
    }
  }

  async function startDrill() {
    if (!filtered().length) { setStatus('No models match the library filter.', true); return; }
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { audio = null; }
    summary.hidden = true;
    Object.assign(drill, { on: true, i: 0, n: S.drillCount, shots: [], paused: false });
    clearInterval(drill.timer);
    drill.timer = setInterval(tick, 200);
    await nextPicture();
  }

  async function nextPicture() {
    if (drill.i >= drill.n) { finishDrill(); return; }
    drill.i++;
    drill.phase = 'load';
    renderDrill();
    if (S.drillModes !== 'keep') {
      const m = S.drillModes === 'mix' ? MODES[Math.floor(Math.random() * MODES.length)] : S.drillModes;
      viewer.setMode('shot', m); shotModeSeg.set(m);
    }
    await newShot({ newModel: true });
    const a = aspect(), tw = a >= 1 ? 480 : Math.round(480 * a), th = a >= 1 ? Math.round(480 / a) : 480;
    if (cur && shot) drill.shots.push({ shot, name: cur.entry.name, img: viewer.snapshot('shot', tw, th, false).toDataURL('image/jpeg', 0.85), w: tw, h: th });
    drill.phase = 'draw';
    drill.paused = false;
    drill.end = S.drillTime ? performance.now() + S.drillTime * 1000 : Infinity;
    renderDrill();
  }

  function tick() {
    if (!drill.on || drill.paused || drill.phase === 'load') return;
    const left = (drill.end - performance.now()) / 1000;
    if (left <= 0) {
      if (drill.phase === 'draw') {
        beep();
        if (drill.i >= drill.n) { finishDrill(); return; }
        if (S.drillBreak > 0) { drill.phase = 'break'; drill.end = performance.now() + S.drillBreak * 1000; }
        else { nextPicture(); return; }
      } else { nextPicture(); return; }
    }
    renderDrillTime();
  }

  const dTime = h('span', { class: 'dl-dtime' });
  const dCount = h('span', { class: 'dl-dcount' });
  const dBar = h('div', { class: 'dl-dprog' }, h('i'));
  const pauseBtn = btn('Pause', () => togglePause(), 'dl-btn--small', { title: 'Pause or resume (Space)' });
  drillBar.append(dCount, dTime, dBar,
    h('div', { class: 'dl-tgroup' }, pauseBtn,
      btn('+30 s', () => { drill.end += 30000; renderDrillTime(); }, 'dl-btn--small'),
      btn('Next', () => nextPicture(), 'dl-btn--small', { title: 'Go to the next picture now' }),
      btn('Stop', finishDrill, 'dl-btn--small dl-btn--quiet')));

  function togglePause() {
    if (!drill.on || drill.phase === 'load') return;
    if (drill.paused) { drill.end = performance.now() + drill.left; drill.paused = false; }
    else { drill.left = drill.end - performance.now(); drill.paused = true; }
    renderDrill();
  }

  function renderDrill() {
    drillBar.hidden = !drill.on;
    if (!drill.on) return;
    pauseBtn.textContent = drill.paused ? 'Resume' : 'Pause';
    drillBar.classList.toggle('dl-paused', drill.paused);
    renderDrillTime();
  }

  function renderDrillTime() {
    const left = drill.paused ? drill.left / 1000 : (drill.end - performance.now()) / 1000;
    dCount.textContent = `${drill.i} / ${drill.n}`;
    drillBar.classList.toggle('dl-break', drill.phase === 'break');
    if (drill.phase === 'break') dTime.textContent = `Next in ${Math.ceil(Math.max(0, left))}`;
    else if (drill.phase === 'load') dTime.textContent = '…';
    else dTime.textContent = mmss(left);
    const total = drill.phase === 'break' ? S.drillBreak : S.drillTime;
    const frac = isFinite(left) && total ? clamp(1 - left / total, 0, 1) : 0;
    dBar.firstChild.style.width = `${frac * 100}%`;
    drillBar.classList.toggle('dl-low', drill.phase === 'draw' && isFinite(left) && left < 10);
  }

  function finishDrill() {
    clearInterval(drill.timer);
    const done = drill.on;
    drill.on = false;
    renderDrill();
    if (done && drill.shots.length) renderSummary();
  }

  function renderSummary() {
    summary.hidden = false;
    summary.replaceChildren(
      h('div', { class: 'dl-sumhead' }, h('strong', {}, `Drill finished: ${drill.shots.length} picture${drill.shots.length > 1 ? 's' : ''}`),
        h('div', { class: 'dl-tgroup' },
          btn('Save contact sheet', saveSheet, 'dl-btn--small'),
          btn('Close', () => { summary.hidden = true; }, 'dl-btn--small dl-btn--quiet'))),
      hint('Click a picture to open its shot again.'),
      h('div', { class: 'dl-thumbs' }, drill.shots.map((s, i) => h('button', {
        type: 'button', class: 'dl-thumb', onclick: () => { summary.hidden = true; showShot(s.shot); },
      }, h('img', { src: s.img, alt: '' }), h('small', {}, `${i + 1}. ${s.name}`)))));
  }

  async function saveSheet() {
    const list = drill.shots;
    const cols = Math.min(4, list.length), rows = Math.ceil(list.length / cols);
    const cw = list[0].w, ch = list[0].h, lab = 30, pad = 12;
    const c = h('canvas', { width: cols * (cw + pad) + pad, height: rows * (ch + lab + pad) + pad });
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.font = '16px sans-serif'; ctx.fillStyle = '#333';
    for (let i = 0; i < list.length; i++) {
      const img = new Image(); img.src = list[i].img; await img.decode();
      const x = pad + (i % cols) * (cw + pad), y = pad + Math.floor(i / cols) * (ch + lab + pad);
      ctx.drawImage(img, x, y, cw, ch);
      ctx.fillText(`${i + 1}. ${list[i].name}${list[i].shot.modelId.startsWith('user:') || list[i].shot.modelId.startsWith('import:') ? '' : ` (seed ${list[i].shot.seed})`}`, x, y + ch + 20);
    }
    c.toBlob((b) => downloadBlob(`drawlab-drill-${new Date().toISOString().slice(0, 10)}.png`, b), 'image/png');
  }

  // ---- saving, status, keys -------------------------------------------------------------------------------

  function savePng() {
    if (!shot) return;
    const a = aspect(), L = 2400;
    const w = a >= 1 ? L : Math.round(L * a), hgt = a >= 1 ? Math.round(L / a) : L;
    viewer.snapshot('shot', w, hgt, true).toBlob((b) => downloadBlob(`drawlab-${safeName(cur.entry.name)}-${cur.seed}.png`, b), 'image/png');
  }

  let statusErr = '';
  function setStatus(text, err = false) { statusErr = err ? text : ''; status.textContent = text; status.classList.toggle('dl-err', err); }
  function clearStatusError() { statusErr = ''; status.classList.remove('dl-err'); }
  function updateStatus() {
    if (!shot || !cur) return;
    const c = shot.cam;
    const elev = Math.round(-c.pitch);
    shotInfo.textContent = `${Math.round(fovToFocal(c.fov))} mm · ${elev >= 0 ? 'from above' : 'from below'} ${Math.abs(elev)}°`;
    if (!statusErr) setStatus(`${cur.entry.name}${cur.entry.source === 'generated' ? ` · seed ${cur.seed}` : ''} · light from ${shot.light.az}°, ${shot.light.el}° up`);
    histBack.disabled = hi <= 0;
    histFwd.disabled = hi >= history.length - 1;
  }

  function onKey(e) {
    if (!root.isConnected) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest('input, select, textarea, [contenteditable]')) return;
    const k = e.key;
    if (k === 'Escape' && document.body.classList.contains('dl-focus')) setFocus(false);
    else if (k === 'n' || k === 'N') newShot({});
    else if (k === 'm' || k === 'M') newShot({ newModel: true });
    else if (k === 'r' || k === 'R') resetView();
    else if (k === 'g' || k === 'G') { S.grid = !S.grid; gridChk.set(S.grid); save(); pushGuides(); }
    else if (k === 'ArrowLeft') goHistory(-1);
    else if (k === 'ArrowRight') goHistory(1);
    else if (k === ' ' && drill.on) { e.preventDefault(); togglePause(); }
    else return;
  }
  document.addEventListener('keydown', onKey);

  function section(id, title, ...content) {
    const d = h('details', { class: 'dl-sec', open: S.open[id] !== false },
      h('summary', {}, title), h('div', { class: 'dl-sec-body' }, ...content));
    d.addEventListener('toggle', () => { S.open[id] = d.open; save(); });
    return d;
  }

  // ---- start --------------------------------------------------------------------------------------------

  renderTags();
  renderLibrary();
  layout();
  (async () => {
    try {
      for (const meta of await lib.listModels()) entries.push(storedEntry(meta));
    } catch (err) {
      storageError = err.message || String(err);
    }
    renderTags();
    renderLibrary();
    refreshStorage();
    let last = null;
    try { last = JSON.parse(localStorage.getItem(LAST) || 'null'); } catch { last = null; }
    if (!(last && last.cam && (await showShot(last)))) await newShot({ newModel: true });
  })();

  // for tests and the curious: window.DrawLab.app
  return { importItems, entries, get current() { return cur; } };
}

function mount(el) {
  if (el.dataset.dlMounted) return null;
  el.dataset.dlMounted = '1';
  let site = [];
  const data = el.querySelector('script.dl-imports');
  if (data) { try { site = JSON.parse(data.textContent) || []; } catch { site = []; } }
  el.replaceChildren();
  const app = createApp(el, site);
  window.DrawLab.app = app;
  return app;
}

window.DrawLab = { mount };
function init() { document.querySelectorAll('[data-drawlab]').forEach(mount); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
