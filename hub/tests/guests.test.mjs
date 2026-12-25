// derived.guests(): who sat in, on which nights and songs, pinned on synthetic setlists so the
// counting rules hold whatever the real archive later grows into.
// Usage: node --test tests/guests.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();
const day = (k) => new Date(Date.UTC(2001, 0, 1 + k)).toISOString().slice(0, 10);
const SONGS = [['Crickets'], ['Aceetobee'], ['Helicopters']];
const night = (k, sitIns, opts = {}) => ({ date: day(k), songs: SONGS, sitIns, ...opts });
const guests = (spec) => makeDerived(fixture(spec)).guests();

test('a guest counts each night once and each song they were on, most nights first', () => {
  const g = guests([
    night(0, [['Horn', 'saxophone', [0, 1]], ['Keys', 'keyboards', [2]]]),
    night(1, [['Horn', 'saxophone', [1]], ['Horn', 'flute', [2]]]),
    night(2, []),
    night(3, [['Keys', 'keyboards', [0]], ['Drums', 'drums', [0, 1, 2]]]),
    night(4, [['Horn', 'saxophone', []]]),
  ]);
  assert.deepEqual(g.players.map((p) => [p.name, p.nights.length, p.credits]), [['Horn', 3, 4], ['Keys', 2, 2], ['Drums', 1, 3]]);
  const horn = g.players[0];
  assert.deepEqual(horn.plays, ['saxophone', 'flute']);
  assert.equal(horn.whole, 1);
  assert.deepEqual([horn.first.date, horn.last.date], [day(0), day(4)]);
  assert.deepEqual(horn.nights[1].ks, [1, 2]);
  assert.deepEqual(horn.nights[1].plays, ['saxophone', 'flute']);
  assert.deepEqual(horn.songs.map(([song, n]) => [song, n]), [[1, 2], [0, 1], [2, 1]]);
  assert.equal(g.credits, 9);
  assert.deepEqual(g.nights.map((s) => s.date), [day(0), day(1), day(3), day(4)]);
});

test('a guest on the drum jam sat in that night, but on no song', () => {
  const songs = [['Crickets'], ['Drumz'], ['Helicopters']];
  const g = guests([night(0, [['Horn', 'saxophone', [0, 1]], ['Drums', 'drums', [1]]], { songs })]);
  assert.deepEqual(g.players.map((p) => [p.name, p.nights.length, p.credits, p.whole, p.songs]), [['Horn', 1, 1, 0, [[0, 1]]], ['Drums', 1, 0, 0, []]]);
  assert.deepEqual(g.songs.map((s) => [s.song, s.credits]), [[0, 1]]);
  assert.equal(g.credits, 1);
});

test('the song guests join most counts every guest turn on it, and how many guests', () => {
  const g = guests([
    night(0, [['A', 'guitar', [1]], ['B', 'bass', [1, 2]]]),
    night(1, [['A', 'guitar', [1, 0]]]),
    night(2, [['C', 'drums', [2]]]),
  ]);
  assert.deepEqual(g.songs.map((s) => [s.song, s.credits, s.guests]), [[1, 3, 2], [2, 2, 2], [0, 1, 1]]);
  assert.equal(g.songs[0].first.show.date, day(0));
});

test('the busiest night has the most different guests, the earliest of a tie', () => {
  const g = guests([
    night(0, [['A', 'guitar', [0]], ['B', 'bass', [0]]]),
    night(1, [['A', 'guitar', [0]], ['A', 'vocals', [1]]]),
    night(2, [['C', 'drums', [0]], ['D', 'keys', []]]),
  ]);
  assert.equal(g.busiest.date, day(0));
  assert.equal(g.crowd(g.nights[1]), 1);
});

test('a whole-show guest on a night with no setlist still counts the night, and no songs', () => {
  const g = guests([{ date: day(0), sitIns: [['Sub', 'drums', []]] }, night(1, [])]);
  assert.deepEqual(g.players.map((p) => [p.name, p.nights.length, p.credits, p.whole]), [['Sub', 1, 0, 1]]);
  assert.deepEqual(g.songs, []);
  assert.equal(g.playerOf(g.players[0].guest), g.players[0]);
});

test('with no sit-ins there are no guests and no busiest night', () => {
  const g = guests([night(0, []), night(1, [])]);
  assert.deepEqual(g.players, []);
  assert.equal(g.busiest, null);
  assert.equal(g.credits, 0);
});

test('Michetti and Hamilton filling in through the Mega-Biscuits stretch are out of the tally; their other nights still count', () => {
  const g = guests([
    { date: '2010-03-16', songs: SONGS, sitIns: [['Tom Hamilton', 'guitar', [0, 1, 2]]] },
    { date: '2010-03-21', songs: SONGS, sitIns: [['Chris Michetti', 'guitar', [0]], ['Mike Carter', 'guitar', [1]], ['Tom Hamilton', 'guitar', [2]]] },
    { date: '2010-04-14', songs: SONGS, sitIns: [['Chris Michetti', 'guitar', []], ['Tom Hamilton', 'guitar', []]] },
    { date: '2010-05-29', songs: SONGS, sitIns: [['Chris Michetti', 'guitar', [2]]] },
  ]);
  assert.deepEqual(g.players.map((p) => [p.name, p.nights.map((n) => n.show.date)]),
    [['Tom Hamilton', ['2010-03-16']], ['Mike Carter', ['2010-03-21']], ['Chris Michetti', ['2010-05-29']]]);
  assert.deepEqual(g.nights.map((s) => s.date), ['2010-03-16', '2010-03-21', '2010-05-29']);
  assert.equal(g.crowd(g.nights[1]), 1);
  assert.deepEqual(g.sitIns(g.nights[1]).map((x) => x.guest.name), ['Mike Carter']);
  assert.equal(g.credits, 5);
});
