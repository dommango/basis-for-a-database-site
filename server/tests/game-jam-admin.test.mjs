import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withGameApp } from './helpers.mjs';

const TOKEN = 'test-admin-token-0123456789';
const DAY = 5; // Wednesday 16 December 2026
const NOON = Date.UTC(2026, 11, 16, 17);
const SONG = 'Helicopters';
const roomy = { limit: 100, windowMs: 60_000 };
const GAME = { adminToken: TOKEN, now: () => NOON,
  jam: { takeOf: () => ({ title: SONG, key: '2001-11-02', nights: new Set(['2001-11-02']) }), rateLimits: { save: roomy, board: roomy } } };
const PATH = '/admin/game/jams';

const post = (base, path, fields, cookie) => fetch(`${base}${path}`, { method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() });
const signIn = async (base) => (await post(base, '/admin/game/login', { token: TOKEN })).headers.get('set-cookie').split(';')[0];
const page = async (base, cookie, query = '') => (await fetch(`${base}${PATH}${query}`, { headers: { cookie } })).text();
const sendJson = async (url, body) => (await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()).data;
const play = (base, c, name, secs) => sendJson(`${base}/api/game/jam`, { key: c.repeat(43), name, day: DAY, guesses: [[secs, SONG]] });
const board = async (base) => (await (await fetch(`${base}/api/game/jam?day=${DAY}`)).json()).data.entries.map((e) => e.name);
const allTime = async (base) => (await sendJson(`${base}/api/game/jam/all`, {})).entries.map((e) => e.name);

test('the boards page is behind the game admin’s own sign-in: no token, no page; no session, no reading and no changing', async () => {
  await withGameApp({ ...GAME, adminToken: undefined }, async ({ base }) => {
    assert.equal((await fetch(`${base}${PATH}`)).status, 404);
  });
  await withGameApp(GAME, async ({ base }) => {
    const { player } = await play(base, 'a', 'Sam', 1);
    const res = await fetch(`${base}${PATH}?day=${DAY}`), text = await res.text();
    assert.match(res.headers.get('x-robots-tag'), /noindex/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(text, /name="token"/);
    assert.ok(!text.includes('Sam'));
    for (const cookie of [undefined, 'game_admin=nope']) {
      assert.equal((await post(base, `${PATH}/player`, { day: DAY, player, action: 'remove-score' }, cookie)).status, 401);
      assert.equal((await post(base, `${PATH}/day`, { day: DAY, note: 'x' }, cookie)).status, 401);
    }
    assert.deepEqual(await board(base), ['Sam']);
  });
  await withGameApp({ ...GAME, store: null }, async ({ base }) => {
    assert.equal((await fetch(`${base}${PATH}`, { headers: { cookie: await signIn(base) } })).status, 503);
  });
});

test('a score is removed and restored, and a name hidden and shown, from the day’s page', async () => {
  await withGameApp(GAME, async ({ base, logger }) => {
    const { player } = await play(base, 'a', 'Sam', 1);
    await play(base, 'b', 'Alex', 4);
    const cookie = await signIn(base);
    const act = async (action) => {
      const res = await post(base, `${PATH}/player`, { day: DAY, player, action }, cookie);
      assert.deepEqual([res.status, res.headers.get('location')], [303, `${PATH}?day=${DAY}`]);
      return page(base, cookie, `?day=${DAY}`);
    };
    const before = await page(base, cookie, `?day=${DAY}`);
    assert.match(before, /Call the Jam #5 · Wed,? 16 Dec 2026/);
    assert.match(before, /2 players<.*named by 2: best 1 s, average 2\.5 s<.*points: best 5, average 4</);
    const removed = await act('remove-score');
    assert.match(removed, /Restore score/);
    assert.match(removed, /admin · #5 · Score removed: Sam \(1 s, 5 points\)/);
    assert.match(removed, /1 player<.*1 score removed</);
    assert.deepEqual([await board(base), await allTime(base)], [['Alex'], ['Alex']]);
    assert.match(await act('restore-score'), /Score restored: Sam/);
    assert.deepEqual([await board(base), await allTime(base)], [['Sam', 'Alex'], ['Sam', 'Alex']]);
    assert.match(await act('hide-name'), /Show name/);
    assert.deepEqual([await board(base), await allTime(base)], [['Name hidden', 'Alex'], ['Name hidden', 'Alex']]);
    await act('show-name');
    assert.deepEqual(await board(base), ['Sam', 'Alex']);
    const lines = logger.lines.filter((l) => l.message === 'name that jam board changed');
    assert.deepEqual(lines.map((l) => l.fields.action), ['remove-score', 'restore-score', 'hide-name', 'show-name']);
    assert.ok(!JSON.stringify(logger.lines).includes('Sam'));
    assert.ok(!(await page(base, cookie, `?day=${DAY}`)).includes(SONG));
  });
});

test('a day is flagged and noted, escaped on the page, even with nobody on it, and no public board is sent any of it', async () => {
  await withGameApp(GAME, async ({ base }) => {
    const cookie = await signIn(base);
    assert.match(await page(base, cookie), /#5 · Wed,? 16 Dec 2026<[^]*Nobody on the board/);
    const res = await post(base, `${PATH}/day`, { day: DAY, flagged: 'yes', note: '<b>tape</b> cut\r\nout' }, cookie);
    assert.equal(res.status, 303);
    const list = await page(base, cookie), day = await page(base, cookie, `?day=${DAY}`);
    assert.match(list, /class="tag">flagged</);
    assert.ok(list.includes('&lt;b&gt;tape&lt;/b&gt; cut\nout') && !list.includes('<b>tape'));
    assert.match(day, /name="flagged" value="yes" checked/);
    assert.ok(!(await (await fetch(`${base}/api/game/jam?day=${DAY}`)).text()).includes('tape'));
    const long = await post(base, `${PATH}/day`, { day: DAY, note: 'x'.repeat(501) }, cookie), kept = await long.text();
    assert.equal(long.status, 400);
    assert.match(kept, /Not saved: the note is over 500 characters/);
    assert.ok(kept.includes('x'.repeat(501)));
    await post(base, `${PATH}/day`, { day: DAY, note: '' }, cookie);
    assert.ok(!(await page(base, cookie, `?day=${DAY}`)).includes('value="yes" checked'));
  });
});

test('days that are not, players who are not there and actions it does not have are refused', async () => {
  await withGameApp(GAME, async ({ base }) => {
    const { player } = await play(base, 'a', 'Sam', 1), cookie = await signIn(base);
    for (const day of ['0', '99', 'x', '-1', '']) {
      assert.equal((await fetch(`${base}${PATH}?day=${day}`, { headers: { cookie } })).status, 404, day);
      assert.equal((await post(base, `${PATH}/day`, { day, note: 'x' }, cookie)).status, 400, day);
    }
    const act = async (over) => (await post(base, `${PATH}/player`, { day: DAY, player, action: 'remove-score', ...over }, cookie)).status;
    assert.deepEqual([await act({ action: 'delete' }), await act({ player: 'Sam' }), await act({ player: '0'.repeat(16) }), await act({ day: 4 })], [400, 400, 404, 404]);
    assert.equal((await post(base, `${PATH}/player`, {}, cookie)).status, 400);
    assert.equal((await post(base, `${PATH}/day`, { day: DAY, note: 'x'.repeat(20_000) }, cookie)).status, 400);
    assert.deepEqual(await board(base), ['Sam']);
  });
});

test('each step reached adds one to its day’s bare count, shown on both pages, and nothing kept says whose it was', async () => {
  await withGameApp(GAME, async ({ base, dir, logger }) => {
    const step = (body) => fetch(`${base}/api/game/jam/step`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify(body) });
    const cookie = await signIn(base);
    assert.match(await page(base, cookie), /No steps counted/);
    for (const name of ['opened', 'opened', 'opened', 'heard', 'heard', 'finished']) {
      const res = await step({ day: DAY, step: name });
      assert.deepEqual([res.status, await res.text(), res.headers.get('set-cookie')], [204, '', null]);
    }
    assert.equal((await step({ day: DAY + 1, step: 'opened' })).status, 204);
    const list = '<ol class="steps"><li>Opened the game: 3</li><li>Heard a clip: 2</li><li>Named a song, right or wrong: 0</li><li>Finished the day: 1</li></ol>';
    assert.ok((await page(base, cookie)).includes(list));
    const day = await page(base, cookie, `?day=${DAY}`);
    assert.ok(day.includes(list) && /Nobody has put a score up/.test(day));
    // A day being played, a step of its game, and those two alone: anything that could name a player is refused, not dropped.
    const refused = [{ day: DAY - 3, step: 'opened' }, { day: DAY + 3, step: 'opened' }, { day: DAY, step: 'night' }, { day: DAY, step: 'nope' }, { day: DAY, step: 'opened', key: 'a'.repeat(43) }, { step: 'opened' }];
    for (const body of refused) assert.ok([400, 422].includes((await step(body)).status), JSON.stringify(body));
    const lines = (await readFile(join(dir, 'game.ndjson'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(lines.length, 7);
    for (const line of lines) assert.deepEqual([Object.keys(line).sort(), Object.keys(line.step).sort()], [['event', 'step'], ['day', 'step']]);
    assert.ok(!JSON.stringify(logger.lines).includes('203.0.113.9'));
  });
  await withGameApp({ ...GAME, store: null }, async ({ base }) => {
    const res = await fetch(`${base}/api/game/jam/step`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ day: DAY, step: 'opened' }) });
    assert.equal(res.status, 503);
  });
});

test('a day that was opened by players who never went on its board is still listed once it has closed', async () => {
  let at = NOON;
  await withGameApp({ ...GAME, now: () => at }, async ({ base, store }) => {
    await store.countJamStep(DAY, 'opened');
    at += 5 * 86_400_000;
    assert.match(await page(base, await signIn(base)), /#5 · Wed,? 16 Dec 2026<[^]*<li>Opened the game: 1</);
  });
});

test('the nights page links to the boards', async () => {
  await withGameApp(GAME, async ({ base }) => {
    const text = await (await fetch(`${base}/admin/game`, { headers: { cookie: await signIn(base) } })).text();
    assert.match(text, /<h1>Game nights<\/h1>\n<p><a href="\/admin\/game\/jams">/);
  });
});
