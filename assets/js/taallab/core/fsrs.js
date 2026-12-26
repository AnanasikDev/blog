// Taallab — spaced repetition with FSRS-5 (the scheduler Anki uses since 23.10), default weights.
// One card state per skill of an entry: { st, due, s, d, reps, lapses, last }.
//   st: 0 new, 1 learning, 2 review, 3 relearning     due/last: ms timestamps
//   s: stability in days (interval at which recall drops to 90%)     d: difficulty 1..10
// Ratings: 1 again (fout), 2 hard (moeilijk / gegokt), 3 good (goed), 4 easy (makkelijk).

export const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192,
  1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5;
const FACTOR = 19 / 81; // so that R(S, S) = 0.9
const DAY = 86400000;
const MIN = 60000;

export const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4;

export const newCard = (now = Date.now()) => ({ st: 0, due: now, s: 0, d: 0, reps: 0, lapses: 0, last: 0 });

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const retrievability = (elapsedDays, s) => (s > 0 ? Math.pow(1 + FACTOR * elapsedDays / s, DECAY) : 0);

export function intervalDays(s, retention = 0.9, maxDays = 365) {
  const i = (s / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
  return clamp(Math.round(i), 1, maxDays);
}

const initS = (g) => Math.max(W[g - 1], 0.1);
const initD = (g) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);

function nextD(d, g) {
  const delta = -W[6] * (g - 3);
  const dp = d + delta * (10 - d) / 9;               // linear damping
  return clamp(W[7] * initD(4) + (1 - W[7]) * dp, 1, 10); // mean reversion
}

function recallS(d, s, r, g) {
  const hard = g === HARD ? W[15] : 1;
  const easy = g === EASY ? W[16] : 1;
  return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1);
}

function forgetS(d, s, r) {
  const f = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
  return Math.min(f, s);
}

const shortTermS = (s, g) => s * Math.exp(W[17] * (g - 3 + W[18]));

// Applies a rating and returns the new card state (the input is not changed).
// opts.retention: wanted recall probability; opts.maxDays: longest interval.
export function review(card, g, now = Date.now(), opts = {}) {
  const { retention = 0.9, maxDays = 365 } = opts;
  g = clamp(Math.round(g), 1, 4);
  const c = { ...card };
  const elapsed = c.last ? Math.max(0, (now - c.last) / DAY) : 0;

  if (c.st === 0 || !c.s) {
    c.s = initS(g);
    c.d = initD(g);
  } else if (elapsed < 1) {
    // same-day repeat: short-term stability formula
    c.s = Math.max(0.1, shortTermS(c.s, g));
    c.d = nextD(c.d, g);
  } else {
    const r = retrievability(elapsed, c.s);
    c.d = nextD(c.d, g);
    c.s = g === AGAIN ? Math.max(0.1, forgetS(card.d, c.s, r)) : recallS(card.d, c.s, r, g);
  }

  c.reps += 1;
  c.last = now;
  if (g === AGAIN) {
    if (c.st === 2) c.lapses += 1;
    c.st = c.st === 0 || c.st === 1 ? 1 : 3;
    c.due = now + 5 * MIN; // back later in this session or the next one
  } else if (g === HARD && (c.st === 0 || c.st === 1)) {
    c.st = 1;
    c.due = now + 15 * MIN;
  } else {
    c.st = 2;
    c.due = now + intervalDays(c.s, retention, maxDays) * DAY;
  }
  return c;
}

// What each rating would do, for showing "3 d" under the buttons.
export function preview(card, now = Date.now(), opts) {
  return [AGAIN, HARD, GOOD, EASY].map((g) => review(card, g, now, opts).due - now);
}

export function fmtInterval(ms) {
  const m = ms / MIN;
  if (m < 60) return `${Math.max(1, Math.round(m))} min`;
  const h = m / 60;
  if (h < 24) return `${Math.round(h)} u`;
  const d = h / 24;
  if (d < 31) return `${Math.round(d)} d`;
  if (d < 365) return `${Math.round(d / 30)} mnd`;
  return `${(d / 365).toFixed(1)} j`;
}

// Probability that the skill is remembered now: used for "strength" bars. New cards: null.
export function strength(card, now = Date.now()) {
  if (!card || card.st === 0 || !card.s) return null;
  return retrievability(Math.max(0, (now - card.last) / DAY), card.s);
}
