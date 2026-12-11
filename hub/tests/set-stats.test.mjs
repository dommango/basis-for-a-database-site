// derived.setPositions() and derived.typicalSetlist(): openers, closers and encores per song, and a
// year's typical night. Pinned on synthetic setlists so the thin-sample and no-setlist rules hold
// whatever the real archive later grows into.
// Usage: node --test tests/set-stats.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const ENCORE = 4;

// A two-set night with an encore: Set I opens on `open`, Set II closes on `close`.
const night = (date, { open = 'Spacebirdmatingcall', close = 'Basis for a Day', encore = 'Home Again', countable } = {}) => ({
  date, countable, songs: [[open, 0], ['Svenghali', 0], ['Mirrors', 1], [close, 1], [encore, ENCORE]],
});
const nights = (year, n, over = () => ({})) => Array.from({ length: n }, (_, k) =>
  night(`${year}-0${1 + Math.floor(k / 28)}-${String(1 + (k % 28)).padStart(2, '0')}`, over(k)));
const derive = (spec) => {
  const D = fixture(spec);
  return { d: makeDerived(D), id: (title) => D.songs.findIndex((s) => s.title === title) };
};

test('a song counts its openers and closers by set and its encores', () => {
  const { d, id } = derive(nights(2001, 12));
  const open = d.setPositions(id('Spacebirdmatingcall')), close = d.setPositions(id('Basis for a Day'));
  assert.deepEqual([open.nights, open.opens, open.closes, open.encores], [12, [12, 0, 0, 0], [0, 0, 0, 0], [0, 0]]);
  assert.deepEqual(close.closes, [0, 12, 0, 0]);
  assert.deepEqual(d.setPositions(id('Mirrors')).opens, [0, 12, 0, 0]);
  assert.deepEqual(d.setPositions(id('Home Again')).encores, [12, 0]);
});

test('a song on fewer than ten counted setlists is too thin to read', () => {
  const { d, id } = derive(nights(2001, 9));
  assert.deepEqual(d.setPositions(id('Spacebirdmatingcall')), { nights: 9, thin: true });
});

test('nights with no setlist or not counted stay out of every count', () => {
  const spec = [...nights(2001, 10), { date: '2001-12-01', songs: [] }, night('2001-12-02', { countable: false })];
  const { d, id } = derive(spec);
  assert.equal(d.setPositions(id('Spacebirdmatingcall')).nights, 10);
  assert.equal(d.typicalSetlist(2001).nights, 10);
});

test('a typical night names each set\'s regular opener and closer and the encore', () => {
  const { d, id } = derive(nights(2001, 12));
  const t = d.typicalSetlist(2001);
  const slot = (set, role) => t.slots.find((x) => x.set === set && x.role === role).songs;
  assert.deepEqual(slot(0, 'opens'), [id('Spacebirdmatingcall')]);
  assert.deepEqual(slot(1, 'closes'), [id('Basis for a Day')]);
  assert.deepEqual(slot(ENCORE, 'encore'), [id('Home Again')]);
  assert.equal(t.closest.matched, 5);
});

test('a year with fewer than ten counted setlists has no typical night', () => {
  const { d } = derive(nights(2001, 9));
  assert.deepEqual(d.typicalSetlist(2001), { year: 2001, nights: 9, thin: true });
});

test('a slot no song held three times, or held by a three-way tie, has no regular', () => {
  const openers = ['Crickets', 'Crickets', 'Above the Waves', 'Above the Waves', 'Shem-Rah Boo', 'Shem-Rah Boo'];
  const closers = ['Rock Candy', 'Rock Candy', 'Rock Candy', 'Helicopters', 'Helicopters', 'Helicopters', 'Shem-Rah Boo', 'Shem-Rah Boo', 'Shem-Rah Boo'];
  const { d } = derive(nights(2001, 12, (k) => ({ open: openers[k] || `Song ${k}`, close: closers[k] || `Closer ${k}` })));
  const t = d.typicalSetlist(2001);
  assert.deepEqual(t.slots.find((x) => x.set === 0 && x.role === 'opens').songs, []);
  assert.deepEqual(t.slots.find((x) => x.set === 1 && x.role === 'closes').songs, []);
  const two = derive(nights(2001, 12, (k) => ({ close: closers.slice(0, 6)[k] || `Closer ${k}` })));
  assert.deepEqual(two.d.typicalSetlist(2001).slots.find((x) => x.set === 1 && x.role === 'closes').songs,
    [two.id('Rock Candy'), two.id('Helicopters')].sort((a, b) => a - b));
});

test('a jam vehicle never takes a slot, and a set most nights lack gets none', () => {
  const spec = nights(2001, 12, () => ({ open: 'Jam' }));
  const { d } = derive(spec.map((s, k) => (k < 5 ? s : { ...s, songs: s.songs.filter(([, set]) => set !== ENCORE) })));
  const t = d.typicalSetlist(2001);
  assert.deepEqual(t.slots.find((x) => x.set === 0 && x.role === 'opens').songs, []);
  assert.equal(t.slots.some((x) => x.role === 'encore'), false, 'an encore on 5 of 12 nights is not part of the typical night');
});
