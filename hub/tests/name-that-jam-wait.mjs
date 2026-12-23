// Acceptance checks for Call the Jam on a slow tape host, JW1 to JW19: archive.org answering each request after 1, 9
// and 20 s, never answering, failing as the page opens, refusing slices on top of being slow, and never
// being asked at all; then the item's own server, raced against the usual address, and found by
// the page's own server's word or, without it, by archive.org's metadata. The tape hosts are
// answered in the page (cracked-story.mjs's mockTapes); the page's clock starts at a fixed day and runs. Needs an
// archive with tapes, so this suite runs with the real one.
// Usage: node tests/name-that-jam-wait.mjs   (after a build)
// On its own: npm --prefix hub run test:name-that-jam-wait
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { mockTapes, rangeOf, ARCHIVE, DESK } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const NOON = Date.UTC(2026, 11, 22, 17);
const METADATA = /^https:\/\/archive\.org\/metadata\//, CORS = { 'access-control-allow-origin': '*' };
const OWN = 'ia600000.us.archive.org', MOVED = 'ia800000.us.archive.org';
const SLOW = /The tape host, archive\.org, is slow to answer\./;

// Call the Jam opened on a page of its own. o.hold keeps every archive.org request unanswered until release();
// o.lose(request, n) says whether the nth one fails outright; the rest of o goes to mockTapes. The lookup of the item's
// own server is kept out of all that and finds nothing, unless o.metadata(route, n) answers the nth one, and the page's own
// server knows nothing of it unless o.tape(route) answers.
async function open(o = {}) {
  const ctx = await b.newContext(DESK), page = await ctx.newPage();
  await page.clock.install({ time: NOON });
  if (o.saved) await page.addInitScript((v) => localStorage.setItem('long-segue:jam', v), JSON.stringify(o.saved));
  const asked = [], held = [], lookups = [];
  let holding = !!o.hold;
  page.on('request', (q) => { if (METADATA.test(q.url())) lookups.push(q.url()); else if (ARCHIVE.test(q.url())) asked.push({ q, kind: q.method() === 'HEAD' ? 'HEAD' : rangeOf(q) ? 'range' : 'whole', failed: false }); });
  page.on('requestfailed', (q) => { const a = asked.find((x) => x.q === q); if (a) a.failed = true; });
  await mockTapes(page, o);
  let n = 0;
  await page.route(ARCHIVE, (route) => {
    if (o.lose && o.lose(route.request(), ++n)) return route.abort('connectionreset');
    if (holding) return held.push(route);
    return route.fallback();
  });
  let m = 0;
  await page.route(METADATA, (route) => (o.metadata ? o.metadata(route, ++m) : route.fulfill({ status: 404, headers: CORS, body: '' })));
  const told = [];
  await page.route('**/api/game/jam/tape?*', (route) => { told.push(route.request().url()); return o.tape ? o.tape(route) : route.fallback(); });
  await page.goto(`${base}/#name-that-jam`, { waitUntil: 'load' });
  await page.waitForSelector('.nj-len', { timeout: 20000 });
  const count = (kind) => asked.filter((a) => a.kind === kind).length;
  return { ctx, page, asked, held, lookups, told, count, release() { holding = false; held.splice(0).forEach((x) => x.fallback()); } };
}
const look = (page) => page.evaluate(() => {
  const line = document.querySelector('.nj-wait'), bar = line.querySelector('.nj-wait-bar');
  return { status: document.querySelector('.nj-status').textContent, waiting: !!line.getClientRects().length, says: line.querySelector('[role=status]').textContent,
    secs: parseInt(line.querySelector('.num').textContent, 10) || 0, moves: getComputedStyle(bar, '::before').animationName !== 'none' };
});
const press = (page, secs = 1) => page.click(`.nj-len[data-secs="${secs}"]`);
const status = (page, re, timeout) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('.nj-status').textContent), re.source, { timeout });
const loaded = (page, timeout) => page.waitForFunction(() => document.querySelector('.nj-wait').hidden, null, { timeout });
const alone = (t) => t.count('HEAD') === 1 && t.count('range') === 1 && !t.count('whole') && !t.asked.some((a) => a.failed);
const tally = (t) => t.asked.map((a) => a.kind + (a.failed ? ' failed' : '')).join(', ');

// Watch the waiting line for 2.5 s from a second into the wait: it is on screen, names the slow host, and its count goes up.
async function seen(page) {
  await sleep(1300);
  const first = await look(page);
  await sleep(2500);
  const second = await look(page);
  assert(first.waiting && SLOW.test(first.says) && first.moves && first.secs >= 1, 'a second or so in: ' + JSON.stringify(first));
  assert(second.waiting && second.secs > first.secs, 'the count stands still: ' + JSON.stringify([first, second]));
}

// The checks spend their time waiting and share nothing, so they run side by side, in three waves: every page at once is
// more than a small machine can open in time.
const JW = [];
JW.push(r.check('JW1', 'With archive.org answering each request after 1, 9 or 20 s, a press at once gets its sound from the page’s own one fetch, with nothing dropped or asked twice', async () => {
  const took = await Promise.all([1000, 9000, 20000].map(async (delay) => {
    const t = await open({ delay }), t0 = Date.now();
    await press(t.page);
    if (delay > 1000) await seen(t.page);
    await status(t.page, /^(Heard|The tape|archive)/, delay * 2 + 15000);
    const s = await look(t.page);
    assert(/^Heard 1 s/.test(s.status) && !s.waiting, `${delay} ms: ${JSON.stringify(s)}`);
    assert(alone(t), `${delay} ms: ${tally(t)}`);
    await t.ctx.close();
    return `${delay / 1000} s: ${((Date.now() - t0) / 1000).toFixed(1)} s`;
  }));
  return took.join(', ');
}));

JW.push(r.check('JW2', 'A 9 s host with nobody pressing: the page says it is waiting, then a press plays what came and asks for nothing more', async () => {
  const t = await open({ delay: 9000 });
  await seen(t.page);
  await loaded(t.page, 25000);
  assert(alone(t) && /^One second of tape/.test((await look(t.page)).status), tally(t));
  await press(t.page);
  await status(t.page, /^Heard 1 s/, 8000);
  assert(alone(t), 'the press asked again: ' + tally(t));
  await t.ctx.close();
}));

JW.push(r.check('JW3', 'A host that never answers: one more request goes out beside the first, a minute on the press ends and says so, the wait stays on screen, and nothing is dropped; another press asks for nothing more, and the tape is still used when it comes', async () => {
  const run = async (again) => {
    const t = await open({ hold: true });
    await press(t.page);
    await seen(t.page);
    await t.page.clock.runFor(26000);
    await sleep(200);
    assert(t.count('HEAD') === 2 && !t.asked.some((a) => a.failed), 'after 26 s: ' + tally(t));
    assert(/^Finding the tape/.test((await look(t.page)).status), JSON.stringify(await look(t.page)));
    await t.page.clock.runFor(35000);
    await status(t.page, /^The tape still hasn’t come/, 3000);
    const s = await look(t.page);
    assert(s.waiting && SLOW.test(s.says) && s.secs >= 60, JSON.stringify(s));
    await t.page.clock.runFor(120000);
    assert(t.count('HEAD') === 2 && !t.asked.some((a) => a.failed), 'after three minutes: ' + tally(t));
    if (again) {
      await press(t.page);
      await sleep(300);
      assert(t.count('HEAD') === 2 && !t.asked.some((a) => a.failed) && /^Finding the tape/.test((await look(t.page)).status), 'pressed again: ' + tally(t));
    }
    t.release();
    await status(t.page, again ? /^Heard 1 s/ : /^The tape is in/, 10000);
    if (!again) { await press(t.page); await status(t.page, /^Heard 1 s/, 8000); }
    assert(!(await look(t.page)).waiting, 'the waiting line outlived the wait');
    await t.ctx.close();
  };
  await Promise.all([run(false), run(true)]);
}));

JW.push(r.check('JW4', 'A fetch that fails as the page opens is quietly tried again with no press, and never said to have failed', async () => {
  const lost = { 'size requests': (q, n) => n <= 2, slices: (() => { let k = 0; return (q) => !!rangeOf(q) && ++k <= 2; })() };
  await Promise.all(Object.entries(lost).map(async ([what, lose]) => {
    const t = await open({ lose });
    await sleep(500);
    const s = await look(t.page);
    assert(s.waiting && /^One second of tape/.test(s.status), `${what}: ${JSON.stringify(s)}`);
    await loaded(t.page, 10000);
    assert(t.asked.filter((a) => a.failed).length === 2 && !t.count('whole'), `${what}: ${tally(t)}`);
    const before = t.asked.length;
    await press(t.page);
    await status(t.page, /^Heard 1 s/, 8000);
    assert(t.asked.length === before, `${what}: the press asked again: ${tally(t)}`);
    await t.ctx.close();
  }));
}));

JW.push(r.check('JW5', 'Where no slice can be had and each answer takes 11 s, a press waits for the stream too, with the wait on screen', async () => {
  const t = await open({ ranges: false, delay: 11000 });
  await press(t.page);
  for (let i = 0; i < 300 && !t.count('whole'); i++) await sleep(100);
  await sleep(1300);
  const during = await look(t.page);
  assert(during.waiting && SLOW.test(during.says), 'while the stream loads: ' + JSON.stringify(during));
  await status(t.page, /^(Heard|The tape|archive)/, 60000);
  const s = await look(t.page);
  assert(/^Heard 1 s/.test(s.status) && !s.waiting && t.count('whole') >= 1, `${JSON.stringify(s)}; ${tally(t)}`);
  await t.ctx.close();
}));

JW.push(r.check('JW6', 'The waiting line blames archive.org only while it is being asked: never when relisten has no tape or every request fails at once, and no longer once it has refused slices', async () => {
  const words = (page) => page.evaluate(() => {
    const says = document.querySelector('.nj-wait [role=status]'), heard = window.__says = [says.textContent];
    new MutationObserver(() => heard.push(says.textContent)).observe(says, { childList: true, characterData: true, subtree: true });
  });
  const blameless = async (what, o, asks) => {
    const t = await open(o);
    await words(t.page);
    await sleep(1300);
    const first = await look(t.page);
    await sleep(4000);
    const second = await look(t.page), said = await t.page.evaluate(() => window.__says);
    assert(first.waiting && first.moves && first.says && second.waiting && second.secs > first.secs, `${what}: ${JSON.stringify([first, second])}`);
    assert(!said.some((x) => /archive/.test(x)), `${what}: ${JSON.stringify(said)}`);
    assert(asks ? t.asked.length > 0 : t.asked.length === 0, `${what}: ${tally(t)}`);
    await t.ctx.close();
  };
  const refused = async () => {
    const t = await open({ ranges: false, delay: 2500 });
    await t.page.waitForFunction((s) => new RegExp(s).test(document.querySelector('.nj-wait [role=status]').textContent), SLOW.source, { timeout: 5000 });
    await sleep(6000);
    const s = await look(t.page), n = t.asked.length;
    assert(s.waiting && s.says && !/archive/.test(s.says), 'slices refused: ' + JSON.stringify(s));
    assert(n === 2, 'slices refused: ' + tally(t));
    await t.ctx.close();
  };
  await Promise.all([blameless('no tape on relisten', { relisten: false }, false), blameless('every request lost', { lose: () => true }, true), refused(),
    blameless('every request lost, the page’s own server slow', { lose: () => true, tape: async (route) => { await sleep(1300); return route.fulfill({ status: 204 }).catch(() => {}); } }, true)]);
}));

JW.push(r.check('JW7', 'With reduced motion, by the system setting or the page’s own, the waiting bar holds still and the seconds still count up', async () => {
  const t = await open({ hold: true });
  await seen(t.page);
  const still = async (what) => {
    const first = await look(t.page);
    await sleep(2200);
    const second = await look(t.page);
    assert(!first.moves && !second.moves && second.waiting && second.secs > first.secs, `${what}: ${JSON.stringify([first, second])}`);
  };
  await t.page.emulateMedia({ reducedMotion: 'reduce' });
  await still('system setting');
  await t.page.emulateMedia({ reducedMotion: 'no-preference' });
  await t.page.evaluate(() => document.documentElement.classList.add('rm'));
  await still('page setting');
  await t.ctx.close();
}));

JW.push(r.check('JW8', 'A press after a lost fetch, with a second request out beside its own: its own failing leaves the second be, whose slice plays; the track is streamed only when both fail', async () => {
  const run = async (both) => {
    const what = both ? 'both fail' : 'the first fails', t = await open({ hold: true, lose: (q, n) => n <= 2 });
    const failed = () => t.asked.filter((a) => a.failed).length;
    const until = async (ok, why) => { for (let i = 0; i < 50 && !ok(); i++) await sleep(100); assert(ok(), `${what}, ${why}: ${tally(t)}`); };
    await until(() => failed() === 2, 'the page’s own fetch was not lost');
    await press(t.page);
    await until(() => t.held.length === 1, 'the press asked for nothing');
    await t.page.clock.runFor(26000);
    await until(() => t.held.length === 2, 'no second request');
    await t.held.shift().abort('connectionreset');
    await until(() => failed() === 3, 'the first did not fail');
    await sleep(500);
    const s = await look(t.page);
    assert(s.waiting && s.secs >= 26 && /^Finding the tape/.test(s.status), `${what}: ${JSON.stringify(s)}`);
    assert(failed() === 3 && t.count('HEAD') === 4 && !t.count('whole'), `${what}: ${tally(t)}`);
    if (both) await t.held.shift().abort('connectionreset');
    t.release();
    await status(t.page, /^Heard 1 s/, 10000);
    assert(both ? t.count('whole') >= 1 && !t.count('range') : failed() === 3 && t.count('range') === 1 && !t.count('whole'), `${what}: ${tally(t)}`);
    await t.ctx.close();
  };
  await Promise.all([run(false), run(true)]);
}));

JW.push(r.check('JW9', 'Another player taking the speakers ends a press at once, whether it waits for the tape or for the clip to start, before or after the song is named; the fetch goes on, and the next press plays', async () => {
  const taken = (page) => page.evaluate(() => window.HUB.player.take('another', () => {}));
  const free = (page) => page.waitForFunction(() => document.querySelector('.nj-play').getAttribute('aria-disabled') === 'false' && document.querySelector('.nj-play-says').textContent === '1 second', null, { timeout: 1000 });
  const fetching = async () => {
    const t = await open({ hold: true });
    await t.page.click('.nj-play');
    await t.page.waitForFunction(() => document.querySelector('.nj-play-says').textContent === 'Cueing');
    for (let i = 0; i < 50 && !t.count('HEAD'); i++) await sleep(100);
    await taken(t.page);
    await free(t.page);
    const s = await look(t.page);
    assert(s.waiting && /^One second of tape/.test(s.status) && t.count('HEAD') === 1 && !t.asked.some((a) => a.failed), `${JSON.stringify(s)}; ${tally(t)}`);
    t.release();
    await loaded(t.page, 10000);
    await t.page.click('.nj-play');
    await status(t.page, /^Heard 1 s/, 8000);
    assert(alone(t), tally(t));
    await t.ctx.close();
  };
  const starting = async () => {
    const t = await open();
    await loaded(t.page, 10000);
    await t.page.evaluate(() => { const { play } = HTMLMediaElement.prototype; window.__stall = true; HTMLMediaElement.prototype.play = function () { return window.__stall ? new Promise(() => {}) : play.call(this); }; });
    await t.page.click('.nj-play');
    await sleep(500);
    await taken(t.page);
    await free(t.page);
    await t.page.evaluate(() => { window.__stall = false; });
    await t.page.click('.nj-play');
    await status(t.page, /^Heard 1 s/, 8000);
    await t.ctx.close();
  };
  const named = async () => {
    const t = await open({ hold: true, saved: { days: { 11: { h: 1, g: [], r: '' } } } });
    const song = await t.page.evaluate(() => { const { p } = window.__hub.view('name-that-jam'); return { i: p.take.song, title: p.title }; });
    await t.page.fill('.nj-find', song.title);
    await t.page.click(`.nj-opt[data-i="${song.i}"]`);
    await t.page.waitForFunction(() => document.querySelector('.nj-on [role=status]').textContent === 'Cueing the tape…', null, { timeout: 3000 });
    await taken(t.page);
    await t.page.waitForFunction(() => document.querySelector('.nj-on').hidden, null, { timeout: 1000 });
    await t.ctx.close();
  };
  await Promise.all([fetching(), starting(), named()]);
}));

await Promise.all(JW.splice(0));

// What archive.org says of the item asked about: every track of it on `server`.
const names = (server) => (route) => {
  const item = route.request().url().split('/').pop();
  const files = ['filler', ...Array.from({ length: 60 }, (_, k) => `t${k}`)].map((f) => ({ name: `${f}.mp3`, size: String(44 + 8000 * 900) }));
  return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ server, dir: `/9/items/${item}`, files }) });
};
const hostOf = (a) => new URL(a.q.url()).host;
const from = (t, host) => t.asked.filter((a) => hostOf(a) === host);

JW.push(r.check('JW10', 'With the usual address unanswered, the clip comes from the server the item’s metadata names, by one range and no size request, and a press plays it', async () => {
  const t = await open({ metadata: names(OWN), hold: true });
  for (let i = 0; i < 50 && !t.held.some((x) => new URL(x.request().url()).host === OWN); i++) await sleep(100);
  const own = t.held.find((x) => new URL(x.request().url()).host === OWN);
  assert(own && !t.asked.some((a) => a.failed), 'the item’s own server was not asked, or a request was dropped: ' + tally(t));
  await own.fallback();
  await loaded(t.page, 10000);
  await press(t.page);
  await status(t.page, /^Heard 1 s/, 8000);
  const usual = from(t, 'archive.org'), direct = from(t, OWN);
  assert(t.lookups.length === 1 && usual.length === 1 && usual[0].kind === 'HEAD', `${t.lookups.length} lookups; ${tally(t)}`);
  assert(direct.length === 1 && direct[0].kind === 'range' && /\/9\/items\/[^/]+\/t\d+\.mp3$/.test(direct[0].q.url()), direct.map((a) => a.q.url()).join(', '));
  await t.ctx.close();
}));

JW.push(r.check('JW11', 'The usual address brings the clip when the item’s own server fails, hangs or is slow to be named, and when the metadata is no use or names another site', async () => {
  const never = () => {};
  const cases = {
    'its range fails': { metadata: names(OWN), lose: (q) => new URL(q.url()).host === OWN },
    'the lookup fails': { metadata: (route) => route.abort('connectionreset') },
    'the lookup hangs': { metadata: never },
    'not JSON': { metadata: (route) => route.fulfill({ status: 200, headers: CORS, body: '<html>' }) },
    'an empty item': { metadata: (route) => route.fulfill({ status: 200, headers: CORS, body: '{}' }) },
    'another site': { metadata: names('archive.org.example.com') },
  };
  await Promise.all(Object.entries(cases).map(async ([what, o]) => {
    const t = await open({ delay: 500, ...o }), foreign = [];
    t.page.on('request', (q) => { if (/example\.com/.test(q.url())) foreign.push(q.url()); });
    await press(t.page);
    await status(t.page, /^Heard 1 s/, 10000);
    const usual = from(t, 'archive.org');
    assert(usual.map((a) => a.kind).join() === 'HEAD,range' && !usual.some((a) => a.failed) && !foreign.length, `${what}: ${tally(t)}; ${foreign}`);
    await t.ctx.close();
  }));
}));

JW.push(r.check('JW12', 'After both ways fail the server is looked up afresh, so an item that has moved is found where it is now', async () => {
  const t = await open({ metadata: (route, n) => names(n === 1 ? OWN : MOVED)(route), lose: (q) => new URL(q.url()).host !== MOVED });
  await loaded(t.page, 10000);
  await press(t.page);
  await status(t.page, /^Heard 1 s/, 8000);
  assert(t.lookups.length === 2 && from(t, OWN).length === 1 && from(t, MOVED).length === 1, `${t.lookups.length} lookups; ${t.asked.map(hostOf).join(', ')}`);
  await t.ctx.close();
}));

const until = async (ok, why) => { for (let i = 0; i < 80 && !ok(); i++) await sleep(100); assert(ok(), why()); };
const usualLost = (n) => (t) => from(t, 'archive.org').filter((a) => a.failed).length === n;

JW.push(r.check('JW13', 'With the lookup of the item’s own server hung, a usual address that fails as the page opens is still quietly tried again, and a press between tries asks at once; the server is not looked up twice at a time', async () => {
  const quietly = async () => {
    const t = await open({ metadata: () => {}, lose: (q, n) => n === 1 });
    await loaded(t.page, 10000);
    assert(tally(t) === 'HEAD failed, HEAD, range' && t.lookups.length === 1, `${t.lookups.length} lookups; ${tally(t)}`);
    await press(t.page);
    await status(t.page, /^Heard 1 s/, 8000);
    await t.ctx.close();
  };
  const pressed = async () => {
    const t = await open({ metadata: () => {}, lose: (q, n) => n <= 3 });
    await until(() => usualLost(3)(t), () => 'three tries were not lost: ' + tally(t));
    await press(t.page);
    await status(t.page, /^Heard 1 s/, 6000);
    assert(tally(t) === 'HEAD failed, HEAD failed, HEAD failed, HEAD, range' && t.lookups.length === 1, `${t.lookups.length} lookups; ${tally(t)}`);
    await t.ctx.close();
  };
  await Promise.all([quietly(), pressed()]);
}));

JW.push(r.check('JW14', 'With the lookup of the item’s own server hung and the usual address refusing slices, a press streams the track without waiting for that server', async () => {
  const t = await open({ metadata: () => {}, ranges: false });
  await press(t.page);
  await status(t.page, /^Heard 1 s/, 10000);
  assert(t.count('whole') >= 1 && t.lookups.length === 1, `${t.lookups.length} lookups; ${tally(t)}`);
  await t.ctx.close();
}));

JW.push(r.check('JW15', 'With every try by the usual address lost, the wait goes on while the item’s own server is still being asked: it ends with that server’s clip, or once that fails too', async () => {
  const run = async (comes) => {
    const waits = [], t = await open({ metadata: (route) => { waits.push(route); }, lose: (q) => new URL(q.url()).host === 'archive.org' });
    for (const [n, ms] of [[1, 1000], [2, 3000], [3, 9000], [4, 27000]]) {
      await until(() => usualLost(n)(t), () => `${n} tries were not lost: ${tally(t)}`);
      await sleep(200);
      await t.page.clock.runFor(ms);
    }
    await until(() => usualLost(5)(t), () => 'five tries were not lost: ' + tally(t));
    await sleep(300);
    assert((await look(t.page)).waiting && t.lookups.length === 1, `gave up on the item’s own server; ${t.lookups.length} lookups`);
    if (comes) await names(OWN)(waits[0]); else await waits[0].abort('connectionreset');
    await loaded(t.page, 8000);
    assert(from(t, OWN).length === (comes ? 1 : 0) && usualLost(5)(t), tally(t));
    if (comes) { await press(t.page); await status(t.page, /^Heard 1 s/, 8000); }
    await t.ctx.close();
  };
  await Promise.all([run(true), run(false)]);
}));

await Promise.all(JW.splice(0));

// What the page's own server says of the day's tape: its item (the night, in mockTapes) on `server`.
const tells = (server, item) => async (route) => {
  const night = item || await route.request().frame().evaluate(() => window.__hub.view('name-that-jam').p.take.show.date);
  return route.fulfill({ json: { success: true, data: { server, dir: `/9/items/${night}` } } });
};

JW.push(r.check('JW16', 'Told by the page’s own server where the day’s tape is, the page gets the clip there and never asks archive.org’s metadata, the usual address unanswered', async () => {
  const t = await open({ tape: tells(OWN), hold: true });
  await until(() => t.held.some((x) => new URL(x.request().url()).host === OWN), () => 'the told server was not asked: ' + tally(t));
  t.held.filter((x) => new URL(x.request().url()).host === OWN).forEach((x) => x.fallback());
  await until(() => from(t, OWN).length === 2, () => 'no range: ' + tally(t));
  await sleep(100);
  t.held.filter((x) => new URL(x.request().url()).host === OWN).pop().fallback();
  await loaded(t.page, 10000);
  await press(t.page);
  await status(t.page, /^Heard 1 s/, 8000);
  const day = await t.page.evaluate(() => window.__hub.view('name-that-jam').p.day);
  assert(from(t, OWN).map((a) => a.kind).join() === 'HEAD,range' && !t.lookups.length, `${t.lookups.length} lookups; ${tally(t)}`);
  assert(t.told.length === 1 && t.told[0].endsWith(`/api/game/jam/tape?day=${day}`), t.told.join(', '));
  await t.ctx.close();
}));

JW.push(r.check('JW17', 'With the page’s own server down, silent, slow, wrong or out of date about the tape, archive.org’s metadata is asked once, as before, and brings the clip', async () => {
  const cases = {
    'has nothing': {},
    'is down': { tape: (route) => route.abort('connectionrefused') },
    'fails': { tape: (route) => route.fulfill({ status: 500, body: 'x' }) },
    'is too busy': { tape: (route) => route.fulfill({ status: 429, json: { success: false, error: 'x' } }) },
    'never answers': { tape: () => {} },
    'not JSON': { tape: (route) => route.fulfill({ body: '<html>' }) },
    'another item': { tape: tells(MOVED, 'another') },
    'another site': { tape: tells('archive.org.example.com') },
    'the item has moved': { tape: tells(MOVED), lose: (q) => new URL(q.url()).host === MOVED },
    'that server hangs': { tape: tells(MOVED), hang: true },
  };
  await Promise.all(Object.entries(cases).map(async ([what, { lose, hang, ...o }]) => {
    const t = await open({ metadata: names(OWN), hold: true, lose, ...o }), foreign = [];
    t.page.on('request', (q) => { if (/example\.com/.test(q.url())) foreign.push(q.url()); });
    const own = () => t.held.find((x) => new URL(x.request().url()).host === OWN);
    await until(own, () => `${what}: the item’s own server was not asked: ${tally(t)}`);
    await own().fallback();
    await loaded(t.page, 10000);
    await press(t.page);
    await status(t.page, /^Heard 1 s/, 8000);
    assert(t.lookups.length === 1 && t.told.length === 1 && from(t, OWN).map((a) => a.kind).join() === 'range' && !foreign.length, `${what}: ${t.lookups.length} lookups; ${tally(t)}; ${foreign}`);
    assert(from(t, MOVED).length === (lose || hang ? 1 : 0), `${what}: ${tally(t)}`);
    await t.ctx.close();
  }));
}));

JW.push(r.check('JW18', 'Where the told server answers for the track but its clip is lost, the next try goes by archive.org’s metadata and not by what was told', async () => {
  const t = await open({ tape: tells(OWN), metadata: names(MOVED), lose: (q) => { const { host } = new URL(q.url()); return host === 'archive.org' || (host === OWN && !!rangeOf(q)); } });
  await loaded(t.page, 10000);
  await press(t.page);
  await status(t.page, /^Heard 1 s/, 8000);
  assert(t.told.length === 1 && t.lookups.length === 1 && from(t, MOVED).length === 1, `${t.told.length} told, ${t.lookups.length} lookups; ${tally(t)}`);
  await t.ctx.close();
}));

JW.push(r.check('JW19', 'With archive.org’s metadata failing, a told server slow to confirm the track still brings the clip; one that never answers is let go, and the next try goes by the metadata', async () => {
  const slow = async () => {
    const t = await open({ tape: tells(OWN), metadata: (route) => route.fulfill({ status: 503, headers: CORS, body: '' }), hold: true });
    const own = () => t.held.filter((x) => new URL(x.request().url()).host === OWN);
    await until(() => own().length === 1 && t.lookups.length === 1, () => `${t.lookups.length} lookups; ${tally(t)}`);
    await sleep(700);
    own()[0].fallback();
    await until(() => own().length === 2, () => 'the confirmed server was not asked for the clip: ' + tally(t));
    own()[1].fallback();
    await loaded(t.page, 10000);
    await press(t.page);
    await status(t.page, /^Heard 1 s/, 8000);
    assert(from(t, OWN).map((a) => a.kind).join() === 'HEAD,range' && t.lookups.length === 1, `${t.lookups.length} lookups; ${tally(t)}`);
    await t.ctx.close();
  };
  const silent = async () => {
    const t = await open({ tape: tells(OWN), hold: true, lose: (q) => new URL(q.url()).host === 'archive.org',
      metadata: (route, n) => (n === 1 ? route.fulfill({ status: 503, headers: CORS, body: '' }) : names(MOVED)(route)) });
    await until(() => t.held.some((x) => new URL(x.request().url()).host === OWN), () => 'the told server was not asked: ' + tally(t));
    const moved = () => t.held.find((x) => new URL(x.request().url()).host === MOVED);
    for (let i = 0; i < 250 && !moved(); i++) await sleep(100);
    assert(moved() && t.told.length === 1 && t.lookups.length === 2, `${t.told.length} told, ${t.lookups.length} lookups; ${tally(t)}`);
    moved().fallback();
    await loaded(t.page, 10000);
    await t.ctx.close();
  };
  await Promise.all([slow(), silent()]);
}));

await Promise.all(JW);
await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
