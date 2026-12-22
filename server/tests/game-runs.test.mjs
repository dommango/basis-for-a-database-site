// The runs after Ardmore: which one is on, when each opens, and Tonight's Five with every night open together.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withGameApp } from './helpers.mjs';
import { createFileGameStore } from '../game/store-file.js';
import { COLORADO, PORTLAND, SIXER } from '../game/run.js';
import { confirmNight } from '../game/nights.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SONGS = ['Basis for a Day', 'Helicopters', 'Crickets', 'I-Man', 'Morph Dusseldorf', 'Aceetobee', 'Svenghali'];
const KEY = 'a'.repeat(43);
const HOUR = 3600_000;
const start = (run, i) => Date.parse(run.starts[i]);
const five = (night, over = {}) => ({ key: KEY, name: 'Sam', night, picks: SONGS.slice(0, 5), opener: '', encore: '', ...over });
const played = (night, songs) => ({ night, text: 'x', sets: [songs], encore: [], segues: 0 });

// The routes and the store on one clock, as in production.
async function play(at, run) {
  const dir = await mkdtemp(join(tmpdir(), 'game-runs-')), clock = { at };
  const store = createFileGameStore({ dir, now: () => new Date(clock.at) });
  const confirm = (night, songs) => confirmNight(store, PORTLAND, played(night, songs), clock.at);
  const post = (base, path, body) => fetch(`${base}/api/game/sixer${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const state = async (base, id) => (await (await fetch(`${base}/api/game/sixer${id ? `?run=${id}` : ''}`)).json()).data;
  try {
    await withGameApp({ store, songs: new Set(SONGS), now: () => clock.at, adminToken: 'test-admin-token-0123456789' }, ({ base }) => run({ base, store, clock, post, state, confirm }));
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('Portland is on once it opens, with all its nights open; Ardmore is still there to ask for, and an unknown run is refused', async () => {
  await play(Date.parse(PORTLAND.opensAt), async ({ base, clock, post, state }) => {
    const s = await state(base);
    assert.deepEqual([s.run.id, s.nights.map((n) => n.five), s.prior, s.cards], [PORTLAND.id, ['open', 'open', 'open'], [], []]);
    assert.equal((await state(base, SIXER.id)).run.id, SIXER.id);
    assert.equal((await fetch(`${base}/api/game/sixer?run=nope`)).status, 400);
    assert.equal((await fetch(`${base}/api/game/sixer?run=a&run=b`)).status, 400);
    for (const night of [PORTLAND.nights[2], PORTLAND.nights[0]]) assert.equal((await post(base, '/five', five(night))).status, 201);
    const mine = async (run) => (await (await post(base, '/mine', { key: KEY, ...(run ? { run } : {}) })).json()).fives.map((f) => f.night);
    assert.deepEqual([await mine(), await mine(SIXER.id)], [[PORTLAND.nights[0], PORTLAND.nights[2]], []]);
    clock.at = Date.parse(PORTLAND.opensAt) - 1;
    assert.equal((await state(base)).run.id, SIXER.id);
  });
});

test('a night locks at its own start with the others still open, and a song already played this run is refused for them', async () => {
  await play(start(PORTLAND, 0), async ({ base, clock, post, state, confirm }) => {
    assert.equal((await post(base, '/five', five(PORTLAND.nights[0]))).status, 423);
    assert.equal((await post(base, '/five', five(PORTLAND.nights[1]))).status, 201);
    assert.deepEqual((await state(base)).nights.map((n) => n.five), ['started', 'open', 'open']);
    clock.at += 3 * HOUR;
    await confirm(PORTLAND.nights[0], ['Crickets']);
    const again = await post(base, '/five', five(PORTLAND.nights[1]));
    assert.equal(again.status, 400);
    assert.match((await again.json()).error, /Crickets was already played this run/);
    assert.equal((await post(base, '/five', five(PORTLAND.nights[1], { picks: SONGS.filter((t) => t !== 'Crickets').slice(0, 5) }))).status, 201);
  });
});

test('Colorado opens as soon as Portland’s last setlist is in, counting all three toward its prices', async () => {
  await play(start(PORTLAND, 2) + 4 * HOUR, async ({ base, post, state, confirm }) => {
    for (const night of PORTLAND.nights.slice(0, 2)) await confirm(night, ['Helicopters']);
    assert.equal((await state(base)).run.id, PORTLAND.id);
    assert.deepEqual((await state(base, COLORADO.id)).nights.map((n) => n.five), Array(5).fill('waiting'));
    assert.equal((await post(base, '/five', five(COLORADO.nights[0]))).status, 425);
    await confirm(PORTLAND.nights[2], ['Crickets']);
    const s = await state(base);
    assert.deepEqual([s.run.id, s.nights.every((n) => n.five === 'open'), s.prior.map((n) => n.night)], [COLORADO.id, true, [...PORTLAND.nights]]);
    assert.equal((await post(base, '/five', five(COLORADO.nights[0]))).status, 201);
    await confirm(PORTLAND.nights[2], ['Crickets', 'I-Man']);
    assert.deepEqual((await state(base)).prior, s.prior, 'a correction made once Colorado is open moved its prices');
  });
});

test('Colorado opens at its time with a Portland setlist missing; one confirmed after that, or a correction, changes no price', async () => {
  await play(start(PORTLAND, 2) + 4 * HOUR, async ({ base, clock, state, confirm }) => {
    await confirm(PORTLAND.nights[0], ['Helicopters']);
    clock.at = Date.parse(COLORADO.opensAt);
    assert.deepEqual([(await state(base)).run.id, (await state(base)).prior.map((n) => n.night)], [COLORADO.id, [PORTLAND.nights[0]]]);
    clock.at += HOUR;
    await confirm(PORTLAND.nights[1], ['Crickets']);
    await confirm(PORTLAND.nights[0], ['Helicopters', 'I-Man']);
    assert.deepEqual((await state(base)).prior, [{ night: PORTLAND.nights[0], sets: [['Helicopters']], encore: [] }]);
  });
});

test('the admin page takes each run’s nights, the newest run first', async () => {
  await play(start(PORTLAND, 0) + 3 * HOUR, async ({ base, store }) => {
    const form = (path, fields, cookie) => fetch(`${base}/admin/game${path}`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() });
    const cookie = (await form('/login', { token: 'test-admin-token-0123456789' })).headers.get('set-cookie').split(';')[0];
    const page = await (await form('/night', { night: PORTLAND.nights[0], setlist: 'Set 1: Helicopters > Crickets' }, cookie)).text();
    assert.match(page, /Portland New Year’s run, Night 1 confirmed: 2 songs, 1 segue\./);
    assert.ok(page.indexOf(PORTLAND.title) > 0 && page.indexOf(PORTLAND.title) < page.indexOf('Bisco Sixer'), 'Portland is not first');
    assert.doesNotMatch(page, new RegExp(COLORADO.title));
    assert.deepEqual((await store.nights(PORTLAND.id)).map((n) => n.night), [PORTLAND.nights[0]]);
  });
});
