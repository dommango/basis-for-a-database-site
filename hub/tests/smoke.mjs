// Smoke checks that hold on any archive: the invented fixture (npm run test:fixture), the real one,
// or a contributor's own. Every registered view opens without "This view couldn't draw", every Try
// returns without an error, no view says the archive is too thin to draw it (HUB.tooThin; set
// SMOKE_ALLOW_THIN=1 for an archive that really is), A7's outside-load allowlist holds, and Top songs
// by year plays through every year on either chart. It counts nothing, so it asserts no figure from any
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

// Top songs by year's Play, run on a held clock so every frame of every year is drawn without waiting for it.
const third = await open();
await r.check('S5-top-songs', 'Play the years reaches the last year on the bubbles, and when the reader switches chart as it plays', async () => {
  const { page, log } = third;
  await go(page, log, 'top-songs');
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(60_000);
  const { Y0, Y1, bar } = await page.evaluate(() => ({ ...window.__hub.ctx().derived.range(), bar: HUB.motion.T.bar }));
  const draw = (mode) => page.locator(`#top-songs [data-mode="${mode}"]`).click();
  const play = () => page.locator('#top-songs .pill').click();
  const on = async (year, button, when) => {
    const got = await page.evaluate(() => [...['.rot-year', '.pill'].map((c) => document.querySelector('#top-songs ' + c).textContent), document.querySelector('#rot-year').value]);
    const bad = await problems(page, log);
    assert(got.join() === [year, button, year].join() && !bad.length, `${when}: ${[`on ${got.join(', ')}, not ${year}, ${button}`, ...bad].join(' | ')}`);
  };
  await draw('bubbles');
  await play();
  await on(Y0, 'Pause', 'bubbles, at the start');
  await page.clock.runFor((Y1 - Y0 + 1) * bar);
  await on(Y1, 'Play the years', 'bubbles, at the end');
  await draw('board');
  await play();
  for (let year = Y0; year < Y1; year++) {
    const mode = (year - Y0) % 2 ? 'board' : 'bubbles';
    await draw(mode);
    await page.clock.runFor(bar);
    if (year + 1 < Y1) await on(year + 1, 'Pause', `switched to ${mode} in ${year}`);
  }
  await page.clock.runFor(bar);
  await on(Y1, 'Play the years', 'switching, at the end');
  return `${Y0} to ${Y1}`;
});
await third.ctx.close();

const failed = r.summary();
await b.close();
server.close();
process.exit(failed ? 1 : 0);
