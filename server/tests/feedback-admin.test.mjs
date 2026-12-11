import test from 'node:test';
import assert from 'node:assert/strict';
import { withFeedbackApp } from './helpers.mjs';
import { SESSION_COOKIE } from '../feedback/admin-auth.js';

const TOKEN = 'triage-token_0123456789abcdef';
const ADMIN = '/admin/feedback';

const form = (fields) => ({ method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

// Signs in through the real login form and returns the Cookie header it set.
async function signIn(base) {
  const res = await fetch(base + ADMIN + '/login', form({ token: TOKEN }));
  assert.equal(res.status, 303);
  const set = res.headers.get('set-cookie');
  return set.split(';')[0];
}

async function seed(store) {
  const a = await store.add({ type: 'idea', text: 'alpha-note <script>alert(1)</script>' });
  await new Promise((r) => setTimeout(r, 5));
  const b = await store.add({ type: 'broken', text: 'beta-note', email: 'sam@example.test' });
  return [a, b];
}

test('with no FEEDBACK_ADMIN_TOKEN configured the triage page does not exist', async () => {
  await withFeedbackApp({}, async ({ base }) => {
    assert.equal((await fetch(base + ADMIN)).status, 404);
    assert.equal((await fetch(base + ADMIN + '/login', form({ token: TOKEN }))).status, 404);
  });
});

test('without a session the page shows only a sign-in form, marked noindex and uncached', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base, store }) => {
    await seed(store);
    const res = await fetch(base + ADMIN);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /name="token"/);
    assert.doesNotMatch(html, /beta-note/);
    assert.doesNotMatch(html, new RegExp(TOKEN));
    assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  });
});

test('a wrong or missing token is refused 401 and sets no cookie', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base }) => {
    for (const token of ['', 'wrong', TOKEN.slice(0, -1), `${TOKEN}x`]) {
      const res = await fetch(base + ADMIN + '/login', form({ token }));
      assert.equal(res.status, 401, JSON.stringify(token));
      assert.equal(res.headers.get('set-cookie'), null);
    }
  });
});

test('the right token sets a strict, HttpOnly, Secure session that is not the token, and lists notes newest first, escaped', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base, store }) => {
    await seed(store);
    const res = await fetch(base + ADMIN + '/login', form({ token: TOKEN }));
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), ADMIN);
    const set = res.headers.get('set-cookie');
    assert.match(set, new RegExp(`^${SESSION_COOKIE}=`));
    assert.match(set, /HttpOnly/);
    assert.match(set, /Secure/);
    assert.match(set, /SameSite=Strict/);
    assert.match(set, /Path=\/admin\/feedback/);
    assert.doesNotMatch(set, new RegExp(TOKEN));

    const cookie = set.split(';')[0];
    const html = await (await fetch(base + ADMIN, { headers: { cookie } })).text();
    assert.ok(html.indexOf('beta-note') < html.indexOf('alpha-note'), 'not newest first');
    assert.match(html, /alpha-note &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /mailto:sam@example\.test/);
    assert.doesNotMatch(html, new RegExp(TOKEN));
  });
});

test('a forged session cookie is treated as no session', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base, store }) => {
    await seed(store);
    const html = await (await fetch(base + ADMIN, { headers: { cookie: `${SESSION_COOKIE}=${TOKEN}` } })).text();
    assert.match(html, /name="token"/);
    assert.doesNotMatch(html, /beta-note/);
  });
});

test('the type and status filters narrow the list; an unknown filter value is ignored', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base, store }) => {
    const [idea] = await seed(store);
    await store.setStatus(idea.id, 'done');
    const cookie = await signIn(base);
    const page = async (q) => (await fetch(`${base}${ADMIN}?${q}`, { headers: { cookie } })).text();
    const broken = await page('type=broken');
    assert.match(broken, /beta-note/);
    assert.doesNotMatch(broken, /alpha-note/);
    const done = await page('status=done');
    assert.match(done, /alpha-note/);
    assert.doesNotMatch(done, /beta-note/);
    const junk = await page('type=<x>&status=nope');
    assert.match(junk, /alpha-note/);
    assert.match(junk, /beta-note/);
  });
});

test('a signed-in triager can set a note to seen, done or spam, and lands back on the same filter', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base, store }) => {
    const [, broken] = await seed(store);
    const cookie = await signIn(base);
    for (const status of ['seen', 'done', 'spam', 'new']) {
      const res = await fetch(`${base}${ADMIN}/${broken.id}/status`, { ...form({ status, type: 'broken', filter: '' }), headers: { ...form({}).headers, cookie } });
      assert.equal(res.status, 303, status);
      assert.equal(res.headers.get('location'), `${ADMIN}?type=broken`);
      assert.equal((await store.list()).find((r) => r.id === broken.id).status, status);
    }
  });
});

test('a status change without a session is refused 401 and changes nothing', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base, store }) => {
    const [, broken] = await seed(store);
    const res = await fetch(`${base}${ADMIN}/${broken.id}/status`, form({ status: 'spam' }));
    assert.equal(res.status, 401);
    assert.equal((await store.list()).find((r) => r.id === broken.id).status, 'new');
  });
});

test('a bad status or id is refused 400, and an unknown note 404', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base, store }) => {
    const [, broken] = await seed(store);
    const cookie = await signIn(base);
    const post = (id, status) => fetch(`${base}${ADMIN}/${id}/status`, { ...form({ status }), headers: { ...form({}).headers, cookie } });
    assert.equal((await post(broken.id, 'deleted')).status, 400);
    assert.equal((await post('not-a-uuid', 'seen')).status, 400);
    assert.equal((await post('00000000-0000-4000-8000-000000000000', 'seen')).status, 404);
  });
});

test('token guesses are rate-limited per address', async () => {
  await withFeedbackApp({ adminToken: TOKEN, loginLimit: { limit: 3, windowMs: 60_000 } }, async ({ base }) => {
    for (let i = 0; i < 3; i += 1) assert.equal((await fetch(base + ADMIN + '/login', form({ token: 'guess' }))).status, 401);
    const res = await fetch(base + ADMIN + '/login', form({ token: TOKEN }));
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('set-cookie'), null);
  });
});

test('every triage request counts toward a per-address limit', async () => {
  await withFeedbackApp({ adminToken: TOKEN, adminRateLimit: { limit: 2, windowMs: 60_000 } }, async ({ base }) => {
    assert.equal((await fetch(base + ADMIN)).status, 200);
    assert.equal((await fetch(base + ADMIN)).status, 200);
    assert.equal((await fetch(base + ADMIN)).status, 429);
  });
});

test('signing out clears the session cookie', async () => {
  await withFeedbackApp({ adminToken: TOKEN }, async ({ base }) => {
    const cookie = await signIn(base);
    const res = await fetch(base + ADMIN + '/logout', { ...form({}), headers: { ...form({}).headers, cookie } });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('set-cookie'), new RegExp(`^${SESSION_COOKIE}=;`));
  });
});
