// The Sixer Card's run lives twice: in the page, which prices songs and says when cards lock
// (src/modules/sixer-card-prices.js), and on the server, whose clock locks them (server/game/run.js).
// This holds the two to each other, and the page's lock words to the lock time itself.
// Usage: node --test tests/sixer-run.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub } from './derived-harness.mjs';
import { SIXER, PICKS, FIVE, FIVE_FROM } from '../../server/game/run.js';

const PAGE = loadHub(['sixer-card-prices.js']).sixer;
const { RUN } = PAGE;

test('the page and the server describe the same run', () => {
  assert.deepEqual({ id: RUN.id, title: RUN.title, venue: RUN.venue, nights: [...RUN.nights], locksAt: RUN.locksAt, starts: [...RUN.starts] },
    { ...SIXER, nights: [...SIXER.nights], starts: [...SIXER.starts] });
  assert.deepEqual([PAGE.PICKS, PAGE.FIVE, PAGE.FIVE_FROM], [PICKS, FIVE, FIVE_FROM]);
});

test('Night 1 starts at 7:00 pm Eastern, at the card lock, every later night at 8:00 pm, each on its own date, and the page says so', () => {
  const eastern = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  SIXER.starts.forEach((iso, i) => assert.equal(eastern(iso), `${SIXER.nights[i]}, ${i === 0 ? '19:00' : '20:00'}`));
  assert.equal(SIXER.starts[0], SIXER.locksAt);
  assert.equal(PAGE.startWords(0), RUN.lockWords);
  assert.equal(PAGE.startWords(1), '8:00 pm Eastern on Tuesday 15 December');
  assert.deepEqual([PAGE.dayWords(3), PAGE.dayWords(5, true)], ['Fri', 'Sunday 20 December']);
});

test('the lock words name the lock time as Eastern time tells it, before the first night ends', () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', weekday: 'long', day: 'numeric', month: 'long',
    hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(SIXER.locksAt)).map((p) => [p.type, p.value]));
  assert.equal(RUN.lockWords, `${parts.hour}:${parts.minute} ${parts.dayPeriod.toLowerCase()} Eastern on ${parts.weekday} ${parts.day} ${parts.month}`);
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(SIXER.locksAt)), SIXER.nights[0]);
});
