// Taallab — "Zoek een tekst": a Dutch text from nl.wikipedia (open licence, public API), cut to whole paragraphs of
// about the chosen length, with title, source, link, licence and a difficulty estimate. The checks live in
// core/textsrc.js. Wikipedia is contacted only after you allow it; without it, a short checked list that comes with
// the app is used. News sites: links only, and a box to paste what you read there (kept in this browser only).

import { h, btn, clear, sheet, toast } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { newId } from '../core/model.js';
import { CHECK } from '../core/items.js';
import { TOPICS, searchParams, extractParams, firstRevParams, userParams, apiUrl, cleanParagraphs, takeLength, estimate, BANDS, creationSigns, attribution, wordCount, MIN_WORDS, LINK_SITES, WIKI_HOST, LICENCE } from '../core/textsrc.js';

const SEEN_KEY = 'textsSeen';
const MAX_CANDIDATES = 6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function textsView(app, { onRead, onBack } = {}) {
  const el = h('section', { class: 'tl-texts' });
  const S = { topic: '', len: 200, level: 'any', ...(app.bank.settings.textSearch || {}) };
  let pool = [];        // search results not yet tried, for the current topic
  let poolTopic = null;
  let seen = new Set();
  let busy = false;
  let fallback = null;
  const resultBox = h('div', { class: 'tl-texts-result', 'aria-live': 'polite' });

  app.bank.kvGet(SEEN_KEY).then((s) => { seen = new Set(s || []); });
  render();

  function render() {
    const topicSel = h('select', { class: 'tl-in', onchange: (e) => { S.topic = e.target.value; } },
      TOPICS.map(([id, nl, en]) => h('option', { value: id, selected: id === S.topic }, L(nl, en))));
    const radio = (name, val, cur, label, set) => h('label', { class: 'tl-chip' }, h('input', { type: 'radio', name, checked: val === cur, onchange: () => set(val) }), ' ', label);
    clear(el).append(
      onBack ? h('div', { class: 'tl-row' }, btn(['← ', L('Alle teksten', 'All texts')], onBack, 'tl-btn--small tl-btn--quiet')) : null,
      h('div', { class: 'tl-card tl-stack' },
        h('h2', { class: 'tl-h2' }, LH('Zoek een tekst', 'Find a text')),
        h('p', { class: 'tl-muted' }, L(`Teksten komen van ${WIKI_HOST} (vrije licentie ${LICENCE.name}). Er wordt gefilterd op vertaalde artikelen, artikelen van bots en beginnetjes. Dat filter is niet perfect: bij elke tekst staat wat we weten.`,
          `Texts come from ${WIKI_HOST} (free licence ${LICENCE.name}). Translated articles, bot-made articles and stubs are filtered out. The filter is not perfect: each text says what we know.`)),
        h('label', { class: 'tl-row' }, L('Onderwerp ', 'Topic '), topicSel),
        h('div', { class: 'tl-row tl-wrap', role: 'group', 'aria-label': L('Lengte', 'Length') }, h('span', {}, L('Lengte: ', 'Length: ')),
          [100, 200, 400].map((n) => radio('tx-len', n, S.len, L(`± ${n} woorden`, `± ${n} words`), (v) => { S.len = v; }))),
        h('div', { class: 'tl-row tl-wrap', role: 'group', 'aria-label': L('Moeilijkheid', 'Difficulty') }, h('span', {}, L('Moeilijkheid: ', 'Difficulty: ')),
          radio('tx-lv', 'any', S.level, L('maakt niet uit', 'any'), (v) => { S.level = v; }),
          Object.entries(BANDS).map(([k, [nl, en]]) => radio('tx-lv', k, S.level, L(nl, en), (v) => { S.level = v; }))),
        h('small', { class: 'tl-muted' }, L('Een schatting uit woordfrequentie en zinslengte, geen niveau (A2, B1 …). Encyclopedieteksten zijn bijna altijd moeilijk: “makkelijker” betekent makkelijker dan de meeste artikelen.',
          'An estimate from word frequency and sentence length, not a level (A2, B1 …). Encyclopedia texts are nearly always hard: “easier” means easier than most articles.')),
        h('div', { class: 'tl-row' }, btn(LH('Zoek', 'Search'), () => find(), 'tl-btn--primary'), btn(L('Lijst zonder internet', 'Offline list'), () => showFallback(), 'tl-btn--quiet'))),
      resultBox,
      linksCard());
  }

  // ---- consent ---------------------------------------------------------------------------------------------
  async function allowed() {
    const st = app.bank.settings;
    if (st.webTexts != null) return st.webTexts;
    const ok = await new Promise((resolve) => {
      let done = false;
      const sh = sheet(app.root, {
        title: L('Wikipedia gebruiken?', 'Use Wikipedia?'),
        body: h('div', { class: 'tl-stack' },
          h('p', {}, L(`Om een tekst te zoeken vraagt de app teksten op bij ${WIKI_HOST}. Die site ziet je IP-adres en wat er gezocht wordt (onderwerp), zoals bij elk bezoek. Er gaat niets van je woordenbank mee. Je kunt dit veranderen bij Meer → Instellingen.`,
            `To find a text, the app requests texts from ${WIKI_HOST}. That site sees your IP address and the search (topic), as with any visit. Nothing from your word bank is sent. You can change this in More → Settings.`)),
          h('div', { class: 'tl-row tl-row--end' },
            btn(L('Nee, alleen de offline lijst', 'No, offline list only'), () => { done = true; sh.close(); resolve(false); }),
            btn(L('Ja, gebruik Wikipedia', 'Yes, use Wikipedia'), () => { done = true; sh.close(); resolve(true); }, 'tl-btn--primary'))),
        onClose: () => { if (!done) resolve(null); },
      });
    });
    if (ok === null) return null;
    st.webTexts = ok;
    await app.bank.saveSettings();
    return ok;
  }

  // ---- network -------------------------------------------------------------------------------------------
  async function api(params) {
    await sleep(300); // gentle on the API
    const r = await fetch(apiUrl(params));
    if (r.status === 429) throw Object.assign(new Error('rate'), { rate: true });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    if (j.error?.code === 'cirrussearch-too-busy-error') throw Object.assign(new Error('busy'), { rate: true });
    if (j.error) throw new Error(j.error.code);
    return j;
  }

  async function markSeen(id) {
    seen.add(id);
    await app.bank.kvSet(SEEN_KEY, [...seen].slice(-3000));
  }

  async function find() {
    if (busy) return;
    app.bank.settings.textSearch = { ...S };
    app.bank.saveSettings();
    const ok = await allowed();
    if (ok === null) return;
    if (!ok) return showFallback();
    busy = true;
    clear(resultBox).append(h('div', { class: 'tl-card' }, L('Zoeken…', 'Searching…')));
    try {
      await app.dict.loadCore();
      const knownSet = knownWords();
      const known = (w) => knownSet.has(w) || (app.dict.coreOf(w) || []).some((x) => knownSet.has(x.l));
      let closest = null;
      for (let tries = 0; tries < MAX_CANDIDATES; tries++) {
        const cand = await nextCandidate();
        if (!cand) break;
        await markSeen(`wp:${cand.pageid}`);
        const e = (await api(extractParams(cand.pageid))).query.pages[0];
        if (!e || (e.pageprops && 'disambiguation' in e.pageprops)) continue;
        const paras = takeLength(cleanParagraphs(e.extract), S.len);
        const n = wordCount(paras.join(' '));
        if (n < S.len * 0.6) continue;
        const est = estimate(paras.join(' '), { rankOf: app.dict.rankOf, known });
        const found = { e, paras, n, est };
        if (S.level !== 'any' && est.band !== S.level) {
          if (!closest || distance(est.band) < distance(closest.est.band)) closest = found;
          continue;
        }
        if (await creationOk(found)) return show(found);
      }
      if (closest && await creationOk(closest)) return show(closest, true);
      clear(resultBox).append(h('div', { class: 'tl-card' }, h('p', {}, L('Geen geschikte tekst gevonden in deze ronde. Probeer opnieuw of kies een ander onderwerp.', 'No suitable text found this round. Try again or pick another topic.')),
        btn(L('Opnieuw', 'Again'), () => find())));
    } catch (err) {
      console.warn(err);
      clear(resultBox).append(h('div', { class: 'tl-card tl-stack' },
        h('p', { class: 'tl-warn' }, err.rate ? L('Wikipedia vraagt om even te wachten (te veel verzoeken). Probeer het over een minuut opnieuw.', 'Wikipedia asks to wait a moment (too many requests). Try again in a minute.')
          : L('Wikipedia was niet bereikbaar.', 'Wikipedia could not be reached.')),
        btn(L('Toon de offline lijst', 'Show the offline list'), () => showFallback())));
    } finally { busy = false; }
  }

  const ORDER = { easy: 0, mid: 1, hard: 2 };
  const distance = (band) => Math.abs(ORDER[band] - ORDER[S.level]);

  async function nextCandidate() {
    if (poolTopic !== S.topic) { pool = []; poolTopic = S.topic; }
    for (let refill = 0; refill < 2; refill++) {
      while (pool.length) {
        const c = pool.shift();
        if (!seen.has(`wp:${c.pageid}`) && c.wordcount >= MIN_WORDS) return c;
      }
      const j = await api(searchParams({ topic: S.topic }));
      pool = j.query?.search || [];
      if (!pool.length) return null;
    }
    return null;
  }

  async function creationOk(found) {
    const rev = (await api(firstRevParams(found.e.pageid))).query.pages[0]?.revisions?.[0];
    if (!rev) return false;
    let groups = [];
    if (rev.user && !rev.anon) groups = (await api(userParams(rev.user))).query.users?.[0]?.groups || [];
    const signs = creationSigns(rev, groups);
    found.rev = rev;
    return !signs.translated && !signs.bot;
  }

  function knownWords() {
    const s = new Set();
    for (const e of app.bank.all()) { if (e.lemma) s.add(e.lemma.toLowerCase()); s.add(String(e.nl).toLowerCase()); }
    return s;
  }

  // ---- result --------------------------------------------------------------------------------------------
  function show({ e, paras, n, est, rev }, notExact = false) {
    const src = { ...attribution(e, e.lastrevid), created: rev?.timestamp, fetched: new Date().toISOString().slice(0, 10) };
    const text = paras.join('\n\n');
    clear(resultBox).append(h('article', { class: 'tl-card tl-stack' },
      h('h3', { class: 'tl-h3' }, e.title),
      sourceLine(src),
      h('p', { class: 'tl-muted' }, h('small', {}, CHECK.web[app.lang()] || CHECK.web.nl)),
      estimateLine(est, n),
      notExact ? h('p', { class: 'tl-warn' }, L('Geen tekst van precies dit niveau gevonden: dit is de dichtstbijzijnde.', 'No text at exactly this level: this is the closest.')) : null,
      h('div', { class: 'tl-texts-preview', lang: 'nl' }, paras.map((p) => h('p', {}, p))),
      h('div', { class: 'tl-row tl-wrap' },
        btn(LH('Lees deze tekst', 'Read this text'), () => save({ title: e.title, text, src }), 'tl-btn--primary'),
        btn(LH('Andere tekst', 'Another text'), () => find()))));
  }

  function estimateLine(est, n) {
    return h('p', { class: 'tl-muted' }, h('small', {},
      L(`Schatting: ${BANDS[est.band][0]} · ${n} woorden · gemiddeld ${String(est.avgLen).replace('.', ',')} woorden per zin · ${est.rarePct}% minder gewone woorden (buiten de 10.000 meest gebruikte vormen) · ${est.knownPct}% in je woordenbank`,
        `Estimate: ${BANDS[est.band][1]} · ${n} words · on average ${est.avgLen} words per sentence · ${est.rarePct}% less common words (outside the 10,000 most used forms) · ${est.knownPct}% in your word bank`)));
  }

  async function save(t) {
    const rec = { id: newId(), title: t.title, text: t.text, src: t.src, created: Date.now(), updated: Date.now() };
    await app.bank.saveText(rec);
    app.persistStorage();
    toast(app.root, L('Tekst bewaard bij je teksten.', 'Text saved with your texts.'));
    onRead?.(rec);
  }

  // ---- offline list (static/taallab/dict/texts.json, built by tools/taallab/fetch_texts.mjs) ---------------
  async function showFallback() {
    try {
      fallback = fallback || (await fetch(app.base + 'dict/texts.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })).texts;
    } catch (err) {
      clear(resultBox).append(h('div', { class: 'tl-card' }, L('De offline lijst kon niet laden.', 'The offline list could not load.')));
      return;
    }
    await app.dict.loadCore();
    const fresh = fallback.filter((t) => !seen.has(t.id));
    const list = fresh.length ? fresh : fallback;
    clear(resultBox).append(h('div', { class: 'tl-card tl-stack' },
      h('h3', { class: 'tl-h3' }, L('Offline lijst', 'Offline list')),
      h('p', { class: 'tl-muted' }, L(`Stukken uit ${WIKI_HOST}-artikelen over onderwerpen uit Nederland en Vlaanderen, met dezelfde filters gekozen. ${fresh.length ? '' : 'Je hebt ze allemaal al gezien.'}`,
        `Parts of ${WIKI_HOST} articles about Dutch and Flemish subjects, chosen with the same filters. ${fresh.length ? '' : 'You have seen them all.'}`)),
      h('ul', { class: 'tl-textlist' }, list.map((t) => {
        const est = estimate(t.text, { rankOf: app.dict.rankOf });
        return h('li', { class: 'tl-stack' },
          h('strong', {}, t.title), sourceLine(t.src), estimateLine(est, t.words),
          h('div', { class: 'tl-row' }, btn(L('Lees', 'Read'), async () => { await markSeen(t.id); save({ title: t.title, text: t.text, src: t.src }); }, 'tl-btn--small tl-btn--primary')));
      }))));
  }

  // ---- links and quick paste -------------------------------------------------------------------------------
  function linksCard() {
    const url = h('input', { class: 'tl-in', type: 'url', placeholder: L('Link naar het artikel (mag leeg)', 'Link to the article (optional)') });
    const title = h('input', { class: 'tl-in', type: 'text', placeholder: L('Titel (mag leeg)', 'Title (optional)') });
    const area = h('textarea', { class: 'tl-in tl-area', rows: 5, lang: 'nl', placeholder: L('Plak hier de tekst die je leest…', 'Paste the text you are reading here…') });
    return h('div', { class: 'tl-card tl-stack' },
      h('h3', { class: 'tl-h3' }, L('Nieuws en andere sites', 'News and other sites')),
      h('p', { class: 'tl-muted' }, L('Deze sites staan hier alleen als link: de app haalt er niets van op. Lees daar, kopieer een stuk tekst en plak het hieronder. Het blijft alleen in deze browser.',
        'These sites are links only: the app fetches nothing from them. Read there, copy a piece and paste it below. It stays in this browser only.')),
      h('ul', { class: 'tl-links' }, LINK_SITES.map((s) => h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name), s.note ? h('small', { class: 'tl-muted' }, ` — ${L(s.note[0], s.note[1])}`) : null))),
      h('form', { class: 'tl-stack', onsubmit: (e) => {
        e.preventDefault();
        const text = area.value.trim();
        if (!text) { area.focus(); return; }
        let host = '';
        try { host = url.value ? new URL(url.value).hostname.replace(/^www\./, '') : ''; } catch { /* not a URL */ }
        save({ title: title.value.trim() || text.split(/[.!?\n]/)[0].slice(0, 50), text, src: host ? { name: host, url: url.value, check: 'own', pasted: true } : { name: L('geplakt', 'pasted'), check: 'own', pasted: true } });
      } }, url, title, area, h('div', { class: 'tl-row' }, btn(L('Bewaar en lees', 'Save and read'), null, 'tl-btn--primary', { type: 'submit' }))));
  }

  return { el };
}

// Title, source, links, licence: the attribution the licence asks for. Also used by the reader.
export function sourceLine(src) {
  if (!src) return null;
  const a = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  return h('p', { class: 'tl-source' }, h('small', {},
    src.url ? a(src.page || src.url, src.name) : src.name,
    src.url && src.page ? [' · ', a(src.url, L('deze versie', 'this version'))] : null,
    src.authors ? [' · ', a(src.authors, L('auteurs', 'authors'))] : null,
    src.licence ? [' · ', src.licenceUrl ? a(src.licenceUrl, src.licence) : src.licence] : null,
    src.created ? ` · ${L('artikel begonnen', 'article started')} ${src.created.slice(0, 10)}` : null));
}
