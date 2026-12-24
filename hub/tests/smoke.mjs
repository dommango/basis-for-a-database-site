// Smoke checks that hold on any archive: the invented fixture (npm run test:fixture), the real one,
// or a contributor's own. Every registered view opens without "This view couldn't draw", every Try
// returns without an error, no view says the archive is too thin to draw it (HUB.tooThin; set
// SMOKE_ALLOW_THIN=1 for an archive that really is), A7's outside-load allowlist holds, and Top songs
// over the years plays through every show. It counts nothing, so it asserts no figure from any
// one archive; acceptance.mjs holds the real archive's figures.
// Usage: node tests/smoke.mjs   (after a build: npm run build or npm run build:fixture, from the root)
import { serve, browser, reporter, assert, sleep, showAllTries, stubTapeLookup, jamLookup } from './harness.mjs';

// The page wrapped as a preview, so the held-back views are offered and opened too.
const { server, base } = await serve({ preview: true });
const b = await browser();
const r = reporter();
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
// The tape hosts, allowed only after a reader presses Play, but for Call the Jam's lookup as it opens
// (stubTapeLookup answers it); the Try pass below answers them offline.
const ARCHIVE = /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//;
const PAGES = ['home', 'about', 'dictionary', 'whats-new'];
const ALLOW_THIN = process.env.SMOKE_ALLOW_THIN === '1';

async function open() {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  await stubTapeLookup(page);
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 15000 });
  log.jam = await jamLookup(page);
  // Every error a view's own boundary catches passes through HUB.reportError: keep them for the checks.
  await page.evaluate(() => {
    window.__viewErrors = [];
    HUB.reportError = (err, def) => window.__viewErrors.push(`${def && def.id}: ${err && err.stack ? err.stack.split('\n').slice(0, 2).join(' ') : err}`);
  });
  r.setPage(page);
  return { ctx, page, log };
}

// Open a view or page the way a tile does; resolves once it is on screen or its error panel is.
// Whatever the page on screen before it reported is dropped first, so each check reads only its own.
async function go(page, log, id) {
  await problems(page, log);
  await page.evaluate((i) => window.__hub.open(i), id);
  await page.waitForFunction((i) => (['home', 'about', 'dictionary', 'whats-new'].includes(i) ? window.__hub.page() === i
    : window.__hub.active() === i || window.__viewErrors.length > 0), id, { timeout: 10000 });
  await sleep(300);
}

async function problems(page, log) {
  const panel = await page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].some((n) => /couldn.t draw/.test(n.textContent)));
  const thin = ALLOW_THIN ? null : await page.evaluate(() => document.querySelector('.too-thin')?.textContent || null);
  const caught = await page.evaluate(() => window.__viewErrors.splice(0));
  const errors = log.errors.splice(0);
  return [...(panel ? ['the "This view couldn\'t draw" panel is on screen'] : []),
    ...(thin ? [`the view drew nothing, too thin: ${thin}`] : []), ...caught, ...errors];
}

const first = await open();
// One night marked as the reader's, the archive's newest with a setlist, so a view drawn from the
// reader's own shows (Bisco Cracked) has something to draw on any archive.
await first.page.evaluate(() => {
  const D = window.__hub.ctx().data, s = [...D.shows].reverse().find((x) => x.countable && x.tracks.length);
  if (s) HUB.attended.save({ ...HUB.attended.load(), attended: [D.showKey[s.i]] });
});
const views = await first.page.evaluate(() => HUB.registry.list().map((m) => ({ id: m.id, tries: m.tries.length })));

await r.check('S0', 'The page boots with views registered', async () => {
  assert(views.length > 0, 'no views registered');
  const shows = await first.page.evaluate(() => window.__hub.ctx().data.shows.length);
  assert(shows > 0, 'data.json holds no shows');
  return `${views.length} views, ${shows} shows`;
});

for (const id of PAGES) {
  await r.check(`S1-${id}`, `The ${id} page opens without an error`, async () => {
    await go(first.page, first.log, id);
    const bad = await problems(first.page, first.log);
    assert(!bad.length, bad.join(' | '));
  });
}

for (const v of views) {
  await r.check(`S2-${v.id}`, `${v.id} opens and draws`, async () => {
    await go(first.page, first.log, v.id);
    const bad = await problems(first.page, first.log);
    assert(!bad.length, bad.join(' | '));
    assert(await first.page.evaluate((i) => window.__hub.active() === i, v.id), `${v.id} is not the view on screen`);
  });
}

await r.check('S3-A7', 'One external script, Google Fonts, data.json and the games’ own server; nothing from the tape before Play', async () => {
  const JAM = /^\/api\/game\/jam(\?day=\d+|\/step|\/week|\/all)$/;
  const { requests } = first.log;
  const scripts = requests.filter((q) => q.type === 'script');
  assert(scripts.length === 1 && scripts[0].url === D3, 'scripts: ' + scripts.map((s) => s.url).join(', '));
  const other = requests.filter((q) => !q.url.startsWith(base) && !FONTS.test(q.url) && q.url !== D3 && !q.url.startsWith('data:') && q.url !== first.log.jam);
  assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
  // The page's own server: the page, its data, the Sixer Card's game state (server/game/route.js) and Name That Jam's boards and step counts (server/game/jam-route.js).
  const local = requests.filter((q) => q.url.startsWith(base)).map((q) => q.url.slice(base.length));
  assert(local.every((u) => u === '/' || u === '/data.json' || /^\/api\/game\/sixer(\?run=sixer-2026)?$/.test(u) || JAM.test(u)), 'local: ' + local.join(', '));
});
await first.ctx.close();

// Every Try, on a fresh page with the tape hosts answered offline: a Try may press Play.
const second = await open();
await second.page.route(ARCHIVE, (route) => route.abort('blockedbyclient'));
for (const v of views.filter((x) => x.tries)) {
  await r.check(`S4-${v.id}`, `every Try on ${v.id} returns without an error`, async () => {
    await go(second.page, second.log, v.id);
    await showAllTries(second.page, v.id);
    for (let i = 0; i < v.tries; i++) {
      await second.page.locator(`#${v.id} [data-try="${i}"]`).click({ timeout: 5000 });
      await sleep(250);
    }
    const bad = await problems(second.page, second.log);
    assert(!bad.length, bad.join(' | '));
    return `${v.tries} tries`;
  });
}
await second.ctx.close();

// Top songs over the years' Play, run on a held clock so every frame of every show is drawn without waiting for it.
const third = await open();
await r.check('S5-top-songs', 'Play every show stops at each show in turn, and Play again starts over from the first', async () => {
  const { page, log } = third;
  await go(page, log, 'top-songs');
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  const shows = await page.evaluate(() => window.__hub.ctx().data.shows.filter((s) => s.countable && s.tracks.length).map((s) => s.date));
  // Every line the view says it stands after, in the order it said them.
  await page.evaluate(() => {
    const line = document.querySelector('#top-songs .rot-after');
    window.__after = [];
    new MutationObserver(() => window.__after.push(line.textContent)).observe(line, { childList: true, characterData: true, subtree: true });
  });
  const button = () => page.locator('#top-songs .pill').textContent();
  const fastest = +await page.locator('#rot-speed option').last().getAttribute('value');
  await page.locator('#rot-speed').selectOption(String(fastest));
  const all = (shows.length / fastest) * 1000 + 2000;
  const whole = async (how) => {
    const said = await page.evaluate(() => window.__after.splice(0).map((t) => t.split(' · ')[1]));
    const bad = await problems(page, log);
    assert(!bad.length && await button() === 'Play every show', `${how}: ${await button()} ${bad.join(' | ')}`);
    assert(said.join() === shows.join(), `${how}: ${said.length} stops for ${shows.length} shows`);
  };
  for (const time of ['first time', 'again']) {
    await page.locator('#top-songs .pill').click();
    assert(await button() === 'Pause', `${time}: Play did not start`);
    await page.clock.runFor(all);
    await whole(time);
  }
  return `${shows.length} shows, ${shows[0]} to ${shows.at(-1)}`;
});
await third.ctx.close();

const failed = r.summary();
await b.close();
server.close();
process.exit(failed ? 1 : 0);
