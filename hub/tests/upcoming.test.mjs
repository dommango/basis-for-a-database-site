// The home screen's upcoming line (src/core/upcoming.js): which announced date is next, and which played
// date still waits for its setlist, read against the reader's own clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB = {};
// eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
new Function('HUB', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'upcoming.js'), 'utf8'))(HUB);
const { read, line } = HUB.upcoming;

const at = (day) => new Date(day + 'T12:00:00');
const LIST = [
  { date: '2026-12-14', venue: 'The Ardmore Music Hall', city: 'Ardmore', state: 'PA' },
  { date: '2026-12-15', venue: 'The Ardmore Music Hall', city: 'Ardmore', state: 'PA' },
  { date: '2027-01-05', venue: 'Belly Up Aspen', city: 'Aspen', state: 'CO' },
];

test('before the run, the first date is next and nothing waits', () => {
  const r = read(LIST, at('2026-12-09'));
  assert.equal(r.next.date, '2026-12-14');
  assert.equal(r.waiting, null);
  assert.equal(line(LIST, at('2026-12-09')), 'Next show: 14 December, Ardmore, PA');
});

test('on the night it says tonight, and a played date with no setlist yet is named', () => {
  assert.equal(line(LIST, at('2026-12-15')), '14 December, Ardmore: setlist to come · Tonight: Ardmore, PA');
});

test('a date in another year carries its year', () => {
  assert.equal(line(LIST.slice(2), at('2026-12-20')), 'Next show: 5 January 2027, Aspen, CO');
});

test('a played date stops being named once it has waited a fortnight', () => {
  assert.equal(read(LIST, at('2026-12-31')).waiting, null);
  assert.equal(read(LIST, at('2026-12-28')).waiting.date, '2026-12-15');
});

test('nothing announced, nothing said', () => {
  assert.equal(line([], at('2026-12-09')), null);
  assert.equal(line(LIST.slice(0, 1), at('2027-03-01')), null);
});
