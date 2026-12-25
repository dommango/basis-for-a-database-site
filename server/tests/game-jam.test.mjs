import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withGameApp } from './helpers.mjs';
import { createJamSongs, jamGame } from '../game/jam.js';
import { hashKey } from '../game/route.js';

const DAY = 5; // Wednesday 16 December 2026, before the night is scored
const NOON = Date.UTC(2026, 11, 16, 17);
const SONG = 'Helicopters';
const KEY_A = 'a'.repeat(43), KEY_B = 'b'.repeat(43);
const GAME = { key: KEY_A, name: 'Sam', day: DAY, guesses: [[1, 'Crickets'], [2, SONG]] };
const ROOMY = { save: { limit: 100, windowMs: 60_000 }, board: { limit: 100, windowMs: 60_000 } };
// The nights of the archive, the first of them the one the day's take was taped on.
const NIGHTS = Object.freeze(['2001-11-02', '2003-04-11', '2005-06-07-2']);
const ALL_NIGHTS = new Set(NIGHTS);
const takeOf = (day) => ({ title: day === DAY ? SONG : 'Shelby Rose', key: NIGHTS[0], nights: ALL_NIGHTS });
const open = ({ jam, ...rest } = {}) => ({ now: () => NOON, jam: { takeOf, rateLimits: ROOMY, ...jam }, ...rest });
// The first day the night is scored, and noon on it: NIGHTS_FROM days after 11 December 2026.
const NIGHT_DAY = jamGame.NIGHTS_FROM;
const NIGHT_NOON = Date.UTC(2026, 11, 11 + NIGHT_DAY, 17);
const nightGame = (over = {}) => ({ key: KEY_A, name: 'Sam', day: NIGHT_DAY, guesses: [[2, SONG]], ...over });
const openNight = ({ jam, ...rest } = {}) => ({ now: () => NIGHT_NOON,
  jam: { takeOf: () => ({ title: SONG, key: NIGHTS[0], nights: ALL_NIGHTS }), rateLimits: ROOMY, ...jam }, ...rest });
const storedJams = async (dir) => (await readFile(join(dir, 'game.ndjson'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line).jam);
const send = (base, body, ip) => fetch(`${base}/api/game/jam`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...(ip ? { 'x-forwarded-for': ip } : {}) } });
const board = async (base, day = DAY) => (await (await fetch(`${base}/api/game/jam?day=${day}`)).json()).data.entries;

test('a finished game is scored by the server and goes on its day’s board with no key, no song and no names tried', async () => {
  await withGameApp(open(), async ({ base }) => {
    const res = await send(base, GAME);
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.deepEqual([data.name, data.secs, data.points, Object.keys(data).sort()], ['Sam', 2, 4, ['name', 'night', 'player', 'points', 'secs']]);
    const entries = await board(base), text = JSON.stringify(entries);
    assert.deepEqual(entries, [data]);
    for (const hidden of [KEY_A, hashKey(KEY_A), SONG, 'Crickets']) assert.ok(!text.includes(hidden), hidden);
    assert.deepEqual(await board(base, DAY + 1), []);
  });
});

test('where a day’s clip starts has no part in its take or its score: listed or not, the same game scores the same', async () => {
  const listed = Number(Object.keys(jamGame.STARTS)[0]);
  const at = (day) => Date.UTC(2026, 11, 11 + day, 17);
  const path = fileURLToPath(new URL('../../hub/src/modules/name-that-jam-game.js', import.meta.url));
  const source = readFileSync(path, 'utf8'), table = /const STARTS = Object\.freeze\(\{[^}]*\}\);/;
  assert.match(source, table);
  // The same rules with the table emptied, and with every day moved.
  const everyDay = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i + 1, 7 * i]));
  const rules = [{}, everyDay].map((starts) => {
    const HUB = {};
    // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
    new Function('HUB', source.replace(table, `const STARTS = Object.freeze(${JSON.stringify(starts)});`))(HUB);
    return HUB.jamGame;
  });
  const show = { date: '2001-11-02', tracks: [{ secs: 1000, tapeSecs: 1000 }] };
  for (const day of [listed, NIGHT_DAY]) {
    assert.notEqual(rules[0].startAt(show, 0, day), rules[1].startAt(show, 0, day), `day ${day} did not move`);
    const games = [[[1, SONG]], [[1, 'Crickets'], [2, SONG]], [[1, 'a'], [2, 'b'], [4, 'c'], [8, 'd'], [16, 'e']]];
    for (const guesses of games) {
      const scored = [jamGame, ...rules].map((G) => {
        const g = G.replay(guesses, SONG);
        return { g, secs: G.namedAt(g), points: G.score(G.withNight(g, NIGHTS[0], NIGHTS[0]), day) };
      });
      assert.deepEqual(scored[1], scored[0]);
      assert.deepEqual(scored[2], scored[0]);
    }
    const hintsAfter = (G, n) => G.hints({ h: 4, g: Array.from({ length: n }, (_, i) => [2 ** i, 'x']), r: '' }, day, { show }, SONG);
    for (const n of [0, 1, 2]) for (const G of rules) assert.deepEqual(hintsAfter(G, n), hintsAfter(jamGame, n));
  }
  // The route is given a day's song and night and no length or start, so there is nothing of the clip to score by.
  await withGameApp(open({ now: () => at(listed), jam: { takeOf: () => ({ title: SONG, key: NIGHTS[0], nights: ALL_NIGHTS }) } }), async ({ base }) => {
    const { data } = await (await send(base, { ...GAME, day: listed })).json();
    assert.deepEqual([data.secs, data.points], [2, 4]);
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
      const game = { ...GAME, day, guesses: [[1, takeOf(day).title]] };
      const saves = [await send(base, game), await send(base, game)];
      const given = await Promise.all(saves.map(async (res) => (await res.json()).data.player));
      ids[day] = (await board(base, day)).map((e) => e.player);
      assert.deepEqual(given, [ids[day][0], ids[day][0]]);
      assert.equal(ids[day].length, 1);
    }
    assert.notEqual(ids[DAY][0], ids[DAY + 1][0]);
  });
});

const allTime = (base, body = {}) => fetch(`${base}/api/game/jam/all`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

test('the all-time board adds up a device’s days, old rules and new, and gives the asker’s row and nothing to link a day by', async () => {
  let at = NOON;
  await withGameApp(open({ now: () => at, jam: { takeOf: () => ({ title: SONG, key: NIGHTS[0], nights: ALL_NIGHTS }) } }), async ({ base }) => {
    const empty = await allTime(base, { key: KEY_A });
    assert.deepEqual([empty.status, empty.headers.get('cache-control')], [200, 'no-store']);
    assert.deepEqual((await empty.json()).data, { players: 0, entries: [], mine: null });
    await send(base, GAME); // four points of five
    await send(base, { ...GAME, key: KEY_B, name: 'Alex', guesses: [[1, SONG]] });
    at = NIGHT_NOON;
    await send(base, nightGame({ name: 'Sammy', night: NIGHTS[0] })); // nine of ten
    const { data } = await (await allTime(base, { key: KEY_A })).json();
    assert.deepEqual(data, { players: 2, entries: [{ rank: 1, name: 'Sammy', points: 13, days: 2 }, { rank: 2, name: 'Alex', points: 5, days: 1 }],
      mine: { rank: 1, name: 'Sammy', points: 13, days: 2 } });
    const text = JSON.stringify(data), ids = [...await board(base), ...await board(base, NIGHT_DAY)].map((e) => e.player);
    assert.equal(ids.length, 3);
    for (const hidden of [...ids, KEY_A, hashKey(KEY_A), SONG]) assert.ok(!text.includes(hidden), hidden);
    assert.equal((await (await allTime(base)).json()).data.mine, null);
    assert.equal((await allTime(base, { key: 'short' })).status, 400);
  });
});

const week = (base, body = {}) => fetch(`${base}/api/game/jam/week`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

test('the week’s board runs Monday to Sunday, starts over on Monday, and gives each day’s points and nothing to link a day by', async () => {
  // #9 is Sunday 20 December 2026 and #10 the Monday after it.
  const noonOf = (day) => Date.UTC(2026, 11, 11 + day, 17);
  let at = noonOf(3);
  await withGameApp(open({ now: () => at, jam: { takeOf: () => ({ title: SONG, key: NIGHTS[0], nights: ALL_NIGHTS }) } }), async ({ base }) => {
    const empty = await week(base, { key: KEY_A, day: 3 });
    assert.deepEqual([empty.status, empty.headers.get('cache-control')], [200, 'no-store']);
    assert.deepEqual((await empty.json()).data, { players: 0, entries: [], mine: null });
    for (const day of [3, 9, 10]) { at = noonOf(day); await send(base, { ...GAME, day }); }
    const first = { rank: 1, name: 'Sam', points: 8, days: 2, each: [4, null, null, null, null, null, 4] };
    for (const day of [3, 6, 9]) assert.deepEqual((await (await week(base, { key: KEY_A, day })).json()).data, { players: 1, entries: [first], mine: first });
    const { data } = await (await week(base, { day: 10 })).json();
    assert.deepEqual(data, { players: 1, entries: [{ rank: 1, name: 'Sam', points: 4, days: 1, each: [4, null, null, null, null, null, null] }], mine: null });
    const text = JSON.stringify([first, data]);
    for (const hidden of [...(await board(base, 9)).map((e) => e.player), KEY_A, hashKey(KEY_A), SONG]) assert.ok(!text.includes(hidden), hidden);
    assert.equal((await week(base, { day: 13 })).status, 425);
    for (const bad of [{}, { day: 0 }, { day: 1.5 }, { day: '10' }, { day: 10, key: 'short' }]) assert.equal((await week(base, bad)).status, 400, JSON.stringify(bad));
  });
});

test('a board takes games while its day is today somewhere on Earth, and no others', async () => {
  let at = NOON;
  await withGameApp(open({ now: () => at }), async ({ base }) => {
    const won = (day) => ({ ...GAME, day, guesses: [[1, takeOf(day).title]] });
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
    assert.match((await full.json()).error, /Too many players from this address for Call the Jam/);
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
    assert.equal((await allTime(base)).status, 429, 'the all-time board is read under the day’s board’s limit');
    assert.equal((await week(base, { day: DAY })).status, 429, 'and so is the week’s');
    assert.equal((await send(base, GAME)).status, 201);
    assert.equal((await send(base, GAME)).status, 429);
  });
  for (const off of [open({ store: null }), open({ jam: { takeOf: null } }), { now: () => NOON }]) {
    await withGameApp(off, async ({ base }) => {
      assert.equal((await fetch(`${base}/api/game/jam?day=5`)).status, 503);
      assert.equal((await allTime(base)).status, 503);
      assert.equal((await week(base, { day: DAY })).status, 503);
      assert.equal((await send(base, GAME)).status, 503);
    });
  }
});

test('on a day that scores the night, the server checks the pick and the board carries it', async () => {
  await withGameApp(openNight(), async ({ base }) => {
    const sent = await send(base, nightGame({ night: NIGHTS[0], revealed: true }));
    assert.equal(sent.status, 201);
    const { data } = await sent.json();
    // 4 for the song at two seconds, 3 for the night, 2 more for both: nine of ten.
    assert.deepEqual([data.secs, data.points, data.night], [2, 9, true]);
    const text = JSON.stringify(await board(base, NIGHT_DAY));
    for (const hidden of [SONG, NIGHTS[0], 'revealed']) assert.ok(!text.includes(hidden), hidden);
  });
});

test('the song and the night score on their own: either without the other, and a night the archive has not got is refused', async () => {
  await withGameApp(openNight(), async ({ base }) => {
    const as = (i, over) => nightGame({ key: String(i).repeat(40), name: `Fan ${i}`, ...over });
    const scored = async (i, over) => (await (await send(base, as(i, over))).json()).data;
    // The song alone: the night picked wrong, then no night given at all.
    const missed = await scored(1, { night: NIGHTS[1] });
    assert.deepEqual([missed.secs, missed.points, missed.night], [2, 4, false]);
    const none = await scored(2, {});
    assert.deepEqual([none.secs, none.points, none.night], [2, 4, false]);
    // The night alone, after sixteen seconds and a wrong name: three, and no combo.
    const lost = await scored(3, { guesses: [[16, 'Crickets']], night: NIGHTS[0] });
    assert.deepEqual([lost.secs, lost.points, lost.night], [0, 3, true]);
    // A night that is not in the archive is no pick at all.
    assert.equal((await send(base, as(4, { night: '1998-01-01' }))).status, 422);
    assert.equal((await send(base, as(4, { night: 'last tuesday' }))).status, 400);
  });
});

test('that the reader asked for the year is stored with the game, and so is that they did not', async () => {
  await withGameApp(openNight(), async ({ base, dir }) => {
    await send(base, nightGame({ revealed: true }));
    await send(base, nightGame({ key: KEY_B, name: 'Alex', revealed: false }));
    assert.deepEqual((await storedJams(dir)).map((j) => [j.name, j.revealed]), [['Sam', true], ['Alex', false]]);
  });
});

test('a day played before the night was scored keeps its old score, whatever night is sent with it', async () => {
  await withGameApp(open(), async ({ base }) => {
    const { data } = await (await send(base, { ...GAME, night: NIGHTS[0], revealed: true })).json();
    assert.deepEqual([data.points, data.night], [4, false], 'the night counted on a day whose rules have none');
  });
});

// A small archive in data.json's own shape: the day's song taped on one night, another song on a second, and a third
// night that is not countable (flags 1).
function smallArchive() {
  const songs = [SONG, 'Shelby Rose'].map((title) => [title, 0, 0, 200, '2001-11-02', '2004-01-01']);
  const shows = [['2001-11-02', 0, 0, 0, 0, 0, [0 << 4]], ['2003-04-11', 0, 0, 0, 0, 0, [1 << 4]], ['2004-01-01', 0, 0, 0, 0, 1, [0 << 4]]];
  return { v: 2, built: '2026-12-22', kinds: ['original'], authors: ['The Disco Biscuits'], songs, venues: [['A room', 'Town', 'PA']], shows,
    links: {}, operas: [], counts: {}, audio: [[0, 'tape', [600]]], allTimers: [[0, 0]],
    check: { shows: 3, tracks: 3, segues: 0, songs: 2, timed: 1, allTimers: 1 } };
}

test('any countable night can be picked, the song played on it or not; a wrong one scores nothing and an uncounted one is refused', async () => {
  const takeAt = createJamSongs(smallArchive());
  const { title, key } = takeAt(NIGHT_DAY);
  assert.deepEqual([title, key], [SONG, '2001-11-02']);
  await withGameApp(openNight({ jam: { takeOf: takeAt } }), async ({ base }) => {
    const as = (i, night) => nightGame({ key: String(i).repeat(40), name: `Fan ${i}`, night });
    const res = await send(base, as(1, '2003-04-11'));
    assert.equal(res.status, 201, 'a night the song was never played on was refused');
    const { data } = await res.json();
    assert.deepEqual([data.points, data.night], [4, false]);
    assert.equal((await (await send(base, as(2, '2001-11-02'))).json()).data.points, 9);
    assert.equal((await send(base, as(3, '2004-01-01'))).status, 422, 'a night that is not countable was taken');
    assert.equal((await send(base, as(4, '1998-01-01'))).status, 422);
  });
});

test('a day’s clip is the take’s own recording from where the game starts it', () => {
  const show = { source: 'tape', tracks: [{ secs: 600, tapeSecs: 600 }] }, takeAt = createJamSongs(smallArchive());
  for (const day of [1, jamGame.STARTS_FROM, NIGHT_DAY, jamGame.LIST_FROM]) {
    const { takeKey, clip } = takeAt(day);
    assert.deepEqual([takeKey, clip], ['2001-11-02#0', { date: '2001-11-02', source: 'tape', lengths: [600], k: 0, at: jamGame.startAt(show, 0, day) }], `day ${day}`);
  }
});

const raw = JSON.parse(readFileSync(fileURLToPath(new URL('../../hub/dist/data.json', import.meta.url)), 'utf8'));
// The invented fixture archive has no tape, so no take to play: its board is off.
const noTakes = createJamSongs(raw)(DAY) === null;

test('an archive with no take to play answers 503 rather than taking a score it can’t check', { skip: !noTakes && 'this archive has takes' }, async () => {
  await withGameApp(open({ jam: { takeOf: createJamSongs(raw) } }), async ({ base }) => {
    assert.equal((await send(base, GAME)).status, 503);
  });
});

test('each day’s take comes from the built archive by the page’s own rules, the same every time, with its night among the archive’s own', { skip: noTakes && 'this archive has no takes' }, () => {
  const titles = new Set(raw.songs.map((row) => row[0])), days = Array.from({ length: 30 }, (_, i) => i + 1);
  const one = createJamSongs(raw), two = createJamSongs(raw);
  for (const day of days) assert.ok(titles.has(one(day).title), `day ${day} is of no song in the archive`);
  // Some of these days are yet to come, and this runs in public: a failure says the day, never its song or night.
  for (const day of [...days].reverse()) assert.ok(one(day).title === two(day).title && one(day).key === two(day).key, `day ${day} differs when asked for in another order`);
  for (const day of days) {
    const take = one(day);
    assert.match(take.key, /^\d{4}-\d{2}-\d{2}(?:-\d+)?$/, `day ${day}: not a night’s key`);
    assert.ok(take.nights.has(take.key), `day ${day}: its own night is not among the nights to pick from`);
    assert.deepEqual([...take.nights], [...one(1).nights], `day ${day}: the nights to pick from depend on the day`);
  }
  assert.equal(jamGame.POINTS[1], 5);
  assert.equal(jamGame.MAX_SCORE, 10);
  assert.throws(() => createJamSongs({ v: 1 }), /not the expected version/);
});
