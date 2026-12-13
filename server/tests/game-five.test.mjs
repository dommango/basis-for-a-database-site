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
const NIGHT_1 = { night: N1, text: 'Set 1: Helicopters > Shelby Rose\nEncore: Crickets', sets: [['Helicopters', 'Shelby Rose']], encore: ['Crickets'], segues: 1, source: '' };
// Night 2, before it starts: Night 1 has been played.
const DURING = Date.parse(SIXER.starts[1]) - 3600_000;
const FIVE_A = { key: KEY_A, name: 'Sam', night: N2, picks: ['Basis for a Day', 'I-Man', 'Morph Dusseldorf', 'Aceetobee', 'Svenghali'], opener: 'I-Man', encore: 'Svenghali' };

function clock(at) {
  const c = { at, now: () => c.at };
  return c;
}
const send = (base, path, body) => fetch(`${base}/api/game/sixer${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const state = async (base) => (await (await fetch(`${base}/api/game/sixer`)).json()).data;
const game = (c) => ({ songs: new Set(SONGS), rateLimits: ROOMY, now: c.now });

test('a night opens for fives once the night before is confirmed, and its fives stay private until it starts', async () => {
  const c = clock(DURING);
  await withGameApp(game(c), async ({ base, store }) => {
    const early = await send(base, '/five', FIVE_A);
    assert.equal(early.status, 425);
    assert.deepEqual((await state(base)).nights.map((n) => n.five), ['none', 'waiting', 'waiting', 'waiting', 'waiting', 'waiting']);
    await store.saveNight(SIXER.id, NIGHT_1);
    const res = await send(base, '/five', FIVE_A);
    assert.equal(res.status, 201);
    const { data } = await res.json();
    assert.deepEqual([data.night, data.name, data.picks, data.opener, data.encore], [N2, 'Sam', FIVE_A.picks, 'I-Man', 'Svenghali']);
    assert.equal('keyHash' in data || 'key' in data, false);
    const s = await state(base);
    assert.deepEqual(s.nights.map((n) => n.five), ['none', 'open', 'waiting', 'waiting', 'waiting', 'waiting']);
    assert.deepEqual([s.nights[0].setlist.sets, s.nights[1].fives, s.fives], [NIGHT_1.sets, 1, []]);
    assert.deepEqual([s.run.five, s.run.fiveFrom, s.run.starts], [FIVE, 1, [...SIXER.starts]]);
  });
});

test('a song already played this run, a tag on a song not in the five, or Night 1 is refused', async () => {
  await withGameApp(game(clock(DURING)), async ({ base, store }) => {
    await store.saveNight(SIXER.id, NIGHT_1);
    const again = await send(base, '/five', { ...FIVE_A, picks: ['Crickets', ...FIVE_A.picks.slice(1)], opener: '' });
    assert.equal(again.status, 400);
    assert.match((await again.json()).error, /picks\.0: Crickets was already played this run/);
    assert.equal((await send(base, '/five', { ...FIVE_A, opener: 'Helicopters' })).status, 400);
    assert.equal((await send(base, '/five', { ...FIVE_A, encore: 'I-Man' })).status, 400);
    assert.equal((await send(base, '/five', { ...FIVE_A, picks: FIVE_A.picks.slice(0, 4) })).status, 400);
    const n1 = await send(base, '/five', { ...FIVE_A, night: N1 });
    assert.equal(n1.status, 400);
    assert.match((await n1.json()).error, /not played that night/);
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
