import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeLogger, withGameApp } from './helpers.mjs';
import { KEEP_MS, REFRESH_MS, RETRY_MS, createJamTape } from '../game/jam-tape.js';
import { jamGame } from '../game/jam.js';

const NOON = Date.UTC(2026, 11, 16, 17), HOUR = 3600_000;
const OPEN = jamGame.openDays(NOON);
const item = (day) => `item-${day}`;
const takeOf = (day) => ({ title: 'A song', key: '2001-11-02', nights: new Set(), tape: { date: `date-${day}`, source: 7 } });

// relisten and archive.org, stood in for: every address asked for is kept, `state.server` is where items are now, and
// `state.down` names a host that fails.
function hosts(state = {}) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    if (state.down && url.includes(state.down)) throw new Error(`no answer from ${url}`);
    if (state.reply) return Response.json(state.reply(url));
    const day = /-(\d+)$/.exec(url)[1];
    if (url.startsWith('https://api.relisten.net/')) {
      const recording = (id, name) => ({ id, sets: [{ tracks: [{ mp3_url: `https://archive.org/download/${name}/t1.mp3` }] }] });
      return Response.json({ sources: [recording(6, 'another'), recording(7, item(day))] });
    }
    return Response.json({ server: state.server || 'ia600000.us.archive.org', dir: `/9/items/${item(day)}`, d1: 'ia1.us.archive.org', files: [{ name: 't1.mp3', size: '9' }] });
  };
  return { asked, fetch };
}
function setup(state = {}, take = takeOf) {
  const clock = { at: NOON }, logger = fakeLogger(), { asked, fetch } = hosts(state);
  const tape = createJamTape({ takeOf: take, logger, fetch, now: () => clock.at });
  return { clock, logger, asked, tape };
}
const dayOf = (url) => Number(/-(\d+)$/.exec(url)[1]);
const ask = (base, day) => fetch(`${base}/api/game/jam/tape?day=${day}`);

test('the open days’ tapes are located, and no other day is asked about, however long it runs', async () => {
  const { clock, asked, tape } = setup(), taken = [];
  const watched = createJamTape({ takeOf: (day) => { taken.push([day, clock.at]); return takeOf(day); }, logger: fakeLogger(), fetch: hosts().fetch, now: () => clock.at });
  for (let h = 0; h <= 48; h++, clock.at += HOUR) {
    const { from, to } = jamGame.openDays(clock.at), before = asked.length;
    await tape.tick();
    await watched.tick();
    assert.ok(asked.slice(before).every((url) => dayOf(url) >= from && dayOf(url) <= to), `hour ${h}: ${asked.slice(before)}`);
    for (let day = from; day <= to; day++) assert.deepEqual(tape.at(day), { server: 'ia600000.us.archive.org', dir: `/9/items/${item(day)}` });
    assert.deepEqual([tape.at(from - 1), tape.at(to + 1)], [null, null]);
  }
  for (const [day, at] of taken) assert.ok(day <= jamGame.openDays(at).to, `day ${day} was worked out before it opened`);
});

test('a location is looked up afresh every REFRESH_MS, and a moved item is told where it is now', async () => {
  const state = {}, { clock, asked, tape } = setup(state), days = OPEN.to - OPEN.from + 1;
  await tape.tick();
  assert.equal(asked.length, 2 * days);
  clock.at += REFRESH_MS - 1;
  await tape.tick();
  assert.equal(asked.length, 2 * days, 'asked again too soon');
  state.server = 'ia800000.us.archive.org';
  clock.at += 1;
  await tape.tick();
  assert.equal(asked.length, 3 * days, 'the recording was looked up again, or the item was not');
  assert.equal(tape.at(OPEN.from).server, 'ia800000.us.archive.org');
});

test('while refreshes fail the last location is told until KEEP_MS, then nothing; it is tried again each RETRY_MS and said once', async () => {
  const state = {}, { clock, asked, logger, tape } = setup(state);
  await tape.tick();
  state.down = 'archive.org';
  clock.at += REFRESH_MS;
  await tape.tick();
  const tries = asked.length;
  await tape.tick();
  assert.equal(asked.length, tries, 'tried again at once');
  clock.at += RETRY_MS;
  await tape.tick();
  assert.ok(asked.length > tries);
  assert.ok(tape.at(OPEN.from));
  clock.at = NOON + KEEP_MS;
  assert.equal(tape.at(OPEN.from), null, 'a stale location was told');
  assert.equal(logger.lines.length, OPEN.to - OPEN.from + 1);
  assert.doesNotMatch(JSON.stringify(logger.lines), /item-|date-|A song|2001|metadata/, 'a log line names the tape');
  state.down = null;
  clock.at += RETRY_MS;
  await tape.tick();
  assert.ok(tape.at(OPEN.from), 'did not recover');
});

test('a lookup still out is not doubled', async () => {
  const asked = [], held = [];
  const tape = createJamTape({ takeOf, logger: fakeLogger(), now: () => NOON, fetch: (url) => { asked.push(url); return new Promise((_, no) => held.push(no)); } });
  const first = tape.tick();
  await tape.tick();
  assert.equal(asked.length, OPEN.to - OPEN.from + 1);
  held.forEach((no) => no(new Error('over')));
  await first;
});

test('stop() gives up every lookup still out, asks for nothing after it and logs no failure', async () => {
  const asked = [], logger = fakeLogger();
  const fetch = (url, { signal }) => { asked.push(url); return new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))); };
  const tape = createJamTape({ takeOf, logger, now: () => NOON, fetch }), ticked = tape.tick();
  const out = asked.length;
  assert.ok(out > 0);
  tape.stop();
  await ticked;
  assert.deepEqual([asked.length, logger.lines], [out, []]);
});

test('an answer that names another site, a strange folder or no such recording is never told', async () => {
  const relisten = { sources: [{ id: 7, sets: [{ tracks: [{ mp3_url: 'https://archive.org/download/x/t1.mp3' }] }] }] };
  const saying = (metadata, recordings = relisten) => ({ reply: (url) => (url.includes('relisten') ? recordings : metadata) });
  const cases = [saying({ server: 'archive.org.example.com', dir: '/9/items/x' }), saying({ server: 'ia1.us.archive.org', dir: '/9/x?y' }), saying({}),
    saying({ server: 'ia1.us.archive.org', dir: '/9/items/x' }, { sources: [] }), saying({ server: 'ia1.us.archive.org', dir: '/9/items/x' }, 'no')];
  for (const [i, state] of cases.entries()) {
    const { tape } = setup(state);
    await tape.tick();
    assert.equal(tape.at(OPEN.from), null, `case ${i}`);
  }
  const { asked, tape } = setup({}, () => ({ ...takeOf(1), tape: null }));
  await tape.tick();
  assert.deepEqual([asked.length, tape.at(OPEN.from)], [0, null]);
});

test('the route tells an open day’s server and folder and nothing else', async () => {
  const { tape } = setup();
  await tape.tick();
  await withGameApp({ now: () => NOON, jam: { takeOf, tapeAt: tape.at } }, async ({ base }) => {
    const res = await ask(base, OPEN.to);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { success: true, data: { server: 'ia600000.us.archive.org', dir: `/9/items/${item(OPEN.to)}` } });
  });
});

test('the route answers a day not open, one with nothing known and no day at all alike, and works nothing out for them', async () => {
  const asked = [], unknown = OPEN.from;
  const tapeAt = (day) => { asked.push(day); return day === unknown ? null : { server: 'ia1.us.archive.org', dir: '/9/items/x' }; };
  await withGameApp({ now: () => NOON, jam: { takeOf, tapeAt } }, async ({ base }) => {
    const seen = async (day) => { const res = await ask(base, day); const { date, ...headers } = Object.fromEntries(res.headers); return { status: res.status, body: await res.text(), headers }; };
    const nothing = await seen(unknown);
    assert.deepEqual([nothing.status, nothing.body], [204, '']);
    for (const day of [OPEN.to + 1, OPEN.to + 2, OPEN.from - 1, 999999, 0, -1, 'x', '']) assert.deepEqual(await seen(day), nothing, `day ${day}`);
    assert.deepEqual(asked, [unknown], 'a day not open was looked for');
  });
  await withGameApp({ now: () => NOON, jam: { takeOf } }, async ({ base }) => assert.equal((await ask(base, OPEN.to)).status, 204));
});

test('the route has a rate limit of its own', async () => {
  await withGameApp({ now: () => NOON, jam: { takeOf, rateLimits: { tape: { limit: 1, windowMs: 60_000 } } } }, async ({ base }) => {
    assert.deepEqual([(await ask(base, OPEN.to)).status, (await ask(base, OPEN.to)).status], [204, 429]);
  });
});
