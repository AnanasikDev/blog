// Taallab — the learning log. Every answer in every exercise is one record in the IndexedDB "log" store (it is in
// every backup), and this module turns the log into a plain-text report to paste into a chat with Claude.
//
// Attempt record (kind 'attempt'):
//   t        time (ms)                 ex      exercise id (conj, dehet, pairs, artword, adj, listen, review …)
//   set      the exercise settings that matter, as a short object (tense, order, mode, level, rate, hidePct …)
//   item     stable item key ("verb:lopen|jij|pres|q", "noun:huis", "phr:12345:2")
//   lemma    dictionary word, if any                    skill   what is scored (form, article, agreement, heard …)
//   sent     the sentence, if any (text)                sid     its source id (Tatoeba #, text id)
//   expected / given                                    ok      true / false
//   type     error type (check.js, verbs.js PROBLEM_NAMES, listening categories)
//   guess    the learner marked it as a guess           hints   list of hints used ("first", "slow", "again")
//   ms       response time                              chk     check status of the item (items.js CHECK)
//   listen   { plays, rate, hidePct } for listening     free    true when `given` is free writing (own sentence)
// Older records (kind 'review' and 'dehet') are read as attempts too.

const DAY = 86400000;

export function attemptLogger(app) {
  return async function logAttempt(rec) {
    const r = { kind: 'attempt', ...rec };
    if (r.ms != null) r.ms = Math.round(r.ms);
    await app.bank.log(r);
    return r;
  };
}

// Old records → the attempt shape.
export function normalize(l) {
  if (l.kind === 'attempt') return l;
  if (l.kind === 'review') {
    return { t: l.t, ex: `review:${l.card || l.skill}`, item: `entry:${l.id}`, lemma: l.lemma || l.nl, skill: l.skill,
      expected: l.expected, given: l.given, ok: !!l.ok, type: l.ok ? 'ok' : l.type, guess: !!l.guessed, set: { card: l.card || '' }, chk: 'own', ms: l.ms, sent: typeof l.sent === 'string' ? l.sent : undefined };
  }
  if (l.kind === 'dehet') {
    return { t: l.t, ex: 'dehet', item: `noun:${l.nl}`, lemma: l.nl, skill: 'article', expected: l.expected, given: l.given,
      ok: String(l.expected || '').split('/').includes(l.given), type: String(l.expected || '').split('/').includes(l.given) ? 'ok' : l.given ? 'article' : 'unknown', guess: !!l.guessed, set: {} };
  }
  return null;
}

export const EX_NAMES = {
  conj: 'werkwoorden vervoegen (verb conjugation)',
  dehet: 'de/het kiezen (article choice)',
  pairs: 'de/het met ander betekenis (meaning pairs)',
  artword: 'deze/dit, die/dat … (article-dependent words)',
  adj: 'bijvoeglijk naamwoord -e (adjective agreement)',
  listen: 'luisteren en invullen (listening gap-fill)',
  review: 'woordenbank-herhaling (word bank review)',
};
const exName = (ex) => EX_NAMES[ex] || EX_NAMES[ex.split(':')[0]] ? `${EX_NAMES[ex] || EX_NAMES[ex.split(':')[0]]}${ex.includes(':') ? ' · ' + ex.split(':')[1] : ''}` : ex;
const setStr = (s) => Object.entries(s || {}).filter(([, v]) => v !== '' && v != null && !(Array.isArray(v) && !v.length))
  .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('+') : v}`).join(', ');
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
const date = (t) => new Date(t).toISOString().slice(0, 10);
const q = (x) => (x == null || x === '' ? '∅' : `"${String(x).replace(/\s+/g, ' ').slice(0, 80)}"`);

// Build the report. all: every record (sorted by t). opts: { from, to, mode: 'summary'|'full', free: bool, lastExport }
export function buildReport(all, { from = 0, to = Date.now(), mode = 'summary', free = false, lastExport = 0 } = {}) {
  const recs = all.map(normalize).filter(Boolean).sort((a, b) => a.t - b.t);
  const inP = recs.filter((r) => r.t >= from && r.t <= to);
  const seenBefore = new Map(); // item → last time before
  const firstTry = new Set();
  const gaps = []; // { gap, ok } for retention
  for (const r of recs) {
    const prev = seenBefore.get(r.item);
    if (r.t >= from && r.t <= to) {
      if (prev == null) firstTry.add(r);
      else gaps.push({ gap: r.t - prev, ok: r.ok, ex: r.ex });
    }
    seenBefore.set(r.item, r.t);
  }
  const L = [];
  L.push('# Taallab learning log');
  L.push('');
  L.push('Legend: facts from the learner\'s own answers in the Taallab app (Dutch practice). "first try" = the first time this item was ever asked; ' +
    '"repeat" = asked before. "guess" = the learner marked the answer as a guess. Error types: stem, ending, vowel (irregular form), dt, ge (ge- prefix), ' +
    'aux (hebben/zijn), person, tense, position (jij before/after the verb), article (de/het), agreement (adjective -e or article word), ' +
    'order (word order), spelling, form (right word, wrong form), meaning, german (German word), not-heard / misheard / wrong-form / spelling-only (listening). ' +
    'Answers are quoted literally as typed. The app draws no conclusions about level.');
  L.push('');
  const ms = inP.reduce((s, r) => s + Math.min(r.ms || 0, 120000), 0);
  const days = new Set(inP.map((r) => date(r.t))).size;
  L.push(`Period: ${date(from || (recs[0]?.t ?? Date.now()))} – ${date(to)}${lastExport && from === lastExport ? ' (since last export)' : ''}. ` +
    `Attempts: ${inP.length} on ${days} day(s). Answer time measured: ${Math.round(ms / 60000)} min (each answer capped at 2 min; reading feedback not counted).`);
  if (!inP.length) { L.push('', 'No attempts in this period.'); return L.join('\n') + '\n'; }

  // per exercise
  L.push('', '## Per exercise');
  const byEx = group(inP, (r) => r.ex);
  for (const [ex, rs] of byEx) {
    const ok = rs.filter((r) => r.ok).length;
    const f = rs.filter((r) => firstTry.has(r)), fOk = f.filter((r) => r.ok).length;
    const rep = rs.filter((r) => !firstTry.has(r)), rOk = rep.filter((r) => r.ok).length;
    const g = rs.filter((r) => r.guess).length, gOk = rs.filter((r) => r.guess && r.ok).length;
    const h = rs.filter((r) => r.hints?.length).length;
    L.push(`- ${exName(ex)}: ${ok}/${rs.length} right (${pct(ok, rs.length)}); first try ${fOk}/${f.length}; repeat ${rOk}/${rep.length}; ` +
      `marked as guess ${g} (${gOk} right); with hints ${h}.`);
    const bySet = group(rs, (r) => setStr(r.set));
    if (bySet.size > 1 || [...bySet.keys()][0]) {
      for (const [s, xs] of [...bySet].sort((a, b) => b[1].length - a[1].length).slice(0, mode === 'full' ? 20 : 5)) {
        L.push(`    settings ${s || '(default)'}: ${xs.filter((r) => r.ok).length}/${xs.length} right`);
      }
    }
    const bySkill = group(rs, (r) => r.skill || '');
    if (bySkill.size > 1) L.push(`    per skill: ${[...bySkill].map(([k, xs]) => `${k || '-'} ${xs.filter((r) => r.ok).length}/${xs.length}`).join('; ')}`);
    const lis = rs.filter((r) => r.listen);
    if (lis.length) {
      const plays = lis.reduce((s, r) => s + (r.listen.plays || 0), 0);
      const byHide = group(lis, (r) => `${r.listen.hidePct ?? '?'}% hidden, speed ${r.listen.rate ?? 1}`);
      L.push(`    listening: ${plays} plays in total; ${[...byHide].map(([k, xs]) => `${k}: ${xs.filter((r) => r.ok).length}/${xs.length}`).join('; ')}`);
    }
  }
  // de/het balance
  const art = inP.filter((r) => r.skill === 'article' && /^(de|het)$/.test(r.expected || ''));
  if (art.length) {
    const de = art.filter((r) => r.expected === 'de'), het = art.filter((r) => r.expected === 'het');
    const saidHet = art.filter((r) => r.given === 'het').length;
    L.push('', '## de/het', `Asked de ${de.length}× (${de.filter((r) => r.ok).length} right), het ${het.length}× (${het.filter((r) => r.ok).length} right). ` +
      `Answered "het" ${saidHet}× of ${art.length}. Balanced accuracy (mean of de and het): ${de.length && het.length ? pct((de.filter((r) => r.ok).length / de.length + het.filter((r) => r.ok).length / het.length) * 50, 100) : '–'}.`);
  }

  // retention
  const ret = (lo, hi) => { const xs = gaps.filter((g) => g.gap >= lo && g.gap < hi); return `${xs.filter((g) => g.ok).length}/${xs.length}`; };
  L.push('', '## Right after a pause (same item asked again)',
    `after <1 h: ${ret(0, 3600000)} · ~1 day (12 h–3 days): ${ret(12 * 3600000, 3 * DAY)} · ~7 days (5–10 days): ${ret(5 * DAY, 10 * DAY)} · ~30 days (20–45 days): ${ret(20 * DAY, 45 * DAY)}`);

  // trend per week
  const byWeek = group(inP, (r) => weekOf(r.t));
  if (byWeek.size > 1) L.push('', '## Per week', ...[...byWeek].map(([w, rs]) => `- week of ${w}: ${rs.filter((r) => r.ok).length}/${rs.length} right; first try ${rs.filter((r) => firstTry.has(r) && r.ok).length}/${rs.filter((r) => firstTry.has(r)).length}`));

  // errors
  const wrong = inP.filter((r) => !r.ok && (free || !r.free));
  L.push('', '## Most frequent error types');
  const byType = group(wrong, (r) => `${r.ex.split(':')[0]} · ${r.type || '?'}`);
  for (const [k, rs] of [...byType].sort((a, b) => b[1].length - a[1].length).slice(0, mode === 'full' ? 40 : 12)) {
    const ex = rs.slice(-3).map((r) => `${q(r.given)} for ${q(r.expected)}${r.set && Object.keys(r.set).length ? ` [${setStr(r.set)}]` : ''}`).join('; ');
    L.push(`- ${k}: ${rs.length}× — e.g. ${ex}`);
  }
  // confusion pairs
  const conf = group(wrong.filter((r) => r.given && r.expected && !r.free), (r) => `${String(r.given).toLowerCase()} → ${String(r.expected).toLowerCase()}`);
  const confTop = [...conf].filter(([, rs]) => rs.length > 1).sort((a, b) => b[1].length - a[1].length).slice(0, mode === 'full' ? 40 : 12);
  if (confTop.length) L.push('', '## Repeated confusions (given → expected)', ...confTop.map(([k, rs]) => `- ${k}: ${rs.length}×`));

  // words
  const byLemma = group(inP.filter((r) => r.lemma), (r) => r.lemma);
  const stat = [...byLemma].map(([w, rs]) => ({ w, n: rs.length, ok: rs.filter((r) => r.ok).length }));
  const weak = stat.filter((s) => s.n >= 2 && s.ok / s.n < 0.6).sort((a, b) => a.ok / a.n - b.ok / b.n || b.n - a.n).slice(0, mode === 'full' ? 60 : 15);
  const strong = stat.filter((s) => s.n >= 3 && s.ok === s.n).sort((a, b) => b.n - a.n).slice(0, mode === 'full' ? 60 : 10);
  if (weak.length) L.push('', '## Words with most errors (≥2 attempts, <60% right)', weak.map((s) => `${s.w} ${s.ok}/${s.n}`).join(', '));
  if (strong.length) L.push('', '## Words always right (≥3 attempts)', strong.map((s) => `${s.w} ${s.n}×`).join(', '));

  // not practised
  const usedEx = new Set(inP.map((r) => r.ex.split(':')[0]));
  const notEx = Object.keys(EX_NAMES).filter((e) => !usedEx.has(e));
  const conj = inP.filter((r) => r.ex === 'conj');
  const notes = [];
  if (notEx.length) notes.push(`exercises not used: ${notEx.map((e) => EX_NAMES[e]).join('; ')}`);
  if (conj.length) {
    const tenses = new Set(conj.map((r) => r.set?.tense)), orders = new Set(conj.map((r) => r.set?.order));
    const nt = ['pres', 'past', 'perf', 'fut_g', 'fut_s', 'fut_p'].filter((x) => !tenses.has(x));
    const no = ['stat', 'q', 'inv', 'sub'].filter((x) => !orders.has(x));
    if (nt.length) notes.push(`conjugation tenses not practised: ${nt.join(', ')}`);
    if (no.length) notes.push(`conjugation word orders not practised: ${no.join(', ')}`);
  }
  if (notes.length) L.push('', '## Not practised in this period', ...notes.map((n) => `- ${n}`));

  if (mode === 'full') {
    L.push('', '## Full log (time · exercise · settings · item · sentence · expected · given · result · type · guess · hints · ms)');
    for (const r of inP) {
      if (r.free && !free) { L.push(`${new Date(r.t).toISOString().slice(0, 16)} · ${r.ex} · (free text left out) · ${r.ok ? 'right' : 'wrong'}`); continue; }
      L.push([new Date(r.t).toISOString().slice(0, 16), r.ex, setStr(r.set), r.item, r.sent ? q(r.sent) : '', q(r.expected), q(r.given),
        r.ok ? 'right' : 'wrong', r.type || '', r.guess ? 'guess' : '', (r.hints || []).join('+'), r.ms ?? '',
        r.listen ? `plays=${r.listen.plays} rate=${r.listen.rate} hidden=${r.listen.hidePct}%` : ''].join(' · '));
    }
  } else if (!free && inP.some((r) => r.free)) {
    L.push('', '(Free-written answers are left out; tick "include my own sentences" to add them.)');
  }
  return L.join('\n') + '\n';
}

function group(xs, key) {
  const m = new Map();
  for (const x of xs) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}

function weekOf(t) {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;
  return date(t - day * DAY);
}

// History of one item / word per skill: [{ t, ok, type, given }] newest last (for the word panel and weak-cell tables).
export function historyOf(all, pred) {
  return all.map(normalize).filter((r) => r && pred(r)).sort((a, b) => a.t - b.t);
}
