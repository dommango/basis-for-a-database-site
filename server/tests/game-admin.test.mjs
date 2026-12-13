import test from 'node:test';
import assert from 'node:assert/strict';
import { withGameApp } from './helpers.mjs';
import { SIXER } from '../game/run.js';

const TOKEN = 'test-admin-token-0123456789';
const SONGS = new Set(['Helicopters', 'Shelby Rose', 'Crickets', 'I-Man']);
const [N1, N2] = SIXER.nights;
const AFTER_N1 = Date.parse(SIXER.starts[0]) + 3 * 3600_000;

const clock = (at) => {
  const c = { at, now: () => c.at };
  return c;
};
const form = (fields) => new URLSearchParams(fields).toString();
const post = (base, path, fields, cookie) => fetch(`${base}/admin/game${path}`, { method: 'POST', redirect: 'manual',
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) }, body: form(fields) });
async function signIn(base) {
  const res = await post(base, '/login', { token: TOKEN });
  assert.equal(res.status, 303);
  const set = res.headers.get('set-cookie');
  assert.match(set, /game_admin=[0-9a-f]{64}/);
  assert.match(set, /Path=\/admin\/game/);
  assert.match(set, /HttpOnly/);
  return set.split(';')[0];
}

test('with no admin token the nights page does not exist', async () => {
  await withGameApp({ songs: SONGS }, async ({ base }) => {
    assert.equal((await fetch(`${base}/admin/game`)).status, 404);
  });
});

test('the nights page asks for the token, refuses a wrong one, and opens with the right one', async () => {
  await withGameApp({ songs: SONGS, adminToken: TOKEN, now: clock(AFTER_N1).now }, async ({ base }) => {
    const login = await fetch(`${base}/admin/game`);
    assert.equal(login.status, 200);
    assert.match(login.headers.get('x-robots-tag'), /noindex/);
    assert.match(await login.text(), /name="token"/);
    assert.equal((await post(base, '/login', { token: 'wrong' })).status, 401);
    const cookie = await signIn(base);
    const page = await (await fetch(`${base}/admin/game`, { headers: { cookie } })).text();
    assert.equal((page.match(/<section class="note"/g) || []).length, SIXER.nights.length);
    assert.match(page, /Confirm Night 1/);
    assert.doesNotMatch(page, /Confirm Night 2/);
  });
});

test('a night is confirmed from a paste once it has started, with titles to check named', async () => {
  await withGameApp({ songs: SONGS, adminToken: TOKEN, now: clock(AFTER_N1).now }, async ({ base, store, logger }) => {
    const cookie = await signIn(base);
    const res = await post(base, '/night', { night: N1, setlist: 'Set 1: helicopters > Shelby Rose, Big New Song\nEncore: Crickets', source: 'https://discobiscuits.net/' }, cookie);
    assert.equal(res.status, 200);
    const page = await res.text();
    assert.match(page, /Night 1 confirmed: 4 songs, 1 segue\./);
    assert.match(page, /check the spelling \(a debut is fine\): Big New Song/);
    const [night] = await store.nights(SIXER.id);
    assert.deepEqual([night.night, night.sets, night.encore, night.segues, night.source], [N1, [['Helicopters', 'Shelby Rose', 'Big New Song']], ['Crickets'], 1, 'https://discobiscuits.net/']);
    assert.ok(logger.lines.some((l) => l.level === 'info' && l.message === 'sixer night confirmed'));
    await post(base, '/night', { night: N1, setlist: 'Set 1: Helicopters, Crickets', source: '' }, cookie);
    assert.deepEqual((await store.nights(SIXER.id)).map((n) => n.sets), [[['Helicopters', 'Crickets']]]);
  });
});

test('a night not yet started, a paste that cannot be read, or no session is refused and nothing is kept', async () => {
  await withGameApp({ songs: SONGS, adminToken: TOKEN, now: clock(AFTER_N1).now }, async ({ base, store }) => {
    const cookie = await signIn(base);
    const early = await post(base, '/night', { night: N2, setlist: 'Set 1: Crickets', source: '' }, cookie);
    assert.equal(early.status, 400);
    assert.match(await early.text(), /Night 2 hasn&#39;t started yet\./);
    const bad = await post(base, '/night', { night: N1, setlist: 'Helicopters, Crickets', source: '' }, cookie);
    assert.equal(bad.status, 400);
    const text = await bad.text();
    assert.match(text, /Night 1 was not saved: line 1: start each set with its label/);
    assert.match(text, />Helicopters, Crickets<\/textarea>/);
    assert.equal((await post(base, '/night', { night: N1, setlist: 'Set 1: Crickets', source: 'not a url' }, cookie)).status, 400);
    assert.equal((await post(base, '/night', { night: N1, setlist: 'Set 1: Crickets', source: '' })).status, 401);
    assert.deepEqual(await store.nights(SIXER.id), []);
  });
});
