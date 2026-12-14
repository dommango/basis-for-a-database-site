// Acceptance checks for Bisco Cracked, the story at rest: BC1 to BC19, on the five invented sample fans.
// Usage: node tests/biscuits-cracked.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:biscuits-cracked
//
// Until its sound button is pressed the story asks no host for anything, so nothing here is mocked: every
// check also holds the page to its own address, its data and the fonts. The sound is checked in
// biscuits-cracked-sound.mjs.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { wrapPage } from '../skeleton.mjs';
import { FANS, COLOURS, FRAMES, VIEW, openStory, story, start, settle, go, showCard, measure, holdAt, release, segueStarted, hex } from './cracked-story.mjs';

// HUB.visits is not frozen onto HUB itself, so a spy can replace it after the page has booted.
const spyVisits = (page) => page.evaluate(() => {
  window.__events = [];
  window.HUB.visits = { ...window.HUB.visits, event: (p) => window.__events.push(p) };
});
const events = (page) => page.evaluate(() => window.__events);

const { server, base } = await serve();
const r = reporter();
const b = await browser();
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const outside = (log) => log.requests.filter((u) => !u.startsWith(base) && !FONTS.test(u) && u !== D3 && !u.startsWith('data:'));
const fan = (id) => FANS.find((f) => f.id === id);
// The hand-offs whose two cards both carry a piece, as [from, to, outgoing piece, incoming piece].
const CARRIES = [['nights', 'first', 'first-dot', 'glyph'], ['first', 'hours', 'glyph', 'day0'], ['hours', 'songs', 'take-bar', 'disc0'],
  ['segues', 'bustOuts', 'conga', 'pulse0'], ['bustOuts', 'versions', 'pulse0', 'mark0'], ['versions', 'drums', 'mark0', 'head0'],
  ['drums', 'rarest', 'years', 'sky'], ['where', 'whale', 'map', 'line'], ['whale', 'missed', 'line', 'axis']];

// Walk the whole story forwards with real hand-offs, measuring every card where it lands.
async function walk(page) {
  const seen = [measure(page)];
  const { ids } = await story(page);
  for (let i = 1; i < ids.length; i++) { await go(page, i); seen.push(measure(page)); }
  return Promise.all(seen);
}

await r.check('BC1', 'Every card for all five fans at 390 px, at 390 by 664 and at desk width, motion on and off: no text outside its card, no overlap, the drawing never under 120u', async () => {
  let cards = 0;
  const sizes = [['phone', { phone: true }], ['short phone', { phone: true, short: true }], ['desk', {}]];
  for (const f of FANS) {
    for (const [name, size] of sizes) {
      const phone = !!size.phone;
      for (const reducedMotion of name === 'short phone' ? ['no-preference'] : ['no-preference', 'reduce']) {
        const { ctx, page, log } = await openStory(b, base, f, { ...size, reducedMotion });
        r.setPage(page);
        const seen = await walk(page);
        const bad = seen.flatMap((m) => m.bad);
        const where = `fan ${f.id} ${name} motion ${reducedMotion === 'reduce' ? 'off' : 'on'}`;
        assert(!bad.length, `${where}: ${bad.slice(0, 4).join('; ')}`);
        assert(!log.errors.length, `${where}: ${log.errors.slice(0, 2).join('; ')}`);
        assert(!outside(log).length, `${where} asked another host: ${outside(log).slice(0, 2).join(', ')}`);
        assert((await page.evaluate(() => location.hash)) === '#' + VIEW, `${where}: the address changed`);
        if (phone) assert(Math.abs(seen[0].u - 1) < 0.01, `${where}: a phone card 390 px wide has u = ${seen[0].u}`);
        cards += seen.length;
        await ctx.close();
      }
    }
  }
  return `${cards} cards`;
});

await r.check('BC2', 'Fan B is teal, fan A amber, fan D pink, on the name, the strip and the drawings', async () => {
  const out = [];
  for (const id of ['a', 'b', 'c', 'd']) {
    const { ctx, page } = await openStory(b, base, fan(id), {});
    const { ids } = await story(page);
    await go(page, ids.indexOf('songs'));
    const m = await measure(page);
    const disc = await page.evaluate(() => {
      const c = document.querySelector('.ck-card [data-carry="disc0"]'), g = c.getContext('2d');
      const [r, gg, bb] = g.getImageData(Math.round(c.width * 0.2), Math.round(c.height / 2), 1, 1).data;
      return `rgb(${r}, ${gg}, ${bb})`;
    });
    const want = hex(COLOURS[id]);
    assert(m.colour === want && m.done === want && disc === want, `fan ${id}: name ${m.colour}, strip ${m.done}, disc ${disc}, not ${want}`);
    out.push(`${id} ${COLOURS[id]}`);
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BC3', 'A thin list gets a short story: fan C has 10 cards and its strip, counter and plates say so, each card headed in plain words with its song under them', async () => {
  const { ctx, page } = await openStory(b, base, fan('c'), {});
  const { ids } = await story(page);
  assert(JSON.stringify(ids) === JSON.stringify(['nights', 'first', 'hours', 'songs', 'segues', 'versions', 'rarest', 'where', 'missed', 'card']), 'fan C reads ' + ids.join(','));
  const first = await measure(page);
  assert(first.strip.length === 10 && first.counter === 'Set I · 1 of 10', `strip ${first.strip.length}, counter ${first.counter}`);
  assert(first.name === 'Your nights' && first.song === '\u266A Home Again', `${first.name} / ${first.song}`);
  await go(page, 3);
  const songs = await measure(page);
  assert(songs.name === 'Your top song' && songs.song === '\u266A Sound One', `fan C has no song that follows them: ${songs.name} / ${songs.song}`);
  await start(page, 4);
  await page.waitForSelector('.ck-plate', { timeout: 2000 });
  const plate = await page.evaluate(() => document.querySelector('.ck-plate').textContent);
  await settle(page);
  assert(plate === 'Set IISegues you heard>Songs turned around>Your rarest night', 'the Set II plate reads ' + plate);
  const set2 = await measure(page);
  assert(set2.counter === 'Set II · 5 of 10' && set2.strip.filter((c) => c === 'done').length === 4, `${set2.counter}, ${set2.strip}`);
  const hours = await page.evaluate(() => window.__hub.view('biscuits-cracked').F.cards.hours.days);
  assert(hours < 1, 'fan C has more than one day of music: ' + hours);
  await ctx.close();
  return `${ids.length} cards`;
});

await r.check('BC4', 'Every segue carries the name, the figure and its pair’s pieces; five frames of each hold still without an error, forwards and back', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), {});
  r.setPage(page);
  const { ids } = await story(page);
  let held = 0;
  for (const [a, z, p, q] of CARRIES) {
    for (const [from, to, want] of [[a, z, q], [z, a, p]]) {
      await go(page, ids.indexOf(from));
      await start(page, ids.indexOf(to));
      const vt = await segueStarted(page);
      const named = vt.names.filter((n) => n !== 'root');
      assert(JSON.stringify(named) === JSON.stringify(['ck-carry', 'ck-figure', 'ck-name', 'ck-stage']), `${from} > ${to} names ${vt.names}`);
      assert(vt.carry === want, `${from} > ${to} carries ${vt.carry}, not ${want}`);
      for (const t of FRAMES) {
        await holdAt(page, t);
        const ok = await page.evaluate(() => document.getAnimations().every((x) => x.playState === 'paused'));
        assert(ok, `${from} > ${to} did not hold at ${t} ms`);
        held++;
      }
      await release(page);
      await settle(page);
      assert((await story(page)).at === ids.indexOf(to), `${from} > ${to} did not land`);
    }
  }
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${held} frames of ${CARRIES.length * 2} segues`;
});

await r.check('BC5', 'A segue takes one beat and a stop two bars of four; a pair missing its piece carries the whole drawing; a tap during a stop skips it', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), {});
  const { ids } = await story(page);
  const timed = async (j) => { const t0 = Date.now(); await go(page, j); return Date.now() - t0; };
  const segue = await timed(1);
  assert(segue >= 480 && segue < 900, `a segue took ${segue} ms`);
  await go(page, ids.indexOf('songs'));
  const stop = await timed(ids.indexOf('segues'));
  assert(stop >= 1950 && stop < 2600, `a stop took ${stop} ms`);
  // Going back across a set break shows the plate of the set being entered.
  const t1 = Date.now();
  await start(page, ids.indexOf('songs'));
  await page.waitForSelector('.ck-plate', { timeout: 2000 });
  const entered = await page.evaluate(() => document.querySelector('.ck-plate b').textContent);
  await settle(page);
  const back = Date.now() - t1;
  assert(entered === 'Set I', 'going back showed the plate of ' + entered);
  assert(back >= 1950 && back < 2600, `a stop going back took ${back} ms`);
  await start(page, ids.indexOf('segues'));
  await page.waitForSelector('.ck-plate', { timeout: 2000 });
  await sleep(150);
  const t0 = Date.now();
  await page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').player.go(99));
  await settle(page);
  const skipped = Date.now() - t0;
  assert(skipped < 700, `a skipped stop took ${skipped} ms more`);
  // Home and End are not neighbours: the standard segue carries the drawing row.
  await go(page, ids.indexOf('first'));
  await start(page, ids.indexOf('songs'));
  const std = await segueStarted(page);
  await settle(page);
  assert(std.carry === 'ck-art', 'a pair that is not neighbours carried ' + std.carry);
  await ctx.close();
  return `segue ${segue} ms, stop ${stop} ms, back ${back} ms, skipped ${skipped} ms`;
});

await r.check('BC6', 'With reduced motion no view transition starts, every hand-off is one 125 ms cross-fade, and nothing changes position between two frames', async () => {
  const { ctx, page } = await openStory(b, base, fan('b'), { reducedMotion: 'reduce' });
  await page.evaluate(() => {
    window.__vt = 0;
    const real = document.startViewTransition.bind(document);
    document.startViewTransition = (fn) => { window.__vt++; return real(fn); };
  });
  const { ids } = await story(page);
  const shifts = [];
  for (let i = 1; i < ids.length; i++) {
    await start(page, i);
    const frames = await page.evaluate(() => new Promise((done) => {
      const anims = document.getAnimations();
      const where = () => [...document.querySelectorAll('.ck-card .ck-name, .ck-card .ck-figure, .ck-card .ck-art, .ck-card .ck-lines')].map((n) => {
        const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',');
      });
      anims.forEach((a) => { a.pause(); a.currentTime = 10; });
      const one = where();
      anims.forEach((a) => { a.currentTime = 100; });
      requestAnimationFrame(() => {
        const two = where();
        anims.forEach((a) => a.play());
        done({ one, two, n: anims.length, keys: anims.map((a) => Object.keys(a.effect.getKeyframes()[0]).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k))),
          ms: anims.map((a) => a.effect.getTiming().duration) });
      });
    }));
    await settle(page);
    assert(frames.n === 1 && frames.ms[0] === 125 && JSON.stringify(frames.keys[0]) === '["opacity"]', `hand-off ${i}: ${JSON.stringify(frames)}`);
    if (JSON.stringify(frames.one) !== JSON.stringify(frames.two)) shifts.push(i);
  }
  assert(!shifts.length, 'something moved during the cross-fade into card ' + shifts.join(', '));
  const vt = await page.evaluate(() => window.__vt);
  assert(vt === 0, `${vt} view transitions started`);
  assert(!(await page.locator('.ck-plate').count()), 'a plate showed under reduced motion');
  await ctx.close();
  return `${ids.length - 1} cross-fades`;
});

await r.check('BC7', 'Tap right for next and left for back, swipe, arrows, Space to pause, Home and End; the link on the night you missed opens that show and does not advance', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), { reducedMotion: 'reduce' });
  const { ids } = await story(page);
  const box = await page.locator('.ck-stage').boundingBox();
  // A hand-off the page started itself: wait for it to land.
  const at = async () => {
    await sleep(30);
    await page.waitForFunction(() => !window.HUB.hub.instance('biscuits-cracked')?.player.busy(), null, { timeout: 3000 });
    return (await story(page)).at;
  };
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  assert(await at() === 1, 'a tap on the right did not go next');
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height / 2);
  assert(await at() === 0, 'a tap on the left did not go back');
  await page.mouse.click(box.x + box.width * 0.1, box.y + box.height / 2);
  assert(await at() === 0, 'the first card went back');
  await page.keyboard.press('ArrowRight'); assert(await at() === 1, 'ArrowRight');
  // Space pauses and plays the story, as it does a video; it does not move it.
  const paused = () => page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').clock.state().paused);
  const was = await paused();
  await page.keyboard.press('Space'); assert(await at() === 1 && (await paused()) === !was, 'Space did not pause or play');
  await page.keyboard.press('Space'); assert(await at() === 1 && (await paused()) === was, 'Space twice');
  await page.keyboard.press('ArrowLeft'); assert(await at() === 0, 'ArrowLeft');
  await page.keyboard.press('End'); assert(await at() === ids.length - 1, 'End');
  await page.keyboard.press('ArrowRight'); assert(await at() === ids.length - 1, 'the last card went on');
  await page.keyboard.press('Home'); assert(await at() === 0, 'Home');
  await page.mouse.move(box.x + box.width * 0.7, box.y + 300);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.3, box.y + 300, { steps: 4 }); await page.mouse.up();
  assert(await at() === 1, 'a swipe left did not go next');
  await page.mouse.move(box.x + box.width * 0.3, box.y + 300);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.7, box.y + 300, { steps: 4 }); await page.mouse.up();
  assert(await at() === 0, 'a swipe right did not go back');
  await page.locator('.ck-step[aria-label="Next"]').click();
  assert(await at() === 1, 'the Next button');
  await page.keyboard.press('End');
  assert(await at() === ids.length - 1, 'End');
  await page.keyboard.press('ArrowLeft');
  assert(await at() === ids.indexOf('missed'), 'back from the Photograph to the night you missed');
  const like = await page.evaluate(() => window.__hub.view('biscuits-cracked').F.cards.missed.like.i);
  await page.locator('.ck-link').click();
  await sleep(300);
  const after = await page.evaluate(() => ({ view: window.__hub.active(), show: window.__hub.state().show }));
  assert(after.view === 'one-show' && after.show === like, 'Open that show went to ' + JSON.stringify(after));
  await ctx.close();
});

await r.check('BC11', 'Under the last card, See your nights in Every show opens the clock with only the fan’s nights lit, and they stay lit', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), {});
  const link = page.locator('.ck-clock');
  assert(!(await link.isVisible()), 'the way into the clock shows before the story is done');
  const { ids } = await story(page);
  await go(page, ids.length - 1);
  assert(await link.isVisible(), 'the way into the clock is missing under the last card');
  await go(page, 0);
  assert(await link.isVisible(), 'going back hid the way into the clock');
  const mine = await page.evaluate(() => window.__hub.view('biscuits-cracked').nights.map((s) => s.i).sort((p, q) => p - q));
  await link.click();
  await sleep(1500);
  const after = await page.evaluate(() => {
    const v = window.__hub.view('every-show');
    return { view: window.__hub.active(), layout: v && v.layout, lit: v && v.lit ? [...v.lit].sort((p, q) => p - q) : null };
  });
  assert(after.view === 'every-show' && after.layout === 'clock', 'went to ' + JSON.stringify({ view: after.view, layout: after.layout }));
  assert(JSON.stringify(after.lit) === JSON.stringify(mine), `lit ${after.lit && after.lit.length} nights, the fan marked ${mine.length}`);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  assert(!outside(log).length, 'asked another host: ' + outside(log).slice(0, 2).join(', '));
  await ctx.close();
  return `${mine.length} nights lit`;
});

await r.check('BC8', 'With no marked night the page opens on its shows step, Crack it waits for a show, and no card is drawn', async () => {
  const { ctx, page } = await openStory(b, base, null, {});
  const said = await page.evaluate(() => ({ ramp: !!document.querySelector('#biscuits-cracked .ck-ramp #ck-paste'), cards: document.querySelectorAll('.ck-card').length,
    crack: document.querySelector('#biscuits-cracked .ck-crack')?.disabled }));
  assert(said.ramp && !said.cards && said.crack === true, JSON.stringify(said));
  await ctx.close();
});

await r.check('BC9', 'Leaving the story mid-stop and coming back opens it on its first card, with nothing stored', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('d'), {});
  const before = await page.evaluate(() => JSON.stringify(localStorage));
  const { ids } = await story(page);
  await go(page, ids.indexOf('songs'));
  await start(page, ids.indexOf('songs') + 1);
  await sleep(200);
  await page.evaluate(() => window.__hub.open('home'));
  await sleep(2300);
  await page.evaluate(() => window.__hub.open('biscuits-cracked'));
  await sleep(300);
  const s = await story(page);
  assert(s.at === 0 && !s.busy, JSON.stringify(s));
  assert((await page.evaluate(() => JSON.stringify(localStorage))) === before, 'the story wrote to this browser’s storage');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${ids.length} cards for fan D`;
});

await r.check('BC10', 'A resize during a stop lands the next card at the new size', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), {});
  const { ids } = await story(page);
  await go(page, ids.indexOf('songs'));
  await start(page, ids.indexOf('segues'));
  await page.waitForSelector('.ck-plate', { timeout: 2000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate((id) => window.HUB.hub.instance(id).resize(), VIEW);
  await settle(page);
  const m = await measure(page);
  assert(m.id === 'segues' && !m.bad.length && Math.abs(m.u - 1) < 0.01, `${m.id} at u = ${m.u}: ${m.bad.slice(0, 4).join('; ')}`);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `u = ${m.u}`;
});

await r.check('BC12', 'The night you missed and the Photograph meet in a camera flash: the paper colour up in a tick and down in a beat, both ways, with no view transition', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), {});
  await page.evaluate(() => {
    window.__vt = 0;
    const real = document.startViewTransition.bind(document);
    document.startViewTransition = (fn) => { window.__vt++; return real(fn); };
  });
  const { ids } = await story(page);
  assert(ids[ids.length - 1] === 'card' && ids[ids.length - 2] === 'missed', 'the story ends ' + ids.slice(-2).join(', '));
  await go(page, ids.indexOf('missed'));
  const out = [];
  for (const [from, to] of [['missed', 'card'], ['card', 'missed']]) {
    const t0 = Date.now();
    await start(page, ids.indexOf(to));
    await page.waitForSelector('.ck-flash', { timeout: 1000 });
    const paper = await page.evaluate(() => ({ bg: getComputedStyle(document.querySelector('.ck-flash')).backgroundColor, now: getComputedStyle(document.documentElement).getPropertyValue('--now').trim(),
      ms: document.getAnimations().map((a) => a.effect.getTiming().duration) }));
    await settle(page);
    const ms = Date.now() - t0;
    assert(paper.bg === hex(paper.now), `${from} > ${to}: the flash is ${paper.bg}, not the paper ${paper.now}`);
    assert(paper.ms.includes(125), `${from} > ${to}: the flash came up over ${paper.ms}`);
    assert(ms >= 600 && ms < 1100, `${from} > ${to} took ${ms} ms`);
    assert((await story(page)).at === ids.indexOf(to), `${from} > ${to} did not land`);
    assert(!(await page.locator('.ck-flash').count()), `${from} > ${to} left the flash on the stage`);
    out.push(`${from} > ${to} ${ms} ms`);
  }
  assert((await page.evaluate(() => window.__vt)) === 0, 'the flash started a view transition');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return out.join(', ');
});

await r.check('BC13', 'The Photograph is drawn in four shapes at their full sizes, each with the credit, the invitation and the general address, and the story shape keeps clear of the buttons', async () => {
  const out = [];
  for (const id of ['a', 'c']) {
    const { ctx, page } = await openStory(b, base, fan(id), {});
    const got = await page.evaluate(() => {
      const v = window.__hub.view('biscuits-cracked'), P = window.HUB.crackedPhoto;
      return P.ORDER.map((shape) => {
        const said = [], real = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (text, x, y) { said.push([String(text), y]); return real.call(this, text, x, y); };
        try {
          const c = P.picture(v.k, v.F, shape);
          return { shape, w: c.width, h: c.height, said };
        } finally {
          CanvasRenderingContext2D.prototype.fillText = real;
        }
      });
    });
    const SIZES = { story: [1080, 1920], feed: [1080, 1350], square: [1080, 1080], link: [1200, 630] };
    for (const p of got) {
      const words = p.said.map(([t]) => t);
      assert(p.w === SIZES[p.shape][0] && p.h === SIZES[p.shape][1], `fan ${id} ${p.shape} is ${p.w} by ${p.h}`);
      for (const want of ['Setlist data from the Biscuits Internet Project', '(discobiscuits.net)', 'Crack yours', 'basis-for-a-database.up.railway.app/cracked']) {
        assert(words.includes(want), `fan ${id} ${p.shape} does not say "${want}"`);
      }
      assert(!words.some((t) => t.includes('#')), `fan ${id} ${p.shape} prints an address with a fragment`);
      if (p.shape === 'story') {
        const out = p.said.filter(([, y]) => y < 90 || y > 583);
        assert(!out.length, `fan ${id}: the story picture writes under the buttons: ${out.map(([t]) => t).join(', ')}`);
      }
    }
    out.push(`fan ${id} ${got.map((p) => `${p.shape} ${p.w}x${p.h}`).join(', ')}`);
    await ctx.close();
  }
  return out.join('; ');
});

await r.check('BC14', 'Sharing is silent: Share hands the phone’s sheet one picture and the general address, Save downloads it, a desk copies it, and none of it asks any host for anything or moves the story', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { phone: true });
  const { ids } = await story(page);
  await page.evaluate((i) => window.HUB.hub.instance('biscuits-cracked').player.show(i), ids.length - 1);
  await page.evaluate(() => {
    window.__shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => {
      const f = d.files[0], bmp = await createImageBitmap(f);
      window.__shared.push({ n: d.files.length, name: f.name, type: f.type, w: bmp.width, h: bmp.height, title: d.title, text: d.text, url: d.url || null });
    } });
  });
  const before = log.requests.length, hash = await page.evaluate(() => location.hash);
  const share = async () => {
    const n = await page.evaluate(() => window.__shared.length);
    await page.locator('.ck-share').click();
    await page.waitForFunction((k) => window.__shared.length > k, n, { timeout: 5000 });
    return page.evaluate(() => window.__shared[window.__shared.length - 1]);
  };
  const story1 = await share();
  assert(story1.n === 1 && story1.type === 'image/png' && story1.w === 1080 && story1.h === 1920 && story1.name === 'bisco-cracked-story.png', JSON.stringify(story1));
  assert(story1.text === `Crack yours: ${base}/cracked` && !story1.url, 'the share carries ' + JSON.stringify(story1));
  await page.locator('.ck-chip[data-shape="square"]').click();
  const square = await share();
  assert(square.w === 1080 && square.h === 1080 && square.name === 'bisco-cracked-square.png', JSON.stringify(square));
  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('.ck-save').click()]);
  assert(saved.suggestedFilename() === 'bisco-cracked-square.png', 'saved ' + saved.suggestedFilename());
  // A desk: no share sheet for files, so the picture is copied; with no clipboard either, it is saved.
  await page.evaluate(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (items) => { window.__copied.push(items.flatMap((i) => i.types)); } } });
  });
  await page.locator('.ck-chip[data-shape="link"]').click();
  await page.locator('.ck-share').click();
  await page.waitForFunction(() => window.__copied.length === 1, null, { timeout: 5000 });
  assert(JSON.stringify(await page.evaluate(() => window.__copied[0])) === '["image/png"]', 'copied ' + JSON.stringify(await page.evaluate(() => window.__copied)));
  assert((await page.locator('.ck-said').textContent()) === 'Picture copied.', 'the card said ' + (await page.locator('.ck-said').textContent()));
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
  const [fallback] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('.ck-share').click()]);
  assert(fallback.suggestedFilename() === 'bisco-cracked-link.png', 'the fallback saved ' + fallback.suggestedFilename());
  const asked = log.requests.slice(before).filter((u) => !u.startsWith('blob:') && !u.startsWith('data:'));
  assert(!asked.length, 'sharing asked for ' + asked.slice(0, 3).join(', '));
  assert((await page.evaluate(() => location.hash)) === hash, 'sharing changed the address');
  assert((await story(page)).at === ids.length - 1, 'pressing the buttons moved the story');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return 'story, square, saved, copied, saved';
});

await r.check('BC15', 'The shared address /cracked opens Bisco Cracked at the site’s own address, on its shows step for a reader with none marked, and the site’s own page opens home', async () => {
  const built = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'the-long-segue.html'), 'utf8');
  const landing = wrapPage(built, { landing: 'cracked' });
  const ctx = await b.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(base + '/cracked', (q) => q.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: landing }));
  await page.goto(base + '/cracked', { waitUntil: 'load' });
  await page.waitForFunction((id) => window.__hub && window.__hub.ready && window.__hub.active() === id, VIEW, { timeout: 20000 });
  const at = await page.evaluate(() => [location.pathname, location.hash]);
  assert(at[0] === '/' && at[1] === '#' + VIEW, 'the landing left the address at ' + at.join(''));
  assert(await page.locator('#' + VIEW).count(), 'the story is not on the page');
  assert(await page.locator(`#${VIEW} .ck-ramp #ck-paste`).count(), 'a reader with no marked shows did not land on the shows step');
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  assert((await page.evaluate(() => location.hash)) === '' && (await page.evaluate(() => window.__hub.active())) !== VIEW, 'the site page opened the story');
  assert(!errors.length, errors.slice(0, 2).join('; '));
  await ctx.close();
  return at.join('');
});

await r.check('BC16', 'Who was on drums, for a fan under all four line-ups, keeps every drum head’s label inside the drawing', async () => {
  const out = [];
  for (const opts of [{ phone: true }, { phone: true, short: true }, {}]) {
    const { ctx, page } = await openStory(b, base, fan('e'), opts);
    const { ids } = await story(page);
    await go(page, ids.indexOf('drums'));
    // The heads sit inside their slots, so any ink in the drawing's last column is a label cut at the edge.
    const edge = await page.evaluate(() => {
      const c = document.querySelector('.ck-stage .ck-card[data-card="drums"] .ck-art > canvas:not(.ck-piece)'), g = c.getContext('2d');
      const d = g.getImageData(c.width - 2, 0, 2, c.height).data;
      let ink = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 24) ink++;
      return ink;
    });
    const heads = await page.evaluate(() => window.__hub.view('biscuits-cracked').F.cards.drums);
    assert(heads.eras.length + heads.stretches.length === 4, 'fan E has ' + (heads.eras.length + heads.stretches.length) + ' heads');
    assert(!edge, `${opts.phone ? (opts.short ? 'short phone' : 'phone') : 'desk'}: ${edge} px of a label at the drawing's right edge`);
    out.push(opts.phone ? (opts.short ? 'short phone' : 'phone') : 'desk');
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BC17', 'On a phone the page’s feedback button keeps off the story’s cards, and comes back once the story is left; on a desk it stays', async () => {
  const shown = (page) => page.evaluate(() => { const x = document.querySelector('.fb-open'); return !!x && x.getClientRects().length > 0; });
  const phone = await openStory(b, base, fan('a'), { phone: true });
  assert(!(await shown(phone.page)), 'the feedback button shows over the phone card');
  await phone.page.evaluate(() => { location.hash = ''; });
  await phone.page.waitForFunction((id) => window.__hub.active() !== id, VIEW, { timeout: 5000 });
  assert(await shown(phone.page), 'the feedback button did not come back after the story');
  await phone.ctx.close();
  const desk = await openStory(b, base, fan('a'), {});
  assert(await shown(desk.page), 'the feedback button is gone on a desk');
  await desk.ctx.close();
});

await r.check('BC18', 'The card-made event fires once reaching the Photograph, not again on every return to it', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), { phone: true });
  await spyVisits(page);
  const { ids } = await story(page);
  await showCard(page, 1);
  assert(!(await events(page)).includes('cracked/made'), 'the event fired before the Photograph');
  await showCard(page, ids.length - 1);
  let made = (await events(page)).filter((e) => e === 'cracked/made');
  assert(made.length === 1, 'reaching the Photograph did not fire the event exactly once: ' + JSON.stringify(made));
  await showCard(page, ids.length - 2);
  await showCard(page, ids.length - 1);
  made = (await events(page)).filter((e) => e === 'cracked/made');
  assert(made.length === 1, 'leaving and returning to the Photograph fired the event again: ' + JSON.stringify(made));
  await ctx.close();
  return 'fired once';
});

await r.check('BC19', 'The share event fires on a shared, saved or copied picture, never on a closed sheet or a failed draw', async () => {
  const { ctx, page } = await openStory(b, base, fan('b'), { phone: true });
  const { ids } = await story(page);
  await showCard(page, ids.length - 1);
  await spyVisits(page);
  await page.evaluate(() => {
    window.__shared = [];
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (d) => !!(d && d.files && d.files.length) });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared.push(d); } });
  });
  await page.locator('.ck-share').click();
  await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 5000 });
  let shared = (await events(page)).filter((e) => e === 'cracked/shared');
  assert(shared.length === 1, 'a share did not fire the event exactly once: ' + JSON.stringify(shared));

  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('.ck-save').click()]);
  assert(saved.suggestedFilename(), 'save did not download');
  shared = (await events(page)).filter((e) => e === 'cracked/shared');
  assert(shared.length === 2, 'a save did not also fire the event: ' + JSON.stringify(shared));

  // A reader closing the share sheet without sharing must not fire the event.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__shared.push(d); throw new DOMException('closed', 'AbortError'); } });
  });
  await page.locator('.ck-share').click();
  await page.waitForFunction(() => window.__shared.length === 2, null, { timeout: 5000 });
  await sleep(200);
  shared = (await events(page)).filter((e) => e === 'cracked/shared');
  assert(shared.length === 2, 'a closed share sheet fired the event: ' + JSON.stringify(shared));

  // A draw that fails (no blob) must not fire the event.
  await page.evaluate(() => { window.__origToBlob = HTMLCanvasElement.prototype.toBlob; HTMLCanvasElement.prototype.toBlob = function (cb) { cb(null); }; });
  await page.locator('.ck-chip[data-shape="square"]').click();
  await page.locator('.ck-share').click();
  await page.waitForFunction(() => document.querySelector('.ck-said').textContent === 'The picture could not be made in this browser.', null, { timeout: 5000 });
  shared = (await events(page)).filter((e) => e === 'cracked/shared');
  assert(shared.length === 2, 'a failed draw fired the event: ' + JSON.stringify(shared));
  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = window.__origToBlob; });
  await ctx.close();
  return 'shared, saved, closed sheet and failed draw ignored';
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
