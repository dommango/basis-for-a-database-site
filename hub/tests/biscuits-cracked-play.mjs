// Acceptance checks for Bisco Cracked playing itself: BP1 to BP13, on the five invented sample fans.
// Usage: node tests/biscuits-cracked-play.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:biscuits-cracked-play
//
// The story asks no host for anything while it plays, so nothing here is mocked. Long stretches are driven
// with the clock's own seek rather than wall time, except BP1, which lets every fan's story run to its end.
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { FANS, VIEW, openStory, story, go, showCard } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser();
const fan = (id) => FANS.find((f) => f.id === id);
const PLAY = { play: true, phone: true };
const COUNTING = ['nights', 'hours', 'segues', 'bustOuts', 'versions', 'drums', 'where'];

const clockState = (page) => page.evaluate((id) => window.HUB.hub.instance(id).clock.state(), VIEW);
const clockDo = (page, what, ...args) => page.evaluate(([id, w, a]) => window.HUB.hub.instance(id).clock[w](...a), [VIEW, what, args]);
const landed = (page) => page.waitForFunction((id) => !window.HUB.hub.instance(id).player.busy(), VIEW, { timeout: 5000 });

// Every go the story makes, with the card's clock and dwell at that moment, and when each card came up.
function watch() {
  const inst = window.HUB.hub.instance('biscuits-cracked'), go = inst.player.go;
  const log = window.__ckGo = [];
  let ct = -1, since = performance.now();
  inst.player.go = (j) => {
    const s = inst.clock.state();
    log.push({ from: inst.player.at(), to: j, ct: s.ct, dwell: s.dwell, wall: performance.now() - since, id: inst.player.card().id });
    return go(j);
  };
  const tick = () => {
    const s = inst.clock.state();
    if (s.ct < ct) since = performance.now() - s.ct;
    ct = s.ct;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// The card on the stage as it is drawn: each canvas of its drawing, its figure, its lines' inline styles, its strip.
const look = (page) => page.evaluate(() => {
  const card = [...document.querySelectorAll('.ck-stage .ck-card')].pop(), q = (sel) => card.querySelector(sel);
  return {
    id: card.dataset.card,
    canvases: [...card.querySelectorAll('.ck-art canvas')].map((c) => c.toDataURL()),
    carry: [...card.querySelectorAll('.ck-art canvas')].map((c) => c.dataset.carry || ''),
    figure: q('.ck-figure') ? q('.ck-figure').textContent : null,
    big: q('.ck-figure .ck-n') ? q('.ck-figure .ck-n').textContent : null,
    stats: [...card.querySelectorAll('.ck-figure [data-n]')].map((x) => x.textContent),
    lines: [...(q('.ck-lines') || { children: [] }).children].map((n) => n.style.opacity + '|' + n.style.transform),
    fill: card.querySelector('.ck-strip i.now') ? card.querySelector('.ck-strip i.now').style.getPropertyValue('--p') : null,
  };
});
const num = (s) => parseFloat(String(s).replace(/[^0-9.]/g, ''));

await r.check('BP1', 'Untouched, the story reaches the Photograph by itself, in card order, with no page error, for every sample fan (and for one with reduced motion)', async () => {
  const runs = [...FANS.map((f) => [f, 'no-preference']), [fan('c'), 'reduce']];
  const out = await Promise.all(runs.map(async ([f, reducedMotion]) => {
    const { ctx, page, log } = await openStory(b, base, f, { ...PLAY, reducedMotion });
    await page.evaluate(watch);
    const t0 = Date.now();
    await page.waitForFunction((id) => { const i = window.HUB.hub.instance(id); return i.clock.state().ended && !i.player.busy(); }, VIEW, { timeout: 150000, polling: 500 });
    const secs = (Date.now() - t0) / 1000;
    const gos = await page.evaluate(() => window.__ckGo), { ids, at } = await story(page);
    const where = `fan ${f.id}${reducedMotion === 'reduce' ? ' calm' : ''}`;
    assert(at === ids.length - 1 && ids[at] === 'card', `${where} stopped on ${ids[at]}`);
    assert(gos.length === ids.length - 1 && gos.every((g, i) => g.from === i && g.to === i + 1 && g.id === ids[i]), `${where} went ${JSON.stringify(gos.map((g) => [g.from, g.to]))}`);
    assert(gos.every((g) => g.ct >= g.dwell && g.ct - g.dwell < 150), `${where}: a card moved on at ${JSON.stringify(gos.map((g) => Math.round(g.ct - g.dwell)))} ms past its dwell`);
    assert(!log.errors.length, `${where}: ${log.errors.slice(0, 2).join('; ')}`);
    await ctx.close();
    return `${f.id}${reducedMotion === 'reduce' ? ' calm' : ''} ${ids.length} cards ${secs.toFixed(0)} s`;
  }));
  return out.join(', ');
});

await r.check('BP2', 'A card stays on screen for its dwell, within 150 ms: whole cards in real time, and the long ones from a seek', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), PLAY);
  await page.evaluate(watch);
  await clockDo(page, 'again');
  await page.waitForFunction(() => window.__ckGo.length >= 2, null, { timeout: 20000 });
  const whole = (await page.evaluate(() => window.__ckGo)).slice(1, 2);
  for (const g of whole) assert(Math.abs(g.wall - g.dwell) < 150, `card ${g.id} was up ${Math.round(g.wall)} ms for a ${g.dwell} ms dwell`);
  const { ids } = await story(page);
  const out = [];
  for (const id of ['segues', 'bustOuts', 'where']) {
    const i = ids.indexOf(id);
    if (i < 0) continue;
    await go(page, i);
    await landed(page);
    const s = await clockState(page), t0 = await page.evaluate(() => window.__ckGo.length);
    await page.evaluate(([v, ms]) => { window.__ckSeek = performance.now(); window.HUB.hub.instance(v).clock.seek(ms); }, [VIEW, s.dwell - 1000]);
    await page.waitForFunction((n) => window.__ckGo.length > n, t0, { timeout: 5000 });
    const took = await page.evaluate(() => performance.now() - window.__ckSeek);
    assert(Math.abs(took - 1000) < 150, `${id}: the last 1,000 ms of its dwell took ${Math.round(took)} ms`);
    out.push(`${id} ${Math.round(took)} ms`);
  }
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${whole[0].id} up ${Math.round(whole[0].wall)} of ${whole[0].dwell} ms; ${out.join(', ')}`;
});

await r.check('BP3', 'Halfway through its build a counting card’s figure is between nothing and its value; at rest it is the value', async () => {
  const out = [];
  for (const f of [fan('a'), fan('b')]) {
    const { ctx, page } = await openStory(b, base, f, { phone: true });
    const { ids } = await story(page);
    for (const id of COUNTING) {
      const i = ids.indexOf(id);
      if (i < 0) continue;
      await showCard(page, i);
      const whole = await look(page);
      const B = await page.evaluate((v) => window.HUB.hub.instance(v).player.card().parts(null).build, VIEW);
      // The lit nights come on over the second half of the nights card's build, so its count is read three quarters in.
      await clockDo(page, 'seek', 250 + B * (id === 'nights' ? 0.75 : 0.5));
      const mid = await look(page);
      const pairs = id === 'versions' ? whole.stats.map((s, k) => [num(mid.stats[k]), num(s)]) : [[num(mid.big), num(whole.big)]];
      assert(pairs.some(([m, w]) => w > 1) , `fan ${f.id} ${id}: nothing to count in ${JSON.stringify(pairs)}`);
      for (const [m, w] of pairs) if (w > 1) assert(m > 0 && m < w, `fan ${f.id} ${id}: ${m} halfway to ${w}`);
      await clockDo(page, 'seek', null);
      const rest = await look(page);
      assert(rest.figure === whole.figure, `fan ${f.id} ${id}: at rest "${rest.figure}", not "${whole.figure}"`);
      out.push(`${f.id}.${id} ${pairs.map((p) => p.join('/')).join(' ')}`);
    }
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BP4', 'At rest every card’s drawing is pixel for pixel the card built without its clock ever running', async () => {
  let n = 0;
  for (const f of FANS) {
    const { ctx, page } = await openStory(b, base, f, { phone: true });
    const { ids } = await story(page);
    for (let i = 0; i < ids.length; i++) {
      await showCard(page, i);
      const B = await page.evaluate((v) => window.HUB.hub.instance(v).player.card().parts(null).build, VIEW);
      await clockDo(page, 'seek', 250 + B / 3);
      await clockDo(page, 'seek', null);
      const rest = await look(page);
      const fresh = await page.evaluate((id) => {
        const v = window.__hub.view(id), stage = document.querySelector('.ck-stage'), at = window.HUB.hub.instance(id).player.at();
        const c = window.HUB.crackedCards.build(v.k, v.F, v.ids[at], { u: v.size.u, height: v.size.height, you: v.you, ids: v.ids });
        c.root.style.visibility = 'hidden';
        stage.append(c.root);
        c.draw();
        const got = [...c.root.querySelectorAll('.ck-art canvas')].map((x) => x.toDataURL());
        c.root.remove();
        return got;
      }, VIEW);
      assert(fresh.length === rest.canvases.length, `fan ${f.id} ${ids[i]}: ${rest.canvases.length} canvases, a fresh card has ${fresh.length}`);
      fresh.forEach((d, k) => assert(d === rest.canvases[k], `fan ${f.id} ${ids[i]}: canvas ${k} (${rest.carry[k] || 'drawing'}) differs at rest`));
      assert(rest.lines.every((s) => s === '|'), `fan ${f.id} ${ids[i]}: a line keeps an inline style at rest: ${rest.lines.join(', ')}`);
      n++;
    }
    await ctx.close();
  }
  return `${n} cards`;
});

await r.check('BP5', 'The strip’s current segment fills through a dwell, and has no fill of its own at rest or on the Photograph', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), PLAY);
  await clockDo(page, 'again');
  await sleep(800);
  const a = num((await look(page)).fill);
  await sleep(800);
  const c = num((await look(page)).fill);
  assert(a > 0 && c > a && c < 1, `--p went ${a} then ${c}`);
  await clockDo(page, 'pause');
  await clockDo(page, 'seek', null);
  const rest = (await look(page)).fill;
  assert(rest === '', `--p at rest is "${rest}"`);
  const { ids } = await story(page);
  await go(page, ids.length - 1);
  const last = (await look(page)).fill;
  assert(last === '', `--p on the Photograph is "${last}"`);
  await ctx.close();
  return `${a.toFixed(2)} → ${c.toFixed(2)}`;
});

await r.check('BP6', 'The pause button, Space and a 300 ms press each stop the clock and play on from the same time; a 100 ms press is a tap and a slow 300 ms drag a swipe', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), PLAY);
  const box = await page.locator('.ck-stage').boundingBox();
  const px = box.x + box.width * 0.8, py = box.y + box.height * 0.55;
  const held = async (how, stop, play) => {
    await clockDo(page, 'again');
    await sleep(400);
    await stop();
    const s1 = await clockState(page);
    await sleep(600);
    const s2 = await clockState(page);
    assert(!s1.playing && Math.abs(s2.ct - s1.ct) < 1, `${how}: the clock ran from ${s1.ct} to ${s2.ct}`);
    await play();
    await sleep(400);
    const s3 = await clockState(page);
    assert(s3.playing && s3.ct > s2.ct + 200 && s3.ct < s2.ct + 650, `${how}: played on from ${s2.ct} to ${s3.ct}`);
    assert((await story(page)).at === 0, `${how} moved the story`);
  };
  const button = () => page.locator('.ck-stage .ck-card:last-child .ck-pp').click();
  await held('the pause button', async () => {
    await button();
    assert(await page.locator('.ck-stage .ck-card:last-child .ck-pp').getAttribute('aria-label') === 'Play', 'the button does not say Play');
  }, button);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await held('Space', () => page.keyboard.press('Space'), () => page.keyboard.press('Space'));
  await page.mouse.move(px, py);
  await held('a 300 ms press', async () => { await page.mouse.down(); await sleep(300); }, () => page.mouse.up());
  await page.mouse.down(); await sleep(100); await page.mouse.up();
  await landed(page);
  assert((await story(page)).at === 1, 'a 100 ms press did not go next');
  await page.mouse.move(px, py);
  await page.mouse.down();
  for (let k = 1; k <= 6; k++) { await sleep(50); await page.mouse.move(px - 20 * k, py); }
  await page.mouse.up();
  await landed(page);
  assert((await story(page)).at === 2, `a slow 300 ms drag of 120 px left did not go next (at ${(await story(page)).at})`);
  assert((await clockState(page)).playing, 'a slow drag left the story paused');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BP7', 'With reduced motion the story still moves on by itself, nothing on a card is repainted or moved during its dwell, and the hand-off is the 125 ms cross-fade', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), { ...PLAY, reducedMotion: 'reduce' });
  await page.evaluate(() => {
    window.__ckClears = 0; window.__ckFades = []; window.__ckVT = 0;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...a) { if (this.canvas.closest('.ck-stage')) window.__ckClears++; return clear.apply(this, a); };
    const anim = Element.prototype.animate;
    Element.prototype.animate = function (k, o) { if (this.matches('.ck-card')) window.__ckFades.push(o && o.duration); return anim.call(this, k, o); };
    if (document.startViewTransition) { const vt = document.startViewTransition.bind(document); document.startViewTransition = (f) => { window.__ckVT++; return vt(f); }; }
  });
  await clockDo(page, 'again');
  await sleep(300);
  await page.evaluate(() => { window.__ckClears = 0; });
  const lines = [];
  for (let k = 0; k < 6; k++) { lines.push(...(await look(page)).lines); await sleep(400); }
  const clears = await page.evaluate(() => window.__ckClears);
  assert(clears === 0, `${clears} canvas repaints during a calm dwell`);
  assert(lines.every((s) => s === '|'), 'a line moved: ' + lines.filter((s) => s !== '|').slice(0, 3).join(', '));
  const fill = (await look(page)).fill;
  assert(fill === '', `the strip creeps under reduced motion: ${fill}`);
  await page.waitForFunction((v) => window.HUB.hub.instance(v).player.at() === 1, VIEW, { timeout: 8000 });
  await landed(page);
  const fades = await page.evaluate(() => window.__ckFades), vts = await page.evaluate(() => window.__ckVT);
  assert(fades.length === 1 && fades[0] === 125 && vts === 0, `the hand-off was ${JSON.stringify(fades)} with ${vts} view transitions`);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BP8', 'When the hub stops drawing frames mid-card the card is put whole and the story carries on, on a timer', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), PLAY);
  await clockDo(page, 'again');
  await sleep(900);
  const mid = await look(page);
  assert(mid.lines.some((s) => s !== '|') || mid.fill !== '', 'the card was not building when the frames stopped');
  await page.evaluate(() => window.HUB.clock.degrade(3));
  await sleep(100);
  const whole = await look(page);
  assert(whole.lines.every((s) => s === '|') && whole.fill === '', `not whole after the frames stopped: ${whole.lines.join(', ')} fill ${whole.fill}`);
  await page.waitForFunction((v) => window.HUB.hub.instance(v).player.at() === 1, VIEW, { timeout: 8000 });
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BP9', 'A piece a segue carries is whole from the card’s first moment, and the first-show card is 1,000 ms shorter when it arrives carried', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), PLAY);
  const { ids } = await story(page);
  assert(ids[1] === 'first', 'fan A’s second card is not the first show');
  await go(page, 1);
  const carried = await clockState(page), key = await clockDo(page, 'held');
  assert(key === 'glyph', `the segue carried ${key}`);
  await clockDo(page, 'pause');
  await clockDo(page, 'seek', 0);
  const start = await look(page);
  await clockDo(page, 'seek', null);
  const rest = await look(page);
  const k = start.carry.indexOf(key);
  assert(k >= 0 && start.canvases[k] === rest.canvases[k], 'the carried piece is not whole at the card’s first moment');
  await showCard(page, 1);
  const plain = await clockState(page);
  assert(plain.dwell - carried.dwell === 1000, `The first show's dwell: ${carried.dwell} carried, ${plain.dwell} not`);
  // A carried piece among others: the rest still builds round it.
  const d = ids.indexOf('drums');
  await clockDo(page, 'resume');
  await go(page, d - 1);
  await go(page, d);
  await clockDo(page, 'pause');
  const dk = await clockDo(page, 'held');
  await clockDo(page, 'seek', 0);
  const s0 = await look(page);
  await clockDo(page, 'seek', null);
  const s1 = await look(page);
  const di = s0.carry.indexOf(dk);
  assert(dk === 'head0' && s0.canvases[di] === s1.canvases[di], `The drums card's carried ${dk} is not whole at its start`);
  assert(s0.canvases.some((c, i) => i !== di && c !== s1.canvases[i]), 'nothing else on the drums card builds');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `First show ${carried.dwell} carried, ${plain.dwell} not`;
});

await r.check('BP10', 'On the Photograph the story has ended: nothing moves on for 10 s, and the button, Play it again, goes back to the first card and plays it, even after a pause', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('c'), PLAY);
  const { ids } = await story(page);
  await go(page, ids.length - 1);
  const s = await clockState(page);
  assert(s.ended && !s.playing, 'the Photograph did not end the story: ' + JSON.stringify(s));
  await sleep(10000);
  assert((await story(page)).at === ids.length - 1, 'the story moved on from the Photograph');
  const btn = page.locator('.ck-stage .ck-card:last-child .ck-pp');
  assert(await btn.getAttribute('aria-label') === 'Play it again', 'the button says ' + await btn.getAttribute('aria-label'));
  await btn.click();
  await sleep(50);
  await landed(page);
  const after = await clockState(page);
  assert((await story(page)).at === 0 && !after.ended && after.playing, 'Play it again: ' + JSON.stringify(after));
  await go(page, ids.length - 1);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('Space');
  assert((await clockState(page)).paused, 'Space did not pause the Photograph');
  assert(await btn.getAttribute('aria-label') === 'Play it again', 'paused, the button says ' + await btn.getAttribute('aria-label'));
  await btn.click();
  await sleep(50);
  await landed(page);
  const again = await clockState(page);
  assert((await story(page)).at === 0 && !again.paused && again.playing, 'Play it again after a pause: ' + JSON.stringify(again));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BP11', 'A hidden tab stops the clock until it is back; a card brought up while the story is paused arrives at rest', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  await clockDo(page, 'again');
  const hide = (on) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  await hide(true);
  const s1 = await clockState(page);
  await sleep(700);
  const s2 = await clockState(page);
  assert(!s2.playing && Math.abs(s2.ct - s1.ct) < 1, `a hidden tab ran the clock from ${s1.ct} to ${s2.ct}`);
  await hide(false);
  await sleep(400);
  const s3 = await clockState(page);
  assert(s3.playing && s3.ct > s2.ct + 200, `back from hidden the clock is at ${s3.ct}`);
  await clockDo(page, 'pause');
  const { ids } = await story(page);
  for (const j of [1, 2, ids.indexOf('segues')]) {
    await go(page, j);
    await landed(page);
    const came = await look(page);
    await clockDo(page, 'seek', null);
    const rest = await look(page);
    assert(came.canvases.every((c, k) => c === rest.canvases[k]) && came.figure === rest.figure, `${ids[j]} came up unfinished while paused`);
  }
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BP12', 'Halfway through the drums card’s build the leading drummer’s label shows the same count as the big figure, and both reach the value at rest', async () => {
  const init = () => {
    const fill = CanvasRenderingContext2D.prototype.fillText;
    window.__drawn = [];
    CanvasRenderingContext2D.prototype.fillText = function (t, ...rest) { window.__drawn.push(String(t)); return fill.call(this, t, ...rest); };
  };
  const { ctx, page } = await openStory(b, base, fan('a'), { phone: true, init });
  const { ids } = await story(page);
  const i = ids.indexOf('drums');
  assert(i >= 0, 'fan A has no drums card: ' + ids.join(','));
  await showCard(page, i);
  const who = await page.evaluate(() => document.querySelector('.ck-stage .ck-card:last-child .ck-unit').textContent.match(/with (\S+) on drums/)[1].toUpperCase());
  const B = await page.evaluate((v) => window.HUB.hub.instance(v).player.card().parts(null).build, VIEW);
  const read = async (at) => {
    await page.evaluate(() => { window.__drawn = []; });
    await clockDo(page, 'seek', at);
    return page.evaluate((name) => {
      const d = window.__drawn, k = d.findIndex((t) => t === name || t.startsWith(name + ' '));
      const label = k < 0 ? null : d[k] === name ? d[k + 1] : d[k].slice(name.length + 1);
      return { big: document.querySelector('.ck-stage .ck-card:last-child .ck-n').textContent, label };
    }, who);
  };
  const mid = await read(250 + B * 0.5), rest = await read(null);
  assert(mid.label !== null && rest.label !== null, `no ${who} label drawn: ${JSON.stringify([mid, rest])}`);
  assert(mid.big === mid.label, `halfway the figure says ${mid.big}, ${who}'s label ${mid.label}`);
  assert(rest.big === rest.label && num(mid.big) < num(rest.big), `at rest the figure says ${rest.big}, ${who}'s label ${rest.label} (halfway ${mid.big})`);
  await ctx.close();
  return `${who} ${mid.big} halfway, ${rest.big} at rest`;
});

await r.check('BP13', 'The Photograph finishes arriving when the story plays on to it: its chips and buttons are in full view, not left faded out', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('c'), PLAY);
  const { ids } = await story(page);
  await go(page, ids.length - 1);
  await page.waitForFunction(() => [...document.querySelectorAll('.ck-stage .ck-card:last-child .ck-lines > *')].every((n) => n.style.opacity === '1'), null, { timeout: 8000 });
  assert((await clockState(page)).ended && !log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
