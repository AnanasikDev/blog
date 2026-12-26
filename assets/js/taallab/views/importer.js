// Taallab — import: file or pasted text → preview with field mapping → check (typos, articles, forms, duplicates)
// → import. Nothing is saved before the last step; every suggested fix is accepted or rejected by you.

import { h, btn, clear, icon, toast } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { parseFile, guessMapping, toCandidates, englishScore, makeDutchScore, ROLES, cellText } from '../core/importers.js';
import { validate, applyFixes, ISSUE_TYPES } from '../core/validate.js';
import { makeEntry, newId, importKeyFor } from '../core/model.js';
import { readApkg, apkgToParsed, cardToState } from '../apkg.js';
import { unzipSync, strFromU8 } from '../vendor/fflate.js';

export function importView(app) {
  const el = h('div', { class: 'tl-import' });
  let parsed = null, roles = [], source = '', cands = [], issues = [], accepted = new Set(), target = { list: 'main', newName: '', mode: 'review' };

  step1();

  function step1() {
    const area = h('textarea', { class: 'tl-in tl-area', rows: 6, placeholder: L('…of plak hier een lijst, bv.\nde hond = dog\nhet aanrecht - worktop', '…or paste a list here, e.g.\nde hond = dog'), lang: 'nl' });
    const drop = h('label', { class: 'tl-drop' },
      icon('upload', 28),
      h('strong', {}, L('Kies een bestand of sleep het hierheen', 'Choose a file or drop it here')),
      h('span', { class: 'tl-muted' }, '.txt .md .csv .tsv · Anki .txt / .apkg · Obsidian .zip'),
      h('input', { type: 'file', accept: '.txt,.md,.csv,.tsv,.apkg,.colpkg,.zip', onchange: (e) => e.target.files[0] && loadFile(e.target.files[0]) }));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('tl-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('tl-over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('tl-over'); const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
    clear(el).append(
      h('p', {}, L('Je gegevens blijven in deze browser. Eerst zie je een voorbeeld; er wordt niets opgeslagen voordat je op Importeer klikt.', 'Your data stays in this browser. You see a preview first; nothing is saved until you click Import.')),
      drop, area,
      h('div', { class: 'tl-row' }, btn(L('Volgende', 'Next'), () => { if (area.value.trim()) { source = 'geplakt'; setParsed(parseFile('paste.txt', area.value)); } }, 'tl-btn--primary')),
      h('details', { class: 'tl-help' }, h('summary', {}, L('Hoe exporteer ik uit Anki?', 'How do I export from Anki?')),
        h('p', {}, L('Anki → Bestand → Exporteren → “Notities als platte tekst” (met “unieke ID” en “tags” aan) of “Anki-pakket (.apkg)”. Een .apkg neemt ook audio, plaatjes en je herhaalstand mee.', 'Anki → File → Export → “Notes in Plain Text” (with unique identifier and tags) or “Anki Deck Package (.apkg)”. An .apkg also brings audio, images and your review state.'))));
  }

  async function loadFile(file) {
    source = file.name;
    clear(el).append(h('p', {}, L('Lezen…', 'Reading…')));
    try {
      if (/\.(apkg|colpkg)$/i.test(file.name)) {
        el.append(h('p', { class: 'tl-muted' }, L('Anki-pakket: SQLite-lezer laden (±700 KB, van deze site)…', 'Anki package: loading the SQLite reader (±700 KB, from this site)…')));
        const pkg = await readApkg(file, app.base);
        setParsed(apkgToParsed(pkg));
      } else if (/\.zip$/i.test(file.name)) {
        const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
        const rows = [];
        for (const [name, bytes] of Object.entries(files)) {
          if (!/\.md$/i.test(name) || name.includes('/.')) continue;
          const p = parseFile(name, strFromU8(bytes));
          const note = name.split('/').pop().replace(/\.md$/i, '');
          for (const r of p.rows) rows.push({ ...r, tags: [...(r.tags || []), `obsidian::${note.replace(/\s+/g, '_')}`] });
        }
        setParsed({ format: 'obsidian', rows, header: null, html: false, columns: Math.max(0, ...rows.map((r) => r.cells.length)) });
      } else {
        setParsed(parseFile(file.name, await file.text()));
      }
    } catch (err) {
      console.error(err);
      clear(el).append(h('p', { class: 'tl-warn' }, L('Dit bestand kon ik niet lezen: ', 'Could not read this file: '), String(err.message || err)), btn(L('Terug', 'Back'), step1));
    }
  }

  async function setParsed(p) {
    parsed = p;
    if (!parsed.rows.length) { clear(el).append(h('p', { class: 'tl-warn' }, L('Geen regels gevonden.', 'No rows found.')), btn(L('Terug', 'Back'), step1)); return; }
    await app.dict.loadCore();
    roles = guessMapping(parsed, makeDutchScore((w) => !!app.dict.coreOf(w)), englishScore);
    step2();
  }

  function step2() {
    const sample = parsed.rows.slice(0, 8);
    const sels = roles.map((r, j) => {
      const s = h('select', { class: 'tl-in tl-in--small', 'aria-label': `${L('Kolom', 'Column')} ${j + 1}`, onchange: () => { roles[j] = s.value; preview(); } },
        Object.entries(ROLES).map(([k, v]) => h('option', { value: k }, v[app.lang()])));
      s.value = r;
      return s;
    });
    const prev = h('div', { class: 'tl-import-preview' });
    const listSel = h('select', { class: 'tl-in', onchange: () => { target.list = listSel.value; newName.hidden = listSel.value !== '+'; } },
      app.bank.lists.map((l) => h('option', { value: l.id }, l.name)), h('option', { value: '+' }, L('+ nieuwe lijst…', '+ new list…')));
    listSel.value = target.list;
    const newName = h('input', { class: 'tl-in', placeholder: L('naam van de lijst', 'list name'), hidden: true, value: source.replace(/\.[^.]+$/, ''), oninput: () => { target.newName = newName.value; } });
    target.newName = newName.value;
    const modeSel = h('select', { class: 'tl-in', onchange: () => { target.mode = modeSel.value; } },
      h('option', { value: 'review' }, L('herhalen in Taallab', 'review in Taallab')), h('option', { value: 'collect' }, L('alleen verzamelen (ik herhaal in Anki)', 'collect only (I review in Anki)')));
    modeSel.value = target.mode;

    function preview() {
      const cs = toCandidates({ ...parsed, rows: sample }, roles, source);
      clear(prev).append(h('table', { class: 'tl-table' },
        h('thead', {}, h('tr', {}, h('th', {}, L('Nederlands', 'Dutch')), h('th', {}, L('Vertaling', 'Translation')), h('th', {}, L('Notities', 'Notes')))),
        h('tbody', {}, cs.map((c) => h('tr', {}, h('td', { lang: 'nl' }, c.art ? `${c.art} ` : '', h('strong', {}, c.lemma)), h('td', {}, c.tr), h('td', { class: 'tl-muted tl-small' }, (c.notes || '').slice(0, 90)))))));
    }
    preview();

    clear(el).append(
      h('p', {}, h('strong', {}, source), ` · ${parsed.rows.length} ${L('regels', 'rows')}`, parsed.notetype ? ` · ${L('notitietype', 'note type')} “${parsed.notetype}”` : '',
        parsed.other ? h('span', { class: 'tl-warn' }, L(` · ${parsed.other} notities van een ander type overgeslagen`, ` · ${parsed.other} notes of another type skipped`)) : ''),
      h('h3', { class: 'tl-h3' }, LH('Wat staat in welke kolom?', 'Which column holds what?')),
      h('div', { class: 'tl-scroll' }, h('table', { class: 'tl-table tl-table--raw' },
        h('thead', {}, h('tr', {}, roles.map((_, j) => h('th', {}, parsed.header?.[j] ? h('div', { class: 'tl-muted tl-small' }, parsed.header[j]) : null, sels[j])))),
        h('tbody', {}, sample.map((r) => h('tr', {}, roles.map((_, j) => h('td', {}, h('div', { class: 'tl-cell' }, cellText(parsed, r.cells[j]).slice(0, 160))))))))),
      h('p', { class: 'tl-muted tl-small' }, L('“Nederlands = laatste regel”: voor kaarten waar het Nederlandse antwoord onderaan de achterkant staat; de rest gaat naar de notities.', '“Dutch = last line”: for cards with the Dutch answer at the end of the back; the rest goes to notes.')),
      h('h3', { class: 'tl-h3' }, LH('Zo wordt het', 'Result')), prev,
      h('div', { class: 'tl-grid2' }, h('label', { class: 'tl-field' }, h('span', { class: 'tl-field-l' }, L('In lijst', 'Into list')), listSel, newName),
        h('label', { class: 'tl-field' }, h('span', { class: 'tl-field-l' }, L('Deze lijst', 'This list')), modeSel)),
      h('div', { class: 'tl-row' }, btn(L('Terug', 'Back'), step1), btn(LH('Controleer', 'Check'), step3, 'tl-btn--primary')));
  }

  async function step3() {
    if (!roles.includes('nl') && !roles.includes('nlLast')) { toast(app.root, L('Kies welke kolom Nederlands is.', 'Choose the Dutch column.'), { error: true }); return; }
    clear(el).append(h('p', {}, L('Controleren met het woordenboek…', 'Checking with the dictionary…')), h('progress', { class: 'tl-progress-native' }));
    cands = toCandidates(parsed, roles, source);
    parsed.rows.forEach((r, i) => { const c = cands.find((x) => x.row === i); if (c) { c.card = r.card; c.revlog = r.revlog; c.sounds = r.sounds; c.images = r.images; c.deck = r.deck; } });
    try { issues = await validate(cands, app.dict, app.bank.all()); }
    catch (err) { console.error(err); issues = []; toast(app.root, L('Woordenboek niet bereikbaar: geen controle.', 'Dictionary unreachable: no checks.'), { error: true }); }
    accepted = new Set(issues.filter((i) => ['article', 'forms', 'plural'].includes(i.type) && false));
    renderIssues();
  }

  function renderIssues() {
    const byType = {};
    for (const is of issues) (byType[is.type] = byType[is.type] || []).push(is);
    const updates = cands.filter((c) => c.update).length;
    const box = h('div', {});
    for (const [type, list] of Object.entries(byType)) {
      const withFix = list.filter((i) => i.fix);
      box.append(h('details', { class: 'tl-issues', open: list.length <= 12 },
        h('summary', {}, h('strong', {}, ISSUE_TYPES[type][app.lang()]), ` (${list.length})`,
          withFix.length ? h('span', { class: 'tl-row tl-inline' },
            btn(L('alles accepteren', 'accept all'), (e) => { e.preventDefault(); withFix.forEach((i) => accepted.add(i)); renderIssues(); }, 'tl-btn--tiny'),
            btn(L('alles negeren', 'reject all'), (e) => { e.preventDefault(); withFix.forEach((i) => accepted.delete(i)); renderIssues(); }, 'tl-btn--tiny tl-btn--quiet')) : null),
        h('ul', { class: 'tl-issuelist' }, list.map((is) => h('li', { class: accepted.has(is) ? 'tl-acc' : '' },
          h('span', { lang: 'nl', class: 'tl-issue-word' }, cands[is.i].nl),
          h('span', {}, app.lang() === 'en' ? is.en : is.nl),
          is.alt?.length ? h('span', { class: 'tl-muted' }, L(' Of: ', ' Or: '), is.alt.join(', ')) : null,
          is.fix ? h('label', { class: 'tl-check' }, h('input', { type: 'checkbox', checked: accepted.has(is), onchange: (e) => { e.target.checked ? accepted.add(is) : accepted.delete(is); e.target.closest('li').classList.toggle('tl-acc', e.target.checked); } }), L(' accepteer', ' accept')) : null)))));
    }
    const n = cands.length;
    clear(el).append(
      h('p', {}, L(`${n} woorden gelezen`, `${n} entries read`), updates ? L(` · ${updates} staan er al (van een eerdere import) en worden bijgewerkt`, ` · ${updates} exist from an earlier import and will be updated`) : ''),
      issues.length ? h('p', {}, L('Suggesties. Niets verandert tenzij je het aanvinkt.', 'Suggestions. Nothing changes unless you tick it.')) : h('p', { class: 'tl-ok' }, icon('check'), L(' Geen opmerkingen.', ' No remarks.')),
      box,
      h('div', { class: 'tl-row' }, btn(L('Terug', 'Back'), step2), btn(LH(`Importeer ${n}`, `Import ${n}`), doImport, 'tl-btn--primary')));
  }

  async function doImport() {
    const final = applyFixes(cands, issues, accepted);
    let listId = target.list;
    if (listId === '+') {
      listId = 'l' + newId();
      await app.bank.saveLists([...app.bank.lists, { id: listId, name: target.newName || source, mode: target.mode }]);
    } else if (target.mode) {
      await app.bank.saveLists(app.bank.lists.map((l) => (l.id === listId ? { ...l, mode: target.mode } : l)));
    }
    const added = [], updated = [], previous = [];
    const merges = [];
    const media = parsed.media || {};
    for (const c of final) {
      if (c.skip) continue;
      const fields = {
        nl: c.nl, lemma: c.lemma, tr: c.tr, notes: c.notes, art: c.art || '', pl: c.pl || '',
        pos: c.pos || '', tags: c.tags, source, importKey: c.importKey || importKeyFor(source, c), list: listId,
      };
      if (c.vf) fields.vf = c.vf;
      // Anki notes keep their original fields, so an export can update those notes in Anki (same GUID, same note type)
      const row = parsed.rows[c.row];
      const notetype = parsed.notetype || parsed.meta?.notetype || row?.notetype || '';
      if (c.guid && row && notetype) {
        fields.anki = { guid: c.guid, notetype, cols: parsed.header || null, cells: row.cells.slice(), roles: roles.slice(), nl0: cands.find((x) => x.row === c.row)?.nl || c.nl, html: !!parsed.html };
      }
      if (c.ex) fields.ctx = [{ text: c.ex, src: { type: 'import', title: source }, added: Date.now() }];
      if (c.update) {
        const old = app.bank.get(c.update);
        previous.push(structuredClone(old));
        const e = { ...old, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length))) };
        e.ctx = [...(old.ctx || []), ...(fields.ctx || []).filter((x) => !(old.ctx || []).some((o) => o.text === x.text))];
        updated.push(e);
        continue;
      }
      if (c.mergeInto) { merges.push([c.mergeInto, fields]); continue; }
      const e = makeEntry(fields);
      // Anki review state → the meaning skill (the skill Anki cards train)
      const stt = c.card && parsed.crt ? cardToState(c.card, parsed.crt) : null;
      if (stt) e.skills.meaning = stt;
      if (c.sounds?.[0] && media[c.sounds[0]]) e.audio = await app.bank.putMedia(media[c.sounds[0]], c.sounds[0]);
      if (c.images?.[0] && media[c.images[0]]) e.img = await app.bank.putMedia(media[c.images[0]], c.images[0]);
      added.push(e);
    }
    for (const [id, fields] of merges) {
      const old = app.bank.get(id);
      previous.push(structuredClone(old));
      updated.push({ ...old, tr: old.tr || fields.tr, notes: [old.notes, fields.notes].filter(Boolean).join('\n'), tags: [...new Set([...(old.tags || []), ...(fields.tags || [])])] });
    }
    await app.bank.saveMany([...added, ...updated]);
    // Anki history into the log (for progress charts)
    const hist = [];
    for (const c of final) if (c.revlog?.length) for (const r of c.revlog) hist.push({ t: r.t, kind: 'anki', ease: r.ease, nl: c.nl });
    for (const r of hist) await app.bank.log(r);
    app.persistStorage();
    const undo = async () => {
      await app.bank.purge(added.map((e) => e.id));
      if (previous.length) await app.bank.saveMany(previous);
      toast(app.root, L('Import ongedaan gemaakt.', 'Import undone.'));
      step1();
    };
    clear(el).append(h('div', { class: 'tl-card tl-ok-card' },
      h('h3', { class: 'tl-h3' }, icon('check'), L(' Klaar', ' Done')),
      h('p', {}, L(`${added.length} nieuw, ${updated.length} bijgewerkt.`, `${added.length} new, ${updated.length} updated.`), hist.length ? L(` ${hist.length} herhalingen uit Anki meegenomen.`, ` ${hist.length} Anki reviews kept.`) : ''),
      h('div', { class: 'tl-row' }, btn(L('Bekijk woorden', 'View words'), () => app.go('woorden'), 'tl-btn--primary'), btn([icon('undo', 14), L(' Ongedaan maken', ' Undo')], undo), btn(L('Nog een import', 'Import more'), step1, 'tl-btn--quiet'))));
  }

  return el;
}
