// Test harness: a static server for dist/ with failure variants, a browser, and a check reporter.
import http from 'node:http';
import { readFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { chromium } from 'playwright';
import { wrapPage } from '../skeleton.mjs';
import { RUNS, PICKS, FIVE, FIVE_FROM } from '../../server/game/run.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const resultsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-results');
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.js': 'text/javascript' };
// The icons the page's skeleton links; build.mjs copies them into dist/.
export const ICONS = ['/favicon-32.png', '/apple-touch-icon.png'];
// The manifest, service worker and the two extra icon sizes the manifest names — present only
// when a caller serves the page with pwa:true (A7-pwa, hub/tests/acceptance.mjs); served here
// unconditionally like the icons above, since no other check's page links to them.
const PWA_FILES = ['/manifest.webmanifest', '/sw.js', '/icon-192.png', '/icon-512.png'];
// The run as the game server describes it (server/game/route.js publicRun).
const publicRun = (run) => ({ id: run.id, title: run.title, venue: run.venue, nights: run.nights, locksAt: run.locksAt, starts: run.starts, picks: PICKS, five: FIVE, fiveFrom: FIVE_FROM });
const runOn = (at) => RUNS.filter((run) => !run.opensAt || at >= Date.parse(run.opensAt)).pop();
// The run's nights as a server with no setlist confirmed yet tells them at `at`.
const runNights = (run, at) => run.nights.map((date, i) => {
  const started = at >= Date.parse(run.starts[i]), open = run.openAll ? at >= Date.parse(run.opensAt) : i === FIVE_FROM;
  return { date, startsAt: run.starts[i], started, setlist: null, five: i < FIVE_FROM ? 'none' : started ? 'started' : open ? 'open' : 'waiting', fives: 0 };
});

// /       the real page and data
// /nodata/ the page with data.json missing
// /trunc/  the page with a data.json whose check block no longer matches
// /nextyear/ the real data plus one synthetic show dated into the year after the last real one
// opts are passed straight through to wrapPage: sentryKey and release for the one
// check that needs the page built with a Sentry loader (A7-errors), analytics for the
// GoatCounter path with a code set (A7-visits). Every other caller leaves them unset,
// so the harness injects no key and visits.js stays a no-op by default.
export function serve(opts = {}) {
  // Wrap the page in the same skeleton the server and the Artifact publish add.
  const page = Buffer.from(wrapPage(readFileSync(join(root, 'the-long-segue.html'), 'utf8'), opts));
  const data = readFileSync(join(root, 'data.json'));
  const raw = JSON.parse(data);
  const trunc = Buffer.from(JSON.stringify({ ...raw, shows: raw.shows.slice(0, -40) }));
  const nextYear = (() => {
    const lastYear = +raw.shows[raw.shows.length - 1][0].slice(0, 4);
    const show = [`${lastYear + 1}-01-15`, 0, 0, 0, 0, 0, []];
    return Buffer.from(JSON.stringify({ ...raw, shows: [...raw.shows, show], check: { ...raw.check, shows: raw.check.shows + 1 } }));
  })();
  const staticFiles = new Map([...ICONS, ...PWA_FILES].map((name) => [name, readFileSync(join(root, name.slice(1)))]));
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0].split('#')[0];
    const variant = url.startsWith('/nodata/') ? 'nodata' : url.startsWith('/trunc/') ? 'trunc' : url.startsWith('/nextyear/') ? 'nextyear' : 'ok';
    const file = url.replace(/^\/(nodata|trunc|nextyear)\//, '/').replace(/^\/$/, '/the-long-segue.html');
    if (file === '/the-long-segue.html') { res.writeHead(200, { 'content-type': TYPES['.html'] }); return res.end(page); }
    if (file === '/data.json') {
      if (variant === 'nodata') { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': TYPES['.json'] });
      return res.end(variant === 'trunc' ? trunc : variant === 'nextyear' ? nextYear : data);
    }
    if (staticFiles.has(file)) { res.writeHead(200, { 'content-type': TYPES[extname(file)] }); return res.end(staticFiles.get(file)); }
    // The Sixer Card and Tonight's Five ask the page's own server for the game's state when they open. This
    // static stand-in answers as a server with nothing entered and no setlist confirmed; tests/sixer-card.mjs
    // and tests/tonights-five.mjs play the real one.
    if (file === '/api/game/sixer' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
      const at = Date.now(), asked = new URL(req.url, 'http://x').searchParams.get('run'), run = RUNS.find((x) => x.id === asked) || runOn(at);
      return res.end(JSON.stringify({ success: true, data: { run: publicRun(run), locked: at >= Date.parse(run.locksAt), now: new Date(at).toISOString(), entries: 0, cards: [],
        nights: runNights(run, at), fives: [], prior: [] } }));
    }
    // Name That Jam asks for the day's board when it opens: nobody on it. tests/name-that-jam-board.mjs plays the real one.
    if (file === '/api/game/jam' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ success: true, data: { day: Number(new URL(req.url, 'http://x').searchParams.get('day')), entries: [] } }));
    }
    // Its boards that add days up, asked for as they are turned to: nobody on them either.
    if (/^\/api\/game\/jam\/(all|week)$/.test(file) && req.method === 'POST') {
      res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ success: true, data: { players: 0, entries: [], mine: null } }));
    }
    // Call the Jam tells the server each step of a game it reaches (src/modules/name-that-jam-steps.js).
    if (file === '/api/game/jam/step' && req.method === 'POST') { res.writeHead(204); return res.end(); }
    // Where the day's tape is kept: not known here, so the page asks archive.org itself. tests/name-that-jam-wait.mjs answers it.
    if (file === '/api/game/jam/tape' && req.method === 'GET') { res.writeHead(204); return res.end(); }
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return undefined;
  const dirs = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => +b.split('-')[1] - +a.split('-')[1]);
  for (const d of dirs) {
    for (const sub of readdirSync(join(cache, d))) {
      const exe = join(cache, d, sub, 'chrome');
      if (sub.startsWith('chrome-linux') && existsSync(exe) && (process.arch === 'arm64') === sub.includes('arm64')) return exe;
    }
  }
  return undefined;
}

export async function browser(opts = {}) {
  return chromium.launch({ executablePath: findChrome(), args: opts.args || [] });
}

// Call the Jam asks api.relisten.net for the day's tape as it opens. A suite that opens every view answers that
// here, before the page loads, with a night of no recordings: nothing reaches the network and nothing more is asked.
export const stubTapeLookup = (page) => page.route(/^https:\/\/api\.relisten\.net\//, (route) => route.fulfill({ status: 200,
  contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"sources":[]}' }));

// The one address Call the Jam asks as it opens today, for a check of what else the page asked; null with no data.
export const jamLookup = (page) => page.evaluate(() => {
  const ctx = window.__hub.ctx(), G = HUB.jamGame, take = ctx && ctx.data && G.pick(G.archivePools(ctx.data), G.dayNumber(new Date()));
  return take ? HUB.relisten.API + take.show.date : null;
});

// A silent 8-bit PCM wave, enough for a browser to accept as the body of a mocked mp3 request.
// The default runs long on purpose: a clip that ends mid-check lets the player's auto-advance
// walk on to the next track while the check is still reading the one it asked for.
// `amp` (0 to 1) makes it a square wave that loud instead, for a check on loudness.
export function silentAudio(seconds = 30, amp = 0) {
  const samples = Math.max(1, Math.round(8000 * seconds));
  const body = Buffer.alloc(44 + samples, 128);
  body.write('RIFF', 0);
  body.writeUInt32LE(36 + samples, 4);
  body.write('WAVEfmt ', 8);
  body.writeUInt32LE(16, 16);
  body.writeUInt16LE(1, 20);   // PCM
  body.writeUInt16LE(1, 22);   // mono
  body.writeUInt32LE(8000, 24);
  body.writeUInt32LE(8000, 28);
  body.writeUInt16LE(1, 32);
  body.writeUInt16LE(8, 34);
  body.write('data', 36);
  body.writeUInt32LE(samples, 40);
  if (amp) for (let i = 0; i < samples; i++) body[44 + i] = 128 + Math.round(amp * 128) * (i % 40 < 20 ? 1 : -1);
  return body;
}

export function reporter() {
  const results = [];
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  let currentPage;
  return {
    // Call after opening or switching to a page, so a failing check that follows
    // can be screenshotted. Never required: a check that never calls this just
    // gets no screenshot.
    setPage(page) { currentPage = page; },
    async check(id, name, fn) {
      // ONLY=A1,P4 runs just the checks whose id starts with one of those, for a quick pass while working.
      if (only && !only.some((p) => id.startsWith(p))) return;
      const t0 = Date.now();
      try {
        const detail = await fn();
        results.push({ id, name, ok: true, detail });
        console.log(`PASS ${id} ${name}${detail ? ' · ' + detail : ''} (${Date.now() - t0}ms)`);
      } catch (e) {
        results.push({ id, name, ok: false, detail: e.message });
        console.log(`FAIL ${id} ${name} · ${e.message.split('\n')[0]}`);
        // Best-effort: a screenshot failure (e.g. the page already closed) must
        // never replace or mask the original assertion error above.
        if (currentPage && !currentPage.isClosed()) {
          try {
            mkdirSync(resultsDir, { recursive: true });
            await currentPage.screenshot({ path: join(resultsDir, `${id}.png`), fullPage: true });
          } catch { /* ignore */ }
        }
      }
    },
    summary() {
      const failed = results.filter((r) => !r.ok);
      console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
      return failed.length;
    },
  };
}

export function assert(cond, msg) { if (!cond) throw new Error(msg); }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Bring out the Tries a view keeps behind "Show all", where it has any still put away.
export async function showAllTries(page, id) {
  const all = page.locator(`#${id} .try-all`);
  if (await all.isVisible()) await all.click();
}
export { extname };
