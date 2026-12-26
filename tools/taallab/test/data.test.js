// The dictionary data: articles, plurals, verb forms, base forms, separable verbs, compounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dict } from './helpers.js';
import { lookupAt, splitCompound } from '../../../assets/js/taallab/core/morph.js';
import { tokenize } from '../../../assets/js/taallab/core/text.js';

const first = async (w, pos) => (await dict.entries(w)).find((e) => !pos || e.p === pos);

test('nouns: article, plural, diminutive', async () => {
  const huis = await first('huis', 'noun');
  assert.equal(huis.a, 'het');
  assert.deepEqual(huis.pl, ['huizen']);
  assert.equal(huis.dim[0], 'huisje');
  assert.equal((await first('boom', 'noun')).pl[0], 'bomen');
  assert.equal((await first('brief', 'noun')).pl[0], 'brieven');
  assert.equal((await first('stad', 'noun')).pl[0], 'steden');
  assert.equal((await first('schip', 'noun')).pl[0], 'schepen');
  assert.equal((await first('tafel', 'noun')).a, 'de');
  assert.equal((await first('aanrecht', 'noun')).a, 'de/het');
});

test('verbs: principal parts and auxiliaries', async () => {
  const s = (await first('schrijven', 'verb')).v;
  assert.equal(s.ps, 'schreef');
  assert.equal(s.pp, 'geschreven');
  assert.equal(s.t, 'st');
  const b = (await first('betalen', 'verb')).v;
  assert.equal(b.pp, 'betaald');
  assert.equal(b.t, 'wk');
  const g = (await first('gaan', 'verb')).v;
  assert.equal(g.aux, 'z');
  const v = (await first('vergeten', 'verb')).v;
  assert.equal(v.aux, 'hz', 'vergeten takes both is and heeft');
  const o = (await first('opbellen', 'verb')).v;
  assert.equal(o.sep, 'op');
  assert.equal(o.pp, 'opgebeld');
});

test('base forms: geschreven, kinderen, mooiere', async () => {
  assert.equal((await dict.analyses('geschreven'))[0][0], 'schrijven');
  assert.equal((await dict.analyses('kinderen'))[0][0], 'kind');
  assert.equal((await dict.analyses('mooiere'))[0][0], 'mooi');
  assert.equal((await dict.analyses('Kinderen'))[0][0], 'kind');
});

test('scenario 5: belt and op in "Hij belt me straks op" give opbellen', async () => {
  const text = 'Hij belt me straks op.';
  const toks = tokenize(text);
  const iBelt = toks.findIndex((t) => t.t === 'belt');
  const iOp = toks.findIndex((t) => t.t === 'op');
  const a = await lookupAt(toks, iBelt, dict);
  assert.equal(a[0].lemma, 'opbellen');
  assert.equal(a[0].why, 'separable');
  const b = await lookupAt(toks, iOp, dict);
  assert.equal(b[0].lemma, 'opbellen');
  assert.ok(!b.some((r) => r.lemma === 'opbelt'), 'a form ("opbelt") is not offered as a separate verb');
});

test('separable verbs do not cross a clause boundary', async () => {
  const text = 'Ik bel je, want op het werk is het druk.';
  const toks = tokenize(text);
  const a = await lookupAt(toks, toks.findIndex((t) => t.t === 'bel'), dict);
  assert.ok(!a.some((r) => r.lemma === 'opbellen'));
});

test('a selected chunk: in ieder geval', async () => {
  const toks = tokenize('Ik kom in ieder geval morgen.');
  const r = await lookupAt(toks, toks.findIndex((t) => t.t === 'ieder'), dict, { selection: 'in ieder geval' });
  assert.equal(r[0].lemma, 'in ieder geval');
});

test('compounds: fietssleutel = fiets + sleutel', async () => {
  const p = await splitCompound('fietssleutel', dict);
  assert.deepEqual(p, ['fiets', 'sleutel']);
});

test('typo suggestions', async () => {
  assert.equal((await dict.near('schrijfen'))[0], 'schrijven');
  assert.equal((await dict.near('praktjik'))[0], 'praktijk');
});

test('english to dutch', async () => {
  const r = await dict.english('to pay');
  assert.equal(Array.isArray(r[0]) ? r[0][0] : r[0], 'betalen');
});

test('Tatoeba examples carry id and author for attribution', async () => {
  const e = await first('huis', 'noun');
  assert.ok(e.tx.length >= 2);
  const [nl, en, id, user] = e.tx[0];
  assert.ok(nl && en && id > 0 && Number.isInteger(user));
});
