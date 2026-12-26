// Taallab — exports: plain text, Markdown, CSV, Anki (text with GUIDs), and the backup manifest.

import { hash, escapeRe, tokenize, norm } from './text.js';
import { SCHEMA, migrateEntry } from './model.js';

const withArt = (e) => (e.art && e.pos === 'noun' && !/^(de|het)\s/i.test(e.nl) ? `${e.art} ${e.nl}` : e.nl);

export function verbLine(vf, lemma) {
  if (!vf) return '';
  const aux = vf.aux === 'z' ? 'is' : vf.aux === 'hz' ? 'is/heeft' : 'heeft';
  return [lemma, vf.ps, vf.pp ? `${aux} ${vf.pp}` : ''].filter(Boolean).join(' – ');
}

export function formsLine(e) {
  if (e.pos === 'verb') return verbLine(e.vf, e.lemma || e.nl);
  if (e.pos === 'noun') return [e.art && `${e.art} ${e.lemma || e.nl}`, e.pl && `de ${e.pl}`, e.dim && `het ${e.dim}`].filter(Boolean).join(', ');
  if (e.pos === 'adj' && e.vf) return [e.lemma, e.vf.comp, e.vf.sup].filter(Boolean).join(' – ');
  return '';
}

export function toTxt(entries) {
  return entries.map((e) => [withArt(e), e.tr].filter(Boolean).join(' = ')).join('\n') + '\n';
}

export function toMarkdown(entries, title = 'Woorden') {
  const lines = [`# ${title}`, '', '| Nederlands | Vertaling | Vormen | Context |', '|---|---|---|---|'];
  const cell = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  for (const e of entries) lines.push(`| ${cell(withArt(e))} | ${cell(e.tr)} | ${cell(formsLine(e))} | ${cell(e.ctx?.[0]?.text)} |`);
  return lines.join('\n') + '\n';
}

const csvCell = (s) => {
  const t = String(s ?? '');
  return /[",\n;\t]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

export function toCSV(entries) {
  const head = ['nl', 'translation', 'kind', 'pos', 'article', 'plural', 'forms', 'context', 'tags', 'notes', 'id'];
  const rows = entries.map((e) => [e.nl, e.tr, e.kind, e.pos, e.art, e.pl, formsLine(e), e.ctx?.[0]?.text || '', (e.tags || []).join(' '), e.notes, e.id]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

// ---- Anki ----------------------------------------------------------------------------------------------
// Note type "Taallab" (see static/taallab/anki/): the front is a sentence with a gap and a small hint;
// the back shows the answer first, then the whole sentence, then forms and extras.

export const ANKI_FIELDS = ['Antwoord', 'Woord', 'Vertaling', 'ZinMetGat', 'Zin', 'ZinVertaling', 'Vormen', 'Extra'];

// A stable GUID per entry, so importing the same export again updates the notes in Anki.
export const ankiGuid = (e) => (e.importKey && e.importKey.startsWith('guid:') ? e.importKey.slice(5) : `tl${hash(e.id)}${hash('x' + e.id)}`);

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');

// Finds the gap in a sentence: a word form of the entry (given as a list of forms). Returns { gapped, answer }.
export function makeGap(sentence, forms) {
  const fs = forms.filter(Boolean).map(norm).sort((a, b) => b.length - a.length);
  if (!sentence) return null;
  // multi-word forms first ("in ieder geval")
  for (const f of fs) {
    if (!f.includes(' ')) continue;
    const re = new RegExp(`(^|[^\\p{L}])(${escapeRe(f)})(?=$|[^\\p{L}])`, 'iu');
    const m = sentence.match(re);
    if (m) {
      const i = m.index + m[1].length;
      return { gapped: sentence.slice(0, i) + '___' + sentence.slice(i + m[2].length), answer: sentence.slice(i, i + m[2].length), at: i };
    }
  }
  for (const t of tokenize(sentence)) {
    if (t.w && fs.includes(norm(t.t))) return { gapped: sentence.slice(0, t.i) + '___' + sentence.slice(t.i + t.t.length), answer: t.t, at: t.i };
  }
  return null;
}

// layout 'basic' (default in the app): two fields Front/Back, fits the "Basic" note type every Anki has; Anki asks
// which note type to use. layout 'full': eight named fields for a note type called "Taallab".
export function toAnkiTxt(entries, { deck = 'Taallab', formsOf = () => [], layout = 'full' } = {}) {
  const basic = layout === 'basic';
  const head = basic
    ? ['#separator:tab', '#html:true', '#guid column:1', '#tags column:4']
    : ['#separator:tab', '#html:true', '#notetype:Taallab', `#deck:${deck}`, '#guid column:1', `#tags column:${ANKI_FIELDS.length + 2}`,
      `#columns:GUID\t${ANKI_FIELDS.join('\t')}\tTags`];
  const rows = entries.map((e) => {
    const sent = e.ctx?.find((c) => c.text)?.text || e.own?.[0] || '';
    const sentTr = e.ctx?.find((c) => c.text === sent)?.tr || '';
    const gap = sent ? makeGap(sent, [e.nl, e.lemma, ...formsOf(e)]) : null;
    const extra = [e.memory, e.funny, e.notes].filter(Boolean).join('\n');
    let fields;
    if (basic) {
      const front = gap ? `${esc(gap.gapped)}<br><small>${esc(e.tr || '')}</small>` : `${esc(e.tr || '?')}<br><small>(NL?)</small>`;
      const back = [`<b>${esc(gap ? gap.answer : withArt(e))}</b>`, gap ? esc(withArt(e)) : '', esc(sent), sentTr ? `<i>${esc(sentTr)}</i>` : '', esc(formsLine(e)), esc(extra)]
        .filter(Boolean).join('<br>');
      fields = [front, back];
    } else {
      fields = [gap ? gap.answer : withArt(e), withArt(e), e.tr, gap ? gap.gapped : '', sent, sentTr, formsLine(e), extra].map(esc);
    }
    fields = fields.map((f) => f.replace(/[\t\r\n]+/g, ' '));
    const tags = [...(e.tags || []), `taallab::${e.kind}`].map((t) => t.replace(/\s+/g, '_'));
    return [ankiGuid(e), ...fields, tags.join(' ')].join('\t');
  });
  return head.join('\n') + '\n' + rows.join('\n') + '\n';
}

// The Dutch text as it should be in a card: with its article for nouns.
export const dutchWithArticle = (e) => (e.art && !e.art.includes('/') && !/^(de|het)\s/i.test(e.nl) && (e.pos === 'noun' || (!e.pos && !/\s/.test(e.nl))) ? `${e.art} ${e.nl}` : e.nl);

// Entries that came from Anki keep their original note: the export puts the corrected Dutch back into those same
// fields, so Anki updates the notes it already has (matched by GUID) instead of adding new ones.
// Returns one file per note type: [{ notetype, text, rows, unchanged, notFound: [nl] }].
export function toAnkiOriginal(entries, { onlyChanged = true } = {}) {
  const groups = new Map();
  for (const e of entries) {
    const a = e.anki;
    if (!a || !a.guid) continue;
    const g = groups.get(a.notetype) || { notetype: a.notetype, cols: a.cols, n: a.cells.length, rows: [], unchanged: 0, notFound: [] };
    groups.set(a.notetype, g);
    const now = dutchWithArticle(e);
    if (onlyChanged && now === a.nl0) { g.unchanged++; continue; }
    const cells = a.cells.slice();
    const j = a.roles.indexOf('nlLast') >= 0 ? a.roles.indexOf('nlLast') : a.roles.indexOf('nl');
    if (j < 0 || j >= cells.length) { g.notFound.push(e.nl); continue; }
    const val = a.html ? esc(now).replace(/<br>/g, ' ') : now;
    const cell = String(cells[j] ?? '');
    const at = cell.lastIndexOf(a.nl0);
    if (a.nl0 && at >= 0) cells[j] = cell.slice(0, at) + val + cell.slice(at + a.nl0.length);
    else if (a.roles[j] === 'nl') cells[j] = val;
    else { g.notFound.push(e.nl); continue; }
    g.rows.push([a.guid, ...cells]);
  }
  const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
  return [...groups.values()].map((g) => {
    const head = ['#separator:tab', `#html:${entries.some((e) => e.anki?.html) ? 'true' : 'false'}`, `#notetype:${g.notetype}`, '#guid column:1'];
    if (g.cols && g.cols.length === g.n) head.push(`#columns:GUID\t${g.cols.join('\t')}`);
    return { notetype: g.notetype, rows: g.rows.length, unchanged: g.unchanged, notFound: g.notFound,
      text: head.join('\n') + '\n' + g.rows.map((r) => r.map(clean).join('\t')).join('\n') + '\n' };
  });
}

// ---- backup -------------------------------------------------------------------------------------------
// A backup is a zip: backup.json (this manifest) + media/<id> files. See backup.js for the zip part.

export function backupManifest({ entries, log, kv, texts, media, appVersion }) {
  return {
    format: 'taallab-backup',
    schema: SCHEMA,
    app: appVersion || '',
    created: Date.now(),
    counts: { entries: entries.length, log: log.length, texts: texts.length, media: media.length },
    entries, log, kv, texts,
    media: media.map(({ id, type, name, size }) => ({ id, type, name, size, file: `media/${id}` })),
  };
}

// Checks and upgrades a backup manifest; throws on something that is not a Taallab backup.
export function readManifest(m) {
  if (!m || m.format !== 'taallab-backup') throw new Error('Dit is geen Taallab-back-up.');
  if (m.schema > SCHEMA) throw new Error('Deze back-up komt uit een nieuwere versie van Taallab. Laad de pagina opnieuw.');
  const entries = (m.entries || []).map((e) => migrateEntry(e, m.schema || 1));
  return { ...m, schema: SCHEMA, entries, log: m.log || [], kv: m.kv || {}, texts: m.texts || [], media: m.media || [] };
}
