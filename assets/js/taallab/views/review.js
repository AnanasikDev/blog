// Taallab — review session: 5–10 minutes, stop any time, comes back where you left it.
// Cards per skill: use → sentence with a gap; meaning → Dutch, think of the meaning; artpl → de/het + plural;
// forms → verb form in a sentence; ear → hear it, type it.

import { h, btn, icon, clear, append } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { renderText } from '../ui/words.js';
import { buildQueue, applyAnswer, pickGap, cardType, AGAIN, HARD, GOOD, EASY } from '../core/review.js';
import { check, checkArticle, ERROR_TYPES } from '../core/check.js';
import { preview, fmtInterval } from '../core/fsrs.js';
import { formsLine } from '../core/exporters.js';
import { norm, hash, answerKey } from '../core/text.js';
import { CODE_NAMES } from '../dict.js';
import { SKILLS } from '../core/model.js';
import { commonsMp3 } from '../audio.js';

const SESSION_KEY = 'taallab:session';
const today = () => new Date().toDateString();

export function reviewView(app, params = {}) {
  const el = h('section', { class: 'tl-view tl-review' });
  let session = loadSession();
  if (params.restart || !session || session.day !== today() || session.i >= session.queue.length) {
    if (params.queue) session = newSession(params.queue, params.title);
    else session = null;
  }
  if (!session) {
    const q = buildQueue(app.bank.all(), {
      limit: app.bank.settings.daily.limit, newLimit: app.bank.settings.daily.newLimit, newToday: newToday(app),
      lists: Object.fromEntries(app.bank.lists.map((l) => [l.id, l])), skills: params.skills || null,
    });
    session = q.length ? newSession(q, params.title) : null;
  }

  let keyHandler = null;
  const setKeys = (fn) => { keyHandler = fn; };
  const onKey = (e) => keyHandler && keyHandler(e);
  document.addEventListener('keydown', onKey);

  if (!session) renderEmpty();
  else renderCard();

  function newSession(queue, title = '') {
    const s = { day: today(), started: Date.now(), queue, i: 0, results: [], title };
    saveSession(s);
    return s;
  }

  function renderEmpty() {
    clear(el).append(h('div', { class: 'tl-card tl-center' },
      h('h2', { class: 'tl-h2' }, LH('Niets te herhalen', 'Nothing due')),
      h('p', {}, app.bank.size()
        ? L('Alles is herhaald. Morgen komt er weer wat. Wil je iets anders doen?', 'All done for now. Want to do something else?')
        : L('Je woordenbank is nog leeg. Begin met startwoorden of een de/het-ronde.', 'Your word bank is empty. Start with starter words or a de/het round.')),
      h('div', { class: 'tl-row tl-row--center' },
        !app.bank.size() ? btn(L('Startwoorden', 'Starter words'), () => app.go('vandaag', { starter: true }), 'tl-btn--primary') : null,
        btn(L('De/het-ronde', 'De/het round'), () => app.go('dehet')),
        btn(L('Tekst lezen', 'Read a text'), () => app.go('lezen')))));
  }

  function progressBar() {
    const n = session.queue.length, i = session.i;
    return h('div', { class: 'tl-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': n, 'aria-valuenow': i },
      h('div', { class: 'tl-progress-track' }, h('div', { class: 'tl-progress-bar', style: { width: `${(i / n) * 100}%` } })),
      h('span', { class: 'tl-progress-t' }, `${i} / ${n}`),
      btn(L('Stop', 'Stop'), () => finish(true), 'tl-btn--small tl-btn--quiet', { title: L('Stoppen; je antwoorden zijn bewaard', 'Stop; your answers are saved') }));
  }

  async function renderCard() {
    if (session.i >= session.queue.length) return finish(false);
    const item = session.queue[session.i];
    const entry = app.bank.get(item.id);
    if (!entry || entry.deleted || !entry.skills?.[item.skill]) { session.i++; saveSession(session); return renderCard(); }
    clear(el).append(progressBar(), h('div', { class: 'tl-card tl-qcard' }, h('p', { class: 'tl-muted' }, L('Even laden…', 'Loading…'))));
    let de = null;
    try { de = (await app.dict.entries(entry.lemma || entry.nl))[0] || null; } catch { de = null; }
    const sentences = sentencePool(entry, de);
    const formCodes = de ? app.dict.formsOf(de) : {};
    const gap = sentences.length ? pickGap(entry, sentences, formCodes) : null;
    const type = cardType(entry, item.skill, { hasSentence: !!gap, hasPicture: !!(entry.img || entry.draw) });
    const card = el.querySelector('.tl-qcard');
    clear(card);
    card.append(h('div', { class: 'tl-qcard-skill' }, h('span', { class: 'tl-badge' }, SKILLS[item.skill][app.lang()] || item.skill)));
    const ctx = { entry, de, gap, item, card, formCodes, sentences, t0: Date.now() };
    if (type === 'gap') gapCard(ctx);
    else if (type === 'mean2nl' || type === 'pic2nl') typeCard(ctx, type);
    else if (type === 'artpl') artCard(ctx);
    else if (type === 'forms') formsCard(ctx);
    else if (type === 'ear') earCard(ctx);
    else selfCard(ctx);
  }

  // Sentences that may contain the word: your own context first, then open sources.
  function sentencePool(entry, de) {
    const out = [];
    for (const c of entry.ctx || []) out.push({ text: c.text, tr: c.tr || '', src: 'ctx', meta: c.src });
    for (const s of entry.own || []) out.push({ text: s, tr: '', src: 'own' });
    for (const [nl, en, id, , audio] of de?.tx || []) out.push({ text: nl, tr: en, src: 'tatoeba', id, audio });
    for (const [nl, en] of de?.x || []) out.push({ text: nl, tr: en, src: 'wiktionary' });
    return out.filter((s) => s.text && s.text.length < 160);
  }

  // ---- answer widgets ------------------------------------------------------------------------------

  function answerBox({ placeholder, onSubmit, allowGuess = true }) {
    const input = h('input', { class: 'tl-in tl-answer', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, lang: 'nl', placeholder, 'aria-label': L('Jouw antwoord', 'Your answer') });
    let guessed = false;
    const guessBtn = allowGuess ? btn(LH('Ik gok', "I'm guessing"), () => { guessed = !guessed; guessBtn.classList.toggle('tl-on', guessed); guessBtn.setAttribute('aria-pressed', String(guessed)); input.focus(); }, 'tl-btn--small', { 'aria-pressed': 'false', title: L('Een goede gok telt niet als “gekend” (Alt+G)', 'A right guess does not count as known (Alt+G)') }) : null;
    const submit = (dontKnow = false) => onSubmit({ given: dontKnow ? '' : input.value, guessed, dontKnow });
    const form = h('form', { class: 'tl-answer-row', onsubmit: (e) => { e.preventDefault(); submit(); } },
      input,
      btn(LH('Controleer', 'Check'), () => submit(), 'tl-btn--primary', { type: 'submit' }),
      h('div', { class: 'tl-answer-extra' }, guessBtn, btn(LH('Weet ik niet', "Don't know"), () => submit(true), 'tl-btn--small tl-btn--quiet')));
    setKeys((e) => {
      if (e.altKey && (e.key === 'g' || e.key === 'G') && guessBtn) { e.preventDefault(); guessBtn.click(); }
    });
    setTimeout(() => input.focus(), 30);
    return { form, input };
  }

  async function grade(ctx, skill, result, { guessed = false, selfGrade = null, card = '', sentenceKey = null } = {}) {
    const { entry, log } = applyAnswer(app.bank.get(ctx.entry.id), skill, result, { guessed, selfGrade, card, sentenceKey, opts: { retention: app.bank.settings.retention } });
    await app.bank.save(entry);
    await app.bank.log({ ...log, nl: entry.nl, lemma: entry.lemma, ms: Date.now() - (ctx.t0 || Date.now()), sent: ctx.gap?.text || ctx.gap?.sentence || undefined });
    session.results.push({ id: entry.id, skill, ok: log.ok, type: log.type, guessed, expected: log.expected, given: log.given, nl: entry.nl, isNew: ctx.entry.skills[skill]?.st === 0 });
    // a wrong answer comes back once more at the end of this session
    if (!log.ok && !session.queue.slice(session.i + 1).some((q) => q.id === entry.id && q.skill === skill) && session.queue.length < 60) {
      session.queue.push({ id: entry.id, skill, retry: true });
    }
    saveSession(session);
    return log;
  }

  function next() { session.i++; saveSession(session); renderCard(); }

  function feedback(ctx, result, extra = []) {
    const type = result?.type || 'unknown';
    const ok = !!result?.ok;
    const box = h('div', { class: ['tl-feedback', ok ? 'tl-feedback--ok' : 'tl-feedback--bad'], role: 'status' },
      h('div', { class: 'tl-feedback-head' },
        h('span', { class: 'tl-feedback-mark', 'aria-hidden': 'true' }, ok ? '✓' : '✗'),
        h('strong', {}, ok ? L('Goed', 'Right') : L('Nog niet', 'Not yet')),
        !ok && ERROR_TYPES[type] ? h('span', { class: ['tl-badge', `tl-err-${type}`] }, ERROR_TYPES[type][app.lang()]) : null),
      result?.expected ? h('p', { class: 'tl-answer-big', lang: 'nl' }, result.expected) : null,
      result && !ok ? h('p', {}, app.lang() === 'en' ? result.en : result.nl) : null,
      result?.type === 'accent' ? h('p', {}, result.nl) : null,
      ...extra);
    return box;
  }

  function backInfo(ctx, { sentence = null } = {}) {
    const e = ctx.entry;
    const parts = [];
    if (sentence) {
      parts.push(h('div', { class: 'tl-back-sent' }, renderText(app, sentence.text, { src: sentence.meta }),
        h('button', { type: 'button', class: 'tl-btn tl-btn--icon tl-btn--tiny', title: L('Voorlezen', 'Read aloud'), onclick: () => (sentence.audio ? app.playExternal(`https://tatoeba.org/audio/download/${sentence.audio}`, sentence.text) : app.say(sentence.text)) }, icon('speaker')),
        sentence.tr ? h('div', { class: 'tl-ex-en', lang: 'en' }, sentence.tr) : null));
    }
    const fl = formsLine(e);
    parts.push(h('p', { class: 'tl-back-word' }, h('strong', { lang: 'nl' }, e.art && e.pos === 'noun' ? `${e.art} ${e.lemma || e.nl}` : e.nl), e.tr ? ` — ${e.tr}` : '', fl && fl !== e.nl ? h('span', { class: 'tl-muted' }, ` · ${fl}`) : null));
    if (e.memory || e.funny) parts.push(h('p', { class: 'tl-memory' }, e.memory, e.memory && e.funny ? ' · ' : '', e.funny));
    parts.push(h('div', { class: 'tl-row' },
      btn([icon('speaker'), ' ', L('Luister', 'Listen')], () => app.say(e.lemma || e.nl), 'tl-btn--small tl-btn--quiet'),
      btn([icon('edit'), ' ', L('Bewerk', 'Edit')], () => app.editEntry(app.bank.get(e.id)), 'tl-btn--small tl-btn--quiet')));
    return parts;
  }

  function nextButton() {
    const b = btn(LH('Volgende', 'Next'), next, 'tl-btn--primary tl-next');
    setKeys((e) => { if (e.key === 'Enter' && !e.isComposing && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); next(); } });
    setTimeout(() => b.focus(), 30);
    return b;
  }

  // ---- card types ----------------------------------------------------------------------------------

  function gapCard(ctx) {
    const { entry, gap, card, de } = ctx;
    const hint = entry.tr || de?.g?.[0] || '';
    const formHint = gap.code && gap.code !== 'word' && gap.code !== 'inf' ? CODE_NAMES[gap.code]?.[app.lang()] : '';
    card.append(
      h('p', { class: 'tl-q-sent', lang: 'nl' }, gapped(gap)),
      h('p', { class: 'tl-q-hint', lang: 'en' }, hint, formHint ? h('span', { class: 'tl-muted' }, ` · ${formHint}`) : null));
    const { form } = answerBox({
      placeholder: L('Typ het ontbrekende woord', 'Type the missing word'),
      onSubmit: async ({ given, guessed }) => {
        const lex = await app.dict.prepare([given, gap.answer]);
        const result = check({ expected: [gap.answer], given, lemma: de?.w || entry.lemma, kind: gap.code === 'word' ? 'word' : gap.code, lex, verb: de?.v });
        await grade(ctx, 'use', result, { guessed, card: 'gap', sentenceKey: gap.key });
        form.replaceWith(feedback(ctx, result, [...backInfo(ctx, { sentence: gap }), nextButton()]));
      },
    });
    card.append(form);
  }

  function gapped(gap) {
    const [a, b] = gap.gapped.split('___');
    return [a, h('span', { class: 'tl-gap' }, '…'), b];
  }

  function typeCard(ctx, type) {
    const { entry, card, de } = ctx;
    const hint = entry.tr || de?.g?.[0] || '';
    if (type === 'pic2nl') card.append(h('div', { class: 'tl-q-pic', dataset: { media: entry.img || entry.draw } }));
    append(card, h('p', { class: 'tl-q-prompt', lang: 'en' }, hint || '?'),
      entry.memory ? h('p', { class: 'tl-memory' }, entry.memory) : null,
      entry.pos === 'noun' ? h('p', { class: 'tl-muted' }, L('Met de of het ervoor.', 'With de or het in front.')) : null);
    if (type === 'pic2nl') app.fillMedia(card);
    const { form } = answerBox({
      placeholder: L('In het Nederlands', 'In Dutch'),
      onSubmit: async ({ given, guessed }) => {
        const target = entry.lemma || entry.nl;
        let g = given;
        let artResult = null;
        if (entry.pos === 'noun' && entry.art) {
          const m = norm(given).match(/^(de|het)\s+(.+)$/);
          if (m) { artResult = checkArticle(entry.art, m[1]); g = m[2]; }
          else if (norm(given)) artResult = { ok: false, type: 'article', expected: entry.art, given: '' };
        }
        const lex = await app.dict.prepare([g, target]);
        let result = check({ expected: [target, entry.nl], given: g, lemma: target, kind: 'word', lex });
        if (result.ok && artResult && !artResult.ok) result = { ...result, ok: false, type: 'article', expected: `${entry.art} ${target}`, nl: `Woord goed, lidwoord: ${entry.art} ${target}.`, en: `Word right, article: ${entry.art} ${target}.` };
        else if (result.ok && entry.pos === 'noun' && entry.art) result = { ...result, expected: `${entry.art} ${target}` };
        await grade(ctx, 'use', result, { guessed, card: type });
        if (artResult && entry.skills.artpl && !artResult.ok && result.type === 'article') await grade(ctx, 'artpl', { ok: false, type: 'article' }, { card: type });
        form.replaceWith(feedback(ctx, result, [...backInfo(ctx), nextButton()]));
      },
    });
    card.append(form);
  }

  function artCard(ctx) {
    const { entry, card } = ctx;
    const word = entry.lemma || entry.nl.replace(/^(de|het)\s+/i, '');
    let picked = null;
    let guessed = false;
    const plIn = entry.pl ? h('input', { class: 'tl-in', type: 'text', lang: 'nl', autocomplete: 'off', spellcheck: false, placeholder: L('meervoud', 'plural'), 'aria-label': L('Meervoud', 'Plural') }) : null;
    const artBtns = ['de', 'het'].map((a) => btn(a, () => { picked = a; artBtns.forEach((b) => b.classList.toggle('tl-on', b.textContent === a)); (plIn || submitBtn).focus(); }, 'tl-btn--big tl-btn--art'));
    const guessBtn = btn(LH('Ik gok', "I'm guessing"), () => { guessed = !guessed; guessBtn.classList.toggle('tl-on', guessed); }, 'tl-btn--small');
    const submitBtn = btn(LH('Controleer', 'Check'), () => submit(false), 'tl-btn--primary');
    const submit = async (dontKnow) => {
      if (!picked && !dontKnow) { artBtns[0].focus(); return; }
      const ar = dontKnow ? { ok: false, type: 'unknown' } : checkArticle(entry.art, picked);
      let pr = null;
      if (plIn) {
        const lex = await app.dict.prepare([plIn.value, entry.pl]);
        pr = check({ expected: entry.pl, given: dontKnow ? '' : plIn.value, lemma: word, kind: 'plural', lex });
      }
      const ok = ar.ok && (!pr || pr.ok);
      const result = {
        ok, type: !ar.ok ? (ar.type === 'unknown' ? 'unknown' : 'article') : pr && !pr.ok ? pr.type : 'ok',
        expected: `${entry.art} ${word}${entry.pl ? ` · de ${entry.pl}` : ''}`, given: `${picked || ''} ${plIn?.value || ''}`.trim(),
        nl: [!ar.ok ? `Lidwoord: ${entry.art} ${word}.` : '', pr && !pr.ok ? `Meervoud: ${pr.nl}` : ''].filter(Boolean).join(' '),
        en: [!ar.ok ? `Article: ${entry.art} ${word}.` : '', pr && !pr.ok ? `Plural: ${pr.en}` : ''].filter(Boolean).join(' '),
      };
      await grade(ctx, 'artpl', result, { guessed, card: 'artpl' });
      await app.bank.log({ kind: 'dehet', expected: entry.art, given: picked || '', guessed, nl: word });
      wrap.replaceWith(feedback(ctx, result, [...backInfo(ctx), nextButton()]));
    };
    const wrap = h('div', { class: 'tl-artcard' },
      h('p', { class: 'tl-q-word', lang: 'nl' }, word),
      h('div', { class: 'tl-row tl-row--center' }, artBtns),
      plIn ? h('div', { class: 'tl-row tl-row--center' }, h('span', {}, 'de '), plIn) : null,
      h('div', { class: 'tl-row tl-row--center' }, submitBtn, guessBtn, btn(LH('Weet ik niet', "Don't know"), () => submit(true), 'tl-btn--small tl-btn--quiet')),
      h('p', { class: 'tl-keys' }, L('Toetsen: D = de, H = het, Enter = controleer', 'Keys: D = de, H = het, Enter = check')));
    if (plIn) plIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(false); } });
    setKeys((e) => {
      if (e.target === plIn) return;
      if (e.key === 'd' || e.key === 'D') artBtns[0].click();
      else if (e.key === 'h' || e.key === 'H') artBtns[1].click();
      else if (e.key === 'Enter' && picked) { e.preventDefault(); submit(false); }
    });
    card.append(wrap);
  }

  function formsCard(ctx) {
    const { entry, card, de, sentences, formCodes } = ctx;
    const vf = entry.vf || {};
    const inf = entry.lemma || entry.nl;
    // a sentence with a past form or participle, with the infinitive as the hint
    const wanted = new Set(['pp', 'past', 'pastPl', 'pres3']);
    const only = Object.fromEntries(Object.entries(formCodes).filter(([, c]) => wanted.has(c)));
    const g = Object.keys(only).length ? pickGap({ ...entry, nl: '', lemma: '' }, sentences, only) : null;
    if (g && wanted.has(g.code)) {
      card.append(h('p', { class: 'tl-q-sent', lang: 'nl' }, gapped(g)),
        h('p', { class: 'tl-q-hint' }, h('span', { lang: 'nl' }, `(${inf})`), ' ', h('span', { class: 'tl-muted' }, CODE_NAMES[g.code]?.[app.lang()] || '')));
      const { form } = answerBox({
        placeholder: L('Juiste vorm', 'Right form'),
        onSubmit: async ({ given, guessed }) => {
          const lex = await app.dict.prepare([given, g.answer]);
          const result = check({ expected: [g.answer], given, lemma: inf, kind: g.code, lex, verb: de?.v });
          await grade(ctx, 'forms', result, { guessed, card: 'forms-gap', sentenceKey: g.key });
          form.replaceWith(feedback(ctx, result, [...backInfo(ctx, { sentence: g }), nextButton()]));
        },
      });
      card.append(form);
      return;
    }
    // no sentence: the principal parts
    const aux = vf.aux === 'z' ? 'is' : vf.aux === 'hz' ? 'is/heeft' : 'heeft';
    const psIn = h('input', { class: 'tl-in', lang: 'nl', autocomplete: 'off', spellcheck: false, 'aria-label': L('verleden tijd', 'past tense') });
    const ppIn = h('input', { class: 'tl-in', lang: 'nl', autocomplete: 'off', spellcheck: false, 'aria-label': L('voltooid deelwoord', 'past participle') });
    let guessed = false;
    const guessBtn = btn(LH('Ik gok', "I'm guessing"), () => { guessed = !guessed; guessBtn.classList.toggle('tl-on', guessed); }, 'tl-btn--small');
    const submit = async (dontKnow) => {
      const lex = await app.dict.prepare([psIn.value, ppIn.value, vf.ps, vf.pp]);
      const r1 = vf.ps ? check({ expected: [vf.ps], given: dontKnow ? '' : psIn.value, lemma: inf, kind: 'past', lex, verb: de?.v }) : { ok: true };
      const r2 = vf.pp ? check({ expected: [vf.pp], given: dontKnow ? '' : ppIn.value, lemma: inf, kind: 'pp', lex, verb: de?.v }) : { ok: true };
      const bad = !r1.ok ? r1 : !r2.ok ? r2 : null;
      const result = bad ? { ...bad, expected: `${inf} – ${vf.ps} – ${aux} ${vf.pp}`, nl: [r1.ok ? '' : r1.nl, r2.ok ? '' : r2.nl].filter(Boolean).join(' '), en: [r1.ok ? '' : r1.en, r2.ok ? '' : r2.en].filter(Boolean).join(' ') } : { ok: true, type: 'ok', expected: `${inf} – ${vf.ps} – ${aux} ${vf.pp}` };
      await grade(ctx, 'forms', result, { guessed, card: 'forms-table' });
      wrap.replaceWith(feedback(ctx, result, [...backInfo(ctx), nextButton()]));
    };
    const wrap = h('form', { class: 'tl-formscard', onsubmit: (e) => { e.preventDefault(); submit(false); } },
      h('p', { class: 'tl-q-word', lang: 'nl' }, inf, h('small', { class: 'tl-muted', lang: 'en' }, entry.tr ? ` — ${entry.tr}` : '')),
      h('div', { class: 'tl-formgrid' },
        h('label', {}, L('gisteren: ik …', 'yesterday: ik …'), psIn),
        h('label', {}, L(`ik ${aux} …`, `ik ${aux} …`), ppIn)),
      h('div', { class: 'tl-row' }, btn(LH('Controleer', 'Check'), null, 'tl-btn--primary', { type: 'submit' }), guessBtn, btn(LH('Weet ik niet', "Don't know"), () => submit(true), 'tl-btn--small tl-btn--quiet')));
    card.append(wrap);
    setTimeout(() => psIn.focus(), 30);
  }

  function earCard(ctx) {
    const { entry, card, de } = ctx;
    const word = entry.lemma || entry.nl;
    const play = () => (de?.au?.length && app.bank.settings.audio.external ? app.playExternal(commonsMp3(de.au[0]), word) : app.say(word));
    card.append(h('p', { class: 'tl-q-prompt' }, LH('Luister en typ wat je hoort', 'Listen and type what you hear')),
      h('div', { class: 'tl-row tl-row--center' },
        btn([icon('speaker', 28)], play, 'tl-btn--big tl-btn--round', { 'aria-label': L('Speel af', 'Play') }),
        btn(L('langzaam', 'slow'), () => app.say(word, { rate: 0.7 }), 'tl-btn--small tl-btn--quiet')));
    setTimeout(play, 250);
    const { form } = answerBox({
      placeholder: L('Wat hoor je?', 'What do you hear?'),
      onSubmit: async ({ given, guessed }) => {
        const lex = await app.dict.prepare([given, word]);
        const result = check({ expected: [word, entry.nl], given: given.replace(/^(de|het)\s+/i, ''), lemma: word, kind: 'word', lex });
        await grade(ctx, 'ear', result, { guessed, card: 'ear' });
        form.replaceWith(feedback(ctx, result, [...backInfo(ctx), nextButton()]));
      },
    });
    card.append(form);
  }

  // meaning: see (and hear) the Dutch, think, then rate yourself
  function selfCard(ctx) {
    const { entry, card, de } = ctx;
    const ctxSent = entry.ctx?.[0]?.text;
    append(card,
      h('p', { class: 'tl-q-word', lang: 'nl' }, entry.art && entry.pos === 'noun' ? h('span', { class: ['tl-art', `tl-art--${entry.art === 'de/het' ? 'dh' : entry.art}`] }, entry.art) : null, ' ', entry.lemma || entry.nl,
        h('button', { type: 'button', class: 'tl-btn tl-btn--icon tl-btn--quiet', 'aria-label': L('Luister', 'Listen'), onclick: () => app.say(entry.lemma || entry.nl) }, icon('speaker'))),
      ctxSent ? h('p', { class: 'tl-q-ctx' }, renderText(app, ctxSent, { layers: {}, cls: 'tl-plain' })) : null,
      h('p', { class: 'tl-muted tl-center' }, L('Wat betekent het? Denk eerst, kijk dan.', 'What does it mean? Think first, then look.')));
    const show = btn(LH('Toon antwoord', 'Show answer'), reveal, 'tl-btn--primary');
    const row = h('div', { class: 'tl-row tl-row--center' }, show);
    card.append(row);
    setKeys((e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); reveal(); } });
    setTimeout(() => show.focus(), 30);
    function reveal() {
      const c = app.bank.get(entry.id).skills.meaning;
      const pv = preview(c, Date.now(), { retention: app.bank.settings.retention });
      const rate = async (g) => {
        await grade(ctx, 'meaning', null, { selfGrade: g, card: 'nl2mean' });
        next();
      };
      const labels = [[AGAIN, L('Fout', 'Wrong'), '1'], [HARD, L('Moeilijk', 'Hard'), '2'], [GOOD, L('Goed', 'Good'), '3'], [EASY, L('Makkelijk', 'Easy'), '4']];
      row.replaceWith(h('div', { class: 'tl-back' },
        h('p', { class: 'tl-answer-big', lang: 'en' }, entry.tr || de?.g?.slice(0, 2).join('; ') || '—'),
        ...backInfo(ctx).slice(0, -1),
        h('div', { class: 'tl-rate' }, labels.map(([g, label, key], i) => btn([h('span', {}, label), h('small', {}, fmtInterval(pv[i]))], () => rate(g), ['tl-btn--rate', `tl-rate-${g}`], { title: `${label} (${key})` })))));
      setKeys((e) => { const n = Number(e.key); if (n >= 1 && n <= 4) { e.preventDefault(); rate(n); } });
    }
  }

  // ---- end -------------------------------------------------------------------------------------------

  function finish(stopped) {
    const res = session.results;
    const right = res.filter((r) => r.ok && !r.guessed).length;
    const guessedRight = res.filter((r) => r.ok && r.guessed).length;
    const wrong = res.filter((r) => !r.ok);
    const byType = {};
    for (const r of wrong) byType[r.type] = (byType[r.type] || 0) + 1;
    if (!stopped || session.i >= session.queue.length) localStorage.removeItem(SESSION_KEY);
    setKeys(null);
    clear(el).append(h('div', { class: 'tl-card' },
      h('h2', { class: 'tl-h2' }, stopped ? LH('Gestopt — je antwoorden zijn bewaard', 'Stopped — your answers are saved') : LH('Klaar!', 'Done!')),
      res.length ? h('p', { class: 'tl-summary' },
        L(`${right} goed`, `${right} right`), guessedRight ? L(` · ${guessedRight} goed gegokt (telt nog niet als gekend)`, ` · ${guessedRight} right guesses (not counted as known yet)`) : '',
        L(` · ${wrong.length} nog niet`, ` · ${wrong.length} not yet`)) : h('p', {}, L('Nog geen antwoorden.', 'No answers yet.')),
      Object.keys(byType).length ? h('p', {}, L('Soort fouten: ', 'Kinds of errors: '), Object.entries(byType).map(([t, n]) => h('span', { class: ['tl-badge', `tl-err-${t}`] }, `${ERROR_TYPES[t]?.[app.lang()] || t} ${n}`))) : null,
      wrong.length ? h('ul', { class: 'tl-wronglist' }, wrong.slice(0, 12).map((r) => h('li', {}, h('strong', { lang: 'nl' }, r.expected || r.nl), r.given ? h('span', { class: 'tl-muted' }, ` (${L('jij', 'you')}: ${r.given})`) : null))) : null,
      h('div', { class: 'tl-row' },
        stopped && session.i < session.queue.length ? btn(L('Verder', 'Continue'), () => renderCard(), 'tl-btn--primary') : null,
        btn(L('Naar vandaag', 'Back to today'), () => app.go('vandaag'), stopped ? '' : 'tl-btn--primary'))));
  }

  return { el, dispose: () => document.removeEventListener('keydown', onKey) };
}

function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}
function saveSession(s) {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* full */ }
}

// How many new skill cards were started today (for the daily limit).
function newToday(app) {
  const s = loadSession();
  return s && s.day === today() ? s.results.filter((r) => r.isNew).length : 0;
}

export function hasOpenSession() {
  const s = loadSession();
  return !!(s && s.day === today() && s.i < s.queue.length && s.i > 0);
}

export { hash, answerKey };
