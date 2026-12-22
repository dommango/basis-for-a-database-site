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
    const res = await post(base, '/night', { night: N1, setlist: 'Set 1: helicopters > Shelby Rose, Big New Song\nEncore: Crickets' }, cookie);
    assert.equal(res.status, 200);
    const page = await res.text();
    assert.match(page, /Night 1 confirmed: 4 songs, 1 segue\./);
    assert.match(page, /check the spelling \(a debut is fine\): Big New Song/);
    const [night] = await store.nights(SIXER.id);
    assert.deepEqual([night.night, night.sets, night.encore, night.segues], [N1, [['Helicopters', 'Shelby Rose', 'Big New Song']], ['Crickets'], 1]);
    assert.ok(logger.lines.some((l) => l.level === 'info' && l.message === 'sixer night confirmed'));
    await post(base, '/night', { night: N1, setlist: 'Set 1: Helicopters, Crickets' }, cookie);
    assert.deepEqual((await store.nights(SIXER.id)).map((n) => n.sets), [[['Helicopters', 'Crickets']]]);
  });
});

test('a night not yet started, a paste that cannot be read, or no session is refused and nothing is kept', async () => {
  await withGameApp({ songs: SONGS, adminToken: TOKEN, now: clock(AFTER_N1).now }, async ({ base, store }) => {
    const cookie = await signIn(base);
    const early = await post(base, '/night', { night: N2, setlist: 'Set 1: Crickets' }, cookie);
    assert.equal(early.status, 400);
    assert.match(await early.text(), /Night 2 hasn&#39;t started yet\./);
    const bad = await post(base, '/night', { night: N1, setlist: 'Helicopters, Crickets' }, cookie);
    assert.equal(bad.status, 400);
    const text = await bad.text();
    assert.match(text, /Night 1 was not saved: line 1: start each set with its label/);
    assert.match(text, />Helicopters, Crickets<\/textarea>/);
    assert.equal((await post(base, '/night', { night: N1, setlist: 'Set 1: Crickets' })).status, 401);
    assert.deepEqual(await store.nights(SIXER.id), []);
  });
});

// A stand-in for source.js: answers by night and counts the lookups.
function fakeSource(answers) {
  const asked = [];
  return { asked, night: async (date) => { asked.push(date); return answers[date] || { ok: false, reason: 'not-posted', detail: '' }; } };
}
const SLUG = `${N1}-ardmore-music-hall-ardmore-pa`;
const PREFILL = 'Set 1: Helicopters > Shelby Rose, Big New Song\nEncore: Crickets';

test('a started night is pre-filled from the source, says so, and saves only when confirmed', async () => {
  const source = fakeSource({ [N1]: { ok: true, text: PREFILL, slug: SLUG, read: { unknown: ['Big New Song'] } } });
  await withGameApp({ songs: SONGS, adminToken: TOKEN, source, now: clock(AFTER_N1).now }, async ({ base, store }) => {
    const cookie = await signIn(base);
    const page = await (await fetch(`${base}/admin/game`, { headers: { cookie } })).text();
    assert.match(page, new RegExp(`Pre-filled from discobiscuits.net \\(${SLUG}\\)\\. It confirms itself`));
    assert.match(page, /check the spelling \(a debut is fine\): Big New Song/);
    assert.match(page, /<textarea name="setlist" rows="6" required>Set 1: Helicopters &gt; Shelby Rose, Big New Song\nEncore: Crickets<\/textarea>/);
    assert.deepEqual(source.asked, [N1]);
    assert.deepEqual(await store.nights(SIXER.id), []);
    const res = await post(base, '/night', { night: N1, setlist: PREFILL }, cookie);
    assert.match(await res.text(), /Night 1 confirmed: 4 songs, 1 segue\./);
    assert.deepEqual((await store.nights(SIXER.id)).map((n) => n.sets), [[['Helicopters', 'Shelby Rose', 'Big New Song']]]);
    await fetch(`${base}/admin/game`, { headers: { cookie } });
    assert.deepEqual(source.asked, [N1], 'a confirmed night was looked up again');
  });
});

test('with nothing from the source the form is left to paste, and a redraft keeps what was typed', async () => {
  const source = fakeSource({ [N1]: { ok: false, reason: 'unreachable', detail: 'timed out' } });
  await withGameApp({ songs: SONGS, adminToken: TOKEN, source, now: clock(AFTER_N1).now }, async ({ base, logger }) => {
    const cookie = await signIn(base);
    const page = await (await fetch(`${base}/admin/game`, { headers: { cookie } })).text();
    assert.match(page, /Couldn’t reach discobiscuits.net just now\. Reload to try again, or paste the setlist\./);
    assert.match(page, /required><\/textarea>/);
    assert.ok(logger.lines.some((l) => l.level === 'warn' && l.message === 'sixer setlist prefill failed' && l.fields.reason === 'unreachable'));
    const bad = await (await post(base, '/night', { night: N1, setlist: 'Helicopters' }, cookie)).text();
    assert.match(bad, />Helicopters<\/textarea>/);
    assert.doesNotMatch(bad, /Couldn’t reach/);
    assert.deepEqual(source.asked, [N1]);
  });
  const later = fakeSource({});
  await withGameApp({ songs: SONGS, adminToken: TOKEN, source: later, now: clock(AFTER_N1).now }, async ({ base, logger }) => {
    const page = await (await fetch(`${base}/admin/game`, { headers: { cookie: await signIn(base) } })).text();
    assert.match(page, /discobiscuits.net hasn’t posted Night 1’s setlist yet\. Reload to look again, or paste it\./);
    assert.ok(!logger.lines.some((l) => l.message === 'sixer setlist prefill failed'), 'a setlist not posted yet was logged as a failure');
  });
});

test('with no source the page says pre-fill is off and looks nothing up', async () => {
  await withGameApp({ songs: SONGS, adminToken: TOKEN, now: clock(AFTER_N1).now }, async ({ base }) => {
    const page = await (await fetch(`${base}/admin/game`, { headers: { cookie: await signIn(base) } })).text();
    assert.match(page, /Pre-fill is off on this server \(no DISCOBISCUITS_API_KEY\), so paste the setlist\./);
    assert.equal((page.match(/Pre-fill is off/g) || []).length, 1);
  });
});
