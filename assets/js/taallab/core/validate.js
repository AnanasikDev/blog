// Taallab — checking an import before anything is saved: probable typos, nouns without an article,
// verbs without forms, duplicates. Every finding is a suggestion the learner accepts or rejects.
//
// validate(cands, dict, bank) → issues: [{ i, type, nl, en, fix?: { field, value }, alt? }]
//   cands: from importers.toCandidates; dict: { entries(w), analyses(w), near(w) } (async); bank: entries

import { norm, editDistance } from './text.js';
import { dupKey, guessKind, splitArticle } from './model.js';
import { germanLeak } from './dutch.js';

export const ISSUE_TYPES = {
  german: { nl: 'Duits woord', en: 'German word' },
  typo: { nl: 'mogelijke typfout', en: 'probable typo' },
  article: { nl: 'de/het ontbreekt', en: 'article missing' },
  articleDiff: { nl: 'ander lidwoord in woordenboek', en: 'dictionary has another article' },
  forms: { nl: 'werkwoordsvormen ontbreken', en: 'verb forms missing' },
  plural: { nl: 'meervoud ontbreekt', en: 'plural missing' },
  form: { nl: 'vorm, geen grondwoord', en: 'inflected form' },
  duplicate: { nl: 'dubbel', en: 'duplicate' },
  unknown: { nl: 'niet in het woordenboek', en: 'not in the dictionary' },
};

const CODE_NL = { pl: 'meervoud', pp: 'voltooid deelwoord', past: 'verleden tijd', pastPl: 'verleden tijd meervoud', pres3: 'hij-vorm', pres1: 'ik-vorm', pres2: 'jij-vorm', dim: 'verkleinwoord', adjE: 'vorm met -e', comp: 'vergrotende trap', sup: 'overtreffende trap' };

export async function validate(cands, dict, bank = []) {
  const issues = [];
  const bankByKey = new Map(), bankByImport = new Map();
  for (const e of bank) {
    if (e.deleted) continue;
    bankByKey.set(dupKey(e), e);
    if (e.importKey) bankByImport.set(e.importKey, e);
  }
  const seenKeys = new Map();

  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    const { word } = splitArticle(c.nl);
    const kind = guessKind(c.nl);
    c.kind = c.kind || kind;
    c.lemma = c.lemma || word;
    c.update = bankByImport.get(c.importKey)?.id || null;

    // duplicates inside this import and against the bank (an earlier import of the same row is an update, not a duplicate)
    const k = dupKey({ kind, lemma: word, nl: c.nl });
    if (seenKeys.has(k)) {
      issues.push({ i, type: 'duplicate', with: seenKeys.get(k), nl: `Staat al eerder in dit bestand (rij ${seenKeys.get(k) + 1}).`, en: `Already earlier in this file (row ${seenKeys.get(k) + 1}).`, fix: { field: 'skip', value: true } });
    } else seenKeys.set(k, i);
    const inBank = bankByKey.get(k);
    if (inBank && !c.update) {
      issues.push({ i, type: 'duplicate', bankId: inBank.id, nl: `Staat al in je woordenbank: ${inBank.nl}${inBank.tr ? ' = ' + inBank.tr : ''}.`, en: `Already in your bank: ${inBank.nl}.`, fix: { field: 'merge', value: inBank.id } });
    }

    if (kind !== 'word') {
      // chunks: check each word for typos only
      for (const w of word.split(/\s+/)) {
        const ww = w.replace(/[.,!?;:]+$/, '');
        if (!ww || /\d/.test(ww)) continue;
        if ((await dict.entries(ww)).length || (await dict.analyses(ww)).length) continue;
        const near = [...new Set(await dict.near(ww))];
        if (near.length) {
          const fixed = c.nl.replace(ww, near[0]);
          issues.push({ i, type: 'typo', nl: `${ww} staat niet in het woordenboek. Bedoel je ${near[0]}?`, en: `${ww} is not in the dictionary. Did you mean ${near[0]}?`, fix: { field: 'nl', value: fixed }, alt: near.slice(1, 4) });
        }
      }
      continue;
    }

    const es = await dict.entries(word);
    const an = es.length ? [] : await dict.analyses(word);
    if (!es.length && !an.length) {
      const ger = germanLeak(word);
      if (ger?.dutch && !ger.dutch.includes('/') && !ger.dutch.includes(' ')) {
        const art = c.art ? `${c.art} ` : '';
        issues.push({ i, type: 'german', nl: ger.nl, en: ger.en, fix: { field: 'nl', value: art + ger.dutch, lemma: ger.dutch } });
        continue;
      }
      const near = [...new Set(await dict.near(word))];
      if (near.length) {
        const art = c.art ? `${c.art} ` : '';
        issues.push({ i, type: 'typo', nl: `${word} staat niet in het woordenboek. Bedoel je ${near[0]}?`, en: `${word} is not in the dictionary. Did you mean ${near[0]}?`, fix: { field: 'nl', value: art + near[0], lemma: near[0] }, alt: near.slice(1, 4) });
      } else {
        issues.push({ i, type: 'unknown', nl: `${word} staat niet in het woordenboek (geen voorstel).`, en: `${word} is not in the dictionary.` });
      }
      continue;
    }
    if (!es.length && an.length) {
      const [l, code] = an[0];
      issues.push({ i, type: 'form', nl: `${word} is ${CODE_NL[code] ? 'de ' + CODE_NL[code] : 'een vorm'} van ${l}. Als grondwoord opslaan?`, en: `${word} is a form of ${l}. Save the base word?`, fix: { field: 'lemma', value: l } });
      continue;
    }
    const noun = es.find((e) => e.p === 'noun');
    const verb = es.find((e) => e.p === 'verb');
    const pos = (noun && (!verb || (noun.fr || 1e9) <= (verb.fr || 1e9))) ? 'noun' : es[0].p;
    c.pos = c.pos || pos;
    if (pos === 'noun' && noun) {
      if (!c.art && noun.a) {
        issues.push({ i, type: 'article', nl: `Geen lidwoord. Woordenboek: ${noun.a} ${word}.`, en: `No article. Dictionary: ${noun.a} ${word}.`, fix: { field: 'art', value: noun.a } });
      } else if (c.art && noun.a && !noun.a.split('/').includes(c.art)) {
        issues.push({ i, type: 'articleDiff', nl: `Jij hebt ${c.art} ${word}; het woordenboek zegt ${noun.a} ${word}.`, en: `You have ${c.art}; the dictionary says ${noun.a}.`, fix: { field: 'art', value: noun.a } });
      }
      if (!c.pl && noun.pl?.length) issues.push({ i, type: 'plural', nl: `Meervoud: ${noun.pl.join(' / ')}.`, en: `Plural: ${noun.pl.join(' / ')}.`, fix: { field: 'pl', value: noun.pl[0] } });
    }
    if (pos === 'verb' && verb?.v && !c.vf) {
      const v = verb.v;
      const aux = v.aux === 'z' ? 'is' : v.aux === 'hz' ? 'is/heeft' : 'heeft';
      issues.push({ i, type: 'forms', nl: `Vormen: ${word} – ${v.ps || '?'} – ${aux} ${v.pp || '?'}.`, en: `Forms: ${word} – ${v.ps || '?'} – ${aux} ${v.pp || '?'}.`, fix: { field: 'vf', value: vfFromDict(v) } });
    }
  }
  return issues;
}

export function vfFromDict(v) {
  const F = (c, old) => v.f?.[c]?.[0] || old || '';
  return { p1: F('ik', v.p1), p3: F('hij', v.p3), ps: F('ps', v.ps), psPl: F('ppl', v.pl), pp: F('pp', v.pp), aux: v.aux || 'h', auxNote: v.auxN || '', auxDefault: !!v.auxD && v.k?.aux !== 2, type: v.t || '', sep: v.sep || '' };
}

// Applies accepted fixes to candidates (returns new objects; rejected issues change nothing).
export function applyFixes(cands, issues, accepted) {
  const out = cands.map((c) => ({ ...c }));
  for (const is of issues) {
    if (!accepted.has(is) || !is.fix) continue;
    const c = out[is.i];
    const { field, value } = is.fix;
    if (field === 'skip') c.skip = true;
    else if (field === 'merge') c.mergeInto = value;
    else if (field === 'nl') { c.nl = value; c.lemma = is.fix.lemma || splitArticle(value).word; }
    else c[field] = value;
  }
  return out;
}

// Nearest dictionary words by edit distance: used by dict.near (kept here to test it).
export function nearest(word, keys, max = 2, n = 4) {
  const w = norm(word);
  const scored = [];
  for (const k of keys) {
    if (Math.abs(k.length - w.length) > max) continue;
    const d = editDistance(w, k, max);
    if (d <= max && k !== w) scored.push([d, k]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].length - b[1].length);
  return scored.slice(0, n).map((x) => x[1]);
}
