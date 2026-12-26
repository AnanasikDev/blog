// Taallab — the bigger exercise data files next to the dictionary (verbs.json, dehet.json). They come from this
// website only; the first time, the app says how big they are and asks before loading.

import { h, btn, sheet } from '../ui/dom.js';
import { L } from '../ui/i18n.js';

export const EXTRA = {
  'verbs.json': { mb: 2, nl: 'werkwoorden met vormen en voorbeeldzinnen', en: 'verbs with forms and example sentences' },
  'dehet.json': { mb: 0.7, nl: 'de/het-paren, bijvoeglijke naamwoorden en zinsdelen', en: 'de/het pairs, adjectives and phrases' },
};

export async function loadExtra(app, name) {
  app._extra = app._extra || {};
  if (app._extra[name]) return app._extra[name];
  const ok = (await app.bank.kvGet(`extraOk:${name}`)) || (await askLoad(app, name));
  if (!ok) return null;
  await app.bank.kvSet(`extraOk:${name}`, true);
  app._extra[name] = fetch(app.base + 'dict/' + name).then((r) => {
    if (!r.ok) throw new Error(`${r.status} ${name}`);
    return r.json();
  }).catch((err) => { delete app._extra[name]; throw err; });
  return app._extra[name];
}

function askLoad(app, name) {
  const x = EXTRA[name] || { mb: '?', nl: name, en: name };
  return new Promise((resolve) => {
    let done = false;
    const s = sheet(app.root, {
      title: L('Oefendata laden?', 'Load exercise data?'),
      body: h('div', { class: 'tl-stack' },
        h('p', {}, L(`Deze oefening heeft een bestand nodig van deze website: ${x.nl}, ongeveer ${String(x.mb).replace('.', ',')} MB. Het wordt één keer geladen en daarna offline bewaard.`,
          `This exercise needs a file from this website: ${x.en}, about ${x.mb} MB. It loads once and is then kept offline.`)),
        h('div', { class: 'tl-row tl-row--end' },
          btn(L('Niet nu', 'Not now'), () => { done = true; s.close(); resolve(false); }, 'tl-btn--quiet'),
          btn(L('Laden', 'Load'), () => { done = true; s.close(); resolve(true); }, 'tl-btn--primary'))),
      onClose: () => { if (!done) resolve(false); },
    });
  });
}
