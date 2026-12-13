// The Sixer Card's run lives twice: in the page, which prices songs and says when cards lock
// (src/modules/sixer-card-prices.js), and on the server, whose clock locks them (server/game/run.js).
// This holds the two to each other, and the page's lock words to the lock time itself.
// Usage: node --test tests/sixer-run.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHub } from './derived-harness.mjs';
import { SIXER, PICKS } from '../../server/game/run.js';

const { RUN, PICKS: PAGE_PICKS } = loadHub(['sixer-card-prices.js']).sixer;

test('the page and the server describe the same run', () => {
  assert.deepEqual({ id: RUN.id, title: RUN.title, venue: RUN.venue, nights: [...RUN.nights], locksAt: RUN.locksAt },
    { ...SIXER, nights: [...SIXER.nights] });
  assert.equal(PAGE_PICKS, PICKS);
});

test('the lock words name the lock time as Eastern time tells it, before the first night ends', () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', weekday: 'long', day: 'numeric', month: 'long',
    hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(SIXER.locksAt)).map((p) => [p.type, p.value]));
  assert.equal(RUN.lockWords, `${parts.hour}:${parts.minute} ${parts.dayPeriod.toLowerCase()} Eastern on ${parts.weekday} ${parts.day} ${parts.month}`);
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(SIXER.locksAt)), SIXER.nights[0]);
});
