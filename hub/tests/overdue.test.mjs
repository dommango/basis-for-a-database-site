// derived.overdue(): songs ranked by the setlists since their last play, with the dusted-off mark
// when that wait reaches the song's own 95th-percentile gap. Pinned on synthetic setlists so the play floor,
// the no-setlist rule and the dusted-off test hold whatever the real archive later grows into.
// Usage: node --test tests/overdue.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();

// One setlist a day from 2001-01-01: night k holds the titles songsOn(k) returns.
const nights = (n, songsOn) => Array.from({ length: n }, (_, k) => ({
  date: new Date(Date.UTC(2001, 0, 1 + k)).toISOString().slice(0, 10),
  songs: songsOn(k).map((title) => [title, 0]),
}));
const derive = (spec) => {
  const D = fixture(spec);
  const d = makeDerived(D);
  return { d, rows: d.overdue().map((r) => ({ ...r, title: D.songs[r.song].title })) };
};

test('songs rank by setlists since their last play, longest wait first', () => {
  // Every song plays every other night until it stops: Aceetobee at night 39, Above the Waves at 79.
  const { rows } = derive(nights(100, (k) => ['Home Again', ...(k <= 39 && k % 2 ? ['Aceetobee'] : []), ...(k <= 79 && k % 2 ? ['Above the Waves'] : [])]));
  assert.deepEqual(rows.map((r) => [r.title, r.len, r.plays]), [['Aceetobee', 60, 20], ['Above the Waves', 20, 40]]);
  assert.equal(rows[0].from.date, '2001-02-09');
  assert.equal(rows[0].to, null);
});

test('a song played fewer than ten times, or on the newest setlist, is not overdue', () => {
  const { d, rows } = derive(nights(60, (k) => ['Home Again', ...(k < 9 ? ['Rainbow Song'] : []), ...(k < 10 ? ['Morph Dusseldorf'] : [])]));
  assert.equal(d.OVERDUE_MIN, 10);
  assert.deepEqual(rows.map((r) => r.title), ['Morph Dusseldorf']);
});

test('nights with no setlist do not count as nights without the song', () => {
  const played = nights(20, () => ['Crickets']);
  const blank = Array.from({ length: 30 }, (_, k) => ({ date: `2002-01-${String(k + 1).padStart(2, '0')}`, songs: [] }));
  const { rows } = derive([...played, ...blank, { date: '2002-03-01', songs: [['Home Again', 0]] }]);
  assert.deepEqual(rows.map((r) => [r.title, r.len]), [['Crickets', 1]]);
});

test('a wait is dusted off once it reaches the song\'s own 95th-percentile gap and at least fifteen setlists', () => {
  // Above the Waves: twenty gaps of 1 and one of 39, then 30 setlists and counting. Its 95th-percentile
  // gap is 1, so 30 is dusted off. Spacebirdmatingcall plays every night but has waited only 10
  // setlists, under the floor.
  const above = new Set([...Array.from({ length: 21 }, (_, k) => k * 2), 80]);
  const { rows } = derive(nights(111, (k) => ['Home Again', ...(above.has(k) ? ['Above the Waves'] : []),
    ...(k >= 70 && k <= 100 ? ['Spacebirdmatingcall'] : [])]));
  const by = new Map(rows.map((r) => [r.title, r]));
  assert.deepEqual([by.get('Above the Waves').len, by.get('Above the Waves').usual, by.get('Above the Waves').dusted], [30, 1, true]);
  assert.deepEqual([by.get('Spacebirdmatingcall').len, by.get('Spacebirdmatingcall').usual, by.get('Spacebirdmatingcall').dusted], [10, 0, false]);
});

test('a song whose wait is within its own usual gaps is not dusted off', () => {
  // Plays every 41st night, so every gap is 40; it has waited 30 setlists since the last.
  const { rows } = derive(nights(41 * 9 + 31, (k) => ['Home Again', ...(k % 41 === 0 && k <= 41 * 9 ? ['Aceetobee'] : [])]));
  assert.deepEqual(rows.map((r) => [r.title, r.len, r.usual, r.dusted]), [['Aceetobee', 30, 40, false]]);
});

test('jams and placeholders are never overdue', () => {
  const { rows } = derive(nights(40, (k) => ['Home Again', ...(k < 20 ? ['Drums', 'Jam'] : [])]));
  assert.deepEqual(rows, []);
});

test('a wait that only ties its own 95th-percentile gap is still dusted off, as goose-index counts it', () => {
  // Plays every 21st night, so every gap is 20; it has waited exactly 20 setlists since the last.
  const { rows } = derive(nights(21 * 10, (k) => ['Home Again', ...(k % 21 === 0 && k <= 21 * 9 ? ['Aceetobee'] : [])]));
  assert.deepEqual(rows.map((r) => [r.title, r.len, r.usual, r.dusted]), [['Aceetobee', 20, 20, true]]);
});
