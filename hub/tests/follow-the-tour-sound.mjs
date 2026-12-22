// Acceptance checks for Follow the Tour's sound overlay: S1 to S11.
// Usage: node tests/follow-the-tour-sound.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:follow-the-tour-sound
//
// Nothing here reaches the network. api.relisten.net is answered with a recording built from the
// lengths in the page's own data.json, and archive.org with a silence as long as the jam, so the
// jam can be played, paused, muted and seeked without a byte leaving the machine.
import { serve, browser, reporter, assert, sleep, ICONS } from './harness.mjs';
import { RELISTEN, ARCHIVE, JAM_MP3, jamPick, routeTape } from './jam-fixture.mjs';

const { server, base } = await serve();
const r = reporter();
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const TAPE = [RELISTEN, ARCHIVE];
const outside = (log, allow = []) => log.requests.filter((q) => !q.url.startsWith(base)
  && !FONTS.test(q.url) && q.url !== D3 && !q.url.startsWith('data:') && !allow.some((re) => re.test(q.url)));

// Autoplay is relaxed so the archive.org request really happens: the view calls play() after an
// await, which a strict autoplay policy would refuse even behind a click.
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });

async function open(opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: opts.reducedMotion || 'no-preference' });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  await page.evaluate(() => window.__hub.open('follow-the-tour'));
  await page.waitForFunction(() => window.__hub.active() === 'follow-the-tour', null, { timeout: 10000 });
  const jam = await jamPick(page);
  assert(jam, 'src/jam.json names no jam, so this suite has nothing to stand on');
  await routeTape(page, jam, opts);
  await sleep(300);
  r.setPage(page);
  return { ctx, page, log, jam };
}

const pill = (page) => page.locator('#follow-the-tour .ftt-controls .pill');

const sound = (page) => page.evaluate(() => {
  const a = document.querySelector('#follow-the-tour .ftt-sound audio');
  const v = window.__hub.view('follow-the-tour');
  return { src: a ? a.getAttribute('src') : null, paused: a ? a.paused : null,
    t: a ? a.currentTime : -1, volume: a ? a.volume : -1, ready: a ? a.readyState : -1,
    now: document.querySelector('#follow-the-tour .ftt-now').textContent,
    i: v.i, yi: v.yi, at: v.at, year: v.years[v.yi].year, running: v.running, clock: v.jam.clock() };
});

const jump = (page, year) => page.evaluate((y) => {
  const s = document.getElementById('ftt-year');
  s.value = String([...s.options].findIndex((o) => o.text.startsWith(String(y))));
  s.dispatchEvent(new Event('change'));
}, year);

const playing = (page) => page.waitForFunction(() => {
  const a = document.querySelector('#follow-the-tour .ftt-sound audio');
  return a && a.getAttribute('src') && !a.paused && a.currentTime > 0;
}, null, { timeout: 20000 });

// ---------- S1, S2, S3, S4: at rest, play, pause and resume, mute ----------
{
  const { ctx, page, log, jam } = await open();
  await r.check('S1', 'At rest the overlay names the jam and nothing has been loaded', async () => {
    const s = await sound(page);
    assert(s.now.includes(jam.song) && s.now.includes(jam.date), 'the line does not name the jam: ' + s.now);
    assert(/Nothing loads until you press play/.test(s.now), 'the line does not say nothing is loaded: ' + s.now);
    assert(s.src === null, 'a tape was already attached: ' + s.src);
    const early = log.requests.filter((q) => TAPE.some((re) => re.test(q.url)));
    assert(!early.length, 'the tape loaded before play: ' + early.map((q) => q.url).join(', '));
    return `${jam.song} · ${jam.date} · ${Math.round(jam.bpm)} BPM · ${jam.beats} beats`;
  });

  await r.check('S2', 'Play starts the jam: one api.relisten.net call, the jam’s own archive.org track', async () => {
    await pill(page).click();
    await playing(page);
    const s = await sound(page);
    assert(s.src === JAM_MP3, `played ${s.src}, wanted the jam's track`);
    assert(!s.paused && s.t > 0, 'the jam is not running: ' + JSON.stringify(s));
    const asked = log.requests.filter((q) => RELISTEN.test(q.url)).map((q) => q.url);
    assert(asked.length === 1 && asked[0].endsWith(jam.date), 'asked relisten for ' + asked.join(', '));
    assert(s.now.includes(jam.song) && s.now.includes(jam.date), 'the line does not say what is playing: ' + s.now);
    const away = await page.locator('#follow-the-tour .ftt-sound .link').getAttribute('href');
    assert(away === 'https://relisten.net/disco-biscuits/' + jam.date.replace(/-/g, '/'), 'relisten link: ' + away);
    return `${asked.length} relisten call, playing at ${s.t.toFixed(1)}s`;
  });

  await r.check('S3', 'Pause holds the jam and the map; play picks both up where they stopped', async () => {
    await page.waitForFunction(() => window.__hub.view('follow-the-tour').i > 0, null, { timeout: 20000 });
    const mp3s = log.requests.filter((q) => ARCHIVE.test(q.url)).length;
    await pill(page).click();
    const held = await sound(page);
    assert(held.paused, 'pause left the jam playing');
    assert(!held.running, 'pause left the tour running');
    await sleep(700);
    const still = await sound(page);
    assert(Math.abs(still.t - held.t) < 0.2, `the jam moved while paused: ${held.t} → ${still.t}`);
    assert(still.i === held.i, `the map moved while paused: ${held.i} → ${still.i}`);
    await pill(page).click();
    await playing(page);
    await sleep(400);
    const back = await sound(page);
    assert(!back.paused && back.t >= held.t - 0.1, `resume restarted the jam: ${held.t} → ${back.t}`);
    assert(back.i >= held.i, `resume rewound the map: ${held.i} → ${back.i}`);
    const again = log.requests.filter((q) => ARCHIVE.test(q.url)).length - mp3s;
    assert(again === 0, `resume asked archive.org ${again} more times`);
    return `paused at ${held.t.toFixed(1)}s, resumed at ${back.t.toFixed(1)}s, no refetch`;
  });

  await r.check('S4', 'Mute silences the jam without stopping it, and unmute brings it back', async () => {
    const mute = page.locator('#follow-the-tour .ftt-controls [aria-pressed]');
    await mute.click();
    await sleep(100);
    const quiet = await sound(page);
    assert(quiet.volume === 0, 'muted volume is ' + quiet.volume);
    assert(!quiet.paused, 'mute stopped the jam');
    assert(await mute.getAttribute('aria-pressed') === 'true', 'the button does not read as pressed');
    await sleep(600);
    const on = await sound(page);
    assert(on.t > quiet.t, `the jam stopped while muted: ${quiet.t} → ${on.t}`);
    assert(on.i >= quiet.i, 'the map stopped while muted');
    await mute.click();
    await sleep(100);
    const loud = await sound(page);
    assert(loud.volume === 1, 'unmuted volume is ' + loud.volume);
    assert(await mute.getAttribute('aria-pressed') === 'false', 'the button is still pressed');
    await pill(page).click();
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `muted at ${quiet.t.toFixed(1)}s, still running at ${on.t.toFixed(1)}s`;
  });
  await ctx.close();
}

// ---------- S5: jumping a year seeks the jam, with no reload and no stall ----------
{
  const { ctx, page, log, jam } = await open();
  await r.check('S5', 'Jumping a year seeks the jam to that year’s place in it, with no new request and no stall', async () => {
    await pill(page).click();
    await playing(page);
    const asked = log.requests.filter((q) => RELISTEN.test(q.url)).length;
    const want = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour');
      const yi = Math.floor(v.years.length * 0.75);
      return { year: v.years[yi].year, yi, secs: v.sched.when(v.line.findIndex((p) => p.yi === yi)) };
    });
    assert(want.secs > 60, `the test year sits ${want.secs}s into the jam, too near the start to prove a seek`);
    const t0 = Date.now();
    await jump(page, want.year);
    await page.waitForFunction((y) => window.__hub.view('follow-the-tour').years[window.__hub.view('follow-the-tour').yi].year === y,
      want.year, { timeout: 5000 });
    const landed = Date.now() - t0;
    const s = await sound(page);
    assert(s.year === want.year, `landed on ${s.year}, wanted ${want.year}`);
    assert(Math.abs(s.clock - want.secs) < 2, `the jam is at ${s.clock.toFixed(1)}s, wanted ${want.secs.toFixed(1)}s`);
    assert(Math.abs(s.t - want.secs) < 2, `the tape is at ${s.t.toFixed(1)}s, wanted ${want.secs.toFixed(1)}s`);
    assert(!s.paused && s.running, 'the jump stopped the tour: ' + JSON.stringify(s));
    assert(landed < 1500, `the jump took ${landed} ms`);
    // Reading another stretch of the same tape is the whole point of a seek; asking
    // api.relisten.net again, or reaching for another track, would mean it reloaded instead.
    assert(log.requests.filter((q) => RELISTEN.test(q.url)).length === asked, 'the jump asked api.relisten.net again');
    const others = log.requests.filter((q) => ARCHIVE.test(q.url) && q.url !== JAM_MP3);
    assert(!others.length, 'the jump reached for another track: ' + others.map((q) => q.url).join(', '));
    await sleep(900);
    const on = await sound(page);
    assert(on.t > s.t, `the jam did not keep playing after the seek: ${s.t} → ${on.t}`);
    await pill(page).click();
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${want.year} is ${want.secs.toFixed(0)}s into the jam; seeked in ${landed} ms`;
  });

  await r.check('S6', 'Every stop of the tour sits on a beat of the jam, and the map lands on them', async () => {
    // The schedule itself: each stop's moment must be a beat of the grid, the first stop the
    // first beat and the last stop the last, so the whole tour spans the whole jam.
    const grid = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour');
      const jam = window.HUB.tourJamPick;
      let at = 0;
      const beats = jam.beats.map((d) => { at += d; return at / 1000; });
      const set = new Set(beats.map((t) => t.toFixed(3)));
      let off = 0;
      for (let i = 0; i < v.line.length; i++) if (!set.has(v.sched.when(i).toFixed(3))) off++;
      return { off, stops: v.line.length, beats: beats.length,
        first: v.sched.when(0), last: v.sched.when(v.line.length - 1), end: beats[beats.length - 1] };
    });
    assert(grid.off === 0, `${grid.off} of ${grid.stops} stops are not on a beat`);
    assert(Math.abs(grid.first - 0.03) < 0.5, 'the first stop is not on the first beat: ' + grid.first);
    assert(Math.abs(grid.last - grid.end) < 0.001, `the last stop is at ${grid.last}s, the jam's last beat at ${grid.end}s`);
    // And the running map: every stop it moved to was drawn within a beat of its own moment.
    if ((await sound(page)).running) await pill(page).click();
    await jump(page, await page.evaluate(() => window.__hub.view('follow-the-tour').years
      .reduce((a, b) => (b.stops.length > a.stops.length ? b : a)).year));
    await pill(page).click();
    await playing(page);
    const drift = await page.evaluate(async () => {
      const v = window.__hub.view('follow-the-tour');
      const seen = [], behind = [];
      let checked = 0;
      let last = v.i;
      const until = performance.now() + 9000;
      const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
      while (performance.now() < until) {
        await new Promise((go) => requestAnimationFrame(go));
        if (v.i === last) continue;
        seen.push(v.jam.clock() - v.sched.when(v.i));
        last = v.i;
        // The head must be on the stop just announced, not still on its way from the one before.
        const row = v.line[v.i], stops = v.years[v.yi].stops;
        const now = stops[row.at], before = stops[row.at - 1];
        if (!now || !before || gap(now, before) < 1) continue;
        checked++;
        const head = { x: +v.head.getAttribute('cx'), y: +v.head.getAttribute('cy') };
        if (gap(head, before) < gap(head, now)) behind.push(row.at);
      }
      return { seen, behind, checked };
    });
    assert(drift.seen.length >= 8, `only ${drift.seen.length} stops were drawn in 9 seconds`);
    const worst = Math.max(...drift.seen.map(Math.abs));
    assert(worst < 0.2, `a stop was drawn ${(worst * 1000).toFixed(0)} ms off its beat`);
    assert(drift.checked >= 5, `only ${drift.checked} stops moved far enough from the one before to check the head`);
    assert(!drift.behind.length, `the head trailed ${drift.behind.length} announced stops, still nearer the one before`);
    await pill(page).click();
    const other = outside(log, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    return `${grid.stops} stops on ${grid.beats} beats; ${drift.seen.length} drawn, worst ${(worst * 1000).toFixed(0)} ms off`;
  });

  await r.check('S7', 'The overlay reaches exactly api.relisten.net and archive.org, and nothing else', async () => {
    const other = outside(log, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    const hosts = [...new Set(log.requests.filter((q) => TAPE.some((re) => re.test(q.url)))
      .map((q) => new URL(q.url).host))].sort();
    assert(String(hosts) === 'api.relisten.net,archive.org', 'tape hosts: ' + hosts.join(', '));
    const local = [...new Set(log.requests.filter((q) => q.url.startsWith(base)).map((q) => q.url.slice(base.length)))];
    assert(local.every((u) => u === '/' || u === '/data.json' || /^\/api\/game\/sixer(\?run=sixer-2026)?$/.test(u) || ICONS.includes(u)), 'local: ' + local.join(', '));
    return hosts.join(' and ');
  });
  await ctx.close();
}

// ---------- S8: a jam that cannot be read, and reduced motion ----------
{
  const { ctx, page, log } = await open({ sources: null });
  await r.check('S8', 'A jam api.relisten.net cannot answer for says so, and the tour runs on silently', async () => {
    await pill(page).click();
    await page.waitForFunction(() => /runs silently/.test(document.querySelector('#follow-the-tour .ftt-now').textContent),
      null, { timeout: 15000 });
    const s = await sound(page);
    assert(s.src === null, 'a silent tour attached a tape: ' + s.src);
    assert(!log.requests.some((q) => ARCHIVE.test(q.url)), 'a silent tour reached archive.org');
    await page.waitForFunction(() => window.__hub.view('follow-the-tour').i > 0, null, { timeout: 15000 });
    const on = await sound(page);
    assert(on.running && on.i > s.i, `the silent tour did not run on: ${s.i} → ${on.i}`);
    await pill(page).click();
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `said "${on.now.slice(0, 60)}…" and reached stop ${on.i}`;
  });
  await ctx.close();
}

{
  const { ctx, page, log, jam } = await open({ reducedMotion: 'reduce' });
  await r.check('S9', 'Under prefers-reduced-motion the jam still plays and the tape follows the years', async () => {
    await pill(page).click();
    await playing(page);
    const shown = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour');
      return { at: v.at, stops: v.years[v.yi].stops.length };
    });
    assert(shown.at === shown.stops - 1, `only ${shown.at + 1} of ${shown.stops} stops appeared`);
    await page.locator('#follow-the-tour [aria-label="Next year"]').click();
    await sleep(300);
    const s = await sound(page);
    const want = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour');
      return v.sched.when(v.line.findIndex((p) => p.yi === v.yi));
    });
    assert(Math.abs(s.t - want) < 2, `the tape is at ${s.t.toFixed(1)}s, the year starts at ${want.toFixed(1)}s`);
    assert(!s.paused, 'reduced motion stopped the jam');
    await pill(page).click();
    const other = outside(log, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${jam.song} at ${s.t.toFixed(0)}s on year ${s.year}, all ${shown.stops} stops at once`;
  });
  await ctx.close();
}

// ---------- S10: a hub that has stopped drawing frames ----------
{
  const { ctx, page, log } = await open();
  await r.check('S10', 'Once the hub degrades to holding its last frame, the tour still follows the jam and stops at its end', async () => {
    await page.evaluate(() => window.HUB.clock.degrade(3));
    await pill(page).click();
    await playing(page);
    const from = (await sound(page)).i;
    await page.waitForFunction((i) => window.__hub.view('follow-the-tour').i > i + 2, from, { timeout: 10000 });
    const on = await sound(page);
    assert(Math.abs(on.clock - await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour');
      return v.sched.when(v.i);
    })) < 1, 'the map is not where the jam is: ' + JSON.stringify(on));
    const end = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour');
      return { year: v.years[v.years.length - 1].year, last: v.line.length - 1, secs: v.sched.when(v.line.length - 1) };
    });
    await jump(page, end.year);
    await page.evaluate((secs) => { document.querySelector('#follow-the-tour .ftt-sound audio').currentTime = secs - 1; }, end.secs);
    await page.waitForFunction(() => !window.__hub.view('follow-the-tour').running, null, { timeout: 10000 });
    const done = await sound(page);
    assert(done.i === end.last, `the tour stopped at stop ${done.i}, not the last, ${end.last}`);
    assert(done.paused, 'the jam played on after the tour ended');
    assert(/Play the tour/.test(await pill(page).textContent()), 'the button still reads Pause');
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `stepped from stop ${from} to ${on.i} with no frames, and halted on stop ${done.i}`;
  });
  await ctx.close();
}

// ---------- S11: one sound at a time, the jam and the player bar ----------
{
  const { ctx, page, log, jam } = await open();
  await r.check('S11', 'The tour’s jam and the player bar never sound together: playing one pauses the other', async () => {
    const bar = () => page.evaluate(() => window.HUB.player.state().playing);
    // The bar plays the jam's own night, the one recording this suite answers for.
    await page.evaluate((j) => {
      const show = window.__hub.ctx().data.shows.find((s) => s.date === j.date && s.source === j.source);
      window.HUB.player.play(show, 0, 0);
    }, jam);
    await page.waitForFunction(() => window.HUB.player.state().playing, null, { timeout: 10000 });
    await pill(page).click();
    await playing(page);
    assert(!(await bar()), 'the bar played on under the jam');
    await page.locator('.pb-toggle').click();
    await page.waitForFunction(() => window.HUB.player.state().playing, null, { timeout: 10000 });
    const tour = await sound(page);
    assert(!tour.running && tour.paused, 'the tour played on under the bar: ' + JSON.stringify(tour));
    assert(/Play the tour/.test(await pill(page).textContent()), 'the tour button still reads Pause');
    await pill(page).click();
    await playing(page);
    assert(!(await bar()), 'the bar played on when the tour started again');
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return 'bar, then the tour, then the bar, then the tour: one at a time';
  });
  await ctx.close();
}

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
