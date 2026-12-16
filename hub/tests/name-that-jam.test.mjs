// Name That Jam's rules (modules/name-that-jam-game.js): which take a day picks, where its clip starts, the lengths,
// the points, the share text and the saved games. Pinned on synthetic setlists so they hold whatever the archive does.
// Usage: node --test tests/name-that-jam.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHub, fixture } from './derived-harness.mjs';

// core/util.js hangs its helpers off window.HUB and touches the document only when one is called.
const win = {};
// eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
new Function('window', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'util.js'), 'utf8'))(win);
const HUB = loadHub(['name-that-jam-game.js']);
HUB.hash01 = win.HUB.hash01;
const G = HUB.jamGame;
const MARLON = '2025-10-31';

// An archive whose shows all have tapes; a track is [title, secs, allTimer]. plays sets each song's timesPlayed.
function archive(spec, plays = {}) {
  const D = fixture(spec.map((s) => ({ ...s, tape: s.tape !== false, songs: s.songs.map(([title, secs = 600, at = true]) => [title, 0, 0, secs, at]) })));
  const songs = D.songs.map((s) => ({ ...s, timesPlayed: plays[s.title] ?? 100 }));
  const shows = D.shows.map((s) => ({ ...s, tracks: s.tracks.map((t) => ({ ...t, tapeSecs: s.source ? t.secs : 0 })) }));
  return { shows, songs, key: (s) => D.showKey[s.i] };
}
const pools = (A) => G.pools(A.shows, A.songs, A.key, MARLON);
const many = (n, from = 2000) => Array.from({ length: n }, (_, i) => ({ date: `${from + (i % 20)}-0${1 + (i % 9)}-1${i % 10}`, songs: [[`Song ${i % 30}`], [`Tune ${i % 17}`]] }));

test('the puzzle number is the reader’s own calendar day, #1 on 12 December 2026', () => {
  assert.equal(G.dayNumber(new Date(2026, 11, 12, 0, 1)), 1);
  assert.equal(G.dayNumber(new Date(2026, 11, 12, 23, 59)), 1);
  assert.equal(G.dayNumber(new Date(2026, 11, 16, 9)), 5);
});

test('the days open anywhere on Earth run from the last place still in one to the first place in the next', () => {
  const at = (h, m = 0) => ({ ...G.openDays(Date.UTC(2026, 11, 16, h, m)) });
  assert.deepEqual(at(9), { from: 4, to: 5 });
  assert.deepEqual(at(10), { from: 4, to: 6 });
  assert.deepEqual(at(11, 59), { from: 4, to: 6 });
  assert.deepEqual(at(12), { from: 5, to: 6 });
});

test('a take can be the answer only on tape, five minutes or longer, of a song fans know that is no jam vehicle', () => {
  const A = archive([
    { date: '2010-01-01', songs: [['Helicopters'], ['Shorty', 120], ['Rarity'], ['Jigsaw Earth Jam'], ['Not Marked', 600, false]] },
    { date: '2010-01-02', tape: false, songs: [['Untaped']] },
    { date: '2026-01-02', songs: [['Fresh', 600, false], ['Rarity']] },
  ], { Rarity: 3 });
  const p = pools(A);
  assert.deepEqual(p.loved.map((t) => t.key), ['2010-01-01#0']);
  assert.deepEqual(p.marlon.map((t) => t.key), ['2026-01-02#0']);
});

test('a show whose recording was withdrawn is kept out of every pool, even one otherwise all-timer or Marlon-era', () => {
  const A = archive([
    { date: '2010-01-01', songs: [['Helicopters']] },
    { date: G.EXCLUDED_SHOWS.values().next().value, songs: [['Unplayable']] },
    { date: '2026-01-02', songs: [['Fresh', 600, false]] },
  ]);
  const p = pools(A);
  assert.ok(![...p.loved, ...p.marlon].some((t) => t.show.date === [...G.EXCLUDED_SHOWS][0]), 'the withdrawn night was drawn from');
});

test('an archive with no tapes at all draws on the source’s own lengths, so the game still has a jam', () => {
  const A = archive([{ date: '2010-01-01', tape: false, songs: [['Helicopters', 600], ['Shorty', 120]] }]);
  assert.deepEqual(pools(A).loved.map((t) => t.key), ['2010-01-01#0']);
  assert.equal(G.startAt(A.shows[0], 0), 210);
});

test('a day picks the same take every time, days vary, and no song comes two days running', () => {
  const p = pools(archive(many(80)));
  const picks = Array.from({ length: 60 }, (_, d) => G.pick(p, d + 1));
  assert.deepEqual(picks.map((t) => t.key), Array.from({ length: 60 }, (_, d) => G.pick(p, d + 1).key));
  assert.ok(new Set(picks.map((t) => t.key)).size >= 40);
  for (let d = 1; d < picks.length; d++) assert.notEqual(picks[d].song, picks[d - 1].song, `day ${d + 1} repeats day ${d}`);
});

test('a day passes over the song really played the day before, even when that day gave way itself', () => {
  const few = Array.from({ length: 24 }, (_, i) => ({ date: `${2001 + (i % 20)}-0${1 + (i % 9)}-1${i % 10}`, songs: [[`Song ${i % 3}`]] }));
  const p = pools(archive(few));
  const picks = Array.from({ length: 400 }, (_, d) => G.pick(p, d + 1));
  for (let d = 1; d < picks.length; d++) assert.notEqual(picks[d].song, picks[d - 1].song, `day ${d + 1} repeats day ${d}`);
});

test('every third day comes from the Marlon era; the rest from the jam chart’s all-timers', () => {
  const p = pools(archive([...many(30), ...many(30, 2025).map((s) => ({ ...s, date: '2026' + s.date.slice(4) }))]));
  for (let d = 1; d <= 30; d++) assert.equal(G.pick(p, d).show.date >= MARLON, d % G.MARLON_EVERY === 0, `day ${d}`);
  const onlyOld = pools(archive(many(10)));
  assert.ok(G.pick(onlyOld, 3), 'a Marlon day with no Marlon takes still has a jam');
});

test('a take added to the archive leaves a day alone unless it is the new pick', () => {
  const base = many(40), p = pools(archive(base)), more = pools(archive([...base, { date: '2019-12-31', songs: [['Brand New']] }]));
  let moved = 0;
  for (let d = 1; d <= 90; d++) {
    const was = G.pick(p, d).key, now = G.pick(more, d).key;
    if (was !== now) moved++;
  }
  assert.ok(moved < 12, `${moved} days moved`);
});

test('the clip starts past the opening, a third of the way into the take', () => {
  const A = archive([{ date: '2010-01-01', songs: [['Helicopters', 900]] }]);
  assert.equal(G.startAt(A.shows[0], 0), 315);
});

test('a name needs a listen first, one name per length, and a wrong name needs a longer listen', () => {
  let r = G.readRecord('');
  assert.equal(G.canGuess(r, 1), false);
  r = G.heard(r, 1, 2);
  assert.equal(G.canGuess(r, 1), true);
  r = G.guess(r, 1, 'Basis for a Day', false);
  assert.equal(G.canGuess(r, 1), false);
  assert.equal(G.heard(r, 1, 1), r, 'a shorter listen changes nothing');
  r = G.heard(r, 1, 4);
  r = G.guess(r, 1, 'Spacebirdmatingcall', true);
  assert.equal(r.days[1].r, 'won');
  assert.equal(G.points(r.days[1]), G.POINTS[4]);
  assert.equal(G.guess(r, 1, 'Again', true), r);
});

test('a wrong name at sixteen seconds loses the day; the record handed in is never changed', () => {
  const start = G.heard(G.readRecord(''), 7, 16);
  const lost = G.guess(start, 7, 'Nope', false);
  assert.equal(start.days[7].g.length, 0);
  assert.equal(lost.days[7].r, 'lost');
  assert.equal(G.points(lost.days[7]), 0);
});

test('a sent game is played through the same rules: only an ordered, finished one counts, won or lost by the song itself', () => {
  const end = (guesses) => { const g = G.replay(guesses, 'Right'); return g && [g.r, G.namedAt(g), G.points(g)]; };
  assert.deepEqual(end([[1, 'Right']]), ['won', 1, 5]);
  assert.deepEqual(end([[1, 'Wrong'], [8, 'Right']]), ['won', 8, 2]);
  assert.deepEqual(end([[16, 'Wrong']]), ['lost', 0, 0]);
  assert.equal(end([[1, 'Wrong']]), null, 'still open');
  assert.equal(end([[4, 'Wrong'], [2, 'Right']]), null, 'a shorter length after a longer one');
  assert.equal(end([[2, 'Wrong'], [2, 'Right']]), null, 'two names at one length');
  assert.equal(end([[1, 'Right'], [2, 'Right']]), null, 'a name after the song was named');
  assert.equal(end([]), null);
});

test('the board puts most points first, keeps the order they came in, and shares a place between equal points', () => {
  const rows = G.board([['A', 3], ['B', 5], ['C', 3], ['D', 0]].map(([name, points]) => ({ name, points })));
  assert.deepEqual(rows.map((r) => [r.rank, r.name]), [[1, 'B'], [2, 'A'], [2, 'C'], [4, 'D']]);
});

test('fewer seconds score more', () => {
  assert.deepEqual(G.LADDER.map((s) => G.POINTS[s]), [5, 4, 3, 2, 1]);
});

test('the share text names no song or night: the puzzle, the length and points, a square per length, the link', () => {
  let r = G.heard(G.readRecord(''), 3, 1);
  r = G.guess(r, 3, 'Wrong', false);
  r = G.heard(r, 3, 8);
  r = G.guess(r, 3, 'Right', true);
  assert.equal(G.shareText(3, r.days[3], 'https://example.test/#name-that-jam'), 'Name That Jam #3 · 8 s · 2 pts\n🟥⬜⬜🟩⬛\nhttps://example.test/#name-that-jam');
  const lost = G.guess(G.heard(G.readRecord(''), 4, 16), 4, 'Wrong', false);
  assert.equal(G.shareText(4, lost.days[4], 'u'), 'Name That Jam #4 · not named\n⬜⬜⬜⬜🟥\nu');
});

test('saved games survive junk in storage, a day at a time', () => {
  assert.deepEqual(G.readRecord('{').days, {});
  const r = G.readRecord(JSON.stringify({ days: { 1: { h: 4, g: [[4, 'A']], r: 'won' }, 2: { h: 3, g: [] }, 3: { h: 2, g: [[2, 5]] }, 4: { h: 1, g: [], r: '?' } } }));
  assert.deepEqual(Object.keys(r.days), ['1', '4']);
  assert.equal(r.days[4].r, '');
});

test('the streak runs to today, or to yesterday while today is open; points add up over the days named', () => {
  const rec = (days) => G.readRecord(JSON.stringify({ days }));
  const won = (s) => ({ h: s, g: [[s, 'x']], r: 'won' }), lost = { h: 16, g: [[16, 'x']], r: 'lost' };
  assert.deepEqual({ ...G.stats(rec({ 1: won(1), 2: won(4), 3: won(16) }), 3) }, { played: 3, won: 3, points: 9, streak: 3, best: 3 });
  assert.equal(G.stats(rec({ 1: won(1), 2: won(1), 3: { h: 2, g: [], r: '' } }), 3).streak, 2);
  assert.equal(G.stats(rec({ 1: won(1) }), 3).streak, 0);
  assert.deepEqual({ ...G.stats(rec({ 1: won(2), 2: won(2), 3: lost, 4: won(8) }), 4) }, { played: 4, won: 3, points: 10, streak: 1, best: 2 });
});
