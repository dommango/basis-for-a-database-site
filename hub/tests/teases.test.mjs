// derived.teases(): the songs quoted inside other songs, which songs carry them, and the Biscuits
// songs quoted inside a different one, pinned on synthetic setlists.
// Usage: node --test tests/teases.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const day = (k) => new Date(Date.UTC(2001, 0, 1 + k)).toISOString().slice(0, 10);
const SONGS = [['Crickets'], ['Aceetobee'], ['Helicopters']];
const night = (k, teases) => ({ date: day(k), songs: SONGS, teases });
const teases = (spec) => makeDerived(fixture(spec)).teases();
const titleOf = (r) => r.key.title;

test('the most-teased song counts every quote of it, its nights, its kinds and the songs it sat in', () => {
  const t = teases([
    night(0, [[0, 'tease', 'Dark Star', 'Grateful Dead'], [2, 'jam', 'Dark Star', 'Grateful Dead']]),
    night(1, [[1, 'tease', 'Dark Star', 'Grateful Dead'], [1, 'sample', 'Macarena', 'Los Del Rio']]),
    night(2, []),
    night(3, [[2, 'tease', 'Crickets']]),
  ]);
  assert.deepEqual(t.teased.map((r) => [titleOf(r), r.count, r.nights, r.others]),
    [['Dark Star', 3, 2, 3], ['Macarena', 1, 1, 1], ['Crickets', 1, 1, 1]]);
  const top = t.teased[0];
  assert.deepEqual(top.kinds, [['tease', 2], ['jam', 1]]);
  assert.deepEqual([top.first.show.date, top.last.show.date], [day(0), day(1)]);
  assert.equal(t.all.length, 5);
  assert.equal(t.nights, 3);
});

test('a song carrying teases counts each quote on it and the different songs quoted', () => {
  const t = teases([
    night(0, [[1, 'tease', 'Dark Star', 'Grateful Dead'], [1, 'tease', 'Macarena', 'Los Del Rio'], [0, 'tease', 'Helicopters']]),
    night(1, [[1, 'jam', 'Dark Star', 'Grateful Dead']]),
  ]);
  assert.deepEqual(t.hosts.map((r) => [r.key, r.count, r.others]), [[1, 3, 2], [0, 1, 1]]);
});

test('a Biscuits song inside a different song counts; one teasing its own return does not', () => {
  const t = teases([
    night(0, [[0, 'tease', 'Helicopters'], [2, 'fakeout', 'Helicopters'], [1, 'tease', 'Crickets']]),
    night(1, [[1, 'tease', 'Helicopters'], [0, 'tease', 'Dark Star', 'Grateful Dead']]),
  ]);
  assert.deepEqual(t.inside.map((r) => [titleOf(r), r.count, r.others]), [['Helicopters', 2, 2], ['Crickets', 1, 1]]);
  assert.ok(t.inside.every((r) => r.key.by === 'band'));
  assert.equal(t.teased.find((r) => titleOf(r) === 'Helicopters').count, 3);
});

test('a quote whose artist is not named is neither the band’s nor another artist’s, and never inside', () => {
  const t = teases([night(0, [[0, 'tease', 'Biscuits are Coming Home'], [1, 'tease', 'Dark Star', 'Grateful Dead'], [2, 'tease', 'Crickets']])]);
  assert.deepEqual(t.teased.map((r) => [titleOf(r), r.key.by]),
    [['Biscuits are Coming Home', 'unnamed'], ['Dark Star', 'other'], ['Crickets', 'band']]);
  assert.deepEqual(t.inside.map(titleOf), ['Crickets']);
});

test('a lyric quote ranks on its own line, never among the most-teased songs', () => {
  const t = teases([
    night(0, [[2, 'lyrics', 'Happy New Year'], [0, 'tease', 'Dark Star', 'Grateful Dead']]),
    night(1, [[2, 'lyrics', 'Happy New Year'], [1, 'lyrics', 'Dark Star', 'Grateful Dead']]),
  ]);
  assert.deepEqual(t.teased.map((r) => [titleOf(r), r.count]), [['Dark Star', 1]]);
  assert.deepEqual(t.lyrics.map((r) => [titleOf(r), r.count]), [['Happy New Year', 2], ['Dark Star', 1]]);
  assert.deepEqual(t.quoted.map((r) => [titleOf(r), r.count]), [['Happy New Year', 2], ['Dark Star', 2]]);
  assert.equal(t.all.length, 4);
});

test('an archive with no teases charts nothing', () => {
  const t = teases([night(0, []), { date: day(1) }]);
  assert.deepEqual([t.all.length, t.nights, t.teased.length, t.lyrics.length, t.quoted.length, t.hosts.length, t.inside.length],
    [0, 0, 0, 0, 0, 0, 0]);
});

test('the drum jam carries no tease and is no song quoted', () => {
  const t = teases([{ date: day(0), songs: [['Crickets'], ['Drumz']],
    teases: [[0, 'tease', 'Dark Star', 'Grateful Dead'], [1, 'tease', 'Dark Star', 'Grateful Dead'], [1, 'jam', 'Crickets'], [0, 'jam', 'Drumz']] }]);
  assert.deepEqual(t.hosts.map((r) => [r.key, r.count]), [[0, 1]]);
  assert.deepEqual(t.quoted.map((r) => [titleOf(r), r.count, r.others]), [['Dark Star', 1, 1]]);
  assert.equal(t.inside.length, 0);
});
