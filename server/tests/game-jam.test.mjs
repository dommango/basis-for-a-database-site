import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withGameApp } from './helpers.mjs';
import { createJamSongs, jamGame } from '../game/jam.js';
import { hashKey } from '../game/route.js';

const DAY = 5; // Wednesday 16 December 2026
const NOON = Date.UTC(2026, 11, 16, 17);
const SONG = 'Helicopters';
const KEY_A = 'a'.repeat(43), KEY_B = 'b'.repeat(43);
const GAME = { key: KEY_A, name: 'Sam', day: DAY, guesses: [[1, 'Crickets'], [2, SONG]] };
const ROOMY = { save: { limit: 100, windowMs: 60_000 }, board: { limit: 100, windowMs: 60_000 } };
const songOf = (day) => (day === DAY ? SONG : 'Shelby Rose');
const open = ({ jam, ...rest } = {}) => ({ now: () => NOON, jam: { songOf, rateLimits: ROOMY, ...jam }, ...rest });
const send = (base, body, ip) => fetch(`${base}/api/game/jam`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...(ip ? { 'x-forwarded-for': ip } : {}) } });
const board = async (base, day = DAY) => (await (await fetch(`${base}/api/game/jam?day=${day}`)).json()).data.entries;

test('a finished game is scored by the server and goes on its day’s board with no key, no song and no names tried', async () => {
  await withGameApp(open(), async ({ base }) => {
    const res = await send(base, GAME);
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.deepEqual([data.name, data.secs, data.points, Object.keys(data).sort()], ['Sam', 2, 4, ['name', 'player', 'points', 'secs']]);
    const entries = await board(base), text = JSON.stringify(entries);
    assert.deepEqual(entries, [data]);
    for (const hidden of [KEY_A, hashKey(KEY_A), SONG, 'Crickets']) assert.ok(!text.includes(hidden), hidden);
    assert.deepEqual(await board(base, DAY + 1), []);
  });
});

test('a claim to have won counts for nothing: a wrong name, an unfinished game or an impossible one is refused', async () => {
  await withGameApp(open(), async ({ base }) => {
    const claims = { points: 5, secs: 1, correct: true, r: 'won' };
    for (const guesses of [[[1, 'Crickets']], [[4, 'Crickets'], [2, SONG]], [[1, 'Crickets'], [1, SONG]], [[1, SONG], [2, SONG]]]) {
      assert.equal((await send(base, { ...GAME, ...claims, guesses })).status, 422, JSON.stringify(guesses));
    }
    for (const guesses of [[], [[3, SONG]], [[1]], 'x', [[1, SONG], [2, 'a'], [4, 'b'], [8, 'c'], [16, 'd'], [16, 'e']]]) {
      assert.equal((await send(base, { ...GAME, guesses })).status, 400, JSON.stringify(guesses));
    }
    assert.deepEqual(await board(base), []);
    const { data } = await (await send(base, { ...GAME, ...claims, guesses: [[16, 'Crickets']] })).json();
    assert.deepEqual([data.secs, data.points], [0, 0]);
  });
});

test('a device’s first game of the day stands, and a name is one device’s for the day', async () => {
  await withGameApp(open(), async ({ base }) => {
    await send(base, GAME);
    const { data } = await (await send(base, { ...GAME, guesses: [[1, SONG]] })).json();
    assert.equal(data.points, 4);
    assert.equal((await send(base, { ...GAME, key: KEY_B, name: 'sAM' })).status, 409);
    assert.equal((await send(base, { ...GAME, key: KEY_B, name: 'Alex' })).status, 201);
    assert.equal((await board(base)).length, 2);
  });
});

test('one device has a different player id on each day’s board, and the same one all day', async () => {
  await withGameApp(open(), async ({ base }) => {
    const ids = {};
    for (const day of [DAY, DAY + 1]) {
      const game = { ...GAME, day, guesses: [[1, songOf(day)]] };
      const saves = [await send(base, game), await send(base, game)];
      const given = await Promise.all(saves.map(async (res) => (await res.json()).data.player));
      ids[day] = (await board(base, day)).map((e) => e.player);
      assert.deepEqual(given, [ids[day][0], ids[day][0]]);
      assert.equal(ids[day].length, 1);
    }
    assert.notEqual(ids[DAY][0], ids[DAY + 1][0]);
  });
});

test('a board takes games while its day is today somewhere on Earth, and no others', async () => {
  let at = NOON;
  await withGameApp(open({ now: () => at }), async ({ base }) => {
    const won = (day) => ({ ...GAME, day, guesses: [[1, songOf(day)]] });
    assert.equal((await send(base, won(DAY + 1))).status, 201); // already tomorrow in Auckland
    assert.equal((await send(base, won(DAY + 2))).status, 425);
    assert.equal((await send(base, won(DAY - 1))).status, 423);
    at = Date.UTC(2026, 11, 17, 11, 59); // the last minute of the 16th in UTC-12
    assert.equal((await send(base, won(DAY))).status, 201);
    at += 60_000;
    assert.equal((await send(base, { ...won(DAY), key: KEY_B, name: 'Alex' })).status, 423);
  });
});

test('bad names, keys, days and bodies are refused, and a bot is thanked and dropped', async () => {
  await withGameApp(open(), async ({ base }) => {
    for (const over of [{ name: 'x' }, { name: '<b>hi</b>' }, { key: 'short' }, { day: 'today' }, { day: 1.5 }]) {
      assert.equal((await send(base, { ...GAME, ...over })).status, 400, JSON.stringify(over));
    }
    assert.equal((await send(base, '{')).status, 400);
    assert.equal((await send(base, { ...GAME, pad: 'x'.repeat(9000) })).status, 413);
    assert.equal((await send(base, { ...GAME, website: 'spam' })).status, 201);
    assert.deepEqual(await board(base), []);
    for (const q of ['', '?day=', '?day=-1', '?day=x', '?day=1&day=2']) assert.equal((await fetch(`${base}/api/game/jam${q}`)).status, 400, q);
  });
});

test('one address may put only so many players on a day’s board; a refused save gives its place back', async () => {
  await withGameApp(open({ jam: { maxPlayersPerIp: 2 } }), async ({ base }) => {
    const as = (i, over = {}) => ({ ...GAME, key: String(i).repeat(40), name: `Fan ${i}`, ...over });
    assert.equal((await send(base, as(1), '10.0.0.1')).status, 201);
    assert.equal((await send(base, as(2, { name: 'Fan 1' }), '10.0.0.1')).status, 409);
    assert.equal((await send(base, as(3), '10.0.0.1')).status, 201);
    const full = await send(base, as(4), '10.0.0.1');
    assert.equal(full.status, 400);
    assert.match((await full.json()).error, /Too many players from this address for Name That Jam/);
    assert.equal((await send(base, as(1), '10.0.0.1')).status, 201);
    assert.equal((await send(base, as(4), '10.0.0.2')).status, 201);
    assert.equal((await send(base, as(5, { day: DAY + 1, guesses: [[1, 'Shelby Rose']] }), '10.0.0.1')).status, 201);
  });
});

test('both routes are rate-limited and uncached, and answer 503 with no store or no archive', async () => {
  const tight = { save: { limit: 1, windowMs: 60_000 }, board: { limit: 1, windowMs: 60_000 } };
  await withGameApp(open({ jam: { rateLimits: tight } }), async ({ base }) => {
    const first = await fetch(`${base}/api/game/jam?day=5`);
    assert.deepEqual([first.status, first.headers.get('cache-control')], [200, 'no-store']);
    assert.equal((await fetch(`${base}/api/game/jam?day=5`)).status, 429);
    assert.equal((await send(base, GAME)).status, 201);
    assert.equal((await send(base, GAME)).status, 429);
  });
  for (const off of [open({ store: null }), open({ jam: { songOf: null } }), { now: () => NOON }]) {
    await withGameApp(off, async ({ base }) => {
      assert.equal((await fetch(`${base}/api/game/jam?day=5`)).status, 503);
      assert.equal((await send(base, GAME)).status, 503);
    });
  }
});

const raw = JSON.parse(readFileSync(fileURLToPath(new URL('../../hub/dist/data.json', import.meta.url)), 'utf8'));
// The invented fixture archive has no tape, so no take to play: its board is off.
const noTakes = createJamSongs(raw)(DAY) === null;

test('an archive with no take to play answers 503 rather than taking a score it can’t check', { skip: !noTakes && 'this archive has takes' }, async () => {
  await withGameApp(open({ jam: { songOf: createJamSongs(raw) } }), async ({ base }) => {
    assert.equal((await send(base, GAME)).status, 503);
  });
});

test('each day’s song comes from the built archive by the page’s own rules, the same every time', { skip: noTakes && 'this archive has no takes' }, () => {
  const titles = new Set(raw.songs.map((row) => row[0])), days = Array.from({ length: 30 }, (_, i) => i + 1);
  const one = createJamSongs(raw), two = createJamSongs(raw);
  for (const day of days) assert.ok(titles.has(one(day)), `day ${day}: ${one(day)}`);
  assert.deepEqual(days.map(one), [...days].reverse().map(two).reverse());
  assert.equal(jamGame.POINTS[1], 5);
  assert.throws(() => createJamSongs({ v: 1 }), /not the expected version/);
});
