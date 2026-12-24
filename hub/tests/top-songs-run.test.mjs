// HUB.songRun: where the songs stand after each show, for Top songs over the years.
// Usage: node --test tests/top-songs-run.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub, fixture } from './derived-harness.mjs';

const { songRun, makeDerived } = loadHub(['top-songs-run.js']);
const archive = (spec) => {
  const D = fixture(spec), derived = makeDerived(D), run = songRun(derived);
  const title = (song) => D.songs[song].title;
  return { run, title, board: (i) => run.board(i).rows.map((r) => [r.rank, title(r.song), r.n]) };
};
const night = (date, ...songs) => ({ date, songs: songs.map((s) => [s]) });

const small = archive([
  night('1999-12-30', 'Floes', 'Aceetobee'),
  night('2001-01-01', 'Aceetobee', 'Aceetobee'),
  { ...night('2001-01-02', 'Floes'), countable: false },
  { date: '2001-01-03', songs: [] },
  night('2001-01-04', 'Crickets', 'Floes'),
  night('2002-01-05', 'Crickets', 'Floes'),
  night('2002-01-06', 'Crickets'),
]);

test('every counted show with a setlist is a step, and plays add up across years without starting over', () => {
  assert.deepEqual(small.run.shows.map((s) => s.date), ['1999-12-30', '2001-01-01', '2001-01-04', '2002-01-05', '2002-01-06']);
  assert.deepEqual(small.board(0), [[1, 'Floes', 1], [1, 'Aceetobee', 1]]);
  assert.deepEqual(small.board(1), [[1, 'Aceetobee', 2], [2, 'Floes', 1]], 'a song played twice in a show counts once');
  assert.deepEqual(small.board(3), [[1, 'Floes', 3], [2, 'Aceetobee', 2], [2, 'Crickets', 2]]);
});

test('songs level on plays keep the order they had, whichever of them caught up', () => {
  assert.deepEqual(small.board(2).slice(0, 2), [[1, 'Aceetobee', 2], [1, 'Floes', 2]], 'Floes drew level and stays below');
  assert.deepEqual(small.board(4).slice(0, 2), [[1, 'Floes', 3], [1, 'Crickets', 3]], 'Crickets drew level and stays below');
});

test('a move is the places gained or lost between two shows, and none for a song new since', () => {
  const [floes, ace, crickets] = ['Floes', 'Aceetobee', 'Crickets'].map((t) => small.run.songs.find((s) => small.title(s) === t));
  const moves = (from, to) => [floes, ace, crickets].map(small.run.movesBetween(from, to));
  assert.deepEqual(moves(0, 1), [-1, 0, 0]);
  assert.deepEqual(moves(1, 2), [1, 0, 0]);
  assert.deepEqual(moves(2, 4), [0, -2, 2]);
  assert.deepEqual(moves(-1, 0), [0, 0, 0]);
});

test('a year is its last show, a year with none is the show before it, and one before the archive is the first show', () => {
  assert.deepEqual([1990, 1999, 2000, 2001, 2002, 2030].map(small.run.endOf), [0, 0, 0, 2, 4, 4]);
});

test('the board stops at ten and counts the songs tied with the last row', () => {
  const songs = Array.from({ length: 14 }, (_, i) => 'Song ' + i);
  const { run, board } = archive([night('2001-01-01', ...songs.slice(0, 13)), night('2001-01-02', ...songs.slice(0, 8)), night('2001-01-03', songs[13], songs[0])]);
  assert.equal(board(2).length, 10);
  assert.deepEqual([board(2)[0], board(2)[9], run.board(2).tied], [[1, 'Song 0', 3], [9, 'Song 9', 1], 4]);
});
