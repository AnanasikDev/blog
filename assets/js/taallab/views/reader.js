// Taallab — reader: paste any Dutch text (a message, an article, a story) and read it with clickable words,
// colour layers, saving with context and read-aloud. Texts are stored in this browser (IndexedDB "texts").

import { h, btn, clear, icon, ask, toast } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { renderText, LAYERS } from '../ui/words.js';
import { sentences } from '../core/text.js';
import { newId } from '../core/model.js';
import { listenView, practiseMissed } from './listen.js';
import { textsView, sourceLine } from './texts.js';

// Sample texts: none written by the app. Checked texts from open sources (with title, source, link and licence)
// come from "Zoek een tekst" (views/texts.js) and its offline fallback list.
export const SAMPLES = [];

export function readerView(app, params = {}) {
  const el = h('section', { class: 'tl-view tl-reader' });
  let texts = [];
  let current = null;
  let reading = false;
  let sub = null; // the listening exercise, while open

  load();

  async function load() {
    const own = (await app.bank.texts()).sort((a, b) => b.updated - a.updated);
    const hidden = new Set((await app.bank.kvGet('hiddenSamples')) || []);
    texts = [...own, ...SAMPLES.filter((s) => !hidden.has(s.id))];
    const want = params.text && texts.find((t) => t.id === params.text);
    if (want) open(want, params.at);
    else if (current) open(texts.find((t) => t.id === current.id) || texts[0]);
    else list();
  }

  function list() {
    stopReading();
    current = null;
    clear(el).append(
      h('div', { class: 'tl-row tl-wrap' },
        btn([icon('search', 16), ' ', L('Zoek een tekst', 'Find a text')], () => {
          clear(el).append(textsView(app, { onRead: (rec) => { current = rec; load(); }, onBack: () => list() }).el);
        }, 'tl-btn--small tl-btn--primary'),
        btn([icon('repeat', 16), ' ', L('Gemiste luisterwoorden oefenen', 'Practise missed listening words')], () => {
          practiseMissed(app, el, () => list()).then(() => { sub = { dispose: () => app.stopAudio() }; });
        }, 'tl-btn--small tl-btn--quiet')),
      h('div', { class: 'tl-card' },
        h('h2', { class: 'tl-h2' }, LH('Lezen', 'Read')),
        h('p', {}, L('Plak een tekst: een appje, een nieuwsbericht, een verhaal. Klik op een woord voor het woordenboek.', 'Paste a text: a message, a news item, a story. Click a word for the dictionary.')),
        editor()),
      texts.length ? h('div', { class: 'tl-card' }, h('h3', { class: 'tl-h3' }, L('Je teksten', 'Your texts')),
        h('ul', { class: 'tl-textlist' }, texts.map((t) => h('li', {},
          h('button', { type: 'button', class: 'tl-textlist-open', onclick: () => open(t) },
            h('strong', {}, t.title || L('Zonder titel', 'Untitled')),
            h('span', { class: 'tl-muted' }, ' — ', t.text.slice(0, 70), t.text.length > 70 ? '…' : '')),
          t.src?.name ? h('span', { class: 'tl-badge', title: t.src.licence || '' }, t.src.name) : null,
          t.sample ? btn(L('verberg', 'hide'), async () => {
            const hidden = new Set((await app.bank.kvGet('hiddenSamples')) || []);
            hidden.add(t.id);
            await app.bank.kvSet('hiddenSamples', [...hidden]);
            load();
          }, 'tl-btn--tiny tl-btn--quiet') : null)))) : null);
  }

  function editor(t = null) {
    const title = h('input', { class: 'tl-in', type: 'text', placeholder: L('Titel (mag leeg)', 'Title (optional)'), value: t?.title || '' });
    const area = h('textarea', { class: 'tl-in tl-area', rows: 7, lang: 'nl', placeholder: L('Plak hier je Nederlandse tekst…', 'Paste your Dutch text here…') }, t?.text || '');
    return h('form', { class: 'tl-texted', onsubmit: async (e) => {
      e.preventDefault();
      const text = area.value.trim();
      if (!text) { area.focus(); return; }
      const rec = t && !t.sample ? { ...t, title: title.value.trim(), text, updated: Date.now() }
        : { id: newId(), title: title.value.trim() || text.split(/[.!?\n]/)[0].slice(0, 50), text, created: Date.now(), updated: Date.now() };
      await app.bank.saveText(rec);
      app.persistStorage();
      current = rec;
      load();
    } }, title, area, h('div', { class: 'tl-row' }, btn(t ? L('Bewaar', 'Save') : LH('Lezen', 'Read'), null, 'tl-btn--primary', { type: 'submit' }),
      t ? btn(L('Annuleer', 'Cancel'), () => open(t)) : null));
  }

  function open(t, at = null) {
    stopReading();
    current = t;
    const layers = { ...app.layers() };
    const body = h('div', { class: 'tl-reading', lang: 'nl' });
    const src = { type: 'text', ref: t.id, title: t.title };
    const paras = t.text.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
    let si = 0;
    for (const p of paras) {
      const para = h('p', { class: 'tl-para' });
      for (const s of sentences(p)) {
        const node = renderText(app, s, { src: { ...src, at: si }, layers, cls: 'tl-sent tl-own-layers' });
        node.dataset.si = si++;
        para.append(node, ' ');
      }
      body.append(para);
    }
    const toggles = h('div', { class: 'tl-layers', role: 'group', 'aria-label': L('Kleuren', 'Colours') },
      h('span', { class: 'tl-muted' }, L('Kleuren: ', 'Colours: ')),
      Object.entries(LAYERS).map(([k, lab]) => h('label', { class: 'tl-check' },
        h('input', { type: 'checkbox', checked: !!layers[k], onchange: (e) => {
          layers[k] = e.target.checked;
          app.bank.settings.colors[k] = e.target.checked;
          app.bank.saveSettings();
          body.querySelectorAll('.tl-text').forEach((n) => n.classList.toggle(`tl-show-${k}`, e.target.checked));
        } }), ' ', lab[app.lang()])),
      h('a', { href: '#', class: 'tl-legend-link', onclick: (e) => { e.preventDefault(); app.showLegend(); } }, L('wat betekenen de kleuren?', 'what do the colours mean?')));
    const playBtn = btn([icon('play'), ' ', L('Lees voor', 'Read aloud')], () => (reading ? stopReading() : readAloud(body, playBtn)), 'tl-btn--small');
    clear(el).append(
      h('div', { class: 'tl-row tl-row--between' },
        btn(['← ', L('Alle teksten', 'All texts')], list, 'tl-btn--small tl-btn--quiet'),
        h('div', { class: 'tl-row' }, playBtn,
          btn([icon('play'), ' ', L('Luister en vul in', 'Listen and fill in')], () => {
            stopReading();
            sub = listenView(app, t, { onExit: () => { sub = null; open(t); } });
            clear(el).append(sub.el);
          }, 'tl-btn--small'),
          !t.sample ? btn([icon('edit'), ' ', L('Bewerk', 'Edit')], () => { clear(el).append(h('div', { class: 'tl-card' }, editor(t))); }, 'tl-btn--small tl-btn--quiet') : null,
          !t.sample ? btn([icon('trash')], async () => {
            if (!(await ask(app.root, L('Tekst verwijderen?', 'Delete text?'), L('De woorden die je eruit bewaarde blijven in je woordenbank.', 'Words you saved from it stay in your bank.'), { ok: L('Verwijder', 'Delete'), danger: true }))) return;
            await app.bank.delText(t.id);
            toast(app.root, L('Tekst verwijderd.', 'Text deleted.'));
            current = null; load();
          }, 'tl-btn--small tl-btn--quiet', { 'aria-label': L('Verwijder', 'Delete') }) : null)),
      h('div', { class: 'tl-card tl-reader-card' },
        h('h2', { class: 'tl-h2' }, t.title || L('Zonder titel', 'Untitled'), t.src?.name ? h('small', { class: 'tl-badge' }, t.src.name) : null),
        t.src && !t.src.pasted ? sourceLine(t.src) : null,
        toggles, body,
        h('p', { class: 'tl-muted tl-small' }, L('Tip: selecteer meerdere woorden om een uitdrukking op te zoeken of te bewaren.', 'Tip: select several words to look up or save a phrase.'))));
    if (at != null) {
      const s = body.querySelector(`[data-si="${at}"]`);
      if (s) { s.classList.add('tl-flash'); setTimeout(() => s.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50); }
    }
  }

  async function readAloud(body, playBtn) {
    reading = true;
    playBtn.classList.add('tl-on');
    const sents = [...body.querySelectorAll('.tl-sent')];
    for (const s of sents) {
      if (!reading) break;
      s.classList.add('tl-speaking');
      await app.say(s._tl.text);
      s.classList.remove('tl-speaking');
    }
    reading = false;
    playBtn.classList.remove('tl-on');
  }

  function stopReading() {
    if (sub) { sub.dispose(); sub = null; }
    if (reading) app.stopAudio();
    reading = false;
    el.querySelectorAll('.tl-speaking').forEach((s) => s.classList.remove('tl-speaking'));
  }

  return { el, dispose: stopReading };
}
