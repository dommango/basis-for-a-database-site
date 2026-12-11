import test from 'node:test';
import assert from 'node:assert/strict';
import { withFeedbackApp } from './helpers.mjs';

const GOOD = { type: 'idea', text: 'Add a map of every venue', name: 'Sam', email: 'sam@example.test', context: 'home · no night loaded', pageUrl: 'https://example.test/#home', userAgent: 'test' };
const ROOMY = { limit: 100, windowMs: 60_000 };

function poster(base) {
  return (body, headers = { 'content-type': 'application/json' }) =>
    fetch(`${base}/api/feedback`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
}

test('a valid note is saved before the reply, which carries its id, and starts as new', async () => {
  await withFeedbackApp({}, async ({ base, store }) => {
    const res = await poster(base)(GOOD);
    assert.equal(res.status, 201);
    const { success, data } = await res.json();
    assert.equal(success, true);
    const [row] = await store.list();
    assert.equal(row.id, data.id);
    assert.equal(row.text, GOOD.text);
    assert.equal(row.email, GOOD.email);
    assert.equal(row.status, 'new');
  });
});

test('with no storage available the note is refused 503, after validation', async () => {
  await withFeedbackApp({ store: null }, async ({ base }) => {
    assert.equal((await poster(base)(GOOD)).status, 503);
    assert.equal((await poster(base)({ ...GOOD, type: 'nope' })).status, 400);
  });
});

test('invalid bodies are refused 400 and nothing is stored', async () => {
  await withFeedbackApp({ rateLimit: ROOMY }, async ({ base, store }) => {
    const post = poster(base);
    const bad = [
      {},
      { ...GOOD, type: 'complaint' },
      { ...GOOD, text: '   ' },
      { ...GOOD, text: 'x'.repeat(4001) },
      { ...GOOD, email: 'not-an-email' },
      { ...GOOD, name: 'n'.repeat(81) },
      { ...GOOD, pageUrl: 'javascript:alert(1)' },
    ];
    for (const body of bad) {
      const res = await post(body);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
      assert.equal((await res.json()).success, false);
    }
    assert.equal((await post('{not json')).status, 400);
    assert.equal((await post(JSON.stringify(GOOD), { 'content-type': 'text/plain' })).status, 400);
    assert.equal((await store.list()).length, 0);
  });
});

test('blank optional fields are dropped rather than refused', async () => {
  await withFeedbackApp({}, async ({ base, store }) => {
    const res = await poster(base)({ type: 'broken', text: 'it broke', name: '', email: '  ' });
    assert.equal(res.status, 201);
    const [row] = await store.list();
    assert.equal(row.name, undefined);
    assert.equal(row.email, undefined);
  });
});

test('a body over the size cap is refused 413', async () => {
  await withFeedbackApp({}, async ({ base, store }) => {
    const res = await poster(base)({ ...GOOD, text: 'x'.repeat(20_000) });
    assert.equal(res.status, 413);
    assert.equal((await store.list()).length, 0);
  });
});

test('a filled honeypot is answered as a success but nothing is stored', async () => {
  await withFeedbackApp({}, async ({ base, store }) => {
    const res = await poster(base)({ ...GOOD, website: 'http://spam.test' });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { success: true });
    assert.equal((await store.list()).length, 0);
  });
});

test('past the limit a client is refused 429 with Retry-After', async () => {
  await withFeedbackApp({ rateLimit: { limit: 2, windowMs: 60_000 } }, async ({ base, store }) => {
    const post = poster(base);
    assert.equal((await post(GOOD)).status, 201);
    assert.equal((await post(GOOD)).status, 201);
    const third = await post(GOOD);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
    assert.equal((await store.list()).length, 2);
  });
});
