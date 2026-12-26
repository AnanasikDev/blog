// Taallab — the dictionary panel. Opens next to what you are doing (side panel; bottom sheet on phones),
// so the text, video or exercise stays in view. One click saves the word with its sentence and source.

import { h, btn, icon, clear, toast, append } from './dom.js';
import { L, LH } from './i18n.js';
import { renderText } from './words.js';
import { lookupAt } from '../core/morph.js';
import { norm, tokenize } from '../core/text.js';
import { articlePattern } from '../core/dutch.js';
import { ref } from '../core/refs.js';
import { CHECK } from '../core/items.js';
import { CODE_NAMES } from '../dict.js';
import { vfFromDict } from '../core/validate.js';
import { commonsMp3, tatoebaAudio } from '../audio.js';

const POS_NL = { noun: 'zelfstandig naamwoord', verb: 'werkwoord', adj: 'bijvoeglijk naamwoord', adv: 'bijwoord', prep: 'voorzetsel', pron: 'voornaamwoord', det: 'lidwoord / aanwijzend', conj: 'voegwoord', intj: 'tussenwerpsel', num: 'telwoord', phrase: 'uitdrukking', prep_phrase: 'vaste uitdrukking', proverb: 'spreekwoord', article: 'lidwoord', contraction: 'samentrekking' };
const POS_EN = { noun: 'noun', verb: 'verb', adj: 'adjective', adv: 'adverb', prep: 'preposition', pron: 'pronoun', det: 'determiner', conj: 'conjunction', intj: 'interjection', num: 'numeral', phrase: 'phrase', prep_phrase: 'set phrase', proverb: 'proverb', article: 'article', contraction: 'contraction' };

// How common the word is: its rank in a subtitle word-frequency list (FrequencyWords). A fact, not a level.
export function level(fr) {
  if (!fr) return null;
  const b = fr <= 1000 ? 1000 : fr <= 3000 ? 3000 : fr <= 8000 ? 8000 : null;
  return b ? { nl: `bij de ${b} meest gebruikte woorden`, en: `among the ${b} most frequent words` } : { nl: 'minder vaak gebruikt', en: 'less frequent' };
}

export function externalLinks(word, pos) {
  const w = encodeURIComponent(word);
  const links = [
    ['Woordenlijst (Taalunie)', `https://woordenlijst.org/zoeken/?q=${w}`],
    ['Van Dale', `https://www.vandale.nl/gratis-woordenboek/nederlands/betekenis/${w}`],
    ['Woorden.org', `https://www.woorden.org/woord/${w}`],
    ['Wiktionary NL', `https://nl.wiktionary.org/wiki/${w}`],
    ['Wiktionary EN', `https://en.wiktionary.org/wiki/${w}#Dutch`],
    ['Reverso Context', `https://context.reverso.net/vertaling/nederlands-engels/${w}`],
    ['Forvo', `https://forvo.com/word/${w}/#nl`],
  ];
  if (pos === 'noun') links.splice(2, 0, ['Welk lidwoord', `https://www.welklidwoord.nl/${w}`]);
  return links;
}

export function createDictPanel(app) {
  const input = h('input', { type: 'search', class: 'tl-in tl-dict-q', placeholder: L('Zoek een woord (NL of EN)…', 'Look up a word (Dutch or English)…'), 'aria-label': L('Zoek', 'Search'), enterkeyhint: 'search' });
  const body = h('div', { class: 'tl-dict-body' });
  const panel = h('aside', { class: 'tl-dict', hidden: true, 'aria-label': L('Woordenboek', 'Dictionary') },
    h('div', { class: 'tl-dict-head' },
      h('form', { class: 'tl-dict-form', onsubmit: (e) => { e.preventDefault(); search(input.value); } }, icon('search'), input),
      h('button', { type: 'button', class: 'tl-x', 'aria-label': L('Sluiten', 'Close'), onclick: () => close() }, icon('x'))),
    body);

  let ctx = null; // { tokens, index, sentence, src, selection }
  let token = 0;

  function close() {
    panel.hidden = true;
    app.root.classList.remove('tl-dict-open');
    app.root.querySelectorAll('.tl-w.tl-sel').forEach((s) => s.classList.remove('tl-sel'));
  }

  function show() {
    panel.hidden = false;
    app.root.classList.add('tl-dict-open');
  }

  async function search(q) {
    q = String(q || '').trim();
    if (!q) return;
    ctx = null;
    input.value = q;
    show();
    const my = ++token;
    clear(body).append(h('p', { class: 'tl-muted' }, L('Zoeken…', 'Searching…')));
    try {
      const toks = tokenize(q);
      const iw = toks.findIndex((t) => t.w);
      let readings = [];
      if (q.includes(' ') && await app.dict.has(norm(q))) readings = [{ lemma: norm(q), why: 'phrase' }];
      else if (iw >= 0) readings = await lookupAt(toks, iw, app.dict);
      if (my !== token) return;
      const en = await app.dict.english(q);
      if (my !== token) return;
      if (!readings.length && !en.length) {
        const near = await app.dict.near(q);
        clear(body).append(h('p', {}, L(`Niets gevonden voor “${q}”.`, `Nothing found for “${q}”.`)),
          near.length ? h('p', {}, L('Bedoel je: ', 'Did you mean: '), near.map((n) => [linkWord(n), ' '])) : null,
          h('p', { class: 'tl-muted' }, L('Je kunt het toch bewaren:', 'You can still save it:')),
          btn([icon('plus'), L(' Bewaar zelf', ' Save anyway')], () => app.editEntry({ nl: q }), 'tl-btn--small'));
        return;
      }
      await renderReadings(readings, en, q);
    } catch (err) {
      if (my === token) clear(body).append(offlineNote(err));
    }
  }

  // Opened from a word in a text: tokens + index (+ a selection of several words)
  async function openAt({ tokens, index, src = null, sentence = '', selection = null }) {
    ctx = { tokens, index, src, sentence, selection };
    const w = tokens[index]?.t || selection || '';
    input.value = selection || w;
    show();
    const my = ++token;
    clear(body).append(h('p', { class: 'tl-muted' }, L('Zoeken…', 'Searching…')));
    try {
      const readings = await lookupAt(tokens, index, app.dict, { selection });
      if (my !== token) return;
      await renderReadings(readings, [], selection || w);
    } catch (err) {
      if (my === token) clear(body).append(offlineNote(err));
    }
  }

  function offlineNote(err) {
    console.error(err);
    return h('p', { class: 'tl-warn' }, L('Het woordenboek kon niet laden. Ben je offline? Woorden die je al eerder opzocht werken wel.', 'The dictionary could not load. Offline? Words you looked up before still work.'));
  }

  function linkWord(w) {
    return h('button', { type: 'button', class: 'tl-linkword', onclick: () => search(w) }, w);
  }

  async function renderReadings(readings, en, q) {
    const out = [];
    // one entry block per distinct lemma (best first), the rest as chips
    const lemmas = [];
    for (const r of readings) if (!lemmas.some((x) => x.lemma === r.lemma)) lemmas.push(r);
    const main = lemmas[0];
    if (main) {
      if (lemmas.length > 1) {
        out.push(h('div', { class: 'tl-chips' }, lemmas.map((r, i) => h('button', {
          type: 'button', class: ['tl-chip', i === 0 && 'tl-on'],
          onclick: (e) => { e.currentTarget.parentElement.querySelectorAll('.tl-chip').forEach((c) => c.classList.remove('tl-on')); e.currentTarget.classList.add('tl-on'); showEntry(r); },
        }, r.lemma, r.why === 'separable' ? h('small', {}, ` (${L('scheidbaar', 'separable')})`) : r.code ? h('small', {}, ` (${CODE_NAMES[r.code]?.[app.lang()] || r.code})`) : null))));
      }
      out.push(h('div', { class: 'tl-dict-entry' }));
    }
    if (en.length) {
      out.push(h('section', { class: 'tl-dict-sec' }, h('h4', {}, L(`Engels “${q}” → Nederlands`, `English “${q}” → Dutch`)),
        h('ul', { class: 'tl-enlist' }, en.map((x) => {
          const [nl, sense] = Array.isArray(x) ? x : [x, ''];
          return h('li', {}, linkWord(nl), sense ? h('span', { class: 'tl-muted' }, ` — ${sense}`) : null);
        }))));
    }
    clear(body).append(...out);
    if (main) await showEntry(main);
  }

  async function showEntry(r) {
    const box = body.querySelector('.tl-dict-entry');
    if (!box) return;
    const es = await app.dict.entries(r.lemma);
    clear(box);
    if (r.why === 'compound') {
      box.append(h('p', {}, L('Samengesteld woord: ', 'Compound word: '), r.parts.map((p, i) => [i ? ' + ' : '', linkWord(p.replace(/\s*\(.*$/, '').replace(/\(.*\)$/, ''))])),
        saveBlock({ w: r.lemma, p: 'noun', g: [] }, r));
      return;
    }
    if (!es.length) { box.append(h('p', {}, r.lemma)); return; }
    // nouns first when the word is both (de was / was), else by frequency
    const sorted = es.slice().sort((a, b) => (a.fr || 1e9) - (b.fr || 1e9));
    for (const e of sorted.slice(0, 3)) box.append(entryView(e, r));
  }

  function entryView(e, r) {
    const lang = app.lang();
    const lv = level(e.fr);
    const head = h('div', { class: 'tl-dict-word' },
      e.a ? h('span', { class: ['tl-art', `tl-art--${e.a === 'de/het' ? 'dh' : e.a}`] }, e.a) : null,
      h('strong', { class: 'tl-nl', lang: 'nl' }, e.w),
      h('span', { class: 'tl-dict-pos' }, (lang === 'en' ? POS_EN : POS_NL)[e.p] || e.p),
      audioButtons(e));
    const meta = h('div', { class: 'tl-dict-meta' },
      e.ipa ? h('span', { class: 'tl-ipa' }, e.ipa) : null,
      e.hy ? h('span', {}, e.hy) : null,
      lv ? h('span', { title: L('Volgens een frequentielijst van ondertitels (FrequencyWords)', 'From a subtitle frequency list (FrequencyWords)') }, lv[lang] || lv.nl) : null,
      r.why === 'form' && r.code ? h('span', { class: 'tl-badge' }, `${ctx ? ctx.tokens[ctx.index].t : ''} = ${CODE_NAMES[r.code]?.[lang] || r.code}`) : null,
      r.why === 'separable' ? h('span', { class: 'tl-badge' }, L(`scheidbaar: ${r.parts.join(' … ')}`, `separable: ${r.parts.join(' … ')}`)) : null);
    const gloss = h('ol', { class: 'tl-gloss', lang: 'en' }, (e.g || []).map((g) => h('li', {}, g)));
    return h('article', { class: 'tl-dict-card' }, head, meta, formsView(e), gloss, saveBlock(e, r), examplesView(e), linksView(e));
  }

  function audioButtons(e) {
    const box = h('span', { class: 'tl-audio' });
    if (e.au?.length) {
      box.append(h('button', { type: 'button', class: 'tl-btn tl-btn--icon tl-btn--small', title: L('Opname van een mens (Wikimedia Commons)', 'Human recording (Wikimedia Commons)'),
        onclick: () => app.playExternal(commonsMp3(e.au[0]), e.w) }, icon('speaker'), h('small', {}, e.au[0].startsWith('BE|') ? 'BE' : 'NL')));
    }
    box.append(h('button', { type: 'button', class: 'tl-btn tl-btn--icon tl-btn--small tl-btn--quiet', title: L('Computerstem', 'Computer voice'), onclick: () => app.say(e.w) }, icon('speaker'), h('small', {}, 'tts')));
    return box;
  }

  function refLink(id) {
    const r = ref(id, app.lang());
    return r ? h('a', { href: r.url, target: '_blank', rel: 'noopener', class: 'tl-ref', title: r.label }, r.short) : null;
  }

  function checkLine(kind, extra = null) {
    const c = kind === 'conflict' ? { nl: 'bronnen spreken elkaar tegen', en: 'sources disagree' } : CHECK[kind] || CHECK.one;
    return h('span', { class: ['tl-status', `tl-status--${kind}`] }, app.lang() === 'en' ? c.en : c.nl, extra ? h('small', { class: 'tl-muted' }, ' ', extra) : null);
  }

  function formsView(e) {
    const rows = [];
    if (e.p === 'noun') {
      if (e.pl) rows.push([L('meervoud', 'plural'), `de ${e.pl.join(' / ')}`]);
      if (e.dim) rows.push([L('verkleinwoord', 'diminutive'), `het ${e.dim.join(' / ')}`]);
      if (!e.a) rows.push([L('lidwoord', 'article'), L('onbekend in de bron', 'not in the source')]);
      const pm = e.a && articlePattern(e.w, e.a);
      if (pm) rows.push([L('tendens', 'tendency'), h('span', {}, (app.lang() === 'en' ? pm.pattern.en : pm.pattern.nl),
        pm.fits ? '' : h('strong', {}, L(' Dit woord is een uitzondering.', ' This word is an exception.')), ' ', refLink(pm.pattern.ref))]);
      rows.push([L('controle', 'check'), checkLine(e.ak === 2 ? 'two' : e.ak === 0 ? 'conflict' : 'one',
        e.ak === 0 ? L('De bronnen geven een ander lidwoord: dit woord komt niet in oefeningen.', 'The sources give different articles: this word is not used in exercises.') : null)]);
    }
    if (e.p === 'verb' && e.v) {
      const v = e.v;
      const F = (c) => (v.f?.[c] || []).join(' / ');
      const X = (c) => (v.x?.[c] || []).join(' / ');
      const one = (c, fallback) => F(c) || (X(c) ? `${X(c)} ¹` : fallback ? `${fallback} ¹` : '?');
      const aux = v.aux === 'z' ? 'is' : v.aux === 'hz' ? 'is / heeft' : 'heeft';
      rows.push([L('rij', 'principal parts'), h('span', { class: 'tl-nl' }, `${e.w} – ${one('ps', v.ps)} (${one('ppl', v.pl)}) – ${aux} ${one('pp', v.pp)}`)]);
      rows.push([L('nu', 'present'), h('span', { class: 'tl-nl' }, `ik ${one('ik', v.p1)} · jij ${one('jij')} · ${one('jijInv')} jij? · u ${one('u')} · hij ${one('hij', v.p3)} · wij ${one('pl')}`)]);
      const xs = Object.keys(v.x || {}).filter((c) => v.f?.[c]);
      if (xs.length) rows.push([L('ook', 'also'), h('span', { class: 'tl-muted' }, xs.map((c) => `${c}: ${X(c)}`).join(' · '), L(' (één bron; goed gerekend, niet geoefend)', ' (one source; accepted, not taught)'))]);
      for (const [k, n] of Object.entries(v.n || {})) rows.push([L('let op', 'note'), h('span', {}, `${n[0]} `, h('a', { href: n[2], target: '_blank', rel: 'noopener' }, n[1]))]);
      rows.push([L('soort', 'type'), (v.t === 'st' ? L('sterk (klinker verandert)', 'strong (vowel changes)') : v.t === 'wk' ? L('zwak (regelmatig)', 'weak (regular)') : L('onregelmatig', 'irregular')) + (v.k?.t === 2 ? '' : L(' ¹', ' ¹'))]);
      if (v.sep) rows.push([L('scheidbaar', 'separable'), L(`hij ${F('hij') || v.p3 || ''} (${v.sep} gaat naar het eind)`, `he ${F('hij') || v.p3 || ''} (${v.sep} goes to the end)`)]);
      if (v.auxN) rows.push([L('hulpwerkwoord', 'auxiliary'), h('span', {}, v.auxN, ' ', v.auxR ? h('a', { href: v.auxR[1], target: '_blank', rel: 'noopener' }, v.auxR[0]) : null)]);
      else if (v.auxR) rows.push([L('hulpwerkwoord', 'auxiliary'), h('span', {}, aux, ' ', h('a', { href: v.auxR[1], target: '_blank', rel: 'noopener' }, v.auxR[0]))]);
      else if (v.k?.aux === 2) rows.push([L('hulpwerkwoord', 'auxiliary'), aux]);
      else rows.push([L('hulpwerkwoord', 'auxiliary'), h('span', { class: 'tl-muted' }, `${aux} ¹`)]);
      rows.push([L('controle', 'check'), checkLine(v.f && Object.keys(v.f).length ? 'two' : 'one', L('¹ = maar één bron: niet gebruikt als goed antwoord in oefeningen.', '¹ = one source only: not used as the right answer in exercises.'))]);
    }
    if (e.p === 'adj' && (e.j || e.c)) {
      const j = e.j || {};
      if (j.c || e.c) rows.push([L('trappen', 'comparison'), `${e.w} – ${(j.c || [e.c?.[0] ? e.c[0] + ' ¹' : '?']).join(' / ')} – ${(j.se ? j.se.map((x) => x.replace(/e$/, '')) : [e.c?.[1] ? e.c[1] + ' ¹' : '?']).join(' / ')}`]);
      if (j.noE) rows.push([L('met -e', 'with -e'), h('span', {}, L('krijgt nooit -e', 'never takes -e'), ' ', refLink('adjGeenE'))]);
      else if (j.e) rows.push([L('met -e', 'with -e'), h('span', {}, `de ${j.e[0]} …, een ${e.w} … (het-woord) `, refLink('adjE'))]);
      rows.push([L('controle', 'check'), checkLine(j.e || j.noE ? 'two' : 'one')]);
    }
    if (!rows.length) return null;
    return h('dl', { class: 'tl-forms' }, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
  }

  function saveBlock(e, r) {
    const lemma = e.w;
    const existing = app.bank.byLemma(lemma);
    const box = h('div', { class: 'tl-dict-save' });
    const sentence = ctx?.sentence || '';
    if (existing.length) {
      const ent = existing[0];
      const hasCtx = sentence && (ent.ctx || []).some((c) => norm(c.text) === norm(sentence));
      append(box, h('span', { class: 'tl-ok' }, icon('check'), L(' In je woordenbank', ' In your word bank')),
        sentence && !hasCtx ? btn(L('Zin toevoegen', 'Add sentence'), async () => {
          ent.ctx = [...(ent.ctx || []), { text: sentence, src: ctx.src || {}, added: Date.now() }];
          await app.bank.save(ent);
          toast(app.root, L('Zin toegevoegd.', 'Sentence added.'));
          showEntry(r);
        }, 'tl-btn--small') : null,
        btn([icon('edit'), L(' Bewerk', ' Edit')], () => app.editEntry(ent), 'tl-btn--small tl-btn--quiet'));
    } else {
      box.append(btn([icon('plus'), LH(' Bewaar', ' Save')], async () => {
        const fields = entryFields(e, r);
        if (sentence) fields.ctx = [{ text: sentence, src: ctx.src || {}, added: Date.now() }];
        const saved = await app.bank.add(fields);
        app.persistStorage();
        toast(app.root, L(`Bewaard: ${saved.nl}`, `Saved: ${saved.nl}`), { action: () => app.bank.remove([saved.id]), label: L('Ongedaan maken', 'Undo') });
        showEntry(r);
      }, 'tl-btn--primary'));
    }
    const status = app.bank.statusOf(lemma);
    box.append(h('label', { class: 'tl-check', title: L('Woorden die je kent krijgen geen markering in teksten', 'Known words are not marked in texts') },
      h('input', { type: 'checkbox', checked: status === 'known', onchange: (ev) => app.bank.setKnown(lemma, ev.target.checked) }), L(' Ken ik al', ' I know it')));
    return box;
  }

  function examplesView(e) {
    const secs = [];
    const lang = app.lang();
    // 1. your context
    const own = app.bank.byLemma(e.w)[0];
    const mine = [];
    if (ctx?.sentence) mine.push({ text: ctx.sentence, src: ctx.src });
    for (const c of own?.ctx || []) if (!mine.some((m) => norm(m.text) === norm(c.text))) mine.push(c);
    if (mine.length) {
      secs.push(h('section', { class: 'tl-dict-sec' }, h('h4', {}, LH('Jouw context', 'Where you met it')),
        h('ul', { class: 'tl-ex' }, mine.slice(0, 4).map((c) => h('li', {}, renderText(app, c.text, { src: c.src }), srcLink(c.src))))));
    }
    // 2. open sources: Tatoeba (people) and Wiktionary
    const ex = [];
    for (const [nl, en, id, user, audio] of e.tx || []) ex.push({ nl, en, src: 'Tatoeba', url: `https://tatoeba.org/sentences/show/${id}`, by: app.meta?.tatoebaUsers?.[user], audio });
    for (const [nl, en] of e.x || []) if (!ex.some((x) => x.nl === nl)) ex.push({ nl, en, src: 'Wiktionary', url: `https://en.wiktionary.org/wiki/${encodeURIComponent(e.w)}#Dutch` });
    if (ex.length) {
      secs.push(h('section', { class: 'tl-dict-sec' }, h('h4', {}, LH('Voorbeelden', 'Examples')),
        h('ul', { class: 'tl-ex' }, ex.slice(0, 6).map((x) => h('li', {},
          renderText(app, x.nl), x.audio ? h('button', { type: 'button', class: 'tl-btn tl-btn--icon tl-btn--tiny', title: L('Opname (Tatoeba)', 'Recording (Tatoeba)'), onclick: () => app.playExternal(tatoebaAudio(x.audio), x.nl) }, icon('speaker')) : null,
          h('button', { type: 'button', class: 'tl-btn tl-btn--icon tl-btn--tiny tl-btn--quiet', title: L('Computerstem', 'Computer voice'), onclick: () => app.say(x.nl) }, icon('speaker')),
          h('div', { class: 'tl-ex-en', lang: 'en' }, x.en),
          h('a', { class: 'tl-src', href: x.url, target: '_blank', rel: 'noopener' }, x.src, x.by ? ` · ${x.by}` : ''))))));
    }
    // 3. your own sentences
    if (own?.own?.length) {
      secs.push(h('section', { class: 'tl-dict-sec' }, h('h4', {}, LH('Eigen zinnen', 'Your sentences')),
        h('ul', { class: 'tl-ex' }, own.own.map((s) => h('li', {}, renderText(app, s))))));
    }
    if (e.der?.length) {
      secs.push(h('section', { class: 'tl-dict-sec' }, h('h4', {}, LH('Familie', 'Related words')),
        h('p', { class: 'tl-family' }, e.der.slice(0, 12).map((d) => [linkWord(d), ' ']))));
    }
    void lang;
    return secs;
  }

  function srcLink(src) {
    if (!src || !src.type) return null;
    if (src.type === 'text' && src.ref) return h('button', { type: 'button', class: 'tl-src', onclick: () => app.go('lezen', { text: src.ref, at: src.at }) }, '↩ ', src.title || L('tekst', 'text'));
    if (src.type === 'video' && src.ref) return h('button', { type: 'button', class: 'tl-src', onclick: () => app.go('kijken', { video: src.ref, t: src.t }) }, '↩ ', src.title || 'video', src.t != null ? ` ${fmtT(src.t)}` : '');
    if (src.title) return h('span', { class: 'tl-src' }, src.title);
    return null;
  }

  function linksView(e) {
    return h('details', { class: 'tl-dict-links' }, h('summary', {}, L('Andere woordenboeken', 'Other dictionaries')),
      h('p', {}, externalLinks(e.w, e.p).map(([n, u]) => [h('a', { href: u, target: '_blank', rel: 'noopener' }, n, ' ', icon('external', 12)), ' '])));
  }

  return { el: panel, search, openAt, close, isOpen: () => !panel.hidden, focus: () => { show(); input.focus(); input.select(); } };
}

export const fmtT = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// Bank fields for a dictionary entry (the learner can edit all of them afterwards).
export function entryFields(e, r = {}) {
  const f = {
    nl: e.w, lemma: e.w, pos: e.p === 'prep_phrase' || e.p === 'phrase' ? '' : e.p,
    kind: e.w.includes(' ') ? (e.p === 'intj' ? 'reaction' : 'chunk') : 'word',
    tr: (e.g || []).slice(0, 2).map((g) => g.replace(/^\([^)]*\)\s*/, '')).join('; ').slice(0, 120),
    source: 'woordenboek',
  };
  if (e.p === 'noun') { f.art = e.a || ''; f.pl = e.pl?.[0] || ''; f.dim = e.dim?.[0] || ''; }
  if (e.p === 'verb' && e.v) f.vf = vfFromDict(e.v);
  if (e.p === 'adj' && e.c) f.vf = { comp: e.c[0] || '', sup: e.c[1] || '' };
  if (r.why === 'compound') f.notes = r.parts.join(' + ');
  return f;
}
