import test from 'node:test';
import assert from 'node:assert/strict';
import { withGameApp } from './helpers.mjs';
import { SIXER, PICKS, FIVE } from '../game/run.js';

const SONGS = ['Basis for a Day', 'Helicopters', 'Spacebirdmatingcall', 'Shelby Rose', 'Crickets', 'I-Man', 'Morph Dusseldorf',
  'Above the Waves', 'Mindless Dribble', 'Confrontation', 'Home Again', 'Aceetobee', 'Story of the World', 'Svenghali'];
const KEY_A = 'a'.repeat(43);
const KEY_B = 'b'.repeat(43);
const ROOMY = { card: { limit: 100, windowMs: 60_000 }, five: { limit: 100, windowMs: 60_000 }, mine: { limit: 100, windowMs: 60_000 }, state: { limit: 100, windowMs: 60_000 } };
const [N1, N2, N3] = SIXER.nights;
const NIGHT_1 = { night: N1, text: 'Set 1: Helicopters > Shelby Rose\nEncore: Crickets', sets: [['Helicopters', 'Shelby Rose']], encore: ['Crickets'], segues: 1 };
// Confirmed to open Night 3 for fives; its own songs don't collide with FIVE_A's picks.
const NIGHT_2 = { night: N2, text: 'Set 1: Spacebirdmatingcall > Mindless Dribble', sets: [['Spacebirdmatingcall', 'Mindless Dribble']], encore: [], segues: 1 };
// Night 2, before it starts: Night 1 has been played.
const DURING = Date.parse(SIXER.starts[1]) - 3600_000;
// Night 1, before it starts: nothing has been played yet.
const BEFORE_N1 = Date.parse(SIXER.starts[0]) - 3600_000;
const FIVE_N1 = { key: KEY_A, name: 'Sam', night: N1, picks: ['Basis for a Day', 'I-Man', 'Morph Dusseldorf', 'Aceetobee', 'Svenghali'], opener: 'I-Man', encore: 'Svenghali' };
const FIVE_A = { key: KEY_A, name: 'Sam', night: N2, picks: ['Basis for a Day', 'I-Man', 'Morph Dusseldorf', 'Aceetobee', 'Svenghali'], opener: 'I-Man', encore: 'Svenghali' };
const KEYS = Array.from({ length: 30 }, (_, i) => `k${i}`.padEnd(40, String.fromCharCode(97 + (i % 26))));

function clock(at) {
  const c = { at, now: () => c.at };
  return c;
}
const send = (base, path, body, headers = { 'content-type': 'application/json' }) =>
  fetch(`${base}/api/game/sixer${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
// `app.set('trust proxy', 1)` trusts exactly this one hop, so this header stands in for a
// different client address the way Railway's edge would report one.
const sendFrom = (base, path, body, ip) => send(base, path, body, { 'content-type': 'application/json', 'x-forwarded-for': ip });
const state = async (base) => (await (await fetch(`${base}/api/game/sixer`)).json()).data;
const game = (c) => ({ songs: new Set(SONGS), rateLimits: ROOMY, now: c.now });

test('Night 1 is open for fives immediately with the full archive pool; later nights still wait for the night before, and stay private until they start', async () => {
  const c = clock(BEFORE_N1);
  await withGameApp(game(c), async ({ base, store }) => {
    assert.deepEqual((await state(base)).nights.map((n) => n.five), ['open', 'waiting', 'waiting', 'waiting', 'waiting', 'waiting']);
    const n1 = await send(base, '/five', FIVE_N1);
    assert.equal(n1.status, 201);
    const early = await send(base, '/five', FIVE_A);
    assert.equal(early.status, 425);
    await store.saveNight(SIXER.id, NIGHT_1);
    c.at = DURING;
    const res = await send(base, '/five', FIVE_A);
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.deepEqual([data.night, data.name, data.picks, data.opener, data.encore], [N2, 'Sam', FIVE_A.picks, 'I-Man', 'Svenghali']);
    assert.equal('keyHash' in data || 'key' in data, false);
    const s = await state(base);
    assert.deepEqual(s.nights.map((n) => n.five), ['started', 'open', 'waiting', 'waiting', 'waiting', 'waiting']);
    assert.deepEqual([s.nights[0].fives, s.nights[0].setlist.sets, s.nights[1].fives, s.fives.map((f) => f.night)], [1, NIGHT_1.sets, 1, [N1]]);
    assert.deepEqual([s.run.five, s.run.fiveFrom, s.run.starts], [FIVE, 0, [...SIXER.starts]]);
  });
});

test('a song already played this run, a tag on a song not in the five, or a night outside the run is refused', async () => {
  await withGameApp(game(clock(DURING)), async ({ base, store }) => {
    await store.saveNight(SIXER.id, NIGHT_1);
    const again = await send(base, '/five', { ...FIVE_A, picks: ['Crickets', ...FIVE_A.picks.slice(1)], opener: '' });
    assert.equal(again.status, 400);
    assert.match((await again.json()).error, /picks\.0: Crickets was already played this run/);
    assert.equal((await send(base, '/five', { ...FIVE_A, opener: 'Helicopters' })).status, 400);
    assert.equal((await send(base, '/five', { ...FIVE_A, encore: 'I-Man' })).status, 400);
    assert.equal((await send(base, '/five', { ...FIVE_A, picks: FIVE_A.picks.slice(0, 4) })).status, 400);
    const bogus = await send(base, '/five', { ...FIVE_A, night: '2099-01-01' });
    assert.equal(bogus.status, 400);
    assert.match((await bogus.json()).error, /not played that night/);
    assert.equal((await send(base, '/five', { ...FIVE_A, picks: [...FIVE_A.picks.slice(0, 4), 'Not A Song'], encore: '' })).status, 400);
    assert.deepEqual(await store.fives(SIXER.id), []);
  });
});

test('at the night’s start its fives lock, and every five is shown with a player id but no key', async () => {
  const c = clock(DURING);
  await withGameApp(game(c), async ({ base, store }) => {
    await store.saveNight(SIXER.id, NIGHT_1);
    await send(base, '/five', FIVE_A);
    await send(base, '/five', { ...FIVE_A, key: KEY_B, name: 'Alex', opener: '', encore: '' });
    c.at = Date.parse(SIXER.starts[1]);
    assert.equal((await send(base, '/five', { ...FIVE_A, picks: [...FIVE_A.picks].reverse() })).status, 423);
    const s = await state(base);
    assert.equal(s.nights[1].five, 'started');
    assert.deepEqual(s.fives.map((f) => [f.name, f.night, /^[0-9a-f]{16}$/.test(f.player), 'keyHash' in f]), [['Sam', N2, true, false], ['Alex', N2, true, false]]);
    assert.notEqual(s.fives[0].player, s.fives[1].player);
    assert.equal(s.nights[2].five, 'waiting');
  });
});

test('a name held by another device anywhere in the run is refused; the device holding it keeps it', async () => {
  const c = clock(Date.parse(SIXER.locksAt) - 60_000);
  await withGameApp(game(c), async ({ base, store }) => {
    const card = { key: KEY_A, name: 'Sam', picks: SONGS.slice(0, PICKS), opener: 'Helicopters', closer: 'Basis for a Day', segues: 30 };
    assert.equal((await send(base, '/card', card)).status, 201);
    c.at = DURING;
    await store.saveNight(SIXER.id, NIGHT_1);
    const taken = await send(base, '/five', { ...FIVE_A, key: KEY_B, name: 'SAM' });
    assert.equal(taken.status, 409);
    assert.equal((await send(base, '/five', FIVE_A)).status, 201);
    const mine = await (await send(base, '/mine', { key: KEY_A })).json();
    assert.deepEqual([mine.data.name, mine.fives.map((f) => [f.night, f.name])], ['Sam', [[N2, 'Sam']]]);
  });
});

test('saving again changes the five in place; a bot filling the honeypot is answered and nothing is kept', async () => {
  await withGameApp(game(clock(DURING)), async ({ base, store }) => {
    await store.saveNight(SIXER.id, NIGHT_1);
    assert.equal((await send(base, '/five', { ...FIVE_A, key: KEY_B, website: 'http://spam.example' })).status, 201);
    await send(base, '/five', FIVE_A);
    await send(base, '/five', { ...FIVE_A, opener: '', encore: 'Basis for a Day' });
    const counts = await store.fiveCounts(SIXER.id);
    assert.deepEqual(counts, { [N2]: 1 });
    const [mine] = await store.myFives(SIXER.id, (await import('../game/route.js')).hashKey(KEY_A));
    assert.deepEqual([mine.opener, mine.encore], ['', 'Basis for a Day']);
    assert.equal((await state(base)).nights[2].date, N3);
  });
});

test('Tonight’s Five caps 25 distinct players per address per night, not per run', async () => {
  await withGameApp(game(clock(DURING)), async ({ base, store }) => {
    await store.saveNight(SIXER.id, NIGHT_1);
    for (let i = 0; i < 25; i += 1) {
      const res = await sendFrom(base, '/five', { ...FIVE_A, key: KEYS[i], name: `Name${i}` }, '9.9.9.9');
      assert.equal(res.status, 201, `key ${i} on ${N2}`);
    }
    const over = await sendFrom(base, '/five', { ...FIVE_A, key: KEYS[25], name: 'Name25' }, '9.9.9.9');
    assert.equal(over.status, 400);
    assert.match((await over.json()).error, /Too many players from this address for Tonight’s Five/);

    // The same address's 26th key for a DIFFERENT night still succeeds: the cap is per night.
    await store.saveNight(SIXER.id, NIGHT_2);
    const nextNight = await sendFrom(base, '/five', { ...FIVE_A, key: KEYS[25], name: 'Name25', night: N3 }, '9.9.9.9');
    assert.equal(nextNight.status, 201);
    assert.deepEqual(await store.fiveCounts(SIXER.id), { [N2]: 25, [N3]: 1 });
  });
});
