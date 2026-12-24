// Acceptance checks for the Follow the Tour map: T1 to T19.
// Usage: node tests/follow-the-tour.mjs   (after python3 -I export.py && node build.mjs)
//
// This suite is the map: drawing a year, stepping years, what the map keeps from earlier years,
// the camera, the totals and callouts laid over it, sharing a year, reduced motion, one picked tour played on its own
// stretch of the jam, the States lens, and the one boundary the map shares with the jam — that nothing reaches the
// network until play. The jam itself has its own
// suite, tests/follow-the-tour-sound.mjs.
//
// Nothing here reaches the network. The map ships inside the page, and this suite's harness sets
// no GOATCOUNTER_CODE, so visits.js makes no counts either; the only outside calls the view can
// make are the jam's, and both of those hosts are answered locally by a route.
import { readFileSync } from 'node:fs';
import { serve, browser, reporter, assert, sleep, showAllTries } from './harness.mjs';
import { RELISTEN, ARCHIVE, JAM_MP3, jamPick, routeTape } from './jam-fixture.mjs';

// What the built page has to count, so the next show edits nothing here.
const COUNTED = JSON.parse(readFileSync(new URL('../dist/data.json', import.meta.url), 'utf8')).shows.filter((row) => !(row[5] & 1)).length.toLocaleString('en-US');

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
  const ctx = await b.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, reducedMotion: opts.reducedMotion || 'no-preference' });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  await page.evaluate(() => window.__hub.open('follow-the-tour'));
  await page.waitForFunction(() => window.__hub.active() === 'follow-the-tour', null, { timeout: 10000 });
  // Both tape hosts are answered locally, so a running tour never leaves the machine.
  const jam = await jamPick(page);
  assert(jam, 'src/jam.json names no jam, so this suite has nothing to stand on');
  await routeTape(page, jam, opts);
  await sleep(300);
  r.setPage(page);
  return { ctx, page, log, jam };
}

// What the view is showing right now, read off the live instance rather than the pixels.
// `towns` is every town with a dot showing, `fresh` the ones played this year so far, `hops` the
// finished hops of this year's road, and `want` what the shows themselves say those should be.
const state = (page) => page.evaluate(() => {
  const v = window.__hub.view('follow-the-tour');
  const root = document.getElementById('follow-the-tour');
  const dots = [...root.querySelectorAll('.ftt-town')];
  const year = v.years[v.yi], drawn = year.stops.slice(0, v.at + 1);
  const before = v.ghost ? v.story.flat.filter(Boolean) : v.story.flat.slice(0, v.story.starts[v.yi]).filter(Boolean);
  const outlines = (stops) => new Set(stops.map((s) => v.story.towns[s.town].shape).filter(Boolean)).size;
  return {
    year: year.year, yi: v.yi, at: v.at, running: v.running, ghost: v.ghost,
    stops: year.stops.length, off: year.off,
    dates: year.stops.slice(0, 6).map((s) => s.show.date),
    towns: dots.filter((d) => d.classList.contains('on')).length, dots: dots.length,
    fresh: dots.filter((d) => d.classList.contains('now')).length,
    lit: root.querySelectorAll('.ftt-lit.on').length,
    hops: ((root.querySelector('.ftt-route').getAttribute('d') || '').match(/Q/g) || []).length,
    want: { towns: new Set([...before, ...drawn].map((s) => s.town)).size, fresh: new Set(drawn.map((s) => s.town)).size,
      lit: outlines([...before, ...drawn]) },
    box: root.querySelector('.ftt-svg').getAttribute('viewBox').split(' ').map(Number),
    tally: [...root.querySelectorAll('.ftt-tally-n')].map((n) => n.textContent),
    done: root.querySelectorAll('.ftt-yr.done').length,
    call: root.querySelector('.ftt-callout.on .ftt-call-title')?.textContent || '',
    names: [...root.querySelectorAll('.ftt-label')].map((n) => n.textContent),
    now: root.querySelector('.ftt-now').textContent,
    card: root.querySelector('.ftt-card').textContent,
  };
});

// Move a running tour to stop `g` of the line, the way a seek on the tape would.
const seek = (page, g) => page.evaluate((to) => {
  const v = window.__hub.view('follow-the-tour');
  v.jam.seek(v.sched.when(Math.max(0, to)));
}, g);

// The first stop of the line that passes `test`, a function of (stop, town) written as text.
const firstStop = (page, test) => page.evaluate((src) => {
  const v = window.__hub.view('follow-the-tour');
  const pass = new Function('stop', 'town', 'return ' + src);
  return v.story.flat.findIndex((s) => s && pass(s, v.story.towns[s.town]));
}, test);

const jump = (page, year) => page.evaluate((y) => {
  const s = document.getElementById('ftt-year');
  s.value = String([...s.options].findIndex((o) => o.text.startsWith(String(y))));
  s.dispatchEvent(new Event('change'));
}, year);

// ---------- T1, T2, T3: the map, playing, and stepping years ----------
{
  const { ctx, page, log } = await open();
  await r.check('T1', 'The map is drawn from the page itself, and at rest it shows everywhere the band has played', async () => {
    const outlines = await page.evaluate(() => ['.ftt-world', '.ftt-states']
      .map((s) => (document.querySelector('#follow-the-tour ' + s).getAttribute('d') || '').length));
    assert(outlines.every((n) => n > 20000), 'outline path lengths: ' + outlines.join(', '));
    const other = outside(log);
    assert(!other.length, 'the map went to the network: ' + other.map((q) => q.url).join(', '));
    const s = await state(page);
    assert(s.ghost && s.at === -1 && s.hops === 0 && !s.running, 'a year was already drawn: ' + JSON.stringify(s));
    assert(s.towns === s.dots && s.towns > 100 && s.fresh === 0, `${s.towns} of ${s.dots} towns are showing, ${s.fresh} as this year's`);
    assert(s.lit === s.want.lit && s.lit > 20, `${s.lit} outlines are lit, wanted ${s.want.lit}`);
    assert(/Press play/.test(s.card), 'the card does not say how to start: ' + s.card);
    assert(!/null/.test(s.card), 'the card prints "null": ' + s.card);
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${outlines[0] + outlines[1]} path characters, ${s.towns} towns and ${s.lit} lit outlines at rest`;
  });

  await r.check('T12', 'No coastline is drawn as a line across the whole map where it crosses the date line', async () => {
    // Walk the rendered outline: any one segment wider than half the map is a ring that wrapped
    // round the back of the world and is being drawn straight across the front of it.
    const wide = await page.evaluate(() => {
      const W = 1200;
      const found = [];
      for (const sel of ['.ftt-world', '.ftt-states']) {
        const d = document.querySelector('#follow-the-tour ' + sel).getAttribute('d') || '';
        let prev = null;
        for (const [, cmd, x] of d.matchAll(/([MLZ])\s*(-?[\d.]+)?/g)) {
          if (cmd === 'M') prev = +x;
          else if (cmd === 'L') {
            if (prev !== null && Math.abs(+x - prev) > W / 2) found.push(`${sel} ${prev}→${x}`);
            prev = +x;
          }
        }
      }
      return found;
    });
    assert(!wide.length, `${wide.length} segments span the map: ${wide.slice(0, 4).join(', ')}`);
    return 'no segment wider than half the map';
  });

  await r.check('T2', 'Play draws the year stop by stop, in date order, and moves on to the next year', async () => {
    // The first year is the shortest, so its share of the jam is short enough to watch whole.
    const [first, second] = await page.evaluate(() => window.__hub.view('follow-the-tour').years.slice(0, 2).map((y) => y.year));
    await jump(page, first);
    await sleep(400);
    await page.locator('#follow-the-tour .ftt-controls .pill').click();
    await sleep(1400);
    const mid = await state(page);
    assert(mid.running && mid.at > 0 && mid.at < mid.stops - 1, 'mid-year: ' + JSON.stringify(mid));
    // The year's road has one finished hop for each stop after the first; the hop in flight is the head's.
    assert(mid.hops === mid.at, `${mid.hops} hops drawn at stop ${mid.at}`);
    assert(mid.towns === mid.want.towns && mid.fresh === mid.want.fresh, `towns ${mid.towns}/${mid.want.towns}, this year's ${mid.fresh}/${mid.want.fresh}`);
    const sorted = [...mid.dates].sort();
    assert(String(sorted) === String(mid.dates), 'stops are not in date order: ' + mid.dates.join(' '));
    await page.waitForFunction((y) => window.__hub.view('follow-the-tour').years[window.__hub.view('follow-the-tour').yi].year > y,
      first, { timeout: 40000 });
    const next = await state(page);
    assert(next.year === second, 'went to ' + next.year);
    await page.locator('#follow-the-tour .ftt-controls .pill').click();
    assert(!(await state(page)).running, 'pause did not stop it');
    return `${first} drew ${mid.stops} stops, then ${second}`;
  });

  await r.check('T3', 'Next, previous and the year picker each move one year and clear the route', async () => {
    await jump(page, 2004);
    await sleep(2400);
    const picked = await state(page);
    assert(picked.year === 2004 && picked.at === -1 && picked.hops === 0 && picked.fresh === 0, JSON.stringify(picked));
    await page.locator('#follow-the-tour [aria-label="Next year"]').click();
    await sleep(300);
    assert((await state(page)).year === 2005, 'next year did not advance');
    await page.locator('#follow-the-tour [aria-label="Previous year"]').click();
    await page.locator('#follow-the-tour [aria-label="Previous year"]').click();
    await sleep(2400);
    const back = await state(page);
    assert(back.year === 2003, 'previous year landed on ' + back.year);
    assert(back.card.includes('2003') && back.card.includes(String(back.stops + back.off)), 'card: ' + back.card);
    // The camera holds the year it is on: a year is never framed wider than the whole map, and
    // never further west of it than the second copy of the world reaches.
    assert(back.box[2] > 0 && back.box[2] <= 1200 && back.box[0] >= -600.01, 'viewBox ' + back.box.join(' '));
    return `2004 → 2005 → 2003, camera ${Math.round(back.box[2])} wide`;
  });
  await ctx.close();
}

// ---------- T4, T5: the two hosts a running tour is allowed, and the Tries that reach none ----------
{
  const { ctx, page, log, jam } = await open();
  const pill = page.locator('#follow-the-tour .ftt-controls .pill');
  await r.check('T4', 'Play reaches exactly api.relisten.net and archive.org, after a press and not before', async () => {
    await jump(page, await page.evaluate(() => window.__hub.view('follow-the-tour').years[0].year));
    await sleep(400);
    const early = log.requests.filter((q) => TAPE.some((re) => re.test(q.url)));
    assert(!early.length, 'the tape loaded before play: ' + early.map((q) => q.url).join(', '));
    await pill.click();
    await page.waitForFunction(() => {
      const a = document.querySelector('#follow-the-tour .ftt-sound audio');
      return a && a.getAttribute('src');
    }, null, { timeout: 15000 });
    const src = await page.evaluate(() => document.querySelector('#follow-the-tour .ftt-sound audio').getAttribute('src'));
    assert(src === JAM_MP3, `played ${src}, wanted the jam's own track`);
    const asked = log.requests.filter((q) => RELISTEN.test(q.url)).map((q) => q.url);
    assert(asked.length === 1 && asked[0] === 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/' + jam.date,
      'asked relisten for ' + asked.join(', '));
    const other = outside(log, TAPE);
    assert(!other.length, 'unexpected: ' + other.map((q) => q.url).join(', '));
    const s = await state(page);
    assert(s.now.includes(jam.song) && s.now.includes(jam.date), 'the line does not say what is playing: ' + s.now);
    const away = await page.locator('#follow-the-tour .ftt-sound .link').getAttribute('href');
    assert(away === 'https://relisten.net/disco-biscuits/' + jam.date.replace(/-/g, '/'), 'relisten link: ' + away);
    await pill.click();
    return `1 relisten call, ${log.requests.filter((q) => ARCHIVE.test(q.url)).length} archive.org`;
  });

  await r.check('T5', 'Stepping, picking and every Try move the map in silence while the tour is stopped', async () => {
    const tape = () => log.requests.filter((q) => TAPE.some((re) => re.test(q.url))).length;
    const before = tape();
    await page.locator('#follow-the-tour [aria-label="Next year"]').click();
    await page.locator('#follow-the-tour [aria-label="Previous year"]').click();
    await jump(page, 2004);
    const answers = [];
    await showAllTries(page, 'follow-the-tour');
    for (let k = 0; k < await page.locator('#follow-the-tour .try').count(); k++) {
      await page.locator('#follow-the-tour .try').nth(k).click();
      answers.push(await page.locator('#follow-the-tour .try-answer').textContent());
    }
    await sleep(600);
    assert(tape() === before, 'a stopped tour reached the tape hosts');
    const quiet = await page.evaluate(() => {
      const a = document.querySelector('#follow-the-tour .ftt-sound audio');
      return !a || a.paused;
    });
    assert(quiet, 'a stopped tour is making a sound');
    assert(!(await state(page)).running, 'a Try started the tour');
    const ground = answers.find((a) => /miles between them as the crow flies/.test(a));
    assert(ground, 'the most-ground answer does not give miles: ' + answers.join(' | '));
    const screen = await page.evaluate(() => document.getElementById('follow-the-tour').textContent);
    assert(!/map units/i.test(screen), 'the view says "map units"');
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return ground;
  });
  await ctx.close();
}

// ---------- T9, T13: the camera rides with the tour, and a first is called out as it lands ----------
{
  const { ctx, page, log } = await open();
  const pill = page.locator('#follow-the-tour .ftt-controls .pill');
  const width = () => page.evaluate(() => +document.querySelector('#follow-the-tour .ftt-svg').getAttribute('viewBox').split(' ')[2]);
  await r.check('T9', 'The camera starts close on the first city, widens when the tour does, and crosses the Pacific to Japan', async () => {
    const rest = await width();
    await pill.click();
    // The first year is every night in one city, so the camera has nothing to widen for.
    await page.waitForFunction((w) => +document.querySelector('#follow-the-tour .ftt-svg').getAttribute('viewBox').split(' ')[2] < w / 5,
      rest, { timeout: 8000 });
    const close = await state(page);
    assert(close.yi === 0 && close.fresh === 1, 'the first year is not one city: ' + JSON.stringify(close));
    await seek(page, await firstStop(page, "['CA', 'OR', 'WA'].includes(town.place)") - 2);
    await page.waitForFunction((w) => +document.querySelector('#follow-the-tour .ftt-svg').getAttribute('viewBox').split(' ')[2] > w * 3,
      close.box[2], { timeout: 8000 });
    const out = await width();
    // Japan is placed west of the map, across the Pacific, and the camera goes there to meet it.
    await seek(page, await firstStop(page, "town.country === 'JPN'") - 1);
    await page.waitForFunction(() => +document.querySelector('#follow-the-tour .ftt-svg').getAttribute('viewBox').split(' ')[0] < -40,
      null, { timeout: 8000 });
    const far = await state(page);
    assert(far.box[2] > out, `the camera is ${Math.round(far.box[2])} wide for Japan, ${Math.round(out)} for the Pacific coast`);
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${Math.round(close.box[2])} wide in ${close.year}, ${Math.round(out)} on the way west, ${Math.round(far.box[2])} with Japan in frame`;
  });

  await r.check('T13', 'A first is called out, and a town is named, as the running tour reaches it', async () => {
    const first = await page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour');
      const [g, call] = [...v.story.firsts].find(([, f]) => /^First show outside/.test(f.title));
      return { g, title: call.title, sub: call.sub, town: v.story.towns[v.story.flat[g].town].name, date: v.story.flat[g].show.date };
    });
    await seek(page, first.g - 1);
    await page.waitForFunction((title) => document.querySelector('#follow-the-tour .ftt-callout.on .ftt-call-title')?.textContent === title,
      first.title, { timeout: 8000 });
    const s = await state(page);
    assert(first.sub.startsWith(first.date), 'the callout does not date its show: ' + first.sub);
    assert(s.names.includes(first.town), `${first.town} was not named on the map: ${s.names.join(', ')}`);
    await pill.click();
    // A jump is not an arrival: the callout and the names come down with it.
    await jump(page, 2010);
    const after = await state(page);
    assert(!after.call && !after.names.length, 'a jump left a callout or a name up: ' + JSON.stringify([after.call, after.names]));
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `"${first.title}" and "${first.town}"`;
  });
  await ctx.close();
}

// ---------- T10, T11: what the map and the totals keep from the years before ----------
{
  const { ctx, page, log } = await open();
  // The same counts taken straight from the shows, not from the view's own story.
  const before = (year) => page.evaluate((y) => {
    const shows = window.__hub.ctx().data.shows.filter((s) => s.countable && s.year < y);
    const placed = shows.filter((s) => s.venue.lon != null);
    return { shows: shows.length, towns: new Set(placed.map((s) => s.venue.city + '|' + s.venue.state)).size };
  }, year);
  await r.check('T10', 'A later year keeps every town the earlier years played, and the first year starts from an empty map', async () => {
    await jump(page, 1999);
    await sleep(300);
    const s = await state(page), want = await before(1999);
    assert(s.at === -1 && s.fresh === 0 && s.hops === 0, 'the year was drawn at rest: ' + JSON.stringify(s));
    assert(s.towns === want.towns && s.towns > 50, `${s.towns} towns showing, ${want.towns} played before 1999`);
    assert(s.lit === s.want.lit && s.lit > 10, `${s.lit} outlines lit, wanted ${s.want.lit}`);
    await jump(page, await page.evaluate(() => window.__hub.view('follow-the-tour').years[0].year));
    const first = await state(page);
    assert(first.towns === 0 && first.lit === 0, `the first year opens with ${first.towns} towns and ${first.lit} outlines`);
    await showAllTries(page, 'follow-the-tour');
    await page.locator('#follow-the-tour .try', { hasText: 'Everywhere' }).click();
    const all = await state(page);
    assert(all.towns === all.dots, `only ${all.towns} of ${all.dots} towns at the end of the tour`);
    // Each state lights its own outline: two towns on a state line must not hand one state's shows to its neighbour.
    const shared = await page.evaluate(() => {
      const owner = new Map(), bad = [];
      for (const t of window.__hub.view('follow-the-tour').story.towns) {
        if (!t.shape || !t.shape.startsWith('states:')) continue;
        if (!owner.has(t.shape)) owner.set(t.shape, t.place);
        else if (owner.get(t.shape) !== t.place) bad.push(`${t.name}, ${t.place} lights the outline of ${owner.get(t.shape)}`);
      }
      return bad;
    });
    assert(!shared.length, shared.slice(0, 3).join('; '));
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${s.towns} towns and ${s.lit} lit outlines before 1999, ${all.towns} in all`;
  });

  await r.check('T11', 'The totals and the bar of years say where the tour stands, and the bar jumps to a year', async () => {
    await jump(page, 2001);
    const s = await state(page), want = await before(2001);
    const num = (text) => +text.replace(/,/g, '');
    assert(num(s.tally[0]) === want.shows && num(s.tally[1]) === want.towns, `totals ${s.tally.join(' ')}, wanted ${want.shows} shows in ${want.towns} towns`);
    assert(num(s.tally[2]) > 20 && num(s.tally[2]) <= 50 && num(s.tally[3]) >= 1 && num(s.tally[4]) > 1000, 'totals: ' + s.tally.join(' '));
    assert(s.done === s.yi, `${s.done} years filled on the bar, ${s.yi} played`);
    const bar = page.locator('#follow-the-tour .ftt-yr').nth(s.yi + 4);
    await bar.click();
    const on = await state(page);
    assert(on.yi === s.yi + 4 && on.at === -1 && !on.running, 'the bar did not jump four years on: ' + JSON.stringify(on));
    assert(num(on.tally[0]) > num(s.tally[0]), 'the totals did not grow with the years');
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${s.tally[0]} shows, ${s.tally[1]} cities, ${s.tally[2]} states before 2001; the bar jumped to ${on.year}`;
  });
  await ctx.close();
}

// ---------- T14: the Motion switch, pressed while the tour runs ----------
{
  const { ctx, page, log } = await open();
  const pill = page.locator('#follow-the-tour .ftt-controls .pill');
  const motion = page.locator('.motion-btn');
  await r.check('T14', 'Switching Motion off mid-tour shows the year whole and keeps the tour going; on again, it rides on from there', async () => {
    await jump(page, 1997);
    await pill.click();
    await sleep(1200);
    const riding = await state(page);
    assert(riding.running && riding.at >= 0 && riding.at < riding.stops - 1, 'the tour is not part-way through the year: ' + JSON.stringify(riding));
    await motion.click();
    const whole = await state(page);
    assert(whole.running && whole.year === riding.year && whole.at === whole.stops - 1, 'motion off did not show the year whole: ' + JSON.stringify(whole));
    // With motion off a year is held for a fixed time and then the next one is shown.
    await page.waitForFunction((y) => window.__hub.view('follow-the-tour').years[window.__hub.view('follow-the-tour').yi].year === y + 1,
      whole.year, { timeout: 8000 });
    await motion.click();
    await sleep(2600);
    const again = await state(page);
    assert(again.running && again.year === whole.year + 1 && again.at >= 1 && again.at < again.stops - 1,
      'motion on did not ride on stop by stop: ' + JSON.stringify(again));
    await pill.click();
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${riding.year} whole at ${whole.stops} stops, then ${again.year} from stop ${again.at + 1}`;
  });
  await ctx.close();
}

// ---------- T15, T16: sharing a year, and the address that carries it ----------
{
  const { ctx, page, log } = await open();
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const tape = () => log.requests.filter((q) => TAPE.some((re) => re.test(q.url))).length;
  const hash = () => page.evaluate(() => location.hash);
  await r.check('T15', 'Share copies a link to the year on screen, and the address follows the year', async () => {
    const share = page.locator('#follow-the-tour .ftt-share');
    await share.click();
    await page.waitForFunction(() => document.querySelector('#follow-the-tour .ftt-shared').textContent !== '', null, { timeout: 5000 });
    const whole = await page.evaluate(() => navigator.clipboard.readText());
    assert(whole === base + '/#follow-the-tour', 'before any year is on screen the link was ' + whole);
    await jump(page, 2001);
    await page.waitForFunction(() => location.hash === '#follow-the-tour-2001', null, { timeout: 5000 });
    await share.click();
    await page.waitForFunction(() => /2001/.test(document.querySelector('#follow-the-tour .ftt-shared').textContent), null, { timeout: 5000 });
    const said = await page.locator('#follow-the-tour .ftt-shared').textContent();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    assert(link === base + '/#follow-the-tour-2001', 'the copied link was ' + link);
    assert(/copied/i.test(said), 'the view did not say the link was copied: ' + said);
    await page.locator('#follow-the-tour [aria-label="Next year"]').click();
    await page.waitForFunction(() => location.hash === '#follow-the-tour-2002', null, { timeout: 5000 });
    assert(tape() === 0 && !outside(log).length, 'sharing reached the network');
    // Leaving the view takes the year out of the address with it.
    await page.evaluate(() => window.__hub.open('connections'));
    await sleep(600);
    assert(await hash() === '#connections', 'the address after leaving is ' + await hash());
    // And coming back starts from the whole tour, not from the year that was on screen before.
    await page.evaluate(() => window.__hub.open('follow-the-tour'));
    await sleep(600);
    const back = await state(page);
    assert(back.ghost && await hash() === '#follow-the-tour', 'coming back opened ' + await hash() + ' ' + JSON.stringify(back.card));
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${link.slice(base.length)} · "${said}"`;
  });
  await ctx.close();
}
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('request', (q) => log.requests.push({ url: q.url(), type: q.resourceType() }));
  r.setPage(page);
  await r.check('T16', 'A shared link opens the map on its year, drawn whole and silent; a year the archive lacks opens the whole tour', async () => {
    await page.goto(base + '/#follow-the-tour-2001', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.active() === 'follow-the-tour', null, { timeout: 20000 });
    await sleep(600);
    const s = await state(page);
    assert(s.year === 2001 && !s.ghost && !s.running && s.at === s.stops - 1, 'the link did not open 2001 drawn whole: ' + JSON.stringify(s));
    assert(s.hops === s.stops - 1 && s.towns === s.want.towns, `${s.hops} hops, ${s.towns} of ${s.want.towns} towns`);
    assert(await page.evaluate(() => location.hash) === '#follow-the-tour-2001', 'the address was rewritten');
    assert(!log.requests.some((q) => TAPE.some((re) => re.test(q.url))), 'opening a shared link reached the tape hosts');
    // An edited address moves the open view; a year with no shows is dropped from the address.
    await page.evaluate(() => { location.hash = '#follow-the-tour-1998'; });
    await page.waitForFunction(() => window.__hub.view('follow-the-tour').years[window.__hub.view('follow-the-tour').yi].year === 1998, null, { timeout: 5000 });
    const typed = await state(page);
    assert(typed.at === typed.stops - 1 && typed.hops === typed.stops - 1, 'a typed year was not drawn whole: ' + JSON.stringify(typed));
    const fresh = await ctx.newPage();
    fresh.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
    await fresh.goto(base + '/#follow-the-tour-1900', { waitUntil: 'load' });
    await fresh.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.active() === 'follow-the-tour', null, { timeout: 20000 });
    const none = await state(fresh);
    assert(none.ghost && await fresh.evaluate(() => location.hash) === '#follow-the-tour', 'a year with no shows opened ' + JSON.stringify(none));
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `2001 opened with ${s.stops} stops drawn; 1900 opened the whole tour`;
  });
  await ctx.close();
}

// ---------- T7: the end of the tour, and play from there ----------
{
  const { ctx, page, log } = await open();
  const pill = page.locator('#follow-the-tour .ftt-controls .pill');
  await r.check('T7', 'The tour stops on its last stop, and play from there starts it over', async () => {
    const lastYear = await page.evaluate(() => { const v = window.__hub.view('follow-the-tour'); return v.years[v.years.length - 1].year; });
    await jump(page, lastYear);
    await sleep(300);
    // Start it three stops from the end, which is three beats from the end of the jam, so the
    // tour runs out while the check is still watching.
    await page.evaluate(() => { window.__hub.view('follow-the-tour').i = window.__hub.view('follow-the-tour').line.length - 4; });
    await pill.click();
    await page.waitForFunction(() => !window.__hub.view('follow-the-tour').running, null, { timeout: 30000 });
    const end = await state(page);
    assert(end.year === lastYear && end.at === end.stops - 1, 'the tour did not finish on its last stop: ' + JSON.stringify(end));
    await pill.click();
    const again = await state(page);
    assert(again.running && again.yi === 0, 'play at the end did not start over: ' + JSON.stringify(again));
    await pill.click();
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `finished on ${end.year}, then started over`;
  });
  await ctx.close();
}

// ---------- T17: one tour, stop by stop, on its own stretch of the jam ----------
{
  const { ctx, page, log } = await open();
  const pill = page.locator('#follow-the-tour .ftt-controls .pill');
  await r.check('T17', 'A picked tour steps a stop at a time, and Play runs only its own stretch of the jam', async () => {
    const tape = () => log.requests.filter((q) => TAPE.some((re) => re.test(q.url))).length;
    await page.selectOption('#ftt-tour', '0');
    const tour = await page.evaluate(() => { const t = window.__hub.view('follow-the-tour').tour; return { first: t.first, last: t.last, shows: t.shows.length, from: t.from, to: t.to }; });
    assert(tour.shows === 49 && tour.from === '1999-01-18' && tour.to === '1999-03-27', 'the first tour offered is not the longest: ' + JSON.stringify(tour));
    const held = await state(page);
    assert(held.hops === 0 && /49 shows · \d+ states · 69 days/.test(held.card), 'a picked tour is not held whole and undrawn: ' + held.card);
    await page.locator('#follow-the-tour [aria-label="Next stop"]').click();
    await page.locator('#follow-the-tour [aria-label="Next stop"]').click();
    const two = await state(page);
    assert(/Tour · stop 2 of \d+/.test(two.card) && two.hops === 1 && two.tally[0] === '2', 'two steps in: ' + JSON.stringify({ card: two.card, hops: two.hops, tally: two.tally }));
    assert(tape() === 0, 'stepping a tour reached the tape hosts');
    // Three stops from the end of the tour, so it runs out while the check is watching.
    await page.evaluate((g) => { window.__hub.view('follow-the-tour').i = g; }, tour.last - 3);
    await pill.click();
    await page.waitForFunction(() => !window.__hub.view('follow-the-tour').running, null, { timeout: 30000 });
    const end = await page.evaluate(() => { const v = window.__hub.view('follow-the-tour'); return { i: v.i, tour: !!v.tour, card: v.count.textContent }; });
    assert(end.tour && end.i === tour.last, 'the tour did not stop on its own last stop: ' + JSON.stringify(end));
    assert(tape() > 0, 'Play on a tour did not reach the tape');
    await page.selectOption('#ftt-tour', '-1');
    const left = await page.evaluate(() => [!!window.__hub.view('follow-the-tour').tour, document.querySelector('#follow-the-tour .ftt-controls .icon-btn').getAttribute('aria-label')]);
    assert(!left[0] && left[1] === 'Previous year', 'leaving the tour did not go back to years: ' + JSON.stringify(left));
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${tour.from} → ${tour.to}, ${tour.last - tour.first + 1} stops on the map; play stopped on the last`;
  });
  await ctx.close();
}

// ---------- T18: the States lens ----------
{
  const { ctx, page, log } = await open();
  await r.check('T18', 'States shades every state by its shows over the span, and a state picked narrows the lists under the map', async () => {
    await page.locator('#follow-the-tour [data-lens="states"]').click();
    const read = () => page.evaluate(() => {
      const v = window.__hub.view('follow-the-tour'), root = document.getElementById('follow-the-tour'), st = v.states.get();
      return { lens: v.lens, year: v.yearOut.textContent, count: v.count.textContent, shaded: root.querySelectorAll('.ftt-shade.on').length,
        places: st.counts.size, rows: root.querySelectorAll('.ftt-rank li').length, pick: st.pick, picked: !!root.querySelector('.ftt-picked').getAttribute('d'),
        best: root.querySelectorAll('.ftt-best [data-i]').length, runHead: root.querySelector('.ftt-panels section:last-child .label').textContent,
        route: getComputedStyle(root.querySelector('.ftt-route')).display, hash: location.hash, panels: !root.querySelector('.ftt-panels').hidden };
    });
    const all = await read();
    assert(all.lens === 'states' && all.year === '1995–2026' && /^\d+ states and provinces$/.test(all.count.replace(`${COUNTED} shows · `, '')), 'States on open: ' + JSON.stringify(all));
    assert(all.rows === all.places && all.shaded > 40 && all.route === 'none' && all.panels && all.hash === '#follow-the-tour', 'the lens: ' + JSON.stringify(all));
    // No outline is shaded for two places at once: BC and ON share Canada, so they are picked from the list only.
    const outlines = await page.evaluate(() => {
      const root = document.getElementById('follow-the-tour'), ds = [...root.querySelectorAll('.ftt-shade')].map((n) => n.getAttribute('d'));
      return { shades: ds.length, distinct: new Set(ds).size, canada: ['BC', 'ON'].filter((k) => root.querySelector(`.ftt-rank [data-k="${k}"]`)),
        mapped: ['BC', 'ON'].filter((k) => root.querySelector(`.ftt-shade[data-k="${k}"]`)) };
    });
    assert(outlines.shades === outlines.distinct && !outlines.mapped.length, 'an outline is shaded for two places: ' + JSON.stringify(outlines));
    for (const k of outlines.canada) {
      await page.locator(`#follow-the-tour .ftt-rank [data-k="${k}"]`).click();
      const prov = await read();
      assert(prov.pick === k && !prov.picked && prov.best >= 0, `picking ${k} from the list: ` + JSON.stringify(prov));
    }
    await page.locator('#follow-the-tour .ftt-rank [data-k="CO"]').click();
    const co = await read();
    assert(co.pick === 'CO' && co.picked && co.best > 0 && / in CO /.test(co.runHead), 'picking Colorado: ' + JSON.stringify(co));
    // A state on the map is a button in this lens: Pennsylvania, pressed on its shading.
    await page.evaluate(() => document.querySelector('#follow-the-tour .ftt-shade[data-k="PA"]').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    assert((await read()).pick === 'PA', 'a state pressed on the map was not picked');
    await page.selectOption('#ftt-from', '2010');
    const span = await read();
    assert(span.year === '2010–2026' && span.pick === 'PA', 'a new span: ' + JSON.stringify(span));
    await page.locator('#follow-the-tour [data-lens="route"]').click();
    const back = await state(page);
    assert(back.ghost && /Press play/.test(back.card), 'Route again is not the whole tour at rest: ' + back.card);
    assert(!log.requests.some((q) => TAPE.some((re) => re.test(q.url))), 'the States lens reached the tape hosts');
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${all.places} places shaded; ${all.count}`;
  });
  await ctx.close();
}

// ---------- T19: the stage on a phone ----------
for (const width of [320, 360, 390]) {
  const { ctx, page } = await open({ viewport: { width, height: 740 } });
  await r.check(`T19-${width}`, `At ${width} px the callout, the totals and the controls stand one above another, never over each other`, async () => {
    const at = await page.evaluate(() => {
      const box = (s) => { const q = document.querySelector(`#follow-the-tour ${s}`).getBoundingClientRect(); return { top: q.top, bottom: q.bottom }; };
      window.__hub.view('follow-the-tour').hud.call({ title: 'First night abroad', sub: 'Tokyo, Japan' });
      return { card: box('.ftt-card'), call: box('.ftt-callout'), tally: box('.ftt-tally'), bar: box('.ftt-bar'), stage: box('.ftt-stage') };
    });
    assert(at.card.bottom <= at.call.top && at.call.bottom <= at.tally.top && at.tally.bottom <= at.bar.top && at.bar.bottom <= at.stage.bottom + 1, JSON.stringify(at));
    return `${Math.round(at.bar.top - at.tally.bottom)}px between the totals and the controls`;
  });
  await ctx.close();
}

// ---------- T8: a tape still on its way ----------
{
  const { ctx, page, log } = await open({ hold: 800 });
  const pill = page.locator('#follow-the-tour .ftt-controls .pill');
  await r.check('T8', 'Play, pause and play again before api.relisten.net answers sends one request, and the map runs meanwhile', async () => {
    await jump(page, await page.evaluate(() => window.__hub.view('follow-the-tour').years[0].year));
    await sleep(300);
    await pill.click();
    await sleep(300);
    // The tape has not arrived, but the tour is not waiting for it.
    const early = await state(page);
    assert(early.running, 'the tour did not start while the tape was on its way');
    await pill.click();
    await sleep(100);
    await pill.click();
    await page.waitForFunction(() => {
      const a = document.querySelector('#follow-the-tour .ftt-sound audio');
      return a && a.getAttribute('src') && !a.paused;
    }, null, { timeout: 15000 });
    const asked = log.requests.filter((q) => RELISTEN.test(q.url)).length;
    assert(asked === 1, `api.relisten.net was asked ${asked} times`);
    await pill.click();
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return '1 relisten call across play, pause, play';
  });
  await ctx.close();
}

// ---------- T6: reduced motion ----------
{
  const { ctx, page, log } = await open({ reducedMotion: 'reduce' });
  await r.check('T6', 'Under prefers-reduced-motion the stops appear without the travel animation', async () => {
    const rest = await state(page);
    await jump(page, 2003);
    // The camera is where it is going on the next frame: no tween is in flight to carry it there.
    const framed = await state(page);
    assert(String(framed.box) !== String(rest.box), 'the camera never framed the year');
    assert(String((await state(page)).box) === String(framed.box), 'the camera was still moving');
    await page.locator('#follow-the-tour .ftt-controls .pill').click();
    const s = await state(page);
    assert(s.at === s.stops - 1, `only ${s.at + 1} of ${s.stops} stops appeared`);
    assert(s.hops === s.stops - 1 && s.fresh === s.want.fresh, `${s.hops} hops for ${s.stops} stops, ${s.fresh} of ${s.want.fresh} towns`);
    // Nothing that only moves is shown: no ring, no town name flying in, no callout sliding up.
    assert(!s.names.length && !s.call, `a moving overlay appeared: ${s.names.join(', ')} ${s.call}`);
    await page.locator('#follow-the-tour .ftt-controls .pill').click();
    assert(!log.errors.length, log.errors.slice(0, 2).join(' | '));
    return `${s.stops} stops at once`;
  });
  await ctx.close();
}

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
