// HUB.songRanks: the places, ties and moves on the Top songs by year leaderboard.
// Usage: node --test tests/top-songs-ranks.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub } from './derived-harness.mjs';

const { songRanks } = loadHub(['top-songs-ranks.js']);
// { title: { year: plays } }, with the title standing in for the song's number.
const board = (plays, year) => songRanks(
  new Map(Object.entries(plays).map(([t, ys]) => [t, new Map(Object.entries(ys).map(([y, n]) => [+y, n]))])), (t) => t).board(year);
const places = (b) => b.rows.map((r) => [r.rank, r.title, r.n]);

test('songs with the same plays share a place and the next place is skipped', () => {
  const b = board({ Crickets: { 2001: 5 }, Floes: { 2001: 7 }, Aceetobee: { 2001: 5 }, 'I-Man': { 2001: 2 } }, 2001);
  assert.deepEqual(places(b), [[1, 'Floes', 7], [2, 'Aceetobee', 5], [2, 'Crickets', 5], [4, 'I-Man', 2]]);
});

test('within a tie the song played more up to that year comes first, and later years do not count', () => {
  const b = board({ Aceetobee: { 2001: 5, 2002: 90 }, Crickets: { 2000: 1, 2001: 5 } }, 2001);
  assert.deepEqual(b.rows.map((r) => r.title), ['Crickets', 'Aceetobee']);
});

test('a move is places gained or lost, or says the song is new or back', () => {
  const plays = { Up: { 2000: 1, 2001: 9 }, Down: { 2000: 9, 2001: 8 }, Same: { 2000: 1, 2001: 7 }, Fresh: { 2001: 6 }, Return: { 1999: 3, 2001: 5 } };
  assert.deepEqual(board(plays, 2001).rows.map((r) => [r.title, r.move]), [['Up', 1], ['Down', -1], ['Same', -1], ['Fresh', 'new'], ['Return', 'back']]);
  assert.deepEqual(board(plays, 1999).rows.map((r) => r.move), [null], 'nothing comes before the first year');
});

test('the board stops at ten and counts the songs tied with the last row', () => {
  const plays = Object.fromEntries(Array.from({ length: 14 }, (_, i) => ['Song ' + String(i).padStart(2, '0'), { 2001: i < 8 ? 20 - i : i < 13 ? 3 : 1 }]));
  const b = board(plays, 2001);
  assert.equal(b.rows.length, 10);
  assert.deepEqual([b.rows[9].rank, b.tied], [9, 3]);
  assert.deepEqual(board(plays, 2002), { rows: [], tied: 0 });
});
