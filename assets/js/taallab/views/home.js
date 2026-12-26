// Taallab — today: one clear next step. New visitors get something useful within a minute.

import { h, btn, clear, icon, ago, toast } from '../ui/dom.js';
import { L, LH } from '../ui/i18n.js';
import { buildQueue } from '../core/review.js';
import { hasOpenSession } from './review.js';
import { entryFields } from '../ui/dictpanel.js';

// Everyday starter words (chosen by hand; articles, forms and sentences come from the dictionary).
export const STARTER = [
  'afspraak', 'boodschappen', 'rekening', 'fiets', 'boterham', 'vergeten', 'betalen', 'gezellig',
  'eigenlijk', 'bellen', 'weer', 'meteen', 'straks', 'trein', 'huis', 'werk', 'proberen', 'zoeken',
  'genoeg', 'kopen', 'koken', 'tekenen', 'spel', 'park', 'winkel', 'buurman', 'begrijpen', 'antwoord',
  'vraag', 'schrijven', 'brief', 'verhuizen', 'lekker', 'moe', 'druk', 'rustig', 'vroeg', 'laat',
];

export function homeView(app, params = {}) {
  const el = h('section', { class: 'tl-view tl-home' });
  render();
  if (params.starter) addStarter();

  function render() {
    const n = app.bank.size();
    const due = n ? buildQueue(app.bank.all(), { limit: 200, newLimit: 0, lists: Object.fromEntries(app.bank.lists.map((l) => [l.id, l])) }).length : 0;
    const fresh = n ? buildQueue(app.bank.all(), { limit: 200, newLimit: app.bank.settings.daily.newLimit, lists: Object.fromEntries(app.bank.lists.map((l) => [l.id, l])) }).length - due : 0;
    const open = hasOpenSession();
    const hello = greeting();

    const main = h('div', { class: 'tl-card tl-hero' },
      h('div', { class: 'tl-tiles-deco', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
      h('p', { class: 'tl-hero-hi' }, hello),
      n ? h('h2', { class: 'tl-h1' }, due || fresh ? LH('Klaar voor vijf minuten?', 'Ready for five minutes?') : LH('Alles is herhaald', 'All caught up'))
        : h('h2', { class: 'tl-h1' }, LH('Nederlands oefenen, in korte rondes', 'Practise Dutch in short rounds')),
      n ? h('p', {}, due ? L(`${due} herhalingen klaar`, `${due} reviews due`) : '', due && fresh ? ' · ' : '', fresh ? L(`${fresh} nieuwe`, `${fresh} new`) : '', !due && !fresh ? L('Lees een tekst of doe een de/het-ronde.', 'Read a text or do a de/het round.') : '')
        : h('p', {}, L('Klik op woorden in teksten, bewaar ze, en oefen ze in zinnen: betekenis, de/het, vormen en op gehoor apart.', 'Click words in texts, save them, and practise them in sentences: meaning, article, forms and listening separately.')),
      h('div', { class: 'tl-row' },
        open ? btn(LH('Ga verder', 'Continue'), () => app.go('oefenen'), 'tl-btn--primary tl-btn--big')
          : n && (due || fresh) ? btn(LH('Start', 'Start'), () => app.go('oefenen', { restart: true }), 'tl-btn--primary tl-btn--big')
            : !n ? btn(LH('De/het-ronde: 2 minuten', 'De/het round: 2 minutes'), () => app.go('dehet'), 'tl-btn--primary tl-btn--big') : null,
        !n ? btn(L('Startwoorden oefenen', 'Practise starter words'), addStarter, 'tl-btn--big') : null,
        n && !due && !fresh ? btn(L('De/het-ronde', 'De/het round'), () => app.go('dehet'), 'tl-btn--primary') : null));

    const tiles = h('div', { class: 'tl-tiles' },
      tile('dehet', L('De/het-ronde', 'De/het round'), L('12 woorden, eerlijk gemengd', '12 nouns, fairly mixed'), () => app.go('dehet')),
      tile('read', L('Lezen', 'Read'), L('plak een appje of artikel', 'paste a message or article'), () => app.go('lezen')),
      tile('search', L('Opzoeken', 'Look up'), L('toets / of Ctrl+K', 'key / or Ctrl+K'), () => app.dictPanel.focus()),
      tile('upload', L('Importeren', 'Import'), L('Anki, CSV, notities', 'Anki, CSV, notes'), () => app.go('meer', { tab: 'import' })));

    clear(el).append(main, tiles, backupLine(), weakSpots());
  }

  function tile(ico, title, sub, onclick) {
    return h('button', { type: 'button', class: 'tl-tile', onclick }, h('span', { class: 'tl-tile-ico' }, ico === 'dehet' ? h('span', { class: 'tl-dehet-ico' }, 'de', h('b', {}, 'het')) : icon(ico, 22)),
      h('strong', {}, title), h('small', {}, sub));
  }

  function greeting() {
    const hr = new Date().getHours();
    return hr < 6 ? L('Goedenacht', 'Good night') : hr < 12 ? L('Goedemorgen', 'Good morning') : hr < 18 ? L('Goedemiddag', 'Good afternoon') : L('Goedenavond', 'Good evening');
  }

  function backupLine() {
    const last = app.lastBackup();
    const n = app.bank.size();
    if (!n) return null;
    const old = !last || Date.now() - last > 7 * 86400000;
    return h('p', { class: ['tl-backupline', old && 'tl-warn'] }, icon('download', 14), ' ',
      L(`Laatste back-up: ${ago(last, 'nl')}.`, `Last backup: ${ago(last, 'en')}.`), ' ',
      h('a', { href: '#meer', onclick: (e) => { e.preventDefault(); app.go('meer', { tab: 'backup' }); } }, old ? L('Maak er nu een', 'Make one now') : L('Back-up', 'Backup')),
      old ? h('span', { class: 'tl-muted' }, L(' — je woorden staan alleen in deze browser.', ' — your words exist only in this browser.')) : null);
  }

  // Words that keep failing: one line, only when there is something to say
  function weakSpots() {
    const often = app.bank.all().filter((e) => (e.stats?.wrong || 0) >= 3).sort((a, b) => b.stats.wrong - a.stats.wrong).slice(0, 6);
    if (!often.length) return null;
    return h('div', { class: 'tl-card tl-weak' }, h('h3', { class: 'tl-h3' }, LH('Blijven lastig', 'Keep failing')),
      h('p', {}, often.map((e) => [h('button', { type: 'button', class: 'tl-linkword', onclick: () => app.editEntry(e) }, e.nl), h('small', { class: 'tl-muted' }, ` ${e.stats.wrong}× `)])),
      btn(L('Oefen deze', 'Practise these'), () => app.go('oefenen', { restart: true, queue: often.map((e) => ({ id: e.id, skill: e.skills.use ? 'use' : 'meaning' })) }), 'tl-btn--small'));
  }

  async function addStarter() {
    let list = app.bank.lists.find((l) => l.id === 'start');
    if (!list) await app.bank.saveLists([...app.bank.lists, { id: 'start', name: L('Startwoorden', 'Starter words'), mode: 'review' }]);
    const have = new Set(app.bank.all().map((e) => e.lemma));
    const pick = STARTER.filter((w) => !have.has(w)).slice(0, 8);
    if (!pick.length) { toast(app.root, L('Je hebt alle startwoorden al.', 'You already have all starter words.')); return; }
    const added = [];
    for (const w of pick) {
      try {
        const es = await app.dict.entries(w);
        const e = es.sort((a, b) => (a.fr || 1e9) - (b.fr || 1e9))[0];
        if (!e) continue;
        const f = { ...entryFields(e), list: 'start', source: L('startwoorden', 'starter words') };
        const s = e.tx?.[0];
        if (s) f.ctx = [{ text: s[0], tr: s[1], src: { type: 'dict', title: 'Tatoeba' }, added: Date.now() }];
        added.push(await app.bank.add(f));
      } catch (err) { console.error(err); }
    }
    if (!added.length) { toast(app.root, L('Het woordenboek kon niet laden.', 'The dictionary could not load.'), { error: true }); return; }
    toast(app.root, L(`${added.length} startwoorden in je bank (lijst “Startwoorden”).`, `${added.length} starter words added (list “Starter words”).`), { action: () => app.bank.remove(added.map((e) => e.id)), label: L('Ongedaan maken', 'Undo') });
    app.go('oefenen', { restart: true, queue: added.map((e) => ({ id: e.id, skill: 'meaning' })), title: L('Startwoorden', 'Starter words') });
  }

  const off = app.bank.on(() => { if (el.isConnected) render(); });
  return { el, dispose: off };
}
