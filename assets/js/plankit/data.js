// PlanKit — the files it keeps, and the sample data a new location starts with.
//
//   plankit.json          marks the folder as PlanKit's (format version, creation time)
//   settings.json         week / day maximum, weekend, categories
//   tasks.json            the pool: { "tasks": [task] }
//   notes.md              free-form notes, plain Markdown
//   days/YYYY-MM-DD.json  one day: { date, tasks: [task], note }
//   weeks/YYYY-MM-DD.json one week, named by its Monday: { week, note }
//
// A task is described in model.js. Everything is plain text, so it can be read, edited,
// synced or versioned outside the app.

import { newId, isoDate, shiftDate } from './dom.js';
import { normTask, normSettings, DEFAULT_SETTINGS, mondayOf } from './model.js';

export const MANIFEST = 'plankit.json';
export const SETTINGS = 'settings.json';
export const POOL = 'tasks.json';
export const NOTES = 'notes.md';
export const OWN_FILES = [MANIFEST, SETTINGS, POOL, NOTES, 'days/', 'weeks/'];
export const isOwn = (path) => OWN_FILES.some((o) => (o.endsWith('/') ? path.startsWith(o) : path === o));
export const manifest = () => json({ app: 'plankit', version: 2, created: new Date().toISOString() });
export const dayPath = (date) => `days/${date}.json`;
export const weekPath = (monday) => `weeks/${monday}.json`;

export const json = (v) => JSON.stringify(v, null, 2) + '\n';

export function parseJson(text, fallback) {
  if (text == null) return fallback;
  try { return JSON.parse(text) ?? fallback; } catch { return fallback; }
}

const taskList = (v) => (Array.isArray(v) ? v.filter((t) => t && typeof t === 'object').map(normTask) : []);

export function readDay(text, date) {
  const d = parseJson(text, {});
  return { date, tasks: taskList(d.tasks), note: String(d.note ?? '') };
}
export const readPool = (text) => ({ tasks: taskList(parseJson(text, {}).tasks) });
export const readWeek = (text, monday) => ({ week: monday, note: String(parseJson(text, {}).note ?? '') });
export const readSettings = (text) => normSettings(parseJson(text, {}));

// ---- sample data -----------------------------------------------------------------------------

const T = (text, cat, prio, est, status = 'todo', spent = 0, pct = 0) => ({ id: newId(), text, cat, prio, status, pct, est, spent, timer: null });

const SAMPLE_DAYS = [
  [
    T('Plan the week', 'planning', 'orange', 30, 'done', 25),
    T('Feature X: data model', 'project', 'red', 180, 'done', 210),
    T('Review PR from the team', 'helping', 'yellow', 45, 'done', 60),
    T('Lunch walk', 'rest', '', 30, 'done', 40),
    T('Update API docs', 'docs', 'green', 60, 'postponed'),
  ],
  [
    T('Standup + planning', 'planning', '', 20, 'done', 20),
    T('Feature X: UI', 'project', 'red', 240, 'partial', 200, 70),
    T('Read about CRDTs', 'research', 'teal', 60, 'done', 45),
    T('Update API docs', 'docs', 'green', 60, 'done', 75),
  ],
  [
    T('Team lecture: profiling', 'lecture', 'yellow', 90, 'done', 95),
    T('Feature X: UI (finish)', 'project', 'red', 120, 'progress', 50),
    T('Help onboarding new colleague', 'helping', 'orange', 60, 'todo'),
    T('Course: chapter 4', 'selfstudy', 'blue', 60, 'cancelled'),
  ],
  [
    T('Feature X: tests', 'project', 'red', 180),
    T('Write design notes', 'docs', 'yellow', 60),
    T('Research: caching options', 'research', 'teal', 90),
  ],
  [
    T('Weekly review', 'planning', 'orange', 30),
    T('Demo prep', 'project', 'orange', 60),
    T('Course: chapter 5', 'selfstudy', 'blue', 60),
  ],
];

export async function seed(store) {
  const today = isoDate();
  const monday = mondayOf(today);
  await store.write(MANIFEST, manifest());
  await store.write(SETTINGS, json(normSettings(DEFAULT_SETTINGS)));
  await store.write(POOL, json({ tasks: [
    T('Migrate CI to the new runners', 'project', 'orange', 240),
    T('Benchmark the search service', 'research', 'yellow', 180),
    T('Write the onboarding guide', 'docs', 'green', 120),
    T('Quarterly report outline', 'docs', 'red', 90),
    T('Clean up old branches', 'project', 'blue', 30),
    T('Course: chapters 6–8', 'selfstudy', 'teal', 180),
    T('Prepare a talk on profiling', 'lecture', '', 240),
  ] }));
  await store.write(NOTES, '# Notes\n\nPlain Markdown. Edit it here or in any text editor:\nPlanKit reloads it when you come back to the tab.\n');
  for (let i = 0; i < SAMPLE_DAYS.length; i++) {
    const date = shiftDate(monday, i);
    const tasks = SAMPLE_DAYS[i].map((t) => ({ ...t, id: newId() }));
    if (date > today) for (const t of tasks) { t.status = 'todo'; t.spent = 0; t.pct = 0; } // nothing happened yet
    await store.write(dayPath(date), json({ date, tasks, note: i === 0 ? 'Good start, the data model took longer than planned.' : '' }));
  }
  await store.write(weekPath(monday), json({ week: monday, note: 'Goal: ship Feature X to staging by Friday.' }));
}
