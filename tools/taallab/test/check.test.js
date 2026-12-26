// Answer checking: meaning and form judged separately; the scenarios from the brief.
import test from 'node:test';
import assert from 'node:assert/strict';
import { check, articleStats, checkArticle } from '../../../assets/js/taallab/core/check.js';
import { dict } from './helpers.js';

async function run(expected, given, lemma, kind) {
  const lex = await dict.prepare([given, expected]);
  return check({ expected, given, lemma, kind, lex });
}

test('scenario 1: betalt for betaald is a form error with the stem rule', async () => {
  const r = await run('betaald', 'betalt', 'betalen', 'pp');
  assert.equal(r.ok, false);
  assert.equal(r.type, 'form');
  assert.match(r.nl, /betaald/);
  assert.match(r.nl, /stam betaal \+ d/);
  assert.match(r.nl, /werkwoord/i);
});

test('scenario 2: vergoten for vergeten is another real word (vergieten)', async () => {
  const r = await run('vergeten', 'vergoten', 'vergeten', 'pp');
  assert.equal(r.ok, false);
  assert.equal(r.type, 'confusion');
  assert.match(r.nl, /vergieten/);
  assert.equal(r.givenLemma, 'vergieten');
});

test('a real form of the right verb in the wrong place: betaalt for betaald', async () => {
  const r = await run('betaald', 'betaalt', 'betalen', 'pp');
  assert.equal(r.type, 'form');
  assert.match(r.nl, /Goed woord, verkeerde vorm/);
});

test('weak rule on a strong verb: gedrinkt', async () => {
  const r = await run('gedronken', 'gedrinkt', 'drinken', 'pp');
  assert.equal(r.type, 'form');
  assert.match(r.nl, /sterk/);
});

test('gelezd for gelezen is a form error, not meaning', async () => {
  const r = await run('gelezen', 'gelezd', 'lezen', 'pp');
  assert.equal(r.type, 'form');
});

test('ge- after be-: gebetaald', async () => {
  const r = await run('betaald', 'gebetaald', 'betalen', 'pp');
  assert.equal(r.type, 'form');
  assert.match(r.nl, /geen ge-/i);
});

test('German leaks are named', async () => {
  // lernen is also a (rare) Dutch verb in the dictionary data, so it is not called German
  const r2 = await run('leren', 'lernen', 'leren', 'inf');
  assert.notEqual(r2.type, 'german');
  const r3 = await run('natuurlijk', 'natürlich', 'natuurlijk', 'word');
  assert.equal(r3.type, 'german');
  assert.match(r3.nl, /Duits/);
});

test('vowel spelling: maaken and bom', async () => {
  const r = await run('maken', 'maaken', 'maken', 'inf');
  assert.equal(r.type, 'spelling');
  assert.match(r.nl, /open lettergreep/);
  const r2 = await run('boom', 'bom', 'boom', 'word');
  assert.ok(['spelling', 'confusion', 'form'].includes(r2.type), r2.type);
  assert.match(r2.nl, /boom/);
});

test('right answers, accents and alternatives', async () => {
  assert.equal((await run('geschreven', ' Geschreven ', 'schrijven', 'pp')).ok, true);
  const a = check({ expected: 'één', given: 'een' });
  assert.equal(a.ok, true);
  assert.equal(a.type, 'accent');
  assert.equal(check({ expected: ['fiets', 'rijwiel'], given: 'rijwiel' }).ok, true);
  assert.equal(check({ expected: 'fiets', given: '' }).type, 'unknown');
});

test('scenario 4: answering het to everything is guessing, not progress', () => {
  const answers = [];
  for (let i = 0; i < 8; i++) answers.push({ expected: i % 2 ? 'het' : 'de', given: 'het' });
  const s = articleStats(answers);
  assert.equal(s.accHet, 1);
  assert.equal(s.accDe, 0);
  assert.equal(s.balanced, 0.5);
  assert.equal(s.guessing, true);
  assert.equal(s.bias, 'het');
  const good = articleStats(answers.map((a) => ({ ...a, given: a.expected })));
  assert.equal(good.guessing, false);
  assert.equal(good.bias, null);
});

test('de/het: both articles accepted for de/het words', () => {
  assert.equal(checkArticle('de/het', 'het').ok, true);
  assert.equal(checkArticle('de/het', 'de').ok, true);
  assert.equal(checkArticle('het', 'de').type, 'article');
});

test('separable verbs: geopbeld and opgebelt', async () => {
  const v = (await dict.entries('opbellen'))[0].v;
  const lex = await dict.prepare(['geopbeld', 'opgebelt', 'opgebeld']);
  const a = check({ expected: 'opgebeld', given: 'geopbeld', lemma: 'opbellen', kind: 'pp', lex, verb: v });
  assert.equal(a.type, 'form');
  assert.match(a.nl, /tussen op en de stam/);
  const b = check({ expected: 'opgebeld', given: 'opgebelt', lemma: 'opbellen', kind: 'pp', lex, verb: v });
  assert.equal(b.type, 'form');
  assert.match(b.nl, /op \+ ge \+ stam bel \+ d/);
});

test('strong verbs show their principal parts from the data', async () => {
  const v = (await dict.entries('vergeten')).find((e) => e.v).v;
  const lex = await dict.prepare(['vergoten', 'vergeten']);
  const r = check({ expected: 'vergeten', given: 'vergoten', lemma: 'vergeten', kind: 'pp', lex, verb: v });
  assert.match(r.nl, /vergeten – vergat – is\/heeft vergeten/);
});

test('scenario 3: word order after daarom, an als-clause and omdat', async () => {
  const { wordOrder } = await import('../../../assets/js/taallab/core/dutch.js');
  const a = wordOrder('Daarom ik ben moe.');
  assert.equal(a.fixed, 'Daarom ben ik moe.');
  assert.match(a.nl, /plek 2/);
  assert.equal(wordOrder('Als het regent, ik blijf thuis.').fixed, 'Als het regent, blijf ik thuis.');
  assert.equal(wordOrder('Ik ga slapen, omdat ik ben moe.').fixed, 'Ik ga slapen, omdat ik moe ben.');
  assert.equal(wordOrder('Daarom ben ik moe.'), null);
  assert.equal(wordOrder('Ik ben moe.'), null);
  const r = check({ expected: 'Daarom ben ik moe.', given: 'Daarom ik ben moe', kind: 'sentence' });
  assert.equal(r.type, 'order');
  assert.match(r.nl, /Daarom ben ik moe/);
});
