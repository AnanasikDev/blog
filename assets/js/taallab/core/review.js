// Taallab — review sessions: which skill cards come up, what each card asks, how an answer updates skills.

import { review as fsrsReview, AGAIN, HARD, GOOD, EASY } from './fsrs.js';
import { makeGap } from './exporters.js';
import { hash, norm } from './text.js';

// One session: due cards first (most overdue first, mixed over entries), then new ones up to the daily limit.
// lists: { [listId]: { mode: 'review' | 'collect' } }; 'collect' lists are not reviewed here.
export function buildQueue(entries, { now = Date.now(), limit = 20, newLimit = 8, newToday = 0, lists = {}, skills = null } = {}) {
  const due = [], fresh = [];
  for (const e of entries) {
    if (e.deleted || lists[e.list]?.mode === 'collect') continue;
    for (const [skill, c] of Object.entries(e.skills || {})) {
      if (skills && !skills.includes(skill)) continue;
      if (c.st === 0) { if (c.due <= now + 6 * 3600000) fresh.push({ id: e.id, skill, due: c.due, created: e.created }); }
      else if (c.due <= now) due.push({ id: e.id, skill, over: (now - c.due) / Math.max(1, c.s * 86400000) });
    }
  }
  due.sort((a, b) => b.over - a.over);
  // new: one skill per entry per session, meaning first; older entries first
  const order = { meaning: 0, use: 1, artpl: 2, forms: 3, ear: 4 };
  fresh.sort((a, b) => a.created - b.created || order[a.skill] - order[b.skill]);
  const newPicked = [];
  const usedNew = new Set();
  for (const f of fresh) {
    if (newPicked.length >= Math.max(0, newLimit - newToday)) break;
    if (usedNew.has(f.id)) continue;
    usedNew.add(f.id);
    newPicked.push(f);
  }
  const d = due.slice(0, limit);
  const q = spread([...d, ...newPicked.slice(0, Math.max(0, limit - d.length))]);
  return q.map(({ id, skill }) => ({ id, skill }));
}

// The same entry should not come twice in a row.
function spread(items) {
  const out = [];
  const rest = items.slice();
  while (rest.length) {
    const lastId = out.length ? out[out.length - 1].id : null;
    const i = rest.findIndex((x) => x.id !== lastId);
    out.push(rest.splice(i < 0 ? 0 : i, 1)[0]);
  }
  return out;
}

// ---- cards ------------------------------------------------------------------------------------------------
// Card types: gap (sentence with a gap, type the word), nl2mean (see/hear Dutch, think of the meaning, self-grade),
// mean2nl (meaning or picture → type Dutch), artpl (de/het + plural), forms (verb forms), ear (hear → type).

// sentences: [{ text, tr, src, id }] that might contain the word; forms: all known forms of the lemma
// (with their codes { form: code }). Picks a sentence not seen before when possible.
export function pickGap(entry, sentences, formCodes = {}) {
  const forms = [entry.nl, entry.lemma, ...Object.keys(formCodes)].filter(Boolean);
  const seen = new Set(entry.seen || []);
  const options = [];
  for (const s of sentences) {
    const g = makeGap(s.text, forms);
    if (!g) continue;
    const key = hash(norm(s.text));
    options.push({ ...s, ...g, key, fresh: !seen.has(key), code: formCodes[norm(g.answer)] || (norm(g.answer) === norm(entry.lemma || '') ? 'inf' : 'word') });
  }
  if (!options.length) return null;
  // unseen first, then own context, then short
  options.sort((a, b) => (b.fresh - a.fresh) || ((b.src === 'ctx') - (a.src === 'ctx')) || a.text.length - b.text.length);
  return options[0];
}

export function cardType(entry, skill, { hasSentence = false, hasPicture = false } = {}) {
  switch (skill) {
    case 'use': return hasSentence ? 'gap' : 'mean2nl';
    case 'meaning': return hasPicture && entry.stats?.right > 2 ? 'pic2nl' : 'nl2mean';
    case 'artpl': return 'artpl';
    case 'forms': return entry.pos === 'verb' ? 'forms' : 'mean2nl';
    case 'ear': return 'ear';
    default: return 'nl2mean';
  }
}

// ---- grading ---------------------------------------------------------------------------------------------

// From a checked answer (check.js) to ratings for the skills it says something about.
//   guessed: the learner pressed "Ik gok" — a right guess is at most "hard" and does not count as mastered.
export function ratingsFor(skill, result, { guessed = false, selfGrade = null } = {}) {
  if (selfGrade) return { [skill]: guessed ? Math.min(selfGrade, HARD) : selfGrade };
  if (!result) return { [skill]: AGAIN };
  const t = result.type;
  if (result.ok) return { [skill]: guessed ? HARD : t === 'accent' ? GOOD : GOOD };
  switch (t) {
    case 'form':
      // the meaning was right: only the form skill fails
      if (skill === 'use') return { use: HARD, forms: AGAIN, meaning: GOOD };
      return { [skill]: AGAIN, ...(skill !== 'meaning' ? { meaning: GOOD } : {}) };
    case 'spelling':
      return { [skill]: HARD };
    case 'article':
      return { artpl: AGAIN };
    default:
      return { [skill]: AGAIN };
  }
}

// Applies ratings to an entry (returns a changed copy) and the log records to store.
export function applyAnswer(entry, skill, result, { now = Date.now(), guessed = false, selfGrade = null, card = '', sentenceKey = null, opts } = {}) {
  const e = { ...entry, skills: { ...entry.skills }, stats: { ...(entry.stats || {}), errors: { ...(entry.stats?.errors || {}) } } };
  const ratings = ratingsFor(skill, result, { guessed, selfGrade });
  for (const [s, g] of Object.entries(ratings)) {
    if (!e.skills[s]) continue;
    // a skill that was not asked is only nudged when it is due anyway, so one answer does not skip weeks
    if (s !== skill && e.skills[s].st !== 0 && e.skills[s].due > now && g >= GOOD) continue;
    e.skills[s] = fsrsReview(e.skills[s], g, now, opts);
  }
  const ok = result ? result.ok : selfGrade ? selfGrade >= GOOD : false;
  if (ok) e.stats.right = (e.stats.right || 0) + 1;
  else { e.stats.wrong = (e.stats.wrong || 0) + 1; e.stats.lastWrong = now; }
  if (guessed) e.stats.guessed = (e.stats.guessed || 0) + 1;
  if (result && !result.ok) e.stats.errors[result.type] = (e.stats.errors[result.type] || 0) + 1;
  if (sentenceKey && !(e.seen || []).includes(sentenceKey)) e.seen = [...(e.seen || []), sentenceKey].slice(-30);
  e.updated = now;
  const log = {
    t: now, kind: 'review', id: e.id, skill, card, ok, guessed,
    type: result ? result.type : selfGrade ? (selfGrade >= GOOD ? 'ok' : 'self') : 'unknown',
    expected: result?.expected ?? null, given: result?.given ?? null, ratings,
  };
  return { entry: e, log };
}

export { AGAIN, HARD, GOOD, EASY };
