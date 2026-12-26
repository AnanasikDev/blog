// Taallab — editing one entry. Every field can be changed; nothing is checked except that Dutch is not empty.

import { h, btn, sheet, toast, icon } from './dom.js';
import { L } from './i18n.js';
import { KINDS, SKILLS, makeEntry } from '../core/model.js';
import { strength } from '../core/fsrs.js';
import { vfFromDict } from '../core/validate.js';
import { renderText } from './words.js';

const KIND_L = { word: ['woord', 'word'], chunk: ['woordgroep', 'chunk'], reaction: ['reactie', 'reaction'], sentence: ['zin', 'sentence'] };
const POS = [['', '—'], ['noun', 'zelfstandig nw.'], ['verb', 'werkwoord'], ['adj', 'bijv. nw.'], ['adv', 'bijwoord'], ['prep', 'voorzetsel'], ['pron', 'voornaamwoord'], ['conj', 'voegwoord'], ['intj', 'tussenwerpsel'], ['num', 'telwoord']];
const EMOTIONS = ['', '😀', '😂', '😍', '😮', '😢', '😡', '😬', '🤔', '😴', '🤢'];

export function strengthBars(app, e) {
  const now = Date.now();
  return h('span', { class: 'tl-sbars' }, Object.keys(SKILLS).map((s) => {
    const c = e.skills?.[s];
    if (!c) return h('span', { class: 'tl-sbar tl-sbar--na', title: `${SKILLS[s][app.lang()]}: —` });
    const r = strength(c, now);
    const lvl = r == null ? 'new' : r > 0.85 ? 'hi' : r > 0.6 ? 'mid' : 'lo';
    return h('span', { class: ['tl-sbar', `tl-sbar--${lvl}`], title: `${SKILLS[s][app.lang()]}: ${r == null ? L('nieuw', 'new') : Math.round(r * 100) + '%'}` },
      h('span', { class: 'tl-sbar-fill', style: { height: `${r == null ? 8 : Math.max(10, r * 100)}%` } }));
  }));
}

export function openEditor(app, entryOrFields) {
  const isNew = !entryOrFields.id || !app.bank.get(entryOrFields.id);
  const e = isNew ? makeEntry(entryOrFields) : structuredClone(app.bank.get(entryOrFields.id));
  const f = {};
  const field = (key, label, input) => { f[key] = input; return h('label', { class: 'tl-field' }, h('span', { class: 'tl-field-l' }, label), input); };
  const text = (key, v, attrs = {}) => h('input', { class: 'tl-in', type: 'text', value: v ?? '', ...attrs });
  const select = (opts, v) => { const s = h('select', { class: 'tl-in' }, opts.map(([val, lab]) => h('option', { value: val }, lab))); s.value = v ?? ''; return s; };
  const area = (v, rows = 2) => h('textarea', { class: 'tl-in', rows }, v ?? '');

  const vf = e.vf || {};
  const ctxBox = h('div', { class: 'tl-ctxlist' });
  const renderCtx = () => {
    ctxBox.replaceChildren(...(e.ctx || []).map((c, i) => h('div', { class: 'tl-ctxitem' },
      h('textarea', { class: 'tl-in', rows: 2, lang: 'nl', oninput: (ev) => { e.ctx[i].text = ev.target.value; } }, c.text),
      h('div', { class: 'tl-ctxmeta' },
        c.src?.title ? h('span', { class: 'tl-muted' }, c.src.title) : null,
        c.added ? h('span', { class: 'tl-muted' }, new Date(c.added).toLocaleDateString()) : null,
        btn(icon('trash', 14), () => { e.ctx.splice(i, 1); renderCtx(); }, 'tl-btn--tiny tl-btn--quiet', { 'aria-label': L('Verwijder zin', 'Remove sentence') })))),
    btn([icon('plus', 14), L(' zin toevoegen', ' add sentence')], () => { e.ctx = [...(e.ctx || []), { text: '', src: { type: 'manual' }, added: Date.now() }]; renderCtx(); }, 'tl-btn--tiny'));
  };
  renderCtx();

  const listSel = select(app.bank.lists.map((l) => [l.id, l.name]), e.list);
  const skillsView = h('div', { class: 'tl-skillsview' }, Object.keys(SKILLS).map((s) => {
    const c = e.skills?.[s];
    if (!c) return null;
    const r = strength(c);
    return h('div', { class: 'tl-skillrow' }, h('span', {}, SKILLS[s][app.lang()]),
      h('span', { class: 'tl-muted' }, c.st === 0 ? L('nieuw', 'new') : `${Math.round((r || 0) * 100)}% · ${L('volgende', 'next')}: ${new Date(c.due).toLocaleDateString()}`),
      c.reps ? h('span', { class: 'tl-muted' }, ` · ${c.reps}× · ${c.lapses} ${L('keer vergeten', 'lapses')}`) : null);
  }));

  const body = h('form', { class: 'tl-editor', onsubmit: (ev) => { ev.preventDefault(); save(); } },
    h('div', { class: 'tl-grid2' },
      field('nl', L('Nederlands', 'Dutch'), text('nl', e.nl, { lang: 'nl', required: true, autofocus: true })),
      field('tr', L('Vertaling (elke taal)', 'Translation (any language)'), text('tr', e.tr)),
      field('kind', L('Soort', 'Kind'), select(KINDS.map((k) => [k, KIND_L[k][app.lang() === 'en' ? 1 : 0]]), e.kind)),
      field('pos', L('Woordsoort', 'Word type'), select(POS, e.pos)),
      field('art', 'de / het', select([['', '—'], ['de', 'de'], ['het', 'het'], ['de/het', 'de/het']], e.art)),
      field('pl', L('Meervoud', 'Plural'), text('pl', e.pl, { lang: 'nl' })),
      field('dim', L('Verkleinwoord', 'Diminutive'), text('dim', e.dim, { lang: 'nl' })),
      field('list', L('Lijst', 'List'), listSel)),
    h('fieldset', { class: 'tl-fs' }, h('legend', {}, L('Werkwoord', 'Verb')),
      h('div', { class: 'tl-grid4' },
        field('p3', L('hij (nu)', 'he (now)'), text('p3', vf.p3, { lang: 'nl' })),
        field('ps', L('verleden tijd', 'past'), text('ps', vf.ps, { lang: 'nl' })),
        field('aux', L('hulpww.', 'auxiliary'), select([['h', 'heeft'], ['z', 'is'], ['hz', 'is/heeft']], vf.aux || 'h')),
        field('pp', L('voltooid deelwoord', 'past participle'), text('pp', vf.pp, { lang: 'nl' })))),
    h('div', { class: 'tl-field' }, h('span', { class: 'tl-field-l' }, L('Context: waar kwam je het tegen?', 'Context: where did you meet it?')), ctxBox),
    field('own', L('Eigen zinnen (één per regel)', 'Own sentences (one per line)'), area((e.own || []).join('\n'), 2)),
    h('div', { class: 'tl-grid2' },
      field('memory', L('Herinnering: waar kwam ik dit tegen?', 'Memory hook'), area(e.memory)),
      field('funny', L('Grappige zin', 'Funny sentence'), area(e.funny)),
      field('emotion', L('Gevoel', 'Emotion'), select(EMOTIONS.map((x) => [x, x || '—']), e.emotion)),
      field('tags', L('Tags (spatie ertussen)', 'Tags (space separated)'), text('tags', (e.tags || []).join(' ')))),
    field('notes', L('Notities', 'Notes'), area(e.notes, 3)),
    h('p', { class: 'tl-muted tl-small' }, e.source ? `${L('Bron', 'Source')}: ${e.source} · ` : '', `${L('Toegevoegd', 'Added')}: ${new Date(e.created).toLocaleString()}`),
    isNew ? null : h('details', {}, h('summary', {}, L('Sterkte per vaardigheid', 'Strength per skill')), skillsView),
    h('div', { class: 'tl-row tl-row--between tl-sticky-actions' },
      h('div', { class: 'tl-row' },
        btn(L('Aanvullen uit woordenboek', 'Fill from dictionary'), fill, 'tl-btn--small tl-btn--quiet'),
        !isNew ? btn([icon('trash', 14), L(' Verwijder', ' Delete')], remove, 'tl-btn--small tl-btn--quiet') : null),
      btn(L('Opslaan', 'Save'), null, 'tl-btn--primary', { type: 'submit' })));

  const s = sheet(app.root, { title: isNew ? L('Nieuw woord', 'New entry') : e.nl, body, wide: true });

  async function fill() {
    const word = (f.nl.value || '').replace(/^(de|het)\s+/i, '').trim();
    const es = await app.dict.entries(word);
    if (!es.length) { toast(app.root, L('Niet in het woordenboek.', 'Not in the dictionary.')); return; }
    const noun = es.find((x) => x.p === 'noun'), verb = es.find((x) => x.p === 'verb');
    const changes = [];
    const set = (input, v, label) => { if (v && !input.value) { input.value = v; changes.push(label); } };
    const d = noun || verb || es[0];
    if (!f.pos.value) { f.pos.value = d.p; changes.push(L('woordsoort', 'word type')); }
    if (noun) { set(f.art, noun.a, 'de/het'); set(f.pl, noun.pl?.[0], L('meervoud', 'plural')); set(f.dim, noun.dim?.[0], L('verkleinwoord', 'diminutive')); }
    if (verb?.v) { const v = vfFromDict(verb.v); set(f.p3, v.p3, 'hij-vorm'); set(f.ps, v.ps, L('verleden tijd', 'past')); set(f.pp, v.pp, L('deelwoord', 'participle')); if (changes.length) f.aux.value = v.aux; }
    set(f.tr, (d.g || []).slice(0, 2).join('; ').slice(0, 120), L('vertaling', 'translation'));
    toast(app.root, changes.length ? L(`Ingevuld (lege velden): ${changes.join(', ')}. Nog niet opgeslagen.`, `Filled empty fields: ${changes.join(', ')}. Not saved yet.`) : L('Niets aan te vullen.', 'Nothing to fill.'));
  }

  async function save() {
    const nl = f.nl.value.trim();
    if (!nl) { f.nl.focus(); return; }
    e.nl = nl;
    e.lemma = nl.replace(/^(de|het)\s+/i, '').trim();
    for (const k of ['tr', 'kind', 'pos', 'art', 'pl', 'dim', 'memory', 'funny', 'emotion', 'notes']) e[k] = f[k].value.trim?.() ?? f[k].value;
    e.list = listSel.value;
    e.tags = f.tags.value.split(/\s+/).filter(Boolean);
    e.own = f.own.value.split('\n').map((x) => x.trim()).filter(Boolean);
    e.ctx = (e.ctx || []).filter((c) => c.text && c.text.trim());
    const v = { ...(e.vf || {}), p3: f.p3.value.trim(), ps: f.ps.value.trim(), pp: f.pp.value.trim(), aux: f.aux.value };
    e.vf = v.p3 || v.ps || v.pp || e.vf ? v : null;
    await app.bank.save(e);
    app.persistStorage();
    s.close();
    toast(app.root, L('Opgeslagen.', 'Saved.'));
  }

  async function remove() {
    const undo = await app.bank.remove([e.id]);
    s.close();
    toast(app.root, L('Verwijderd (in de prullenbak).', 'Deleted (in the trash).'), { action: undo, label: L('Ongedaan maken', 'Undo') });
  }
  void renderText;
  return s;
}
