// HUB.pasteDates(): the show dates in whatever a fan pastes, in the shapes fans keep them in.
// Usage: node --test tests/paste-dates.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB = {};
// eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
new Function('HUB', readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'core', 'paste-dates.js'), 'utf8'))(HUB);

const SHOWS = new Set(['1999-04-09', '1999-12-31', '2002-12-31', '2009-12-28', '2016-01-01', '2009-12-31', '2009-12-31-2']);
const paste = (text) => HUB.pasteDates(text, (k) => SHOWS.has(k));

test('the mixed list finds the five shows and names the one date that is not a show', () => {
  assert.deepEqual(paste('1999-12-31, 12/31/02, Dec 28 2009, 4/9/99, 2016-01-01, 1/1/2031'),
    { keys: ['1999-12-31', '2002-12-31', '2009-12-28', '1999-04-09', '2016-01-01'], unknown: ['1/1/2031'] });
});

test('month names, written out or short, either order, with or without a comma', () => {
  for (const text of ['Dec 31, 1999', 'December 31 1999', 'dec. 31st, 1999', '31 Dec 1999', '31 December, 1999', "Dec 31 '99"]) {
    assert.deepEqual(paste(text).keys, ['1999-12-31'], text);
  }
});

test('numeric dates with two- or four-digit years and any of / . -', () => {
  for (const text of ['12/31/99', '12/31/1999', '12-31-99', '12.31.1999']) assert.deepEqual(paste(text).keys, ['1999-12-31'], text);
});

test('other text around the dates is ignored, and a date only counts once', () => {
  const text = 'Night 1: 12/28/09 at the Tabernacle (great!)\n2nd night 2009-12-28 again\n- NYE 1999-12-31 Philly; tickets $45.00';
  assert.deepEqual(paste(text), { keys: ['2009-12-28', '1999-12-31'], unknown: [] });
});

test('the second show on a date keeps its -2 key', () => {
  assert.deepEqual(paste('2009-12-31-2\n2009-12-31').keys, ['2009-12-31-2', '2009-12-31']);
});

test('impossible dates are named back as typed, so a day-first or mistyped date is not silently dropped', () => {
  assert.deepEqual(paste('2/30/99 31/12/1999 13/01/99 1999-13-01 Feb 30 1999'),
    { keys: [], unknown: ['2/30/99', '31/12/1999', '13/01/99', '1999-13-01', 'Feb 30 1999'] });
});

test('numbers that only look like part of a date are not read', () => {
  assert.deepEqual(paste('3.14159 112/31/99 12/31/999 1.5 10/2'), { keys: [], unknown: [] });
});

// Phantasy Tour prints a list of shows (its event-list-item widget) with each date as a tile: the month (moment's
// 'MMM'), the day and the year in three blocks of their own, then the band, the venue and the "i was there"
// button. A phone's Select All and Copy takes the page's other words along, one block to a line.
const PT_PASTE = [
  'Phantasy Tour', 'Bands', 'Festivals', 'My Shows',
  'Dec', '31', '1999', 'The Disco Biscuits', 'Electric Factory', 'i was there',
  'DEC', '28', '2009', 'The Disco Biscuits', 'The Tabernacle', 'I WAS THERE',
  'Apr', '9', '1999', 'The Disco Biscuits', 'Wetlands Preserve', 'i was there',
  'Jul', '4', '2031', 'Phish', 'Somewhere Else', 'i was there',
  'Support & Feedback | Terms of Use | Privacy Policy | Advertise',
  '© 1999-2026 Sounding Boards, LLC. All rights reserved.', 'v20261106.50',
].join('\n');

test('a Phantasy Tour list copied whole reads each date tile, in either case, and names the date that is no show', () => {
  assert.deepEqual(paste(PT_PASTE), { keys: ['1999-12-31', '2009-12-28', '1999-04-09'], unknown: ['Jul\n4\n2031'] });
});

test('the same list copied from a desk, with Windows line ends or the blocks run together on one line', () => {
  assert.deepEqual(paste(PT_PASTE.replace(/\n/g, '\r\n')).keys, ['1999-12-31', '2009-12-28', '1999-04-09']);
  assert.deepEqual(paste(PT_PASTE.replace(/\n/g, ' ')).keys, ['1999-12-31', '2009-12-28', '1999-04-09']);
  assert.deepEqual(paste('Fri 12/31/1999\tThe Disco Biscuits\tElectric Factory\tPhiladelphia, PA\nMonday, December 28, 2009\tThe Tabernacle').keys,
    ['1999-12-31', '2009-12-28']);
});
