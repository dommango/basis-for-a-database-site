// Checks the live site the way a fan uses it, against the real tape hosts the offline suites never reach.
// Usage: node .claude/skills/verify/live.mjs [--sha <commit>] [--url <address>]
// --sha waits up to 10 minutes for that commit to be what the site serves. Exit: 0 passed, 1 a check failed, 2 not deployed.
// Changes nothing: every request that is not a GET is answered here, and visitor counts and error reports are dropped.
// Prints no song or night of an open Call the Jam day.
import { parseArgs } from 'node:util';
import { browser, reporter, assert, sleep } from '../../../hub/tests/harness.mjs';

const { values: { url, sha } } = parseArgs({ options: { url: { type: 'string', default: 'https://basis-for-a-database.up.railway.app' }, sha: { type: 'string' } } });
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' };
const DEPLOY_WAIT = 600000, READY_WAIT = 20000;
const LISTENS = 3, TYPICAL_MS = 5000, SLOWEST_MS = 12000, GIVE_UP_MS = 30000;   // Call the Jam, from the press to sound
const LOUD = 0.001;   // the peak a clip must reach to count as sound
const STALE_DAYS = 2;
const DEALS = 20;

async function released() {
  const html = await (await fetch(url, { cache: 'no-store' })).text();
  return html.match(/release:\s*"([0-9a-f]{7,40})"/i)?.[1] ?? null;
}

async function waitForDeploy() {
  const ends = Date.now() + DEPLOY_WAIT;
  for (;;) {
    const live = await released().catch(() => null);
    if (live && (live.startsWith(sha) || sha.startsWith(live))) return true;
    if (Date.now() > ends) { console.log(`NOT DEPLOYED wanted ${sha}, the site serves ${live ?? 'no commit it names'}`); return false; }
    await sleep(15000);
  }
}

// Reads the loudest sample reaching the speakers, through an analyser beside every connection to them.
const listenIn = () => {
  const { connect } = AudioNode.prototype, taps = [];
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      const tap = this.context.createAnalyser();
      connect.call(this, tap);
      taps.push(tap);
    }
    return connect.call(this, to, ...rest);
  };
  window.__peak = () => Math.max(0, ...taps.map((tap) => {
    const wave = new Float32Array(tap.fftSize);
    tap.getFloatTimeDomainData(wave);
    return wave.reduce((top, x) => Math.max(top, Math.abs(x)), 0);
  }));
};

async function open(b, hash = '') {
  const ctx = await b.newContext(PHONE), page = await ctx.newPage(), errors = [];
  await ctx.route('**/*', (route) => {
    const q = route.request();
    if (/goatcounter|sentry/.test(new URL(q.url()).hostname)) return route.fulfill({ contentType: 'text/javascript', body: '' });
    if (!['GET', 'HEAD'].includes(q.method())) return route.fulfill({ json: { success: true, data: { players: 0, entries: [], mine: null } } });
    return route.continue();
  });
  await page.addInitScript(listenIn);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${url}/${hash}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub?.ready, null, { timeout: READY_WAIT });
  r.setPage(page);
  return { page, errors, close: () => ctx.close() };
}

async function pressToSound(b) {
  const { page, close } = await open(b, '#name-that-jam');
  try {
    const t0 = Date.now();
    await page.click('.nj-play');
    await page.waitForFunction((loud) => window.__peak() > loud, LOUD, { timeout: GIVE_UP_MS, polling: 50 });
    return Date.now() - t0;
  } catch (e) {
    if (e.name === 'TimeoutError') return Infinity;
    throw e;
  } finally { await close(); }
}

// Deals another night, passing over those with no recording, and presses Play once. Answers the night it played.
async function playDealtNight(page) {
  let taped = false;
  for (let i = 0; i < DEALS && !taped; i++) {
    await page.click('.night-deal');
    await sleep(500);
    taped = await page.isVisible('.night-play');
  }
  assert(taped, `none of ${DEALS} nights dealt has a Play button`);
  const dealt = await page.evaluate(() => [...document.querySelectorAll('[aria-live]')].map((n) => n.textContent.match(/^Dealt (\S+),/)?.[1]).find(Boolean));
  assert(dealt, 'the page did not say which night it dealt');
  await page.click('.night-play');
  const heard = await page.waitForFunction((date) => {
    const s = HUB.player.state();
    return s.show?.date === date && s.playing && s.at > 0.5;
  }, dealt, { timeout: GIVE_UP_MS }).then(() => true, () => false);
  const held = await page.evaluate(() => { const s = HUB.player.state(); return `${s.show?.date ?? 'nothing'}, ${s.state}, ${s.at.toFixed(1)} s in`; });
  assert(heard, `dealt ${dealt} but the player holds ${held}`);
  return dealt;
}

const r = reporter();
const secs = (ms) => (ms === Infinity ? `none in ${GIVE_UP_MS / 1000} s` : `${(ms / 1000).toFixed(1)} s`);

async function checks(b) {
  await r.check('L1', 'the home page opens on a phone with no script errors and no sideways scroll', async () => {
    const { page, errors, close } = await open(b);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(!errors.length, errors.join('; '));
    assert(over <= 0, `${over} px wider than the screen`);
    await close();
  });
  await r.check('L2', 'no announced show is still waiting for its setlist', async () => {
    const { page, close } = await open(b);
    const [upcoming, newest] = await page.evaluate(() => { const D = window.__hub.ctx().data; return [D.upcoming.map((s) => s.date), D.shows.at(-1).date]; });
    const cutoff = new Date(Date.now() - STALE_DAYS * 864e5).toISOString().slice(0, 10), late = upcoming.filter((d) => d < cutoff);
    assert(!late.length, `played but not in the archive: ${late.join(', ')}`);
    await close();
    return `newest night ${newest}`;
  });
  await r.check('L3', 'Play this night plays the night on screen on the first press, twice running', async () => {
    const { page, close } = await open(b);
    const nights = [await playDealtNight(page), await playDealtNight(page)];
    await close();
    return nights.join(' then ');
  });
  await r.check('L4', `Call the Jam is heard within ${TYPICAL_MS / 1000} s of Play, typically`, async () => {
    const waits = [];
    for (let i = 0; i < LISTENS; i++) waits.push(await pressToSound(b));
    const sorted = waits.toSorted((x, y) => x - y), said = waits.map(secs).join(', ');
    assert(sorted[LISTENS >> 1] <= TYPICAL_MS && sorted.at(-1) <= SLOWEST_MS, `waits of ${said}`);
    return said;
  });
}

if (sha && !await waitForDeploy()) process.exit(2);
console.log(`Checking ${url} at commit ${await released() ?? 'unknown'}`);
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
await checks(b).finally(() => b.close());
process.exit(r.summary() ? 1 : 0);
