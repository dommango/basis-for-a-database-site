// derived.rarity(): each night scored by the average gap of its songs, the nights ranked by it, and
// the frontier any newest-night reading stops at. Pinned on synthetic setlists so the thin-sample,
// partial-setlist and no-setlist rules hold whatever the real archive later grows into.
// Usage: node --test tests/rarity.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const CORE = ['Home Again', 'Crickets', 'Aceetobee', 'Above the Waves', 'Svenghali', 'Helicopters', 'Pimp Blue Van', 'Spraypaint'];

// A two-set night: the core songs with the last of them opening Set II, then whatever is passed.
const night = (date, extra = [], opts = {}) => ({ date, ...opts,
  songs: [...CORE.map((t, k) => [t, k === CORE.length - 1 ? 1 : 0]), ...extra.map((t) => [t, 1])] });
const day = (k) => new Date(Date.UTC(2001, 0, 1 + k)).toISOString().slice(0, 10);
const derive = (spec) => {
  const D = fixture(spec);
  return { D, d: makeDerived(D) };
};

test('a night scores the plain average of its songs\' gaps, and ranks the rarest first', () => {
  // Nights 0-9 play the core; Basis for a Day plays on night 0 and comes back on night 10, nine
  // setlists later. Night 10: eight core songs at gap 0 and Basis at 9, so 9 / 9 = 1.
  const spec = [night(day(0), ['Basis for a Day']), ...Array.from({ length: 9 }, (_, k) => night(day(k + 1))),
    night(day(10), ['Basis for a Day'])];
  const { D, d } = derive(spec);
  const r = d.rarity();
  assert.equal(d.RARITY_MIN, 8);
  const top = r.ranked[0];
  assert.equal(top.show.date, day(10));
  assert.equal(top.avg, 1);
  assert.equal(top.songs, 9);
  assert.equal(D.songs[top.top].title, 'Basis for a Day');
  assert.equal(top.k, CORE.length);
  assert.equal(top.longest, 9);
  assert.equal(r.of(D.shows[5]).avg, 0);
});

test('the rarest of many nights is rarer than 99% of them, never all of them, and the commonest than none', () => {
  const spec = [night(day(0), ['Basis for a Day']), ...Array.from({ length: 249 }, (_, k) => night(day(k + 1))),
    night(day(250), ['Basis for a Day'])];
  const r = derive(spec).d.rarity();
  assert.equal(r.ranked.length, 250);
  assert.equal(r.rarerThan(r.ranked[0]), 99);
  assert.equal(r.rarerThan(r.ranked.at(-1)), 0);
});

test('a song\'s first play has no gap and is left out of the average, so a night of debuts is not scored', () => {
  const { D, d } = derive([night(day(0)), night(day(1), ['Basis for a Day'])]);
  assert.equal(d.rarity().of(D.shows[0]), null);
  assert.equal(d.rarity().of(D.shows[1]).songs, CORE.length);
  assert.equal(d.rarity().of(D.shows[1]).avg, 0);
});

test('too few songs with an earlier play, a one-set setlist or a show that is not counted gets no score', () => {
  const thin = { date: day(2), songs: [...CORE.slice(0, 7).map((t) => [t, 0]), ['Basis for a Day', 1]] };
  const oneSet = { date: day(3), songs: CORE.map((t) => [t, 0]) };
  const radio = night(day(4), [], { countable: false });
  const { D, d } = derive([night(day(0)), night(day(1)), thin, oneSet, radio, night(day(5))]);
  const r = d.rarity();
  assert.deepEqual([2, 3, 4].map((i) => r.of(D.shows[i])), [null, null, null]);
  assert.deepEqual(r.ranked.map((x) => x.show.date), [day(1), day(5)]);
});

test('nights with no setlist are not counted as nights without the song', () => {
  const blank = Array.from({ length: 30 }, (_, k) => ({ date: `2002-01-${String(k + 1).padStart(2, '0')}`, songs: [] }));
  const { D, d } = derive([night(day(0)), ...blank, night('2002-03-01')]);
  assert.equal(d.rarity().of(D.shows[31]).avg, 0);
});

test('a song played twice in a night counts once, and jams never count', () => {
  const twice = { date: day(5), songs: [...CORE.map((t) => [t, 0]), ['Jam', 1], ['Home Again', 1], ['Drums', 1]] };
  const { D, d } = derive([night(day(0), ['Jam', 'Drums']), night(day(1)), night(day(2)), twice]);
  const r = d.rarity().of(D.shows[3]);
  assert.equal(r.songs, CORE.length);
  assert.equal(r.avg, 0);
});

test('the frontier is the newest scored night, not the newest date in the archive', () => {
  const thinLast = { date: day(3), songs: [['Home Again', 0], ['Crickets', 1]] };
  const { d } = derive([night(day(0)), night(day(1)), night(day(2)), thinLast, { date: day(4), songs: [] }]);
  assert.equal(d.rarity().frontier.show.date, day(2));
});

test('an archive with no scorable night has no frontier and an empty ranking', () => {
  const { d } = derive([night(day(0)), { date: day(1), songs: [['Home Again', 0]] }]);
  assert.equal(d.rarity().frontier, null);
  assert.deepEqual(d.rarity().ranked, []);
});
