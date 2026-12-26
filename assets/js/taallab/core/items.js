// Taallab — where an exercise item comes from, how it was checked, and the "Meld fout" (report) list.
//
// Every exercise item carries { key, kind, text, src: [{ name, url? }], check } where check is one of:
//   'two'     two independent sources agree (Wiktionary NL + EN, or a Wiktionary + the ANS)
//   'native'  a sentence by a native speaker (Tatoeba), not flagged, every word found in OpenTaal
//   'rule'    built from checked words with a rule from the ANS (e.g. een + het-woord → adjective without -e)
//   'self'    written by the app (schema), not checked by a native speaker
//   'one'     only one source: shown in the dictionary, never used as the right answer in exercises
//   'own'     your own word or sentence (import, word bank)
//   'web'     a text from an open site (nl.wikipedia) that passed the filters in core/textsrc.js; originality not certain
// Reported items are hidden at once, everywhere, and can be exported for a native speaker.

export const CHECK = {
  two: { nl: 'twee bronnen kloppen', en: 'two sources agree' },
  native: { nl: 'zin van een moedertaalspreker, woorden gecontroleerd', en: 'native speaker’s sentence, words checked' },
  rule: { nl: 'gemaakt met een ANS-regel uit gecontroleerde woorden', en: 'made with an ANS rule from checked words' },
  self: { nl: 'zelfgemaakt schema, niet door een moedertaalspreker gecontroleerd', en: 'made by the app, not checked by a native speaker' },
  one: { nl: 'maar één bron', en: 'one source only' },
  own: { nl: 'jouw eigen invoer', en: 'your own entry' },
  web: { nl: 'Nederlandse tekst van een open site; geen teken van vertaling gevonden, niet door een mens gecontroleerd', en: 'Dutch text from an open site; no sign of translation found, not checked by a person' },
};

export const SRC = {
  enwikt: (w) => ({ name: 'en.wiktionary', url: w ? `https://en.wiktionary.org/wiki/${encodeURIComponent(w)}#Dutch` : 'https://en.wiktionary.org/' }),
  nlwikt: (w) => ({ name: 'nl.wiktionary', url: w ? `https://nl.wiktionary.org/wiki/${encodeURIComponent(w)}` : 'https://nl.wiktionary.org/' }),
  tatoeba: (id, by) => ({ name: `Tatoeba #${id}${by ? ` (${by})` : ''}`, url: `https://tatoeba.org/sentences/show/${id}` }),
  ans: (label, url) => ({ name: label, url }),
  opentaal: () => ({ name: 'OpenTaal', url: 'https://github.com/OpenTaal/opentaal-wordlist' }),
  own: () => ({ name: 'jouw woordenlijst' }),
};

const KV = 'reports';

export function createReports(bank) {
  let list = [];
  let hidden = new Set();
  const load = async () => {
    list = (await bank.kvGet(KV)) || [];
    hidden = new Set(list.filter((r) => !r.restored).map((r) => r.key));
  };
  return {
    load,
    isHidden: (key) => hidden.has(key),
    all: () => list.slice(),
    async add(item, note = '') {
      const rec = { key: item.key, kind: item.kind || '', text: item.text || '', expected: item.expected ?? null,
        src: (item.src || []).map((s) => s.name + (s.url ? ` <${s.url}>` : '')), check: item.check || '', note, t: Date.now() };
      list = [...list.filter((r) => r.key !== item.key), rec];
      hidden.add(item.key);
      await bank.kvSet(KV, list);
    },
    async restore(key) {
      list = list.map((r) => (r.key === key ? { ...r, restored: Date.now() } : r));
      hidden.delete(key);
      await bank.kvSet(KV, list);
    },
  };
}

// Text for a native speaker: reported items plus unchecked/self-made items the learner met.
export function reviewExport(reports, unchecked = [], lang = 'nl') {
  const L = (nl, en) => (lang === 'en' ? en : nl);
  const lines = [
    L('# Taallab: te controleren items', '# Taallab: items to check'),
    L('Graag nakijken door een moedertaalspreker. Per item: wat er staat, waar het vandaan komt, en de melding.',
      'For a native speaker to check. Per item: the text, where it comes from, and the report.'),
    '',
  ];
  const open = reports.filter((r) => !r.restored);
  lines.push(L(`## Gemeld (${open.length})`, `## Reported (${open.length})`));
  for (const r of open) {
    lines.push(`- [${r.kind}] ${r.text}${r.expected ? ` → ${r.expected}` : ''}`);
    if (r.note) lines.push(`  ${L('melding', 'note')}: ${r.note}`);
    if (r.src?.length) lines.push(`  ${L('bron', 'source')}: ${r.src.join('; ')}`);
    lines.push(`  ${L('controle', 'check')}: ${r.check || '?'} · ${new Date(r.t).toISOString().slice(0, 10)}`);
  }
  lines.push('', L(`## Niet of half gecontroleerd (${unchecked.length})`, `## Not or partly checked (${unchecked.length})`));
  for (const u of unchecked) lines.push(`- [${u.kind}] ${u.text}${u.expected ? ` → ${u.expected}` : ''} (${u.check}${u.src?.length ? '; ' + u.src.map((s) => s.name).join(', ') : ''})`);
  return lines.join('\n') + '\n';
}
