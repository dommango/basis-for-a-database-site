// derived.allTimers(): the nights holding an all-timer, the deepest rooms and the hottest weekday,
// pinned on synthetic setlists so the frontier, no-setlist and thin-sample rules hold whatever
// the real archive later grows into.
// Usage: node --test tests/all-timers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDerived, fixture } from './derived-harness.mjs';

const makeDerived = loadDerived();

// 2001-01-07 is a Sunday, so day(k) falls on weekday k % 7 (0 Sunday … 6 Saturday).
const day = (k) => new Date(Date.UTC(2001, 0, 7 + k)).toISOString().slice(0, 10);
// A night with `jams` all-timers among its songs.
const night = (k, jams = 0, opts = {}) => ({ date: day(k), ...opts,
  songs: [['Crickets', 0, 0, 0, jams > 0], ['Aceetobee', 0, 0, 0, jams > 1], ['Helicopters', 1, 0, 0, jams > 2]] });
const derive = (spec) => {
  const D = fixture(spec);
  return { D, d: makeDerived(D) };
};

test('readings stop at the newest marked setlist, and leave out nights with no setlist or not counted', () => {
  const { D, d } = derive([night(0, 1), { date: day(1) }, night(2, 0, { countable: false }), night(3, 2), night(4), night(5)]);
  const a = d.allTimers();
  assert.equal(a.frontier.date, day(3));
  assert.deepEqual(a.counted.map((s) => s.date), [day(0), day(3)]);
  assert.deepEqual(a.nights.map((s) => s.date), [day(0), day(3)]);
  assert.equal(a.jams, 3);
  assert.equal(a.mean, 1.5);
  assert.equal(D.shows[3].allTimers, 2);
});

test('a room is ranked by the share of its nights with an all-timer, and a thin room not at all', () => {
  const ROOM = d0().ROOM_MIN;
  const deep = Array.from({ length: ROOM }, (_, k) => night(k, k < ROOM - 1 ? 1 : 0, { venue: 'Deep' }));
  const busy = Array.from({ length: ROOM + 2 }, (_, k) => night(ROOM + k, k < ROOM - 1 ? 2 : 0, { venue: 'Busy' }));
  const thin = Array.from({ length: ROOM - 1 }, (_, k) => night(3 * ROOM + k, 1, { venue: 'Thin' }));
  const { d } = derive([...deep, ...busy, ...thin]);
  const rooms = d.allTimers().rooms;
  assert.deepEqual(rooms.map((r) => [r.venue.name, r.marked, r.shows]), [['Deep', ROOM - 1, ROOM], ['Busy', ROOM - 1, ROOM + 2]]);
  assert.equal(rooms[0].share, (ROOM - 1) / ROOM);
  assert.equal(rooms[1].jams, 2 * (ROOM - 1));
  assert.equal(rooms[1].best.date, day(ROOM));
});

test('each weekday reads its all-timers a night against the week, and a thin weekday reads nothing', () => {
  const MIN = d0().DAY_MIN;
  // MIN weeks, every night played; Fridays (day 5) carry two all-timers, Mondays one, the rest none.
  // The first Sunday is not played, and the last Saturday falls after the newest marked night (that
  // week's Friday), so both those weekdays hold MIN - 1 counted nights and go unread.
  const spec = [];
  for (let w = 0; w < MIN; w++) {
    for (let dd = 0; dd < 7; dd++) {
      if (dd === 0 && w === 0) continue;
      spec.push(night(7 * w + dd, dd === 5 ? 2 : dd === 1 ? 1 : 0));
    }
  }
  const a = derive(spec).d.allTimers();
  assert.equal(a.weekdays[0], null);
  assert.equal(a.weekdays[6], null);
  assert.equal(a.counted.length, 7 * MIN - 2);
  assert.equal(a.mean, (3 * MIN) / (7 * MIN - 2));
  assert.equal(a.hottest.name, 'Friday');
  assert.equal(a.hottest.perNight, 2);
  assert.equal(a.hottest.index, 2 / a.mean);
  assert.equal(a.weekdays[1].index, 1 / a.mean);
  assert.equal(a.weekdays[3].index, 0);
});

test('with no all-timer marked anywhere there is no frontier and nothing is ranked', () => {
  const a = derive([night(0), night(1)]).d.allTimers();
  assert.equal(a.frontier, null);
  assert.equal(a.counted.length, 0);
  assert.deepEqual(a.rooms, []);
  assert.equal(a.hottest, null);
  assert.ok(a.weekdays.every((w) => w === null));
});

function d0() { return makeDerived(fixture([night(0)])); }
