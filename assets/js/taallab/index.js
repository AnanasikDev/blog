// Taallab — a Dutch learning workshop that lives in the browser. No server, no account: words, history and
// settings are in IndexedDB (store/db.js); the dictionary is static JSON next to the page (static/taallab/dict).
//
//   <div data-taallab data-base="/blog/taallab/" data-version="…" data-sw="…/taallab-sw.js"></div>

import { h, btn, clear, icon, toast, sheet } from './ui/dom.js';
import { L, LH, setLang, lang } from './ui/i18n.js';
import { createDict } from './dict.js';
import { createBank } from './store/bank.js';
import { createDictPanel } from './ui/dictpanel.js';
import { openEditor } from './ui/editor.js';
import { renderText, sentenceAt, LAYERS, layerClasses } from './ui/words.js';
import * as audio from './audio.js';
import { homeView } from './views/home.js';
import { reviewView } from './views/review.js';
import { dehetView } from './views/dehet.js';
import { conjView } from './views/conj.js';
import { readerView } from './views/reader.js';
import { bankView } from './views/bank.js';
import { moreView } from './views/more.js';
import * as backupMod from './backup.js';
import { attemptLogger } from './core/attempts.js';
import { createReports } from './core/items.js';

const APP_VERSION = '1.0';

const VIEWS = {
  vandaag: { fn: homeView, icon: 'home', nl: 'Vandaag', en: 'Today' },
  oefenen: { fn: reviewView, icon: 'cards', nl: 'Oefenen', en: 'Practise' },
  werkwoorden: { fn: conjView, icon: null, badge: ['ww', ''], nl: 'Werkwoorden', en: 'Verbs' },
  dehet: { fn: dehetView, icon: null, badge: ['de', 'het'], nl: 'De/het', en: 'De/het' },
  lezen: { fn: readerView, icon: 'read', nl: 'Lezen', en: 'Read' },
  woorden: { fn: bankView, icon: 'list', nl: 'Woorden', en: 'Words' },
  meer: { fn: moreView, icon: 'more', nl: 'Meer', en: 'More' },
};

async function mount(host) {
  if (host.dataset.mounted) return;
  host.dataset.mounted = '1';
  const base = host.dataset.base || './';
  const root = h('div', { class: 'tl' });
  host.append(root);
  root.append(h('div', { class: 'tl-loading' }, h('span', { class: 'tl-logo' }, 'Taallab'), h('span', {}, 'laden…')));

  if (!('indexedDB' in window)) {
    clear(root).append(h('div', { class: 'tl-card tl-err' }, 'Taallab heeft IndexedDB nodig om je woorden te bewaren. Dat werkt niet in deze browser of in deze modus. / Taallab needs IndexedDB to keep your words; it is not available here.'));
    return;
  }

  let bank;
  try { bank = await createBank(); } catch (err) {
    console.error(err);
    clear(root).append(h('div', { class: 'tl-card tl-err' },
      h('p', {}, 'De opslag van deze browser gaat niet open. In een privévenster van Firefox kan dat gebeuren. / Browser storage could not be opened (Firefox private windows can cause this).'),
      h('pre', {}, String(err && err.message || err))));
    return;
  }
  setLang(bank.settings.lang, bank.settings.hints);

  const dict = createDict({
    load: (path) => fetch(base + 'dict/' + path).then((r) => { if (!r.ok) throw new Error(`${r.status} ${path}`); return r.json(); }),
  });

  let lastBackupAt = (await bank.kvGet('lastBackup')) || 0;
  let current = { name: '', params: {}, view: null };

  const app = {
    root, dict, bank, base, version: `${APP_VERSION} · dict ${host.dataset.dictv || '?'}`, meta: null,
    lang,
    layers: () => ({ ...bank.settings.colors }),
    go,
    refresh: () => { renderShell(); go(current.name || 'vandaag', current.params, { replace: true }); },
    reload: async () => { await bank.reload(); lastBackupAt = (await bank.kvGet('lastBackup')) || 0; setLang(bank.settings.lang, bank.settings.hints); app.refresh(); },
    editEntry: (e) => openEditor(app, e),
    say: (text, { rate = 1 } = {}) => {
      if (!audio.hasTts() || !audio.dutchVoices().length) {
        if (!sayWarned) { sayWarned = true; toast(app.root, L('Geen Nederlandse computerstem gevonden. Zie Meer → Instellingen → Geluid.', 'No Dutch computer voice found. See More → Settings → Sound.'), { ms: 7000 }); }
        if (!audio.hasTts()) return Promise.resolve(false);
      }
      return audio.speak(text, { rate: bank.settings.audio.rate * rate, voice: bank.settings.audio.voice });
    },
    stopAudio: () => audio.stop(),
    playExternal,
    persistStorage,
    lastBackup: () => lastBackupAt,
    setLastBackup: async (t) => { lastBackupAt = t; await bank.kvSet('lastBackup', t); },
    fillMedia,
    showLegend,
    applyLayers: () => {
      root.querySelectorAll('.tl-text:not(.tl-plain):not(.tl-own-layers)').forEach((t) => {
        t.classList.remove(...Object.keys(LAYERS).map((k) => `tl-show-${k}`));
        t.classList.add(...layerClasses(app.layers()));
      });
    },
  };
  let sayWarned = false;
  app.logAttempt = attemptLogger(app);
  app.reports = createReports(bank);
  await app.reports.load().catch((err) => console.warn('reports', err));

  // ---- shell ----------------------------------------------------------------------------------------------
  const nav = h('nav', { class: 'tl-nav', 'aria-label': 'Taallab' });
  const main = h('main', { class: 'tl-main' });
  const dictPanel = createDictPanel(app);
  app.dictPanel = dictPanel;
  const header = h('header', { class: 'tl-head' });

  function renderShell() {
    clear(header).append(
      h('a', { class: 'tl-logo', href: '#vandaag', 'aria-label': 'Taallab' }, 'Taal', h('b', {}, 'lab')),
      h('button', { type: 'button', class: 'tl-searchbtn', onclick: () => dictPanel.focus(), title: L('Zoek een woord ( / of Ctrl+K)', 'Look up a word ( / or Ctrl+K)') },
        icon('search', 16), h('span', {}, L('Zoek een woord…', 'Look up a word…')), h('kbd', {}, '/')),
      h('div', { class: 'tl-seg tl-langsw', role: 'group', 'aria-label': 'Taal / language' },
        ['nl', 'en'].map((lg) => h('button', {
          type: 'button', class: ['tl-seg-b', lang() === lg && 'is-on'], 'aria-pressed': String(lang() === lg), lang: lg,
          title: lg === 'nl' ? 'Interface in het Nederlands' : 'Interface in English',
          onclick: async () => { bank.settings.lang = lg; await bank.saveSettings(); setLang(lg, bank.settings.hints); app.refresh(); },
        }, lg.toUpperCase()))));
    clear(nav).append(...Object.entries(VIEWS).map(([id, v]) => h('a', {
      href: '#' + id, class: ['tl-tab', current.name === id && 'is-on'], 'aria-current': current.name === id ? 'page' : null,
      onclick: (e) => { e.preventDefault(); go(id, {}); },
    }, v.icon ? icon(v.icon, 20) : h('span', { class: 'tl-dehet-ico', 'aria-hidden': 'true' }, v.badge[0], v.badge[1] ? h('b', {}, v.badge[1]) : null), h('span', {}, L(v.nl, v.en)))));
  }

  clear(root).append(header, h('div', { class: 'tl-body' }, main, dictPanel.el), nav);
  renderShell();

  // ---- routing: #view (the back button works); params live in memory -----------------------------------
  function go(name, params = {}, { replace = false } = {}) {
    if (!VIEWS[name]) name = 'vandaag';
    if (current.view?.dispose) { try { current.view.dispose(); } catch (e) { console.error(e); } }
    audio.stop();
    current = { name, params, view: null };
    let v;
    try { v = VIEWS[name].fn(app, params); } catch (err) {
      console.error(err);
      v = { el: h('div', { class: 'tl-card tl-err' }, L('Er ging iets mis: ', 'Something went wrong: '), String(err.message || err)) };
    }
    current.view = v.el ? v : { el: v };
    clear(main).append(current.view.el);
    nav.querySelectorAll('.tl-tab').forEach((a) => {
      const on = a.getAttribute('href') === '#' + name;
      a.classList.toggle('is-on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const hash = '#' + name;
    if (location.hash !== hash) history[replace ? 'replaceState' : 'pushState'](null, '', hash);
    if (!replace) main.scrollTop = 0;
    if (!replace && root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: 'start' });
  }
  window.addEventListener('popstate', () => {
    const name = location.hash.slice(1);
    if (VIEWS[name] && name !== current.name) go(name, {}, { replace: true });
  });

  // ---- every Dutch word is clickable ---------------------------------------------------------------------
  root.addEventListener('click', (e) => {
    const w = e.target.closest('.tl-w');
    if (!w || e.target.closest('a, button, input, textarea, select, [contenteditable]')) return;
    const text = w.closest('.tl-text');
    if (!text || !text._tl || text.classList.contains('tl-noclick')) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim().includes(' ')) return; // a phrase selection: see below
    e.preventDefault();
    root.querySelectorAll('.tl-w.tl-sel').forEach((s) => s.classList.remove('tl-sel'));
    w.classList.add('tl-sel');
    if (w.dataset.sep) text.querySelectorAll(`.tl-w[data-sep="${w.dataset.sep}"]`).forEach((s) => s.classList.add('tl-sel'));
    const index = Number(w.dataset.i);
    const { tokens, src } = text._tl;
    dictPanel.openAt({ tokens, index, src: srcAt(text, src, index), sentence: sentenceAt(tokens, index) });
  });

  // a sentence element can carry its own source (reader: text id + sentence index; video: time)
  function srcAt(text, src) {
    const s = text.closest('[data-src]');
    if (s) { try { return { ...src, ...JSON.parse(s.dataset.src) }; } catch { /* plain */ } }
    return src;
  }

  // Select several words (a chunk like "in ieder geval") → a small button to look it up and save it.
  const selBtn = h('button', { type: 'button', class: 'tl-selbtn', hidden: true }, icon('search', 14), h('span'));
  root.append(selBtn);
  let selInfo = null;
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { selBtn.hidden = true; selInfo = null; return; }
    const txt = sel.toString().replace(/\s+/g, ' ').trim();
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    const text = (node.nodeType === 1 ? node : node.parentElement)?.closest('.tl-text');
    if (!text || !root.contains(text) || !txt.includes(' ') || txt.length > 80) { selBtn.hidden = true; selInfo = null; return; }
    const startW = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement).closest('.tl-w')
      || [...text.querySelectorAll('.tl-w')].find((s) => range.intersectsNode(s));
    if (!startW) return;
    selInfo = { text, index: Number(startW.dataset.i), selection: txt.replace(/[.,!?;:]+$/, '') };
    selBtn.lastChild.textContent = ` “${selInfo.selection}”`;
    const r = range.getBoundingClientRect(), rr = root.getBoundingClientRect();
    selBtn.style.left = `${Math.max(4, r.left - rr.left)}px`;
    selBtn.style.top = `${r.bottom - rr.top + 6}px`;
    selBtn.hidden = false;
  });
  selBtn.addEventListener('mousedown', (e) => e.preventDefault());
  selBtn.addEventListener('click', () => {
    if (!selInfo) return;
    const { text, index, selection } = selInfo;
    const { tokens, src } = text._tl;
    dictPanel.openAt({ tokens, index, selection, src: srcAt(text, src, index), sentence: sentenceAt(tokens, index) });
    window.getSelection().removeAllRanges();
    selBtn.hidden = true;
  });

  // ---- keys ---------------------------------------------------------------------------------------------
  document.addEventListener('keydown', (e) => {
    if (!root.isConnected) return;
    const inField = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.key === '/' && !inField) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      dictPanel.focus();
    } else if (e.key === 'Escape' && dictPanel.isOpen() && !document.querySelector('.tl-sheet-wrap')) {
      dictPanel.close();
    }
  });

  // ---- sound from other sites: only after you allow it --------------------------------------------------
  async function playExternal(url, fallbackText = '') {
    const s = bank.settings.audio;
    if (s.external == null) {
      const host = new URL(url).hostname;
      const ok = await new Promise((resolve) => {
        let done = false;
        const sh = sheet(root, {
          title: L('Opname van een andere website laden?', 'Load a recording from another website?'),
          body: h('div', { class: 'tl-stack' },
            h('p', {}, L(`Deze opname van een echte spreker komt van ${host}. Die site ziet dan je IP-adres (zoals elke website). Je kunt dit later veranderen bij Meer → Instellingen.`,
              `This recording by a real speaker comes from ${host}. That site then sees your IP address (like any website). You can change this later in More → Settings.`)),
            h('div', { class: 'tl-row tl-row--end' },
              btn(L('Nee, computerstem', 'No, computer voice'), () => { done = true; sh.close(); resolve(false); }),
              btn(L('Ja, opnames laden', 'Yes, load recordings'), () => { done = true; sh.close(); resolve(true); }, 'tl-btn--primary'))),
          onClose: () => { if (!done) resolve(null); },
        });
      });
      if (ok === null) return false;
      s.external = ok;
      await bank.saveSettings();
    }
    if (!s.external) return fallbackText ? app.say(fallbackText) : false;
    try { await audio.playUrl(url, { rate: 1 }); return true; } catch (err) {
      console.warn(err);
      toast(root, L('De opname kon niet laden.', 'The recording could not load.'), { error: true });
      return fallbackText ? app.say(fallbackText) : false;
    }
  }

  // Firefox asks once whether this site may keep data permanently; we ask only after you saved something.
  async function persistStorage(force = false) {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    if (!force && localStorage.getItem('taallab:persist-asked')) return false;
    localStorage.setItem('taallab:persist-asked', '1');
    return navigator.storage.persist().catch(() => false);
  }

  async function fillMedia(container) {
    for (const el of container.querySelectorAll('[data-media]')) {
      const m = await bank.getMedia(el.dataset.media);
      if (!m) continue;
      const url = URL.createObjectURL(m.blob);
      if (m.type.startsWith('image/')) el.replaceChildren(h('img', { src: url, alt: '' }));
      else if (m.type.startsWith('audio/')) el.replaceChildren(h('audio', { src: url, controls: true }));
    }
  }

  function showLegend() {
    // a native speaker's sentence (Tatoeba #7684357 by MarijnKp, CC BY 2.0 FR): de- and het-words and a split verb
    const sample = 'Waar gaan we nu heen? Naar het theater of de bioscoop?';
    const row = (k, text) => h('div', { class: 'tl-legend-row' }, h('strong', {}, L(LAYERS[k].nl, LAYERS[k].en)), h('p', {}, text),
      renderText(app, sample, { layers: { [k]: true }, cls: 'tl-noclick tl-own-layers', block: true }));
    sheet(root, {
      title: L('Wat betekenen de kleuren?', 'What do the colours mean?'),
      body: h('div', { class: 'tl-stack tl-legend' },
        row('dehet', L('de-woorden: blauwe doorgetrokken lijn · het-woorden: oranje dubbele lijn · allebei mogelijk: paarse stippellijn. Meervoud is altijd “de”, dus zonder lijn.',
          'de words: solid blue line · het words: double orange line · both possible: dotted purple line. Plurals always take “de”, so no line.')),
        row('verbs', L('werkwoorden: groen kader. Een los deeltje (gaan … heen) heeft een gestippeld kader; klik erop voor het hele werkwoord.',
          'verbs: green box. A separated particle (gaan … heen) has a dashed box; click it for the whole verb.')),
        row('status', L('nieuw voor jou: geel vlak (niet bij de 2000 meest gebruikte woorden) · in je woordenbank: schuine streepjes · ken je: niets. “Ken ik al” in het woordpaneel haalt een woord weg uit “nieuw”.', 'new to you: yellow band (not for the 2000 most common words) · in your word bank: hatching · known: nothing. “Ken ik al” in the word panel takes a word out of “new”.')),
        row('pos', L('klein label boven het woord: zn = zelfstandig naamwoord, ww = werkwoord, bn = bijvoeglijk naamwoord …', 'small label above the word: zn = noun, ww = verb, bn = adjective …')),
        h('p', { class: 'tl-muted' }, L('De kleuren zijn ook zonder kleur te lezen (lijnvorm, kader, label) en staan uit tijdens toetsen. Aan/uit: Meer → Instellingen.',
          'The marks also work without colour (line style, box, label) and are off during tests. Turn them on/off in More → Settings.')),
        h('p', { class: 'tl-muted' }, h('small', {}, L('Voorbeeldzin: ', 'Example sentence: '), h('a', { href: 'https://tatoeba.org/sentences/show/7684357', target: '_blank', rel: 'noopener' }, 'Tatoeba #7684357'), ' · MarijnKp · CC BY 2.0 FR'))),
      wide: true,
    });
  }

  // for automated tests only: ?tldebug in the address exposes the app object
  if (/[?&]tldebug\b/.test(location.search)) window.taallab = { app, backup: backupMod };

  // ---- start ---------------------------------------------------------------------------------------------
  dict.getMeta().then((m) => { app.meta = m; }).catch((err) => console.warn('dictionary meta', err));
  dict.loadCore().catch((err) => console.warn('core index', err));
  const start = location.hash.slice(1);
  go(VIEWS[start] ? start : 'vandaag', {}, { replace: true });

  // a gentle reminder when there is something to lose
  if (bank.size() >= 15 && (!lastBackupAt || Date.now() - lastBackupAt > 14 * 86400000)) {
    setTimeout(() => toast(root, L(`Je hebt ${bank.size()} woorden en ${lastBackupAt ? 'al even' : 'nog nooit'} een back-up gemaakt.`, `You have ${bank.size()} words and ${lastBackupAt ? 'no recent' : 'no'} backup.`),
      { action: () => go('meer', { tab: 'backup' }), label: L('Back-up maken', 'Make backup'), ms: 10000 }), 1500);
  }

  // offline: a service worker keeps the app and the dictionary pieces you used
  if (host.dataset.sw && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register(`${host.dataset.sw}?v=${encodeURIComponent(host.dataset.dictv || '')}`).catch((err) => console.warn('service worker', err));
  }
}

function mountAll() {
  document.querySelectorAll('[data-taallab]').forEach((el) => mount(el).catch((err) => console.error('taallab', err)));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll);
else mountAll();
