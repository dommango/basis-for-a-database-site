// The Sixer Card's price list (src/modules/sixer-card-prices.js): what each song is worth, from the counted
// setlists before the run's first night. Pinned on synthetic setlists so the tier lines, the bust-out gap,
// the songs on offer and the cut-off at Night 1 hold whatever the real archive later grows into.
// Usage: node --test tests/sixer-prices.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';

const HUB = loadHub(['sixer-card-prices.js']);
const { prices, ceiling, RUN, PICKS, CALL_POINTS, WINDOW, countdownWords, shortStart, openingDay } = HUB.sixer;

// One setlist a day, ending the day before Night 1: night k (0 is the oldest) holds songsOn(k).
const before = (n, songsOn) => Array.from({ length: n }, (_, k) => ({
  date: new Date(Date.parse(RUN.nights[0] + 'T00:00:00Z') - (n - k) * 864e5).toISOString().slice(0, 10),
  songs: songsOn(k).map((title) => [title, 0]),
}));
const priced = (spec) => {
  const D = fixture(spec);
  const ctx = { data: D, derived: HUB.makeDerived(D) };
  const list = prices(ctx);
  return { list, by: (title) => list.byTitle.get(title) || null };
};

// 100 setlists. In the last 60: Staple on every 6th (10, 16.7%), Regular every 12th (5, 8.3%), Rare once.
// Gone was played 10 times, the last of them 70 setlists ago; Faded 10 times, the last 55 ago (inside the
// window, but 50+ out). Few played 3 times long ago; Drums Jam every night.
const N = 100;
const SPEC = before(N, (k) => {
  const w = k - (N - WINDOW);
  return ['Drums Jam',
    ...(w >= 0 && w % 6 === 0 ? ['Staple'] : []),
    ...(w >= 0 && w % 12 === 0 ? ['Regular'] : []),
    ...(w === 30 ? ['Rare'] : []),
    ...(k < 30 && k % 3 === 0 ? ['Gone'] : []),
    ...(k <= 44 && k % 4 === 0 && k >= 8 ? ['Faded'] : []),
    ...(k < 3 ? ['Few'] : [])];
});

test('songs are priced by their share of the last 60 setlists, and 50+ setlists out is a bust-out', () => {
  const { list, by } = priced(SPEC);
  assert.deepEqual([list.window, list.from, list.to], [WINDOW, SPEC[N - WINDOW].date, SPEC[N - 1].date]);
  assert.deepEqual(['Staple', 'Regular', 'Rare', 'Gone', 'Faded'].map((t) => [t, by(t).points, by(t).tier]),
    [['Staple', 1, 'staple'], ['Regular', 2, 'regular'], ['Rare', 5, 'rare'], ['Gone', 12, 'bustout'], ['Faded', 12, 'bustout']]);
  assert.deepEqual([by('Staple').recent, by('Regular').recent, by('Gone').gap, by('Faded').gap], [10, 5, 72, 55]);
});

test('jams are never on offer, nor a song played under five times and not lately', () => {
  const { list, by } = priced(SPEC);
  assert.equal(by('Drums Jam'), null);
  assert.equal(by('Few'), null);
  // Cheapest first; equal prices by share, then plays, then title.
  assert.deepEqual(list.rows.map((r) => r.title), ['Staple', 'Regular', 'Rare', 'Faded', 'Gone']);
});

test('setlists from Night 1 on, and uncounted shows, change no price', () => {
  const run = RUN.nights.map((date) => ({ date, songs: [['Rare', 0], ['Few', 0], ['Debut', 0]] }));
  const radio = { date: SPEC[N - 1].date, countable: false, songs: [['Rare', 0], ['Rare', 0], ['Few', 0]] };
  const plain = priced(SPEC).list.rows;
  const later = priced([...SPEC.slice(0, -1), radio, SPEC[N - 1], ...run]).list.rows;
  assert.deepEqual(later.map((r) => [r.title, r.points, r.recent, r.gap]), plain.map((r) => [r.title, r.points, r.recent, r.gap]));
});

test('with fewer setlists than the window, shares are of the setlists there are', () => {
  const { list, by } = priced(before(20, (k) => ['Every Night', ...(k % 10 === 0 ? ['Twice'] : []), ...(k === 0 ? ['Once'] : [])]));
  assert.equal(list.window, 20);
  assert.deepEqual(['Every Night', 'Twice', 'Once'].map((t) => by(t).points), [1, 2, 5]);
});

test('a card can score at most its songs’ points plus ten for each call', () => {
  const { list } = priced(SPEC);
  assert.equal(ceiling({ picks: ['Staple', 'Gone', 'Faded'], opener: '', closer: '' }, list), 25);
  assert.equal(ceiling({ picks: ['Staple'], opener: 'Rare', closer: 'Staple' }, list), 1 + 2 * CALL_POINTS);
  assert.equal(PICKS, 12);
});

test('a night’s lock told short is 7:00 pm ET on Night 1 and 8:00 pm ET on every later night', () => {
  assert.deepEqual(RUN.nights.map((_, i) => shortStart(i)), ['7:00 pm ET on Monday', '8:00 pm ET on Tuesday', '8:00 pm ET on Wednesday',
    '8:00 pm ET on Friday', '8:00 pm ET on Saturday', '8:00 pm ET on Sunday']);
});

test('a later night opens the day after the night before it, so Night 4 opens on the Thursday off', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(openingDay), ['Tuesday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday']);
});

test('the lock countdown counts down in days, hours and minutes, and is null once the lock has passed', () => {
  const t = Date.parse(RUN.locksAt);
  assert.equal(countdownWords(RUN.locksAt, t - 2 * 86400000 - 3 * 3600000 - 60000), '2 days, 3 hr, 1 min');
  assert.equal(countdownWords(RUN.locksAt, t - 90 * 60000), '1 hr, 30 min');
  assert.equal(countdownWords(RUN.locksAt, t - 90000), '2 min');
  assert.equal(countdownWords(RUN.locksAt, t), null);
  assert.equal(countdownWords(RUN.locksAt, t + 1), null);
});
