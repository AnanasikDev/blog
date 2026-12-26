// Taallab — the dictionary panel. Opens next to what you are doing (side panel; bottom sheet on phones),
// so the text, video or exercise stays in view. One click saves the word with its sentence and source.

import { h, btn, icon, clear, toast, append } from './dom.js';
import { L, LH } from './i18n.js';
import { renderText } from './words.js';
import { lookupAt } from '../core/morph.js';
import { norm, tokenize } from '../core/text.js';
import { articlePattern } from '../core/dutch.js';
import { CODE_NAMES } from '../dict.js';
import { vfFromDict } from '../core/validate.js';
import { commonsMp3, tatoebaAudio } from '../audio.js';

const POS_NL = { noun: 'zelfstandig naamwoord', verb: 'werkwoord', adj: 'bijvoeglijk naamwoord', adv: 'bijwoord', prep: 'voorzetsel', pron: 'voornaamwoord', det: 'lidwoord / aanwijzend', conj: 'voegwoord', intj: 'tussenwerpsel', num: 'telwoord', phrase: 'uitdrukking', prep_phrase: 'vaste uitdrukking', proverb: 'spreekwoord', article: 'lidwoord', contraction: 'samentrekking' };
const POS_EN = { noun: 'noun', verb: 'verb', adj: 'adjective', adv: 'adverb', prep: 'preposition', pron: 'pronoun', det: 'determiner', conj: 'conjunction', intj: 'interjection', num: 'numeral', phrase: 'phrase', prep_phrase: 'set phrase', proverb: 'proverb', article: 'article', contraction: 'contraction' };

export function level(fr) {
  if (!fr) return null;
  if (fr <= 1000) return { nl: 'heel vaak · ±A1–A2', en: 'very common · ±A1–A2' };
  if (fr <= 3000) return { nl: 'vaak · ±A2–B1', en: 'common · ±A2–B1' };
  if (fr <= 8000) return { nl: 'gewoon · ±B1–B2', en: 'regular · ±B1–B2' };
  return { nl: 'minder vaak · ±B2+', en: 'less common · ±B2+' };
}

export function externalLinks(word, pos) {
  const w = encodeURIComponent(word);
  const links = [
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
      lv ? h('span', { title: L('Schatting op basis van hoe vaak het woord in ondertitels staat', 'Estimate from subtitle frequency') }, lv[lang] || lv.nl) : null,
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

  function formsView(e) {
    const rows = [];
    if (e.p === 'noun') {
      if (e.pl) rows.push([L('meervoud', 'plural'), `de ${e.pl.join(' / ')}`]);
      if (e.dim) rows.push([L('verkleinwoord', 'diminutive'), `het ${e.dim.join(' / ')}`]);
      if (!e.a) rows.push([L('lidwoord', 'article'), L('onbekend in de bron', 'not in the source')]);
      const pat = e.a && articlePattern(e.w);
      if (pat) rows.push([L('regel', 'pattern'), (app.lang() === 'en' ? pat.en : pat.nl) + (pat.art !== e.a.split('/')[0] && !e.a.includes(pat.art) ? L(' — dit woord is een uitzondering!', ' — this word is an exception!') : '')]);
    }
    if (e.p === 'verb' && e.v) {
      const v = e.v;
      const aux = v.aux === 'z' ? 'is' : v.aux === 'hz' ? 'is / heeft' : 'heeft';
      rows.push([L('rij', 'principal parts'), h('span', { class: 'tl-nl' }, `${e.w} – ${v.ps || '?'} (${v.pl || '?'}) – ${aux} ${v.pp || '?'}`)]);
      rows.push([L('nu', 'present'), `ik ${v.p1 || '?'} · hij ${v.p3 || '?'}`]);
      rows.push([L('soort', 'type'), v.t === 'st' ? L('sterk (klinker verandert)', 'strong (vowel changes)') : v.t === 'wk' ? L('zwak (regelmatig)', 'weak (regular)') : L('onregelmatig', 'irregular')]);
      if (v.sep) rows.push([L('scheidbaar', 'separable'), L(`hij ${v.p3 || ''} … (${v.sep} gaat naar het eind)`, `he ${v.p3 || ''} … (${v.sep} goes to the end)`)]);
      if (v.auxN) rows.push([L('hulpwerkwoord', 'auxiliary'), v.auxN]);
      else if (v.auxD) rows.push([L('hulpwerkwoord', 'auxiliary'), h('span', { class: 'tl-muted' }, L('heeft — de bron noemt geen “zijn”; niet door een mens gecontroleerd', 'heeft — the source names no “zijn”; not checked by a person'))]);
    }
    if (e.p === 'adj' && e.c) {
      rows.push([L('trappen', 'comparison'), `${e.w} – ${e.c[0] || '?'} – ${e.c[1] || '?'}`]);
      const fm = app.dict.formsOf(e);
      const withE = Object.keys(fm).find((f) => fm[f] === 'adjE');
      if (withE) rows.push([L('met -e', 'with -e'), `de ${withE} …, een ${e.w} huis / een ${withE} boom`]);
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
