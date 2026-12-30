// WriteYourImage: write a program, see the picture drawn on the GPU while you type, export it.
// Mounted by the write-your-image shortcode on [data-write-your-image]. No server: the program,
// settings and added pictures stay in this browser (see store.js).

import { compile } from './compiler.js';
import { Renderer } from './renderer.js';
import { Editor } from './editor.js';
import { Docs } from './docs.js';
import { EXAMPLES } from './examples.js';
import { local, images as imageStore, freeName } from './store.js';
import { FORMATS, ORIENTATIONS, encode, compare, to8, findSource } from './encode.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const $ = (root, sel) => root.querySelector(sel);
const isURL = (s) => /^https?:\/\//i.test(s.trim());
const clampInt = (v, lo, hi, d) => { const n = Math.round(+v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB');

const SIZE_PRESETS = [
  ['Square 512', 512, 512], ['Square 1024', 1024, 1024], ['Square 2048', 2048, 2048],
  ['HD 1920 × 1080', 1920, 1080], ['4K 3840 × 2160', 3840, 2160], ['Phone 1080 × 1920', 1080, 1920],
  ['A4 at 300 dpi', 2480, 3508], ['Banner 1500 × 500', 1500, 500],
];
const MAX_PREVIEW = 2048;
const AUTO_EXPORT_PREVIEW = 2048 * 2048;

const ICON = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  caret: '<svg viewBox="0 0 24 24" aria-hidden="true" class="caret"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

class App {
  constructor(root) {
    this.root = root;
    this.settings = { width: 1024, height: 1024, split: 0.45, ...App.defaults(), ...local.get('settings', {}) };
    this.settings.export = { ...App.defaults().export, ...this.settings.export };
    this.settings.meta = { ...App.defaults().meta, ...this.settings.meta };
    this.compiled = null; // last good compile
    this.prepared = null;
    this.storedNames = new Set();
    this.objectURLs = new Map(); // stored picture name -> object URL
    this.imageErrors = [];
    this.playing = true;
    this.t0 = performance.now();
    this.pausedAt = 0;
    this.build();
    this.initGPU();
    this.refreshStoredNames().then(() => this.run());
  }

  static defaults() {
    return {
      export: { format: 'png', depth: 8, quality: 0.92, alpha: true, background: '#ffffff', orientation: 'none', embed: true, clampFloat: true, name: 'image' },
      meta: { title: '', author: '', description: '', copyright: '', keywords: '', software: 'WriteYourImage', date: true, custom: [] },
    };
  }

  saveSettings() { local.set('settings', this.settings); }

  // ------------------------------------------------------------------ layout
  build() {
    const r = this.root;
    const home = r.dataset.home || '/';
    r.classList.add('wyi');
    r.innerHTML = `
<header class="wyi-bar">
  <a class="wyi-btn ghost wyi-back" href="${esc(home)}" title="Back to the blog">${ICON.back}<span>Blog</span></a>
  <span class="wyi-name">WriteYourImage</span>
  <div class="wyi-menu" data-menu="file">
    <button type="button" class="wyi-btn ghost" aria-haspopup="menu" aria-expanded="false">File${ICON.caret}</button>
    <div class="wyi-menu-list" role="menu" hidden>
      <button type="button" role="menuitem" data-act="new">New program</button>
      <button type="button" role="menuitem" data-act="open">Open program or picture…</button>
      <button type="button" role="menuitem" data-act="save">Save program <kbd>Ctrl S</kbd></button>
      <hr>
      <button type="button" role="menuitem" data-act="export">Export image… <kbd>Ctrl E</kbd></button>
    </div>
  </div>
  <div class="wyi-menu" data-menu="examples">
    <button type="button" class="wyi-btn ghost" aria-haspopup="menu" aria-expanded="false">Examples${ICON.caret}</button>
    <div class="wyi-menu-list" role="menu" hidden>
      ${EXAMPLES.map((e, i) => `<button type="button" role="menuitem" data-example="${i}">${esc(e.name)}</button>`).join('')}
    </div>
  </div>
  <button type="button" class="wyi-btn ghost" data-act="images">Images</button>
  <button type="button" class="wyi-btn ghost" data-act="docs" aria-pressed="false">Docs</button>
  <span class="wyi-spacer"></span>
  <label class="wyi-size" title="Canvas size in pixels (the size exports start from)">
    <input type="number" min="1" max="16384" step="1" data-size="w" aria-label="Canvas width in pixels">
    <span>×</span>
    <input type="number" min="1" max="16384" step="1" data-size="h" aria-label="Canvas height in pixels">
    <span class="unit">px</span>
  </label>
  <div class="wyi-menu" data-menu="sizes">
    <button type="button" class="wyi-btn ghost icon" aria-haspopup="menu" aria-expanded="false" title="Size presets">${ICON.caret}</button>
    <div class="wyi-menu-list right" role="menu" hidden>
      ${SIZE_PRESETS.map(([n, w, h]) => `<button type="button" role="menuitem" data-preset="${w}x${h}">${n}</button>`).join('')}
      <hr><button type="button" role="menuitem" data-act="swap">Swap width and height</button>
    </div>
  </div>
  <button type="button" class="wyi-btn primary" data-act="export">Export</button>
  <button type="button" class="wyi-btn ghost icon" data-act="fullscreen" title="Full screen">${ICON.full}</button>
</header>
<div class="wyi-main">
  <section class="wyi-left"><div class="wyi-editor-host"></div></section>
  <div class="wyi-split" role="separator" aria-orientation="vertical" tabindex="0" title="Drag to resize"></div>
  <section class="wyi-right">
    <div class="wyi-view">
      <canvas class="wyi-canvas"></canvas>
      <div class="wyi-msg" hidden></div>
      <div class="wyi-drop" hidden>Drop pictures to add them, or a program to open it</div>
    </div>
    <aside class="wyi-docs" hidden aria-label="Documentation">
      <div class="wyi-docs-head"><b>Docs</b><button type="button" class="wyi-btn ghost small" data-act="docs-close">Close</button></div>
      <div class="wyi-docs-body"></div>
    </aside>
  </section>
</div>
<footer class="wyi-status" aria-live="polite">
  <button type="button" class="wyi-st-err" hidden></button>
  <span class="wyi-st-ok"></span>
  <span class="wyi-spacer"></span>
  <button type="button" class="wyi-btn ghost small wyi-play" hidden>Pause</button>
  <span class="wyi-st-perf"></span>
  <span class="wyi-st-size"></span>
</footer>
<input type="file" class="wyi-open-input" accept=".wyi,.txt,text/plain,image/*" hidden>
<input type="file" class="wyi-img-input" accept="image/*" multiple hidden>
<dialog class="wyi-dialog wyi-images-dlg" aria-label="Images"></dialog>
<dialog class="wyi-dialog wyi-export-dlg" aria-label="Export"></dialog>
<div class="wyi-toast" hidden></div>`;

    this.canvas = $(r, '.wyi-canvas');
    this.view = $(r, '.wyi-view');
    this.msg = $(r, '.wyi-msg');
    this.left = $(r, '.wyi-left');
    this.main = $(r, '.wyi-main');
    this.docsEl = $(r, '.wyi-docs');
    this.stErr = $(r, '.wyi-st-err');
    this.stOk = $(r, '.wyi-st-ok');
    this.stPerf = $(r, '.wyi-st-perf');
    this.stSize = $(r, '.wyi-st-size');
    this.playBtn = $(r, '.wyi-play');

    const code = local.get('code', null);
    this.editor = new Editor($(r, '.wyi-editor-host'), {
      value: code !== null ? code : EXAMPLES[0].code,
      onChange: (v) => { local.set('code', v); this.schedule(); },
      onDocs: (name) => this.openDocs(name),
    });
    this.docs = new Docs($(r, '.wyi-docs-body'), {
      thumb: (src, c) => this.thumb(src, c),
      open: (src) => { this.editor.setValue(src); this.toast('Example opened; Ctrl+Z brings back your program'); },
    });

    this.sizeW = $(r, '[data-size="w"]');
    this.sizeH = $(r, '[data-size="h"]');
    this.sizeW.value = this.settings.width;
    this.sizeH.value = this.settings.height;
    const onSize = () => {
      this.settings.width = clampInt(this.sizeW.value, 1, 16384, this.settings.width);
      this.settings.height = clampInt(this.sizeH.value, 1, 16384, this.settings.height);
      this.saveSettings();
      this.run();
    };
    this.sizeW.addEventListener('change', onSize);
    this.sizeH.addEventListener('change', onSize);

    this.setSplit(this.settings.split);
    this.wireMenus();
    this.wireSplit();
    this.wireDrop();
    this.wireKeys();
    this.stErr.addEventListener('click', () => {
      const e = this.lastErrors && this.lastErrors[0];
      if (e) this.editor.goTo(e.s, e.e);
    });
    this.playBtn.addEventListener('click', () => this.togglePlay());
    $(r, '.wyi-open-input').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this.openFile(f); });
    $(r, '.wyi-img-input').addEventListener('change', async (e) => { const fs = [...e.target.files]; e.target.value = ''; await this.addPictures(fs); this.renderImagesDialog(); });
    new ResizeObserver(() => this.draw()).observe(this.view);
  }

  setSplit(f) {
    f = Math.min(0.8, Math.max(0.2, f));
    this.settings.split = f;
    this.main.style.setProperty('--wyi-split', (f * 100).toFixed(2) + '%');
  }

  wireSplit() {
    const sp = $(this.root, '.wyi-split');
    let drag = false;
    sp.addEventListener('pointerdown', (e) => { drag = true; sp.setPointerCapture(e.pointerId); this.root.classList.add('dragging'); });
    sp.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const r = this.main.getBoundingClientRect();
      const vertical = getComputedStyle(this.main).flexDirection === 'column';
      this.setSplit(vertical ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width);
    });
    const end = () => { if (drag) { drag = false; this.root.classList.remove('dragging'); this.saveSettings(); } };
    sp.addEventListener('pointerup', end);
    sp.addEventListener('pointercancel', end);
    sp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { this.setSplit(this.settings.split - 0.03); this.saveSettings(); e.preventDefault(); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { this.setSplit(this.settings.split + 0.03); this.saveSettings(); e.preventDefault(); }
    });
  }

  wireMenus() {
    const r = this.root;
    const closeAll = (except) => r.querySelectorAll('.wyi-menu').forEach((m) => {
      if (m === except) return;
      $(m, '.wyi-menu-list').hidden = true;
      $(m, 'button').setAttribute('aria-expanded', 'false');
    });
    r.querySelectorAll('.wyi-menu').forEach((m) => {
      const btn = $(m, 'button');
      const list = $(m, '.wyi-menu-list');
      btn.addEventListener('click', () => {
        const open = list.hidden;
        closeAll(m);
        list.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        if (open) { const first = $(list, 'button'); if (first) first.focus(); }
      });
      list.addEventListener('keydown', (e) => {
        const items = [...list.querySelectorAll('button')];
        const i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
        if (e.key === 'Escape') { e.preventDefault(); closeAll(); btn.focus(); }
      });
    });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.wyi-menu')) closeAll(); });
    r.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !r.contains(b)) return;
      if (b.closest('.wyi-menu-list')) closeAll();
      if (b.dataset.example !== undefined) {
        this.editor.setValue(EXAMPLES[+b.dataset.example].code);
        this.toast('Example opened; Ctrl+Z brings back your program');
      }
      if (b.dataset.preset) {
        const [w, h] = b.dataset.preset.split('x').map(Number);
        this.setCanvasSize(w, h);
      }
      switch (b.dataset.act) {
        case 'new': this.editor.setValue('# A new program. Ctrl+Space shows what you can write.\nlet bg = fill <| color #222a38\n\nOUTPUT = bg\n'); this.toast('New program; Ctrl+Z brings back the old one'); break;
        case 'open': $(r, '.wyi-open-input').click(); break;
        case 'save': this.saveProgram(); break;
        case 'export': this.openExport(); break;
        case 'images': this.openImages(); break;
        case 'docs': this.docsEl.hidden ? this.openDocs() : this.closeDocs(); break;
        case 'docs-close': this.closeDocs(); break;
        case 'fullscreen': this.fullscreen(); break;
        case 'swap': this.setCanvasSize(this.settings.height, this.settings.width); break;
        default:
      }
    });
  }

  wireKeys() {
    this.root.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); this.saveProgram(); }
      if (k === 'e') { e.preventDefault(); this.openExport(); }
      if (k === 'o') { e.preventDefault(); $(this.root, '.wyi-open-input').click(); }
    });
  }

  wireDrop() {
    const drop = $(this.root, '.wyi-drop');
    let n = 0;
    this.view.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { n++; drop.hidden = false; e.preventDefault(); } });
    this.view.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    this.view.addEventListener('dragleave', () => { if (--n <= 0) { n = 0; drop.hidden = true; } });
    this.view.addEventListener('drop', async (e) => {
      e.preventDefault();
      n = 0;
      drop.hidden = true;
      const files = [...e.dataTransfer.files];
      const progs = files.filter((f) => !f.type.startsWith('image/'));
      const pics = files.filter((f) => f.type.startsWith('image/'));
      if (progs.length) await this.openFile(progs[0]);
      if (pics.length) {
        const names = await this.addPictures(pics);
        this.toast(`Added ${names.map((x) => `"${x}"`).join(', ')}; use it with image <| "${names[0]}"`);
      }
    });
  }

  setCanvasSize(w, h) {
    this.settings.width = w;
    this.settings.height = h;
    this.sizeW.value = w;
    this.sizeH.value = h;
    this.saveSettings();
    this.run();
  }

  fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (this.root.requestFullscreen) this.root.requestFullscreen().catch(() => this.toast('Full screen is not allowed here'));
  }

  openDocs(name) {
    this.docsEl.hidden = false;
    $(this.root, '[data-act="docs"]').setAttribute('aria-pressed', 'true');
    this.docs.build();
    if (name) this.docs.showFunction(name);
  }
  closeDocs() {
    this.docsEl.hidden = true;
    $(this.root, '[data-act="docs"]').setAttribute('aria-pressed', 'false');
    this.editor.focus();
  }

  toast(text, ms = 3500) {
    const t = $(this.root, '.wyi-toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ------------------------------------------------------------------ GPU
  initGPU() {
    try {
      this.gpu = new Renderer(this.canvas);
      this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gpu = null; this.showMsg('The graphics card reset; waiting for it to come back…'); });
      this.canvas.addEventListener('webglcontextrestored', () => { this.initGPU(); this.run(); });
    } catch (err) {
      this.gpu = null;
      this.showMsg(err.message + ' You can still write programs; the preview and export need WebGL 2.');
    }
  }

  showMsg(html, kind = 'info') {
    this.msg.hidden = !html;
    this.msg.className = 'wyi-msg ' + kind;
    this.msg.innerHTML = html || '';
  }

  // ------------------------------------------------------------------ compile and draw
  schedule() {
    clearTimeout(this.compileT);
    this.compileT = setTimeout(() => this.run(), 160);
  }

  async refreshStoredNames() {
    try { this.storedNames = new Set((await imageStore.list()).map((x) => x.name)); } catch { this.storedNames = new Set(); }
  }

  // an <img>-loadable URL for a picture name, or an error text
  async urlFor(src) {
    if (isURL(src)) return { url: src.trim() };
    if (this.objectURLs.has(src)) return { url: this.objectURLs.get(src) };
    let rec = null;
    try { rec = await imageStore.get(src); } catch { /* no storage */ }
    if (!rec) return { error: `There is no picture named “${src}”: add it with Images, or check the name` };
    const url = URL.createObjectURL(new Blob([rec.data], { type: rec.type }));
    this.objectURLs.set(src, url);
    return { url };
  }

  async ensureImages(compiled) {
    const errors = [];
    if (!this.gpu) return errors;
    await Promise.all(compiled.images.map(async (img) => {
      const u = await this.urlFor(img.src);
      if (u.error) { errors.push({ s: img.s, e: img.e, msg: u.error }); return; }
      const st = this.gpu.imageState(img.src);
      if (st && st.url === u.url && st.state !== 'loading') {
        if (st.state === 'error') errors.push({ s: img.s, e: img.e, msg: `Picture “${img.src}”: ${st.error}` });
        return;
      }
      const loaded = await this.gpu.loadImage(img.src, u.url);
      if (loaded.state === 'error') errors.push({ s: img.s, e: img.e, msg: `Picture “${img.src}”: ${loaded.error}` });
    }));
    return errors;
  }

  async run() {
    const src = this.editor.value;
    const runId = (this.runId = (this.runId || 0) + 1);
    const t0 = performance.now();
    const res = compile(src, { width: this.settings.width, height: this.settings.height });
    const ms = performance.now() - t0;
    let errors = res.errors;
    if (res.ok && this.gpu) {
      try {
        const t1 = performance.now();
        this.prepared = this.gpu.prepare(res);
        this.compiled = res;
        this.gpuMs = performance.now() - t1;
      } catch (err) {
        console.error(err, err.glsl);
        errors = [{ s: 0, e: Math.min(src.length, 1), msg: 'The graphics card refused this program (please report it with the program): ' + err.message.slice(0, 300) }];
      }
    }
    this.compileMs = ms;
    this.lastErrors = errors;
    this.editor.setErrors(errors);
    this.updateStatus(errors, res);
    if (res.ok && this.gpu) {
      this.loop();
      const imgErrors = await this.ensureImages(res);
      if (runId !== this.runId) return;
      this.imageErrors = imgErrors;
      if (imgErrors.length) {
        this.lastErrors = imgErrors;
        this.editor.setErrors(imgErrors);
        this.updateStatus(imgErrors, res);
      }
      this.draw();
    }
  }

  updateStatus(errors, res) {
    if (errors.length) {
      const first = errors[0];
      const line = this.editor.value.slice(0, first.s).split('\n').length;
      this.stErr.hidden = false;
      this.stErr.textContent = `${errors.length > 1 ? errors.length + ' problems · ' : ''}line ${line}: ${first.msg}`;
      this.stOk.textContent = this.compiled && !res.ok ? 'showing the last working version' : '';
      this.view.classList.toggle('stale', !res.ok && !!this.compiled);
    } else {
      this.stErr.hidden = true;
      this.view.classList.remove('stale');
      this.stOk.textContent = `${res.stats.passes} GPU pass${res.stats.passes > 1 ? 'es' : ''} · compiled in ${(this.compileMs + (this.gpuMs || 0)).toFixed(0)} ms`;
    }
    this.playBtn.hidden = !(res.ok && res.usesTime);
  }

  time() { return this.playing ? (performance.now() - this.t0) / 1000 : this.pausedAt; }

  togglePlay() {
    if (this.playing) { this.pausedAt = this.time(); this.playing = false; } else { this.t0 = performance.now() - this.pausedAt * 1000; this.playing = true; }
    this.playBtn.textContent = this.playing ? 'Pause' : 'Play';
    this.loop();
    this.draw();
  }

  loop() {
    const animate = this.compiled && this.compiled.usesTime && this.playing;
    if (!animate || this.raf) return;
    let frames = 0, since = performance.now();
    const tick = () => {
      this.raf = 0;
      if (!(this.compiled && this.compiled.usesTime && this.playing && this.gpu)) return;
      this.draw();
      frames++;
      const now = performance.now();
      if (now - since > 1000) { this.fps = (frames * 1000) / (now - since); frames = 0; since = now; }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  previewSize() {
    const r = this.view.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const { width: cw, height: ch } = this.settings;
    const aspect = cw / ch;
    const vw = Math.max(1, (r.width - 24) * dpr), vh = Math.max(1, (r.height - 24) * dpr);
    let w = Math.min(cw, vw, vh * aspect, MAX_PREVIEW, MAX_PREVIEW * aspect);
    w = Math.max(1, Math.round(w));
    const h = Math.max(1, Math.round(w / aspect));
    return { w, h, cssW: w / dpr, cssH: h / dpr };
  }

  draw() {
    if (!this.gpu || !this.compiled || !this.prepared) return;
    const s = this.previewSize();
    const t0 = performance.now();
    try {
      this.gpu.render(this.prepared, this.compiled, s.w, s.h, this.time());
    } catch (err) {
      console.error(err);
      this.showMsg('Drawing failed: ' + esc(err.message), 'error');
      return;
    }
    if (!this.msg.classList.contains('error')) this.showMsg('');
    this.canvas.style.width = s.cssW + 'px';
    this.canvas.style.height = s.cssH + 'px';
    const ms = performance.now() - t0;
    this.stPerf.textContent = this.compiled.usesTime && this.playing && this.fps ? `${this.fps.toFixed(0)} fps` : `drawn in ${ms < 1 ? '<1' : ms.toFixed(0)} ms`;
    this.stSize.textContent = `${this.settings.width} × ${this.settings.height} px${s.w !== this.settings.width ? ` · preview ${s.w} × ${s.h}` : ''}`;
  }

  // a small rendering for the docs
  async thumb(src, canvas) {
    if (!this.gpu) throw new Error('no GPU preview in this browser');
    const w = canvas.width, h = canvas.height;
    const res = compile(src, { width: w, height: h });
    if (!res.ok) throw new Error(res.errors[0].msg);
    const prep = this.gpu.prepare(res);
    await this.ensureImages(res);
    const out = await this.gpu.readImage(prep, res, w, h, { pool: 'thumb', time: 1.5 });
    canvas.getContext('2d').putImageData(new ImageData(out.data, w, h), 0, 0);
  }

  // ------------------------------------------------------------------ files
  saveProgram() {
    const name = (this.settings.export.name || 'program').replace(/[\\/:*?"<>|]+/g, '_');
    download(new Blob([this.editor.value], { type: 'text/plain;charset=utf-8' }), name + '.wyi');
    this.toast(`Saved as ${name}.wyi in your downloads`);
  }

  async openFile(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|tiff?|bmp|gif|avif)$/i.test(file.name)) {
      const src = findSource(buf);
      if (src !== null) {
        this.editor.setValue(src);
        this.toast(`Opened the program stored in ${file.name}; Ctrl+Z brings back the old one`);
        return;
      }
      const [name] = await this.addPictures([file]);
      this.toast(`${file.name} holds no program; it was added to Images as "${name}"`);
      return;
    }
    const text = new TextDecoder().decode(buf);
    this.editor.setValue(text.replace(/\r\n?/g, '\n'));
    this.toast(`Opened ${file.name}; Ctrl+Z brings back the old program`);
  }

  async addPictures(files) {
    await this.refreshStoredNames();
    const names = [];
    for (const f of files) {
      const name = freeName(f.name, this.storedNames);
      try {
        await imageStore.put(name, f);
        this.storedNames.add(name);
        names.push(name);
      } catch (err) {
        this.toast(`Could not keep ${f.name}: ${err.message}`, 6000);
      }
    }
    if (names.length) this.run();
    return names;
  }

  // ------------------------------------------------------------------ Images dialog
  openImages() {
    const d = $(this.root, '.wyi-images-dlg');
    this.renderImagesDialog();
    if (!d.open) d.showModal();
  }

  async renderImagesDialog() {
    const d = $(this.root, '.wyi-images-dlg');
    let list = [];
    let err = '';
    try { list = await imageStore.list(); } catch (e) { err = e.message; }
    this.storedNames = new Set(list.map((x) => x.name));
    const thumbs = await Promise.all(list.map(async (x) => (await this.urlFor(x.name)).url));
    d.innerHTML = `
<form method="dialog" class="wyi-dlg-head"><h2>Images</h2><button class="wyi-btn ghost small" value="close">Close</button></form>
<div class="wyi-dlg-body">
  <p class="note">Pictures you add stay in this browser (IndexedDB) and are never uploaded. Use one in a program with
  <code>image &lt;| "its name"</code>.</p>
  <div class="wyi-row"><button type="button" class="wyi-btn primary" data-img="add">Add pictures…</button><span class="note">or drop them on the canvas</span></div>
  ${err ? `<p class="err">${esc(err)}</p>` : ''}
  <ul class="wyi-img-list">
    ${list.length ? list.map((x, i) => `<li>
      <img src="${esc(thumbs[i] || '')}" alt="">
      <div class="nm"><b>${esc(x.name)}</b><span class="note">${fmtBytes(x.size)}</span></div>
      <button type="button" class="wyi-btn small" data-img="use" data-name="${esc(x.name)}">Insert</button>
      <button type="button" class="wyi-btn ghost small" data-img="del" data-name="${esc(x.name)}">Remove</button>
    </li>`).join('') : '<li class="empty note">No pictures yet.</li>'}
  </ul>
  <h3>From a web address</h3>
  <p class="note">The browser downloads the picture straight from that site whenever the program runs, so the site
  sees your visit. It only works if the site allows other pages to use its pictures.</p>
  <div class="wyi-row"><input type="url" class="wyi-url" placeholder="https://…/picture.jpg" aria-label="Picture address">
  <button type="button" class="wyi-btn small" data-img="url">Insert</button></div>
</div>`;
    d.onclick = async (e) => {
      const b = e.target.closest('[data-img]');
      if (!b) return;
      const act = b.dataset.img;
      if (act === 'add') $(this.root, '.wyi-img-input').click();
      if (act === 'use' || act === 'url') {
        const name = act === 'url' ? $(d, '.wyi-url').value.trim() : b.dataset.name;
        if (act === 'url' && !isURL(name)) { $(d, '.wyi-url').focus(); this.toast('Write an address starting with https://'); return; }
        d.close();
        this.insertImage(name);
      }
      if (act === 'del') {
        const name = b.dataset.name;
        await imageStore.remove(name);
        const u = this.objectURLs.get(name);
        if (u) { URL.revokeObjectURL(u); this.objectURLs.delete(name); }
        if (this.gpu) this.gpu.forgetImage(name);
        await this.renderImagesDialog();
        this.run();
      }
    };
  }

  insertImage(name) {
    const v = this.editor.value;
    const used = new Set((v.match(/\bpic\d*\b/g) || []));
    let n = 'pic';
    for (let i = 2; used.has(n); i++) n = 'pic' + i;
    const line = `let ${n} = image <| "${name.replace(/"/g, '')}" fit cover\n`;
    const ta = this.editor.ta;
    const at = v.lastIndexOf('\n', Math.max(0, ta.selectionStart - 1)) + 1;
    const lineStart = /^\s*OUTPUT\b/m.test(v.slice(at)) && ta.selectionStart === 0 ? 0 : at;
    ta.setSelectionRange(lineStart, lineStart);
    this.editor.insert(line);
    this.toast(`Added “${n}”; use it in OUTPUT, for example OUTPUT = ${n}`);
  }

  // ------------------------------------------------------------------ Export dialog
  openExport() {
    if (!this.gpu) { this.toast('Export needs WebGL 2, which this browser does not offer'); return; }
    if (!this.compiled) { this.toast('Fix the program first: nothing has been drawn yet'); return; }
    const d = $(this.root, '.wyi-export-dlg');
    const X = this.settings.export;
    const M = this.settings.meta;
    this.ex = { w: this.settings.width, h: this.settings.height, lock: true, time: this.time(), rendered: null, key: '', result: null, view: 'fit' };
    const fmtOpts = Object.entries(FORMATS).map(([k, f]) => `<option value="${k}">${f.label}</option>`).join('');
    d.innerHTML = `
<form method="dialog" class="wyi-dlg-head"><h2>Export</h2><button class="wyi-btn ghost small" value="close">Close</button></form>
<div class="wyi-dlg-body wyi-export">
  <div class="wyi-ex-form">
    <fieldset><legend>File</legend>
      <label>Format <select data-x="format">${fmtOpts}</select></label>
      <label>Bit depth <select data-x="depth"></select></label>
      <label class="q">Quality <input type="range" min="1" max="100" data-x="quality"><output></output></label>
      <label class="chk"><input type="checkbox" data-x="alpha"> Keep transparency</label>
      <label class="bg">Background <input type="color" data-x="background"></label>
      <label class="chk clampf"><input type="checkbox" data-x="clampFloat"> Clip values to 0–1</label>
      <label>File name <input type="text" data-x="name" spellcheck="false"></label>
    </fieldset>
    <fieldset><legend>Size</legend>
      <div class="wyi-row">
        <label>Width <input type="number" min="1" data-e="w"></label>
        <label>Height <input type="number" min="1" data-e="h"></label>
        <label class="chk"><input type="checkbox" data-e="lock" checked> Keep shape</label>
      </div>
      <div class="wyi-row presets">
        <button type="button" class="wyi-btn small" data-scale="0.5">½×</button>
        <button type="button" class="wyi-btn small" data-scale="1">1×</button>
        <button type="button" class="wyi-btn small" data-scale="2">2×</button>
        <button type="button" class="wyi-btn small" data-scale="4">4×</button>
      </div>
      <p class="note shape-note" hidden>Another shape than the canvas changes the picture's height in units (H), so the layout changes.</p>
      <label>Orientation <select data-x="orientation">${Object.entries(ORIENTATIONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="time-row" hidden>Moment (seconds) <input type="number" step="0.1" min="0" data-e="time"></label>
      <p class="note dims"></p>
    </fieldset>
    <fieldset class="meta"><legend>Metadata</legend>
      <p class="note meta-note"></p>
      <label>Title <input type="text" data-m="title"></label>
      <label>Author <input type="text" data-m="author"></label>
      <label>Description <textarea rows="2" data-m="description"></textarea></label>
      <label>Copyright <input type="text" data-m="copyright"></label>
      <label>Keywords <input type="text" data-m="keywords" placeholder="comma, separated"></label>
      <label>Software <input type="text" data-m="software"></label>
      <label class="chk"><input type="checkbox" data-m="date"> Creation date (now)</label>
      <div class="custom"></div>
      <button type="button" class="wyi-btn small" data-act-x="add-field">Add a field</button>
      <label class="chk"><input type="checkbox" data-x="embed"> Embed the program (File → Open reads it back)</label>
    </fieldset>
  </div>
  <div class="wyi-ex-preview">
    <div class="wyi-row views" role="radiogroup" aria-label="Preview">
      <button type="button" class="wyi-btn small" data-view="fit" aria-pressed="true">Fit</button>
      <button type="button" class="wyi-btn small" data-view="full" aria-pressed="false">100%</button>
      <button type="button" class="wyi-btn small" data-view="diff" aria-pressed="false">Difference ×10</button>
      <span class="wyi-spacer"></span>
      <button type="button" class="wyi-btn small" data-act-x="refresh" hidden>Update preview</button>
    </div>
    <div class="wyi-ex-canvas"><canvas class="shown"></canvas><div class="busy" hidden><progress max="1"></progress><span></span></div></div>
    <p class="stats"></p>
    <p class="warn" hidden></p>
    <div class="wyi-row end"><button type="button" class="wyi-btn primary" data-act-x="download">Download</button></div>
  </div>
</div>`;

    const q = (s) => $(d, s);
    q('[data-x="format"]').value = X.format;
    q('[data-x="quality"]').value = Math.round(X.quality * 100);
    q('[data-x="alpha"]').checked = X.alpha;
    q('[data-x="background"]').value = X.background;
    q('[data-x="clampFloat"]').checked = X.clampFloat;
    q('[data-x="name"]').value = X.name;
    q('[data-x="orientation"]').value = X.orientation;
    q('[data-x="embed"]').checked = X.embed;
    q('[data-e="w"]').value = this.ex.w;
    q('[data-e="h"]').value = this.ex.h;
    q('[data-e="time"]').value = this.ex.time.toFixed(2);
    q('.time-row').hidden = !this.compiled.usesTime;
    for (const k of ['title', 'author', 'description', 'copyright', 'keywords', 'software']) q(`[data-m="${k}"]`).value = M[k] || '';
    q('[data-m="date"]').checked = M.date;
    this.renderCustomFields();
    this.syncExportForm();

    d.oninput = (e) => this.onExportInput(e);
    d.onchange = (e) => this.onExportInput(e);
    d.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.scale) {
        const s = +b.dataset.scale;
        this.ex.w = Math.max(1, Math.round(this.settings.width * s));
        this.ex.h = Math.max(1, Math.round(this.settings.height * s));
        q('[data-e="w"]').value = this.ex.w;
        q('[data-e="h"]').value = this.ex.h;
        this.syncExportForm();
        this.exportPreviewSoon();
      }
      if (b.dataset.view) {
        this.ex.view = b.dataset.view;
        d.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        this.showExportView();
      }
      if (b.dataset.actX === 'add-field') { M.custom.push(['', '']); this.renderCustomFields(); this.saveSettings(); }
      if (b.dataset.actX === 'del-field') { M.custom.splice(+b.dataset.i, 1); this.renderCustomFields(); this.saveSettings(); this.exportPreviewSoon(); }
      if (b.dataset.actX === 'refresh') this.exportPreview(true);
      if (b.dataset.actX === 'download') this.exportDownload();
    };
    d.onclose = () => { this.ex.cancel = true; this.ex.rendered = null; this.ex.result = null; this.gpu && this.gpu.freePool('export'); };
    d.showModal();
    this.exportPreviewSoon(0);
  }

  renderCustomFields() {
    const d = $(this.root, '.wyi-export-dlg');
    const M = this.settings.meta;
    $(d, '.custom').innerHTML = M.custom.map(([k, v], i) => `<div class="wyi-row field">
      <input type="text" placeholder="name" aria-label="Field name" data-cf="k" data-i="${i}" value="${esc(k)}">
      <input type="text" placeholder="value" aria-label="Field value" data-cf="v" data-i="${i}" value="${esc(v)}">
      <button type="button" class="wyi-btn ghost small" data-act-x="del-field" data-i="${i}" aria-label="Remove field">×</button></div>`).join('');
  }

  onExportInput(e) {
    const t = e.target;
    const X = this.settings.export, M = this.settings.meta;
    const d = $(this.root, '.wyi-export-dlg');
    let rerender = false, reencode = false;
    if (t.dataset.x) {
      const k = t.dataset.x;
      if (t.type === 'checkbox') X[k] = t.checked;
      else if (k === 'quality') X.quality = +t.value / 100;
      else if (k === 'depth') X.depth = +t.value;
      else X[k] = t.value;
      if (k === 'format') {
        const F = FORMATS[X.format];
        if (!F.depths.includes(X.depth)) X.depth = F.depths[0];
      }
      if (k !== 'name') reencode = true;
      if (k === 'format' || k === 'depth' || k === 'clampFloat') rerender = true;
    }
    if (t.dataset.m) {
      M[t.dataset.m] = t.type === 'checkbox' ? t.checked : t.value;
      reencode = true;
    }
    if (t.dataset.cf) {
      M.custom[+t.dataset.i][t.dataset.cf === 'k' ? 0 : 1] = t.value;
      reencode = true;
    }
    if (t.dataset.e) {
      const ex = this.ex;
      const aspect = this.settings.width / this.settings.height;
      if (t.dataset.e === 'lock') ex.lock = t.checked;
      if (t.dataset.e === 'w') { ex.w = clampInt(t.value, 1, 65536, ex.w); if (ex.lock) { ex.h = Math.max(1, Math.round(ex.w / aspect)); $(d, '[data-e="h"]').value = ex.h; } }
      if (t.dataset.e === 'h') { ex.h = clampInt(t.value, 1, 65536, ex.h); if (ex.lock) { ex.w = Math.max(1, Math.round(ex.h * aspect)); $(d, '[data-e="w"]').value = ex.w; } }
      if (t.dataset.e === 'time') ex.time = Math.max(0, +t.value || 0);
      rerender = true;
    }
    this.saveSettings();
    this.syncExportForm();
    if (rerender || reencode) this.exportPreviewSoon(e.type === 'input' && t.type === 'range' ? 400 : 250);
  }

  syncExportForm() {
    const d = $(this.root, '.wyi-export-dlg');
    const X = this.settings.export;
    const F = FORMATS[X.format];
    const ex = this.ex;
    const depthSel = $(d, '[data-x="depth"]');
    depthSel.innerHTML = F.depths.map((b) => `<option value="${b}">${b === 32 ? '32-bit float' : b + '-bit'} per channel</option>`).join('');
    depthSel.value = String(X.depth);
    depthSel.disabled = F.depths.length < 2;
    $(d, '.q').hidden = !F.lossy;
    $(d, '.q output').textContent = Math.round(X.quality * 100);
    $(d, '[data-x="alpha"]').closest('label').hidden = !F.alpha;
    $(d, '.bg').hidden = F.alpha && X.alpha;
    $(d, '.clampf').hidden = !(X.format === 'tiff' && X.depth === 32);
    const swap = ['transpose', 'rot90', 'rot270'].includes(X.orientation);
    $(d, '.dims').textContent = `The file will be ${swap ? ex.h : ex.w} × ${swap ? ex.w : ex.h} px.`;
    $(d, '.shape-note').hidden = Math.abs(ex.w / ex.h - this.settings.width / this.settings.height) < 0.002;
    $(d, '.meta-note').textContent = {
      full: `${F.label} keeps these as text fields and as XMP.`,
      xmp: `${F.label} keeps these as XMP metadata.`,
      none: 'BMP files have no room for metadata; these are left out.',
    }[F.meta];
    $(d, 'fieldset.meta').classList.toggle('off', F.meta === 'none');
    const big = ex.w * ex.h > AUTO_EXPORT_PREVIEW;
    $(d, '[data-act-x="refresh"]').hidden = !big;
  }

  exportOpts() {
    const X = this.settings.export, M = this.settings.meta;
    const F = FORMATS[X.format];
    const bg = X.background.match(/[0-9a-f]{2}/gi).map((h) => parseInt(h, 16) / 255);
    return {
      format: X.format,
      depth: F.depths.includes(X.depth) ? X.depth : F.depths[0],
      quality: X.quality,
      alpha: X.alpha,
      background: bg,
      orientation: X.orientation,
      embedSource: X.embed,
      source: this.editor.value,
      meta: {
        title: M.title, author: M.author, description: M.description, copyright: M.copyright, keywords: M.keywords,
        software: M.software, created: M.date ? new Date() : null, custom: M.custom,
      },
    };
  }

  exportPreviewSoon(ms = 250) {
    clearTimeout(this.exT);
    const big = this.ex.w * this.ex.h > AUTO_EXPORT_PREVIEW;
    if (big && this.ex.result) { this.markPreviewOld(); return; }
    if (big && ms > 0) { this.markPreviewOld(); return; }
    this.exT = setTimeout(() => this.exportPreview(), ms);
  }

  markPreviewOld() {
    const d = $(this.root, '.wyi-export-dlg');
    $(d, '.stats').textContent = 'Large export: click Update preview to see the result and its loss (Download always uses the current settings).';
    $(d, '.warn').hidden = true;
  }

  // render (if needed) and encode with the current settings
  async exportRun(onStage) {
    const ex = this.ex;
    const X = this.settings.export;
    const opts = this.exportOpts();
    const float = opts.depth > 8;
    const max = this.gpu.maxSize;
    if (ex.w > max || ex.h > max) throw new Error(`This graphics card renders at most ${max} × ${max} px.`);
    const px = ex.w * ex.h;
    if (px > (float ? 36e6 : 100e6)) throw new Error(`That is too many pixels for the browser's memory${float ? ' at more than 8 bits' : ''}; keep it under ${float ? '36' : '100'} million.`);
    const clamp = !(X.format === 'tiff' && opts.depth === 32 && !X.clampFloat);
    const key = `${ex.w}x${ex.h}|${ex.time}|${float}|${clamp}|${this.editor.value}`;
    if (ex.key !== key || !ex.rendered) {
      onStage('Drawing', 0);
      const res = compile(this.editor.value, { width: ex.w, height: ex.h });
      if (!res.ok) throw new Error('The program has errors; fix them first.');
      const prep = this.gpu.prepare(res);
      const imgErr = await this.ensureImages(res);
      if (imgErr.length) throw new Error(imgErr[0].msg);
      ex.rendered = null;
      ex.rendered = await this.gpu.readImage(prep, res, ex.w, ex.h, { time: ex.time, float, clamp, pool: 'export', onProgress: (f) => onStage('Drawing', f) });
      ex.key = key;
    }
    onStage('Writing the file', 1);
    return encode(ex.rendered, opts);
  }

  async exportPreview(force = false) {
    const ex = this.ex;
    const d = $(this.root, '.wyi-export-dlg');
    if (!d.open) return;
    if (!force && ex.w * ex.h > AUTO_EXPORT_PREVIEW && !ex.result) { this.markPreviewOld(); return; }
    const job = (ex.job = (ex.job || 0) + 1);
    const busy = $(d, '.busy');
    const stage = (label, f) => { if (job !== ex.job) return; busy.hidden = false; $(busy, 'progress').value = f; $(busy, 'span').textContent = label + '…'; };
    try {
      const out = await this.exportRun(stage);
      if (job !== ex.job || !d.open) return;
      ex.result = out;
      ex.blob = out.blob;
      await this.showExportResult(out);
    } catch (err) {
      if (job !== ex.job) return;
      $(d, '.stats').textContent = '';
      const w = $(d, '.warn');
      w.hidden = false;
      w.textContent = err.message;
    } finally {
      if (job === ex.job) busy.hidden = true;
    }
  }

  async showExportResult(out) {
    const d = $(this.root, '.wyi-export-dlg');
    const ex = this.ex;
    const F = FORMATS[this.settings.export.format];
    const img = out.img;
    const ref8 = to8(img);
    let decoded = ref8;
    if (F.lossy) {
      const bmp = await createImageBitmap(out.blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      decoded = g.getImageData(0, 0, c.width, c.height).data;
      bmp.close();
    }
    ex.decoded = decoded;
    ex.ref8 = ref8;
    ex.diff = null;
    const parts = [`${F.label}, ${img.w} × ${img.h} px, ${out.depth === 32 ? '32-bit float' : out.depth + '-bit'}${out.alpha ? ' with transparency' : ''}: <b>${fmtBytes(out.blob.size)}</b>`];
    if (F.lossy) {
      const s = compare(decoded, img);
      ex.stats = s;
      parts.push(`loss: PSNR ${Number.isFinite(s.psnr) ? s.psnr.toFixed(1) + ' dB' : '∞'}, largest error ${s.max.toFixed(0)} of 255`);
    } else {
      parts.push(`lossless: the file holds exactly these ${out.depth}-bit values`);
    }
    $(d, '.stats').innerHTML = parts.join(' · ');
    const w = $(d, '.warn');
    w.hidden = !out.warnings.length;
    w.textContent = out.warnings.join(' ');
    this.showExportView();
  }

  showExportView() {
    const d = $(this.root, '.wyi-export-dlg');
    const ex = this.ex;
    if (!ex.result) return;
    const img = ex.result.img;
    const c = $(d, 'canvas.shown');
    c.width = img.w; c.height = img.h;
    let data = ex.decoded;
    if (ex.view === 'diff') {
      if (!ex.diff) {
        const a = ex.decoded, b = ex.ref8;
        const o = new Uint8ClampedArray(a.length);
        for (let i = 0; i < a.length; i += 4) {
          o[i] = Math.abs(a[i] - b[i]) * 10; o[i + 1] = Math.abs(a[i + 1] - b[i + 1]) * 10; o[i + 2] = Math.abs(a[i + 2] - b[i + 2]) * 10; o[i + 3] = 255;
        }
        ex.diff = o;
      }
      data = ex.diff;
    }
    c.getContext('2d').putImageData(new ImageData(data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), img.w, img.h), 0, 0);
    $(d, '.wyi-ex-canvas').classList.toggle('full', ex.view === 'full');
  }

  async exportDownload() {
    const d = $(this.root, '.wyi-export-dlg');
    const ex = this.ex;
    const busy = $(d, '.busy');
    const job = (ex.job = (ex.job || 0) + 1);
    const stage = (label, f) => { busy.hidden = false; $(busy, 'progress').value = f; $(busy, 'span').textContent = label + '…'; };
    try {
      const out = await this.exportRun(stage);
      if (job === ex.job) { ex.result = out; await this.showExportResult(out); }
      const F = FORMATS[this.settings.export.format];
      const name = (this.settings.export.name || 'image').replace(/[\\/:*?"<>|]+/g, '_') + '.' + F.ext;
      download(out.blob, name);
      this.toast(`Saved ${name} (${fmtBytes(out.blob.size)}) in your downloads`);
    } catch (err) {
      const w = $(d, '.warn');
      w.hidden = false;
      w.textContent = err.message;
    } finally {
      busy.hidden = true;
    }
  }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

export function mount(el) {
  if (el.dataset.mounted) return el.wyi;
  el.dataset.mounted = '1';
  el.wyi = new App(el);
  return el.wyi;
}

function autoMount() { document.querySelectorAll('[data-write-your-image]').forEach((el) => mount(el)); }
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount);
  else autoMount();
}
