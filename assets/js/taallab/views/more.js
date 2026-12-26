// Taallab — "Meer": import, export, backup, settings, sources. Everything about where your data lives is here.

import { h, btn, clear, icon, download, pickFile, isoDate, ago, toast, ask } from '../ui/dom.js';
import { L, LH, setLang } from '../ui/i18n.js';
import { importView } from './importer.js';
import { toTxt, toMarkdown, toCSV, toAnkiTxt, toAnkiOriginal } from '../core/exporters.js';
import { FILTERS } from '../core/model.js';
import { makeBackup, readBackup, restoreBackup } from '../backup.js';
import { LAYERS } from '../ui/words.js';
import { dutchVoices, hasTts, EXTERNAL_HOSTS } from '../audio.js';
import { externalLinks } from '../ui/dictpanel.js';
import { buildReport } from '../core/attempts.js';
import { reviewExport, CHECK } from '../core/items.js';
import * as db from '../store/db.js';

const LAYER_HINTS = {
  dehet: ['de: blauwe lijn, het: dubbele oranje lijn', 'de: blue line, het: double orange line'],
  verbs: ['werkwoorden met een groen kader; losse deeltjes gestippeld', 'verbs in a green box; separated particles dashed'],
  status: ['nieuw: geel vlak, leer ik: streepjes, ken ik: niets', 'new: yellow band, learning: hatching, known: nothing'],
  pos: ['klein label boven elk woord (zn, ww, bn …)', 'small label above every word (noun, verb, adj …)'],
};

const TABS = [
  ['import', 'Importeren', 'Import'],
  ['export', 'Exporteren', 'Export'],
  ['backup', 'Back-up', 'Backup'],
  ['log', 'Leerlog', 'Learning log'],
  ['check', 'Controle', 'Check'],
  ['settings', 'Instellingen', 'Settings'],
  ['about', 'Over & bronnen', 'About & sources'],
];

export function moreView(app, params = {}) {
  const el = h('section', { class: 'tl-view tl-more' });
  let tab = TABS.some((t) => t[0] === params.tab) ? params.tab : 'backup';
  const bar = h('div', { class: 'tl-subtabs', role: 'tablist' });
  const body = h('div', { class: 'tl-more-body' });
  el.append(bar, body);
  let disposeTab = null;

  function show(t) {
    tab = t;
    disposeTab && disposeTab();
    disposeTab = null;
    clear(bar).append(...TABS.map(([id, nl, en]) => h('button', {
      type: 'button', role: 'tab', class: ['tl-subtab', id === tab && 'is-on'], 'aria-selected': String(id === tab), onclick: () => show(id),
    }, L(nl, en))));
    const v = { import: () => importView(app), export: exportTab, backup: backupTab, settings: settingsTab, about: aboutTab, log: logTab, check: checkTab }[t]();
    clear(body).append(v.el || v);
    disposeTab = v.dispose || null;
  }

  // ---- export ---------------------------------------------------------------------------------------------
  function exportTab() {
    const box = h('div', { class: 'tl-stack' });
    const ids = params.tab === 'export' && params.ids ? new Set(params.ids) : null;
    const scope = h('select', { class: 'tl-in' },
      ids ? h('option', { value: 'sel' }, L(`selectie (${ids.size})`, `selection (${ids.size})`)) : null,
      h('option', { value: 'all' }, L('alle woorden', 'all words')),
      app.bank.lists.map((l) => h('option', { value: 'list:' + l.id }, `${L('lijst', 'list')}: ${l.name}${l.mode === 'collect' ? L(' (verzamelen voor Anki)', ' (collect for Anki)') : ''}`)),
      Object.entries(FILTERS).filter(([k]) => k !== 'all').map(([k, f]) => h('option', { value: 'f:' + k }, `${L('filter', 'filter')}: ${L(f.nl, f.en)}`)));
    const count = h('span', { class: 'tl-muted' });
    const pick = () => {
      const v = scope.value;
      const all = app.bank.all();
      if (v === 'sel') return all.filter((e) => ids.has(e.id));
      if (v.startsWith('list:')) return all.filter((e) => e.list === v.slice(5));
      if (v.startsWith('f:')) return all.filter((e) => FILTERS[v.slice(2)].test(e));
      return all;
    };
    const upd = () => { count.textContent = L(` ${pick().length} woorden`, ` ${pick().length} words`); };
    scope.addEventListener('change', upd);
    upd();
    const name = (ext) => `taallab-${isoDate()}.${ext}`;
    const need = (list) => { if (!list.length) { toast(app.root, L('Geen woorden in deze keuze.', 'No words in this selection.'), { error: true }); return false; } return true; };

    async function formsFor(list) {
      const map = new Map();
      for (const e of list) {
        try { const de = (await app.dict.entries(e.lemma || e.nl))[0]; map.set(e.id, de ? Object.keys(app.dict.formsOf(de)) : []); } catch { map.set(e.id, []); }
      }
      return (e) => map.get(e.id) || [];
    }

    // words that came from Anki keep their own notes: they go back through the update file, not as new cards
    const notFromAnki = (list) => {
      const out = list.filter((e) => !e.anki?.guid);
      const n = list.length - out.length;
      if (n) toast(app.root, L(`${n} woorden komen uit je eigen Anki-kaarten en zitten niet in dit bestand (anders zouden die kaarten overschreven worden). Gebruik daarvoor het update-bestand.`,
        `${n} words came from your own Anki notes and are left out (they would overwrite those notes). Use the update file for them.`), { ms: 9000 });
      return out;
    };
    const anki = async () => {
      const list = notFromAnki(pick());
      if (!need(list)) return;
      const formsOf = await formsFor(list);
      download(name('txt').replace('.txt', '-anki.txt'), toAnkiTxt(list, { formsOf, layout: 'basic' }), 'text/plain;charset=utf-8');
    };
    const ankiFull = async () => {
      const list = notFromAnki(pick());
      if (!need(list)) return;
      const formsOf = await formsFor(list);
      download(name('txt').replace('.txt', '-anki-taallab.txt'), toAnkiTxt(list, { formsOf, layout: 'full' }), 'text/plain;charset=utf-8');
    };
    const fromAnki = app.bank.all().filter((e) => e.anki?.guid);
    const ankiBack = () => {
      const list = pick().filter((e) => e.anki?.guid);
      if (!need(list)) return;
      const files = toAnkiOriginal(list, { onlyChanged: true });
      const rows = files.reduce((n, f) => n + f.rows, 0);
      const report = h('div', { class: 'tl-stack' });
      for (const f of files) {
        if (f.rows) download(`taallab-${isoDate()}-anki-update-${f.notetype.replace(/[^\w-]+/g, '_')}.txt`, f.text, 'text/plain;charset=utf-8');
        report.append(h('p', {}, `“${f.notetype}”: `, L(`${f.rows} bijgewerkt, ${f.unchanged} ongewijzigd (niet in het bestand)`, `${f.rows} changed, ${f.unchanged} unchanged (left out)`),
          f.notFound.length ? h('small', { class: 'tl-warn' }, L(` · niet gevonden in de originele velden: ${f.notFound.join(', ')}`, ` · not found in the original fields: ${f.notFound.join(', ')}`)) : null));
      }
      clear(backOut).append(report, rows ? null : h('p', { class: 'tl-muted' }, L('Niets veranderd sinds de import, dus geen bestand.', 'Nothing changed since the import, so no file.')));
    };
    const backOut = h('div');

    box.append(
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Wat exporteren?', 'What to export?')),
        h('div', { class: 'tl-row' }, scope, count)),
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, 'Anki'),
        h('p', {}, L('Elke kaart: een zin met een gat en een Engelse hint; achterkant: het antwoord, de hele zin, vormen. Elk woord heeft een vaste ID (GUID): als je later opnieuw exporteert, werkt Anki de kaarten bij in plaats van ze dubbel te maken.',
          'Each card: a sentence with a gap and an English hint; back: the answer, the whole sentence, forms. Every word has a fixed ID (GUID): export again later and Anki updates the cards instead of duplicating them.')),
        h('div', { class: 'tl-row' }, btn([icon('download', 16), ' ', L('Anki-bestand (.txt)', 'Anki file (.txt)')], anki, 'tl-btn--primary')),
        h('details', { class: 'tl-help' }, h('summary', {}, L('Zo importeer je het in Anki', 'How to import it in Anki')),
          h('ol', {},
            h('li', {}, L('Anki → Bestand → Importeren → kies het bestand.', 'Anki → File → Import → choose the file.')),
            h('li', {}, L('Notitietype: “Basic” (“Basis”). Kies je stapel.', 'Note type: “Basic”. Choose your deck.')),
            h('li', {}, L('Bestaande notities: “Bijwerken” (dat is de standaard). Velden: kolom 2 → Voorkant, kolom 3 → Achterkant.', 'Existing notes: “Update” (the default). Fields: column 2 → Front, column 3 → Back.'))),
          h('p', {}, L('Wil je de velden apart (antwoord, zin, vertaling, vormen …)? Maak in Anki een notitietype “Taallab” met 8 velden: ', 'Want separate fields (answer, sentence, translation, forms …)? Make a note type “Taallab” in Anki with 8 fields: '),
            h('code', {}, 'Antwoord, Woord, Vertaling, ZinMetGat, Zin, ZinVertaling, Vormen, Extra'), L(' en gebruik dan ', ' and then use '),
            h('button', { type: 'button', class: 'tl-linkbtn', onclick: ankiFull }, L('deze export', 'this export')), '.')),
        fromAnki.length ? h('div', { class: 'tl-sub' },
          h('h4', { class: 'tl-h4' }, LH('Terug naar je eigen Anki-kaarten', 'Back into your own Anki cards')),
          h('p', {}, L(`${fromAnki.length} woorden komen uit Anki. Deze export zet je verbeteringen (lidwoord, spelling) terug in dezelfde kaarten, met hetzelfde notitietype en dezelfde GUID: geen dubbele kaarten. Alleen het Nederlandse deel verandert; de rest van je kaart blijft zoals hij was.`,
            `${fromAnki.length} words came from Anki. This export puts your fixes (article, spelling) back into the same notes, same note type and GUID: no duplicates. Only the Dutch part changes; the rest of the card stays as it was.`)),
          btn([icon('download', 16), ' ', L('Update-bestand voor Anki', 'Update file for Anki')], ankiBack), backOut) : null),
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Andere formaten', 'Other formats')),
        h('div', { class: 'tl-row tl-row--wrap' },
          btn('CSV', () => { const l = pick(); if (need(l)) download(name('csv'), '\uFEFF' + toCSV(l), 'text/csv;charset=utf-8'); }),
          btn(L('Markdown (Obsidian)', 'Markdown (Obsidian)'), () => { const l = pick(); if (need(l)) download(name('md'), toMarkdown(l, L('Woorden', 'Words')), 'text/markdown;charset=utf-8'); }),
          btn(L('Tekst', 'Text'), () => { const l = pick(); if (need(l)) download(name('txt'), toTxt(l), 'text/plain;charset=utf-8'); })),
        h('p', { class: 'tl-muted' }, L('Dit zijn lijsten om te lezen of te delen. Voor een complete kopie (met herhalingen, tekeningen, instellingen): Back-up.',
          'These are lists to read or share. For a complete copy (with history, drawings, settings): Backup.'))));
    return box;
  }

  // ---- backup -------------------------------------------------------------------------------------------
  function backupTab() {
    const box = h('div', { class: 'tl-stack' });
    const status = h('div', { class: 'tl-card' });
    const restoreBox = h('div');

    async function renderStatus() {
      const last = app.lastBackup();
      const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;
      const est = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
      const old = !last || Date.now() - last > 7 * 86400000;
      clear(status).append(
        h('h3', { class: 'tl-h3' }, LH('Je gegevens', 'Your data')),
        h('dl', { class: 'tl-dl' },
          h('dt', {}, L('Woorden', 'Words')), h('dd', {}, String(app.bank.size()), app.bank.trash().length ? h('small', { class: 'tl-muted' }, L(` (+${app.bank.trash().length} in de prullenbak)`, ` (+${app.bank.trash().length} in trash)`)) : null),
          h('dt', {}, L('Laatste back-up', 'Last backup')), h('dd', { class: old ? 'tl-warn' : '' }, last ? `${new Date(last).toLocaleString(app.lang() === 'en' ? 'en-GB' : 'nl-NL')} (${ago(last, app.lang())})` : L('nog nooit', 'never')),
          h('dt', {}, L('Opslag', 'Storage')), h('dd', {}, persisted ? L('blijvend: de browser wist het niet vanzelf', 'persistent: the browser will not clear it on its own')
            : [L('gewoon: de browser kan het wissen als de schijf vol raakt. ', 'best effort: the browser may clear it when the disk fills up. '), btn(L('Vraag blijvende opslag', 'Ask for persistent storage'), async () => { await app.persistStorage(true); renderStatus(); }, 'tl-btn--small')]),
          est ? [h('dt', {}, L('Gebruikt', 'Used')), h('dd', {}, `${(est.usage / 1048576).toFixed(1)} MB`)] : null),
        h('div', { class: 'tl-row' },
          btn([icon('download', 16), ' ', LH('Maak back-up', 'Make backup')], doBackup, 'tl-btn--primary tl-btn--big'),
          btn([icon('upload', 16), ' ', L('Terugzetten…', 'Restore…')], doRestorePick)));
    }

    async function doBackup() {
      try {
        const { blob, counts } = await makeBackup(app.version);
        download(`taallab-backup-${isoDate()}.zip`, blob);
        await app.setLastBackup(Date.now());
        toast(app.root, L(`Back-up gemaakt: ${counts.entries} woorden, ${counts.log} antwoorden, ${counts.media} bestanden. Bewaar hem buiten deze browser.`,
          `Backup made: ${counts.entries} words, ${counts.log} answers, ${counts.media} files. Keep it outside this browser.`), { ms: 8000 });
        renderStatus();
      } catch (err) {
        console.error(err);
        toast(app.root, L('Back-up mislukt: ', 'Backup failed: ') + err.message, { error: true });
      }
    }

    async function doRestorePick() {
      const [file] = await pickFile('.zip,.json,application/zip,application/json');
      if (!file) return;
      let data;
      try { data = await readBackup(file); } catch (err) {
        clear(restoreBox).append(h('div', { class: 'tl-card tl-err' }, L('Dit bestand kan ik niet lezen: ', 'Cannot read this file: '), err.message));
        return;
      }
      const c = data.counts || {};
      clear(restoreBox).append(h('div', { class: 'tl-card tl-sub' },
        h('h3', { class: 'tl-h3' }, LH('Back-up terugzetten', 'Restore backup')),
        h('p', {}, h('strong', {}, file.name), ' · ', new Date(data.created || 0).toLocaleString(app.lang() === 'en' ? 'en-GB' : 'nl-NL')),
        h('p', {}, L(`${data.entries.length} woorden, ${data.log.length} antwoorden, ${data.texts.length} teksten, ${data.mediaRecords.length} bestanden (plaatjes, tekeningen, geluid).`,
          `${data.entries.length} words, ${data.log.length} answers, ${data.texts.length} texts, ${data.mediaRecords.length} files (pictures, drawings, sound).`),
          data.missingMedia ? h('span', { class: 'tl-warn' }, L(` ${data.missingMedia} bestanden ontbreken in de zip.`, ` ${data.missingMedia} files are missing from the zip.`)) : null),
        h('div', { class: 'tl-row tl-row--wrap' },
          btn(LH('Vervangen', 'Replace'), async () => {
            const n = app.bank.size();
            if (n && !(await ask(app.root, L('Alles vervangen?', 'Replace everything?'),
              L(`Je ${n} huidige woorden en je geschiedenis in deze browser worden vervangen door de back-up. Tip: maak eerst een back-up van wat er nu staat.`,
                `Your ${n} current words and history in this browser are replaced by the backup. Tip: back up what is here first.`), { ok: L('Vervangen', 'Replace'), cancel: L('Annuleren', 'Cancel'), danger: true }))) return;
            await finish(await restoreBackup(data, 'replace'));
          }, 'tl-btn--primary'),
          btn(LH('Samenvoegen', 'Merge'), async () => finish(await restoreBackup(data, 'merge'))),
          btn(L('Annuleren', 'Cancel'), () => clear(restoreBox), 'tl-btn--quiet')),
        h('p', { class: 'tl-muted' }, L('Vervangen: deze browser wordt precies de back-up. Samenvoegen: woorden uit de back-up komen erbij; bij hetzelfde woord wint de nieuwste versie.',
          'Replace: this browser becomes exactly the backup. Merge: words from the backup are added; for the same word the newest version wins.'))));
    }

    async function finish(res) {
      await app.reload();
      clear(restoreBox).append(h('div', { class: 'tl-card tl-ok-card' }, icon('check'), L(` Teruggezet: ${res.entries} woorden, ${res.media} bestanden.`, ` Restored: ${res.entries} words, ${res.media} files.`)));
      app.persistStorage();
      renderStatus();
    }

    box.append(status, restoreBox,
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Waar staan mijn gegevens?', 'Where is my data?')),
        h('p', {}, L('Alleen in deze browser, op dit apparaat (IndexedDB voor deze website). Er is geen account en niets gaat naar een server. Dat betekent ook: ',
          'Only in this browser, on this device (IndexedDB for this website). There is no account and nothing goes to a server. That also means: ')),
        h('ul', {},
          h('li', {}, L('“Cookies en websitegegevens wissen” in Firefox wist ook je woorden.', '“Clear cookies and site data” in Firefox also deletes your words.')),
          h('li', {}, L('In een privévenster wordt alles gewist als je het sluit.', 'In a private window everything is deleted when you close it.')),
          h('li', {}, L('Een andere browser of een ander apparaat ziet je woorden niet.', 'Another browser or device does not see your words.')),
          h('li', {}, L('Updates van de app wissen niets: oude gegevens worden omgezet, en een kopie van de oude versie blijft bewaard.', 'App updates never erase anything: old data is converted, and a copy of the old version is kept.'))),
        h('h4', { class: 'tl-h4' }, LH('Naar een ander apparaat', 'Moving to another device')),
        h('ol', {},
          h('li', {}, L('Hier: “Maak back-up”. Je krijgt een .zip-bestand.', 'Here: “Make backup”. You get a .zip file.')),
          h('li', {}, L('Zet het bestand op het andere apparaat (USB-stick, je eigen cloudmap, of mail het naar jezelf).', 'Copy the file to the other device (USB stick, your own cloud folder, or email it to yourself).')),
          h('li', {}, L('Open daar deze pagina → Meer → Back-up → “Terugzetten…” → Vervangen.', 'Open this page there → More → Backup → “Restore…” → Replace.'))),
        h('p', { class: 'tl-muted' }, L('Tip: bewaar de back-ups in je Obsidian-vault of cloudmap, dan heb je ook oude versies.', 'Tip: keep the backups in your Obsidian vault or cloud folder, then you also have old versions.'))));
    renderStatus();
    return box;
  }

  // ---- settings -----------------------------------------------------------------------------------------
  function settingsTab() {
    const s = app.bank.settings;
    const box = h('div', { class: 'tl-stack' });
    const save = async () => { await app.bank.saveSettings(); };
    const check = (label, get, set, hint = '') => h('label', { class: 'tl-check' }, h('input', { type: 'checkbox', checked: !!get(), onchange: async (e) => { set(e.target.checked); await save(); } }), ' ', label, hint ? h('small', { class: 'tl-muted' }, ' — ', hint) : null);
    const num = (label, get, set, min, max, step = 1) => h('label', { class: 'tl-field' }, h('span', {}, label), h('input', { class: 'tl-in tl-in--num', type: 'number', min, max, step, value: get(), onchange: async (e) => { const v = Math.min(max, Math.max(min, Number(e.target.value) || min)); e.target.value = v; set(v); await save(); } }));

    const langRow = h('div', { class: 'tl-row' },
      h('div', { class: 'tl-seg', role: 'group', 'aria-label': 'Taal / language' },
        ['nl', 'en'].map((lg) => h('button', { type: 'button', class: ['tl-seg-b', s.lang === lg && 'is-on'], 'aria-pressed': String(s.lang === lg), onclick: async () => { s.lang = lg; await save(); setLang(lg, s.hints); app.refresh(); } }, lg === 'nl' ? 'Nederlands' : 'English'))),
      check(L('kleine Engelse hints', 'small English hints'), () => s.hints, (v) => { s.hints = v; setLang(s.lang, v); app.refresh(); }));

    const colors = h('div', { class: 'tl-stack-s' },
      Object.entries(LAYERS).map(([k, layer]) => check(L(layer.nl, layer.en), () => s.colors[k], (v) => { s.colors[k] = v; app.applyLayers(); }, L(...LAYER_HINTS[k]))),
      h('p', { class: 'tl-muted' }, L('Kleuren zijn nooit het enige teken: er is altijd ook een lijn, vorm of label. Tijdens toetsen staan ze uit.', 'Colour is never the only signal: there is always a line, shape or label too. They are off during tests.'),
        ' ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); app.showLegend(); } }, L('Uitleg van de kleuren', 'Colour legend'))));

    const voices = hasTts() ? dutchVoices() : [];
    const voiceSel = h('select', { class: 'tl-in', onchange: async (e) => { s.audio.voice = e.target.value; await save(); } },
      h('option', { value: '' }, L('standaard', 'default')),
      voices.map((v) => h('option', { value: v.name, selected: v.name === s.audio.voice }, `${v.name} (${v.lang})`)));
    const extSel = h('select', { class: 'tl-in', onchange: async (e) => { s.audio.external = e.target.value === 'ask' ? null : e.target.value === 'yes'; await save(); } },
      h('option', { value: 'ask', selected: s.audio.external == null }, L('eerst vragen', 'ask first')),
      h('option', { value: 'yes', selected: s.audio.external === true }, L('ja', 'yes')),
      h('option', { value: 'no', selected: s.audio.external === false }, L('nee, alleen computerstem', 'no, computer voice only')));

    const audio = h('div', { class: 'tl-stack-s' },
      h('label', { class: 'tl-field' }, h('span', {}, L('Opnames van echte sprekers laden', 'Load recordings by real speakers')), extSel),
      h('p', { class: 'tl-muted' }, L(`Opnames komen van ${EXTERNAL_HOSTS.join(' en ')}. Die sites zien dan je IP-adres, zoals bij elke website.`, `Recordings come from ${EXTERNAL_HOSTS.join(' and ')}. Those sites then see your IP address, as with any website.`)),
      h('label', { class: 'tl-field' }, h('span', {}, L('Computerstem', 'Computer voice')), voiceSel),
      h('p', { class: 'tl-muted' }, L('Een computerstem is synthetisch: uitspraak en klemtoon kunnen afwijken van een echte spreker.', 'A computer voice is synthetic: pronunciation and stress can differ from a real speaker.')),
      !voices.length ? h('p', { class: 'tl-warn' }, L('Deze browser heeft geen Nederlandse stem. In Windows: Instellingen → Tijd en taal → Spraak → stem toevoegen → Nederlands. Daarna de pagina herladen.',
        'This browser has no Dutch voice. In Windows: Settings → Time & language → Speech → add voices → Dutch. Then reload the page.')) : null,
      h('label', { class: 'tl-field' }, h('span', {}, L('Snelheid', 'Speed')), h('input', { type: 'range', min: 0.5, max: 1.3, step: 0.05, value: s.audio.rate, oninput: (e) => { s.audio.rate = Number(e.target.value); }, onchange: save }),
        btn([icon('speaker', 14), ' ', L('test', 'test')], () => app.say('Hoi! Zullen we straks samen een boterham eten in het park?'), 'tl-btn--small tl-btn--quiet')));

    const webSel = h('select', { class: 'tl-in', onchange: async (e) => { s.webTexts = e.target.value === 'ask' ? null : e.target.value === 'yes'; await save(); } },
      h('option', { value: 'ask', selected: s.webTexts == null }, L('eerst vragen', 'ask first')),
      h('option', { value: 'yes', selected: s.webTexts === true }, L('ja', 'yes')),
      h('option', { value: 'no', selected: s.webTexts === false }, L('nee, alleen de offline lijst', 'no, offline list only')));
    const web = h('div', { class: 'tl-stack-s' },
      h('label', { class: 'tl-field' }, h('span', {}, L('Teksten zoeken op nl.wikipedia.org', 'Search texts on nl.wikipedia.org')), webSel),
      h('p', { class: 'tl-muted' }, L('Alleen bij “Zoek een tekst”. Wikipedia ziet je IP-adres en het onderwerp; niets uit je woordenbank.', 'Only for “Find a text”. Wikipedia sees your IP address and the topic; nothing from your word bank.')));

    const study = h('div', { class: 'tl-stack-s' },
      num(L('Kaarten per sessie', 'Cards per session'), () => s.daily.limit, (v) => { s.daily.limit = v; }, 5, 100),
      num(L('Nieuwe kaarten per dag', 'New cards per day'), () => s.daily.newLimit, (v) => { s.daily.newLimit = v; }, 0, 50),
      num(L('Doel: hoeveel % moet je nog weten', 'Target: % you should still remember'), () => Math.round(s.retention * 100), (v) => { s.retention = v / 100; }, 75, 97),
      h('p', { class: 'tl-muted' }, L('Hoger = vaker herhalen. 90 is een goede standaard.', 'Higher = more frequent reviews. 90 is a good default.')));

    const listsBox = h('div', { class: 'tl-stack-s' });
    const renderLists = () => {
      const counts = {};
      for (const e of app.bank.all()) counts[e.list] = (counts[e.list] || 0) + 1;
      clear(listsBox).append(
        app.bank.lists.map((l) => h('div', { class: 'tl-row tl-listrow' },
          h('input', { class: 'tl-in', value: l.name, 'aria-label': L('naam', 'name'), onchange: async (e) => { await app.bank.saveLists(app.bank.lists.map((x) => (x.id === l.id ? { ...x, name: e.target.value || x.name } : x))); } }),
          h('select', { class: 'tl-in', onchange: async (e) => { await app.bank.saveLists(app.bank.lists.map((x) => (x.id === l.id ? { ...x, mode: e.target.value } : x))); } },
            h('option', { value: 'review', selected: l.mode !== 'collect' }, L('hier oefenen', 'review here')),
            h('option', { value: 'collect', selected: l.mode === 'collect' }, L('alleen verzamelen (voor Anki)', 'collect only (for Anki)'))),
          h('small', { class: 'tl-muted' }, `${counts[l.id] || 0}`),
          l.id !== 'main' ? h('button', { type: 'button', class: 'tl-btn tl-btn--icon tl-btn--quiet', title: L('Lijst verwijderen (woorden gaan naar “Mijn woorden”)', 'Delete list (words move to the main list)'), onclick: async () => {
            const moved = app.bank.all().filter((e) => e.list === l.id).map((e) => ({ ...e, list: 'main' }));
            if (!(await ask(app.root, L('Lijst verwijderen?', 'Delete list?'), L(`${moved.length} woorden gaan naar de hoofdlijst. Er wordt niets gewist.`, `${moved.length} words move to the main list. Nothing is deleted.`)))) return;
            await app.bank.saveMany(moved);
            await app.bank.saveLists(app.bank.lists.filter((x) => x.id !== l.id));
            renderLists();
          } }, icon('trash')) : null)),
        btn([icon('plus', 14), ' ', L('Nieuwe lijst', 'New list')], async () => { await app.bank.saveLists([...app.bank.lists, { id: 'l' + Date.now().toString(36), name: L('Nieuwe lijst', 'New list'), mode: 'review' }]); renderLists(); }, 'tl-btn--small'));
    };
    renderLists();

    box.append(
      h('div', { class: 'tl-card' }, h('h3', { class: 'tl-h3' }, LH('Taal', 'Language')), langRow),
      h('div', { class: 'tl-card' }, h('h3', { class: 'tl-h3' }, LH('Kleuren in teksten', 'Colours in texts')), colors),
      h('div', { class: 'tl-card' }, h('h3', { class: 'tl-h3' }, LH('Geluid', 'Sound')), audio),
      h('div', { class: 'tl-card' }, h('h3', { class: 'tl-h3' }, LH('Teksten van internet', 'Texts from the web')), web),
      h('div', { class: 'tl-card' }, h('h3', { class: 'tl-h3' }, LH('Oefenen', 'Practice')), study),
      h('div', { class: 'tl-card' }, h('h3', { class: 'tl-h3' }, LH('Lijsten', 'Lists')), listsBox));
    return box;
  }

  // ---- about & sources ----------------------------------------------------------------------------------
  function aboutTab() {
    const m = app.meta || {};
    const links = externalLinks('fiets', 'noun').map(([name, url]) => [name, new URL(url).origin]);
    return h('div', { class: 'tl-stack' },
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Wat is Taallab?', 'What is Taallab?')),
        h('p', {}, L('Een werkplaats voor Nederlands: lees echte teksten, klik op elk woord, bewaar wat je nodig hebt en oefen het in korte rondes. Betekenis, de/het, vormen en verstaan zijn aparte vaardigheden: je kunt een woord begrijpen en toch het lidwoord niet weten.',
          'A workshop for Dutch: read real texts, click any word, keep what you need and practise it in short rounds. Meaning, article, forms and listening are separate skills: you can understand a word and still not know its article.'))),
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Privacy', 'Privacy')),
        h('ul', {},
          h('li', {}, L('Geen account, geen tracking, geen advertenties, geen API-sleutels.', 'No account, no tracking, no ads, no API keys.')),
          h('li', {}, L('Je woorden, teksten en antwoorden blijven in je browser. Import gebeurt in je browser; niets wordt geüpload.', 'Your words, texts and answers stay in your browser. Import happens in your browser; nothing is uploaded.')),
          h('li', {}, L('Het woordenboek wordt in kleine stukjes van deze website geladen (samen ± 30 MB, je laadt alleen wat je opzoekt).', 'The dictionary is loaded from this website in small pieces (about 30 MB in total; you only load what you look up).')),
          h('li', {}, L(`Andere sites alleen als je het kiest: opnames van ${EXTERNAL_HOSTS.join(' en ')} (eerst toestemming), teksten van nl.wikipedia.org bij “Zoek een tekst” (eerst toestemming), en links naar woordenboeken en nieuwssites (openen in een nieuw tabblad).`,
            `Other sites only when you choose: recordings from ${EXTERNAL_HOSTS.join(' and ')} (permission first), texts from nl.wikipedia.org in “Find a text” (permission first), and links to dictionaries and news sites (open in a new tab).`)))),
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Bronnen en licenties', 'Sources and licences')),
        h('ul', { class: 'tl-sources' }, (m.sources || []).map((s) => h('li', {},
          h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name), ` — ${s.what}. `, h('small', {}, s.license)))),
        h('p', {}, L('Woordenboekdata: versie ', 'Dictionary data: version '), m.version || '?', m.counts ? ` · ${m.counts.lemmas} ${L('woorden', 'words')}, ${m.counts.sentences} ${L('voorbeeldzinnen', 'example sentences')}` : ''),
        h('p', { class: 'tl-muted' }, L('De Wiktionary-data is bewerkt (gefilterd, ingekort); dezelfde licentie CC BY-SA 4.0 geldt voor de afgeleide bestanden. Elke voorbeeldzin van Tatoeba toont de auteur en een link.',
          'The Wiktionary data was adapted (filtered, shortened); the same CC BY-SA 4.0 licence applies to the derived files. Every Tatoeba example shows its author and a link.')),
        (m.linkOnly || []).map((x) => h('p', { class: 'tl-muted' }, h('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.name), L(': alleen gelinkt — de gebruiksvoorwaarden staan kopiëren niet toe.', ': linked only — its terms of use do not allow copying.'))),
        h('p', { class: 'tl-muted' }, L('Er staan geen door AI geschreven teksten of zinnen in de oefeningen. Zelfgemaakte schema’s (bijvoorbeeld “ik ___ (lopen)”) zijn als zodanig gemarkeerd. Zie Meer → Controle.',
          'No AI-written texts or sentences are used in the exercises. Frames made by the app (like “ik ___ (lopen)”) are marked as such. See More → Check.'))),
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Woordenboeken om op te zoeken', 'Dictionaries to look things up')),
        h('p', {}, L('Deze sites zijn niet vrij te gebruiken als data, dus Taallab linkt alleen naar ze (vanuit het woordpaneel):', 'These sites cannot be used as data, so Taallab only links to them (from the word panel):')),
        h('ul', {}, links.map(([name, url]) => h('li', {}, h('a', { href: url, target: '_blank', rel: 'noopener' }, name))))),
      h('div', { class: 'tl-card' },
        h('h3', { class: 'tl-h3' }, LH('Grenzen', 'Limits')),
        h('ul', {},
          h('li', {}, L('Lidwoorden, meervouden en werkwoordsvormen zijn vergeleken in twee bronnen (Engelse en Nederlandse Wiktionary; voor zes onregelmatige werkwoorden ook de ANS). Alleen wat overeenkomt komt in oefeningen. Dat maakt fouten minder waarschijnlijk, niet onmogelijk: zie je er een, gebruik “Meld fout”.',
            'Articles, plurals and verb forms were compared in two sources (English and Dutch Wiktionary; for six irregular verbs also the ANS). Only what agrees is used in exercises. That makes errors less likely, not impossible: if you see one, use “Report error”.')),
          h('li', {}, L('De computerstem is die van je systeem; de kwaliteit verschilt per apparaat.', 'The computer voice is your system’s; quality varies by device.')),
          h('li', {}, L('Betekenissen zijn in het Engels (uit de Engelse Wiktionary).', 'Definitions are in English (from English Wiktionary).')))),
      h('p', { class: 'tl-muted tl-center' }, `Taallab ${app.version || ''}`));
  }

  // ---- learning log export ------------------------------------------------------------------------------------
  function logTab() {
    const box = h('div', { class: 'tl-card tl-stack' });
    const out = h('textarea', { class: 'tl-in tl-mono', rows: 14, readonly: true, 'aria-label': L('Rapport', 'Report') });
    const period = h('select', { class: 'tl-in' },
      h('option', { value: 'last' }, L('Sinds de laatste export', 'Since the last export')),
      h('option', { value: '7' }, L('Laatste 7 dagen', 'Last 7 days')),
      h('option', { value: '30' }, L('Laatste 30 dagen', 'Last 30 days')),
      h('option', { value: 'all' }, L('Alles', 'Everything')),
      h('option', { value: 'custom' }, L('Van … tot …', 'From … to …')));
    const fromIn = h('input', { type: 'date', class: 'tl-in', hidden: true });
    const toIn = h('input', { type: 'date', class: 'tl-in', hidden: true });
    period.onchange = () => { fromIn.hidden = toIn.hidden = period.value !== 'custom'; };
    const mode = h('select', { class: 'tl-in' },
      h('option', { value: 'summary' }, L('Samenvatting (kort genoeg voor een chat)', 'Summary (short enough for a chat)')),
      h('option', { value: 'full' }, L('Volledig logboek', 'Full log')));
    const free = h('input', { type: 'checkbox' });
    let lastExport = 0;
    app.bank.kvGet('lastLogExport').then((t) => { lastExport = t || 0; info.textContent = lastExport ? L(`Laatste export: ${isoDate(new Date(lastExport))}`, `Last export: ${isoDate(new Date(lastExport))}`) : L('Nog nooit geëxporteerd.', 'Never exported.'); });
    const info = h('p', { class: 'tl-muted' });
    async function make() {
      const all = await db.getAll('log');
      const now = Date.now();
      let from = 0, to = now;
      if (period.value === 'last') from = lastExport;
      else if (period.value === '7' || period.value === '30') from = now - Number(period.value) * 86400000;
      else if (period.value === 'custom') { from = fromIn.value ? Date.parse(fromIn.value) : 0; to = toIn.value ? Date.parse(toIn.value) + 86399999 : now; }
      out.value = buildReport(all, { from, to, mode: mode.value, free: free.checked, lastExport });
      return out.value;
    }
    async function done() { lastExport = Date.now(); await app.bank.kvSet('lastLogExport', lastExport); info.textContent = L(`Laatste export: ${isoDate(new Date(lastExport))}`, `Last export: ${isoDate(new Date(lastExport))}`); }
    box.append(
      h('h3', { class: 'tl-h3' }, LH('Leerlog voor Claude', 'Learning log for Claude')),
      h('p', {}, L('Een tekst met wat je hebt geoefend: aantallen, fouten met je letterlijke antwoorden, onder welke instellingen. Alleen feiten, geen niveau-oordeel. Plak hem in een chat en vraag om uitleg of een plan.',
        'A text with what you practised: counts, errors with your literal answers, under which settings. Facts only, no level judgement. Paste it into a chat and ask for an explanation or a plan.')),
      h('div', { class: 'tl-row tl-wrap' }, h('label', {}, L('Periode ', 'Period '), period), fromIn, toIn, h('label', {}, L('Soort ', 'Kind '), mode)),
      h('label', { class: 'tl-check-row' }, free, L(' Ook mijn eigen zinnen (vrij geschreven antwoorden)', ' Include my own sentences (free-written answers)')),
      h('div', { class: 'tl-row' },
        btn(LH('Maak rapport', 'Make report'), make, 'tl-btn--primary'),
        btn([icon('check', 14), LH(' Kopieer', ' Copy')], async () => { const t = out.value || await make(); await navigator.clipboard.writeText(t); toast(app.root, L('Gekopieerd.', 'Copied.')); done(); }),
        btn(LH('Download .txt', 'Download .txt'), async () => { const t = out.value || await make(); download(`taallab-leerlog-${isoDate(new Date())}.txt`, t, 'text/plain;charset=utf-8'); done(); })),
      info, out,
      h('p', { class: 'tl-muted' }, L('Het logboek staat in deze browser en zit in elke back-up. Er gaat niets vanzelf naar buiten.', 'The log is in this browser and in every backup. Nothing leaves by itself.')));
    return box;
  }

  // ---- reported and unchecked items ----------------------------------------------------------------------------
  function checkTab() {
    const box = h('div', { class: 'tl-stack' });
    async function render() {
      const reps = app.reports.all();
      const open = reps.filter((r) => !r.restored);
      const all = await db.getAll('log');
      const seen = new Map();
      for (const l of all) if (l.kind === 'attempt' && l.chk && !['two', 'native', 'own'].includes(l.chk) && !seen.has(l.item)) {
        seen.set(l.item, { kind: l.ex, text: l.sent || l.item, expected: l.expected, check: l.chk, src: (l.src || []).map((x) => ({ name: x })) });
      }
      clear(box).append(
        h('div', { class: 'tl-card tl-stack' },
          h('h3', { class: 'tl-h3' }, LH('Hoe is de inhoud gecontroleerd?', 'How was the content checked?')),
          h('ul', {}, Object.entries(CHECK).map(([k, c]) => h('li', {}, h('span', { class: ['tl-status', `tl-status--${k}`] }, app.lang() === 'en' ? c.en : c.nl)))),
          h('p', { class: 'tl-muted' }, L('Geen enkele controle is volledig. Met “Meld fout” verberg je een item meteen.', 'No check is complete. “Report error” hides an item at once.'))),
        h('div', { class: 'tl-card tl-stack' },
          h('h3', { class: 'tl-h3' }, L(`Gemeld (${open.length})`, `Reported (${open.length})`)),
          open.length ? h('ul', { class: 'tl-reports' }, open.map((r) => h('li', {},
            h('span', { lang: 'nl' }, r.text), r.expected ? h('span', { class: 'tl-muted' }, ` → ${r.expected}`) : null,
            r.note ? h('em', {}, ` “${r.note}”`) : null, ' ',
            btn(LH('Terugzetten', 'Restore'), async () => { await app.reports.restore(r.key); render(); }, 'tl-btn--tiny tl-btn--quiet')))) : h('p', { class: 'tl-muted' }, L('Niets gemeld.', 'Nothing reported.'))),
        h('div', { class: 'tl-card tl-stack' },
          h('h3', { class: 'tl-h3' }, LH('Export voor een moedertaalspreker', 'Export for a native speaker')),
          h('p', {}, L(`Gemelde items (${open.length}) en items die je tegenkwam die niet door twee bronnen of een moedertaalspreker zijn gecontroleerd (${seen.size}).`,
            `Reported items (${open.length}) and items you met that were not checked by two sources or a native speaker (${seen.size}).`)),
          btn(LH('Download .txt', 'Download .txt'), () => download(`taallab-te-controleren-${isoDate(new Date())}.txt`, reviewExport(reps, [...seen.values()], app.lang()), 'text/plain;charset=utf-8'), 'tl-btn--primary')));
    }
    render();
    return box;
  }

  show(tab);
  return { el, dispose: () => disposeTab && disposeTab() };
}
