// Checks the live site the way a fan uses it, against the real tape hosts the offline suites never reach.
// Usage: node .claude/skills/verify/live.mjs [--sha <commit>] [--url <address>]
// --sha waits up to 10 minutes for the site to serve that commit, or a later one built on it.
// Exit: 0 passed, 1 a check failed, 2 not deployed, 3 the checks could not run (a bad --sha, or no browser).
// Changes nothing: every request that is not a GET is answered here, and visitor counts and error reports are dropped.
// Prints no song or night of an open Call the Jam day.
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { browser, reporter, assert, sleep } from '../../../hub/tests/harness.mjs';

const { values: { url: address, sha } } = parseArgs({ options: { url: { type: 'string', default: 'https://basis-for-a-database.up.railway.app' }, sha: { type: 'string' } } });
const url = address.replace(/\/+$/, '');
const here = dirname(fileURLToPath(import.meta.url));
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' };
const DEPLOY_WAIT = 600000, READY_WAIT = 20000, SETTLE = 1000;
const LISTENS = 3, TYPICAL_MS = 5000, SLOWEST_MS = 12000, GIVE_UP_MS = 30000;   // Call the Jam, from the press to sound
const LOUD = 0.001;   // the peak a clip must reach to count as sound
const STALE_DAYS = 2, RECENT_DAYS = 60;
const DEALS = 20;

async function released() {
  const html = await (await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(READY_WAIT) })).text();
  return html.match(/\/commit\/([0-9a-f]{7,40})"/)?.[1] ?? null;
}

// Whether `live` is the commit asked for, or a later one that holds it: another merge can deploy over it during the wait.
function holds(live) {
  if (live.startsWith(sha) || sha.startsWith(live)) return true;
  const git = (...args) => execFileSync('git', ['-C', here, ...args], { stdio: 'ignore', timeout: READY_WAIT });
  try {
    git('fetch', '--quiet', 'origin', 'main');
    git('merge-base', '--is-ancestor', sha, live);
    return true;
  } catch { return false; }
}

async function waitForDeploy() {
  const ends = Date.now() + DEPLOY_WAIT;
  for (;;) {
    const live = await released().catch(() => null);
    if (live && holds(live)) return true;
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

const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

let shut = async () => {};

// Opens the site in a fresh browser context, closing the one before. The last one stays open, so a failed check can be screenshotted.
async function open(b, hash = '') {
  await shut();
  const ctx = await b.newContext(PHONE), page = await ctx.newPage(), errors = [];
  shut = () => ctx.close();
  r.setPage(page);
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
  assert(await page.evaluate(() => !!window.__hub.ctx()), 'the page opened but its archive data did not load');
  return { page, errors };
}

async function pressToSound(b) {
  const { page } = await open(b, '#name-that-jam');
  const t0 = Date.now();
  await page.click('.nj-play');
  try {
    await page.waitForFunction((loud) => window.__peak() > loud, LOUD, { timeout: GIVE_UP_MS, polling: 50 });
    return Date.now() - t0;
  } catch (e) {
    if (e.name === 'TimeoutError') return Infinity;
    throw e;
  }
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
    const { page, errors } = await open(b);
    await sleep(SETTLE);
    // Against the screen itself: a phone's innerWidth grows to fit a page that is too wide.
    const over = await page.evaluate((wide) => document.documentElement.scrollWidth - wide, PHONE.viewport.width);
    assert(!errors.length, errors.join('; '));
    assert(over <= 0, `${over} px wider than the screen`);
  });
  await r.check('L2', 'no show is still waiting for its setlist', async () => {
    const { page } = await open(b);
    const { missing, empty, newest } = await page.evaluate(([since, cutoff]) => {
      const D = window.__hub.ctx().data, late = (s) => s.date < cutoff, dates = (list) => list.map((s) => s.date);
      return {
        missing: dates(D.upcoming.filter(late)),
        empty: dates(D.shows.filter((s) => s.date >= since && late(s) && !s.tracks.length && s.reason !== 'cancelled')),
        newest: D.shows.findLast((s) => s.tracks.length)?.date,
      };
    }, [daysAgo(RECENT_DAYS), daysAgo(STALE_DAYS)]);
    assert(!missing.length && !empty.length, `played but not in the archive: ${missing.join(', ') || 'none'}; in the archive with no setlist: ${empty.join(', ') || 'none'}`);
    return `newest night with a setlist ${newest}`;
  });
  await r.check('L3', 'Play this night plays the night on screen on the first press, twice running', async () => {
    const { page } = await open(b);
    const nights = [await playDealtNight(page), await playDealtNight(page)];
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

const cannotRun = (why) => { console.log(`COULD NOT RUN ${why}`); process.exit(3); };

if (sha !== undefined && !/^[0-9a-f]{7,40}$/.test(sha)) cannotRun(`--sha needs a commit of 7 to 40 hex digits, not "${sha}"`);
const b = await browser().catch((e) => cannotRun(e.message.split('\n')[0]));
if (sha && !await waitForDeploy()) { await b.close(); process.exit(2); }
console.log(`Checking ${url} at commit ${await released().catch(() => null) ?? 'unknown'}`);
await checks(b).finally(() => b.close());
process.exit(r.summary() ? 1 : 0);
