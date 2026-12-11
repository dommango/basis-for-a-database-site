import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.js';
import { fakeLogger, testConfig } from './helpers.mjs';

const PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body><title>The Long Segue</title></body></html>';
const ASSETS = new Map([['/data.json', { body: Buffer.from('{"v":2}'), contentType: 'application/json; charset=utf-8' }]]);

// One real server on an ephemeral port, so the test exercises the routes the way a
// reader's browser does, with no database and no network behind them.
async function withApp({ config = testConfig(), previewPage, landings } = {}, run) {
  const logger = fakeLogger();
  const app = createApp({ config, logger, page: PAGE, previewPage, landings, assets: ASSETS });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ base, logger });
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('serves the page, the archive and a healthcheck', async () => {
  await withApp({}, async ({ base }) => {
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.match(page.headers.get('cache-control'), /must-revalidate/);
    assert.match(await page.text(), /<!doctype html>/);

    const data = await fetch(base + '/data.json');
    assert.equal(data.status, 200);
    assert.match(data.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await data.json(), { v: 2 });

    const health = await fetch(base + '/healthz');
    assert.equal(health.status, 200);
    const body = await health.json();
    assert.deepEqual(body, { status: 'ok', pageBytes: PAGE.length });
    assert.equal(health.headers.get('cache-control'), 'no-store');
  });
});

test('built without its feedback part, the app has no feedback route', async () => {
  await withApp({}, async ({ base }) => {
    const res = await fetch(`${base}/api/feedback`, { method: 'POST' });
    assert.equal(res.status, 404);
  });
});

test('an unknown path is a plain 404', async () => {
  await withApp({}, async ({ base }) => {
    assert.equal((await fetch(base + '/nope')).status, 404);
  });
});

const PREVIEW_PAGE = PAGE.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="preview-views" content="shown">');
const KEY = 'preview-key_0123456789';

test('with no PREVIEW_KEY, ?preview= changes nothing and sets no cookie', async () => {
  await withApp({ previewPage: PREVIEW_PAGE }, async ({ base }) => {
    const res = await fetch(`${base}/?preview=${KEY}`);
    assert.equal(await res.text(), PAGE);
    assert.equal(res.headers.get('set-cookie'), null);
  });
});

test('the preview key, by query or cookie, serves the page with every view shown; a wrong key does not', async () => {
  await withApp({ config: testConfig({ PREVIEW_KEY: KEY }), previewPage: PREVIEW_PAGE }, async ({ base }) => {
    const plain = await fetch(base + '/');
    assert.equal(await plain.text(), PAGE);
    assert.match(plain.headers.get('vary'), /Cookie/);

    const wrong = await fetch(`${base}/?preview=${KEY.slice(0, -1)}x`);
    assert.equal(await wrong.text(), PAGE);
    assert.equal(wrong.headers.get('set-cookie'), null);

    const keyed = await fetch(`${base}/?preview=${KEY}`);
    assert.equal(await keyed.text(), PREVIEW_PAGE);
    const cookie = keyed.headers.get('set-cookie');
    assert.match(cookie, new RegExp(`^preview=${KEY};`));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const again = await fetch(base + '/the-long-segue.html', { headers: { cookie: `other=1; preview=${KEY}` } });
    assert.equal(await again.text(), PREVIEW_PAGE);
    const stale = await fetch(base + '/', { headers: { cookie: 'preview=not-the-key' } });
    assert.equal(await stale.text(), PAGE);
  });
});

const CRACKED = PAGE.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta property="og:title" content="Bisco Cracked">');
const CRACKED_PREVIEW = CRACKED.replace('<meta charset="utf-8">', '<meta charset="utf-8"><meta name="preview-views" content="shown">');

test('a share landing serves its own page at its plain path, and the preview key still picks the preview one', async () => {
  const landings = new Map([['cracked', { page: CRACKED, previewPage: CRACKED_PREVIEW }]]);
  await withApp({ config: testConfig({ PREVIEW_KEY: KEY }), previewPage: PREVIEW_PAGE, landings }, async ({ base }) => {
    const res = await fetch(base + '/cracked');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.equal(await res.text(), CRACKED);
    assert.equal(await (await fetch(`${base}/cracked?preview=${KEY}`)).text(), CRACKED_PREVIEW);
    assert.equal(await (await fetch(base + '/')).text(), PAGE);
  });
});

test('with no landings, the landing path is a plain 404', async () => {
  await withApp({}, async ({ base }) => {
    assert.equal((await fetch(base + '/cracked')).status, 404);
  });
});
