// Acceptance checks for Tonight's Five on the runs after Ardmore, Portland and Colorado, played end to end on a
// phone against the real game server: WR1 to WR16.
// Usage: node tests/winter-runs.mjs   (after the export and build; holds on the fixture archive too)
//
// Served as in tests/tonights-five.mjs: the site's own app, a throwaway file store, and one clock for the server,
// the store and the page that this suite moves through the runs.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browser, reporter, assert } from './harness.mjs';
import { readDist } from '../../server/static.js';
import { createApp } from '../../server/app.js';
import { createFileGameStore } from '../../server/game/store-file.js';
import { COLORADO, PORTLAND, SIXER } from '../../server/game/run.js';
import { confirmNight } from '../../server/game/nights.js';

const HOUR = 3600_000;
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const dir = await mkdtemp(join(tmpdir(), 'winter-runs-'));
const clock = { at: Date.parse('2026-12-28T17:00:00Z') };
const store = createFileGameStore({ dir, now: () => new Date(clock.at) });
const { page: html, previewPage, landings, assets } = readDist(dist);
const songs = new Set(JSON.parse(assets.get('/data.json').body.toString('utf8')).songs.map((row) => row[0]));
const quiet = { info() {}, warn() {}, error() {} };
const roomy = { limit: 1000, windowMs: 60_000 };
const app = createApp({ config: { NODE_ENV: 'test', PORT: 0 }, logger: quiet, page: html, previewPage, landings, assets,
  game: { store, songs, rateLimits: { card: roomy, five: roomy, mine: roomy, state: roomy }, now: () => clock.at } });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const b = await browser();
const r = reporter();
const phone = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [];

async function open(ctx = phone) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 4(00|23|25)/.test(m.text())) errors.push(m.text()); });
  await page.clock.setFixedTime(new Date(clock.at));
  await page.goto(`${base}/#tonights-five`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready && window.__hub.active() === 'tonights-five' && window.__hub.view('tonights-five').loaded, null, { timeout: 15000 });
  r.setPage(page);
  return page;
}
const seen = (page) => page.evaluate(() => {
  const v = window.__hub.view('tonights-five'), q = (s) => document.querySelector(`#tonights-five ${s}`);
  const text = (s) => { const n = q(s); return n && n.getClientRects().length ? n.innerText : null; };
  return { run: v.run.id, i: v.i, picks: v.five.picks, note: text('.sx-count'), lede: text('p'), swap: text('.sx-swap'), rules: q('.sx-rules').textContent, open: !q('.sx-grid').hidden, status: text('.sx-status'),
    runs: [...document.querySelectorAll('#tonights-five .sx-runs button')].map((x) => [x.textContent, x.getAttribute('aria-pressed')]), tabs: document.querySelectorAll('#tonights-five .sx-nights button').length,
    first: text('.sx-song'), result: text('.sx-last'), board: text('section[aria-label="The run so far"]'), wide: document.documentElement.scrollWidth - innerWidth };
});
const rowsOf = (page) => page.evaluate(() => window.__hub.view('tonights-five').prices.rows.map(({ title, points, rate }) => ({ title, points, rate })));
const tab = (page, i) => page.locator(`#tonights-five .sx-nights button[data-i="${i}"]`).tap();
const turn = async (page, id) => {
  await page.locator(`#tonights-five .sx-runs button[data-run="${id}"]`).tap();
  await page.waitForFunction((want) => { const v = window.__hub.view('tonights-five'); return v.run.id === want && v.loaded && v.server && v.server.run.id === want; }, id, { timeout: 5000 });
};
const pick = async (page, titles) => {
  for (const t of titles) await page.evaluate((title) => [...document.querySelectorAll('#tonights-five .sx-song')].find((n) => n.dataset.title === title).click(), t);
};
const save = async (page) => {
  await page.locator('#tonights-five .sx-save').tap();
  await page.waitForFunction(() => /^(?!Saving).+/.test(document.querySelector('#tonights-five .sx-status').textContent), null, { timeout: 5000 });
};
const played = (run, i, sets, encore = []) => confirmNight(store, run, { night: run.nights[i], text: '', sets, encore, segues: 0 }, clock.at);

let rows = [];
const points = (t) => rows.find((x) => x.title === t).points;
await r.check('WR1', 'Portland leads: three nights, all open, each song with its chance, told in Pacific time with Eastern beside it, and nothing wider than the phone', async () => {
  const page = await open(), s = await seen(page);
  rows = await rowsOf(page);
  assert(s.run === PORTLAND.id && s.i === 0 && s.tabs === 3 && s.open, JSON.stringify(s));
  assert(JSON.stringify(s.runs) === JSON.stringify([['Colorado', 'false'], ['Portland', 'true'], ['Ardmore', 'false']]), JSON.stringify(s.runs));
  assert(s.note === 'Night 1 is open for picks. Picks lock at 8:00 pm Pacific (11:00 pm Eastern) on Thursday 31 December.', s.note);
  assert(/% a night/.test(s.first), s.first);
  assert(/each of your five songs earns its points if it’s played that night\. Points run from 2 for a likely song to 12 for a long shot\./.test(s.rules) && !/half/.test(s.rules), s.rules);
  assert(rows.every((x) => x.points === Math.max(2, Math.min(12, Math.round(0.5 / x.rate)))), 'a price is off its chance');
  await tab(page, 2);
  const last = await seen(page);
  assert(last.open && /^Night 3 is open for picks\. .* on Saturday 2 January\.$/.test(last.note), last.note);
  assert(last.wide <= 0, `${last.wide}px too wide`);
  await page.close();
});

await r.check('WR15', 'With every song listed, on any run, nothing is wider than the phone, down to 320 px', async () => {
  for (const [day, id] of [['2026-12-14T20:00:00Z', SIXER.id], ['2026-12-28T17:00:00Z', PORTLAND.id]]) {
    clock.at = Date.parse(day);
    for (const width of [320, 340, 360]) {
      const ctx = await b.newContext({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true }), page = await open(ctx);
      // A title as long as the archive's longest, whichever archive this is.
      await page.evaluate(() => { const v = window.__hub.view('tonights-five'); v.pool.shown = Infinity;
        v.pool.setRows(v.prices.rows.map((x, k) => (k ? x : { ...x, title: 'The Very Hallucinogenic Song Title That Never Seems to End' }))); });
      // A phone zooms out to fit a page too wide for it, so it is the page's width against the screen's own that tells.
      const s = await seen(page), over = await page.evaluate((w) => document.documentElement.scrollWidth - w, width);
      assert(s.open && s.run === id, `${id} is not the run open for picks: ${s.run}`);
      assert(over <= 0, `${s.run} at ${width}: ${over}px too wide`);
      await ctx.close();
    }
  }
});

const T = rows.map((x) => x.title);
await r.check('WR2', 'Every night can be saved ahead of time, and the likeliest-songs fill for one night leaves out what is saved for another', async () => {
  const page = await open();
  await pick(page, T.slice(0, 5));
  await page.locator('#tonights-five .sx-name').fill('Winter Fan');
  await save(page);
  assert(/^Saved/.test((await seen(page)).status), (await seen(page)).status);
  await tab(page, 1);
  await page.evaluate(() => { const v = window.__hub.view('tonights-five'); window.HUB.registry.get('tonights-five').tries.find((t) => /fill|likeliest/i.test(t.label)).run(v); });
  const filled = (await seen(page)).picks;
  assert(filled.length === 5 && filled.every((t) => !T.slice(0, 5).includes(t)), JSON.stringify(filled));
  await save(page);
  assert(/^Saved/.test((await seen(page)).status), (await seen(page)).status);
  const kept = await store.fives(PORTLAND.id, [...PORTLAND.nights]);
  assert(kept.length === 2 && kept.every((f) => f.name === 'Winter Fan'), JSON.stringify(kept));
  await page.close();
});

await r.check('WR3', 'Once a night is played, a pick saved for a later night that it used up is named, with what it can still score, and the page still opens on the next open night; one never saved is named with no score to come', async () => {
  const small = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const drafter = await b.newContext(small), draft = await open(drafter);
  await tab(draft, 1);
  await pick(draft, [T[5]]);
  await draft.close();
  // The same player's device, copied, with a played song added to the saved five and not saved again.
  const editor = await b.newContext({ ...small, storageState: await phone.storageState() }), edit = await open(editor);
  await tab(edit, 1);
  const spare = (await seen(edit)).picks.find((t) => t !== T[5]);
  await edit.evaluate((t) => [...document.querySelectorAll('#tonights-five .sx-drop')].find((n) => n.dataset.title === t).click(), spare);
  await pick(edit, [T[0]]);
  await edit.close();
  clock.at = Date.parse(PORTLAND.starts[0]) + 4 * HOUR;
  await played(PORTLAND, 0, [[T[0], T[5]], [T[1]]], [T[2]]);
  const page = await open(), s = await seen(page);
  assert(s.i === 1 && s.open, JSON.stringify([s.i, s.note]));
  assert(s.swap === `Already played this run: ${T[5]}. Pick another song and save again, or it scores only if it’s played again that night.`, String(s.swap));
  assert(s.rules.includes('A song played earlier in the run can\'t be picked. If one you’ve already saved is played on an earlier night, swap it before the lock: left in, it scores only if it’s played again on your night. Free to play'), s.rules);
  assert(!s.picks.includes(T[5]), 'a used-up song is still picked');
  assert(s.result && s.board, 'no result or board for the scored night');
  await page.close();
  const unsaved = await seen(await open(drafter)), edited = await seen(await open(editor));
  assert(unsaved.i === 1 && unsaved.swap === `Already played this run: ${T[5]}. Pick another song and save again.`, String(unsaved.swap));
  const named = [`${T[5]}, ${T[0]}`, `${T[0]}, ${T[5]}`].map((t) => `Already played this run: ${t}. Pick other songs and save again.`);
  assert(edited.i === 1 && named.includes(edited.swap), String(edited.swap));
  await drafter.close();
  await editor.close();
});

await r.check('WR4', 'A pick played only on a later night earns nothing, and once its night is scored it is marked not played', async () => {
  // A second player whose only five, for Night 2, will hit nothing.
  const other = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), quietFan = await open(other);
  await pick(quietFan, T.slice(10, 15));
  await quietFan.locator('#tonights-five .sx-name').fill('Quiet Fan');
  await save(quietFan);
  await quietFan.close();
  clock.at = Date.parse(PORTLAND.starts[1]) + 4 * HOUR;
  await played(PORTLAND, 1, [[T[3], 'A Song Nobody Picked']]);
  const page = await open(), want = points(T[0]) + points(T[1]) + points(T[2]);
  await tab(page, 0);
  const board = page.locator('#tonights-five section[aria-label="Every five for the night"]');
  assert((await board.textContent()).includes(`${want} points`), `want ${want}: ${await board.textContent()}`);
  const missed = await board.locator('.sx-miss').allTextContents();
  assert(JSON.stringify(missed) === JSON.stringify([T[3], T[4]].map((t) => `–\u2060\u00a0${t}`)), JSON.stringify(missed));
  assert(await board.locator('.sx-hit').count() === 3, 'the songs played that night are not the three ticked');
  await page.close();

  const again = await open(other), s = await seen(again), all = await again.evaluate(() => document.querySelector('#tonights-five').textContent);
  assert(/^Night 2: none of your five came up this time/i.test(s.result) && /A hard night to call\. Night 3 is open for a fresh five\./.test(s.result) && /Run so far: no points yet/.test(s.result), s.result);
  assert(/Your run so far · no points yet after 1 night/.test(all), all);
  await tab(again, 1);
  assert(/Your five for Night 2 · none of them came up this time/i.test(await again.locator('#tonights-five section[aria-label="Every five for the night"]').innerText()), 'the night’s board');
  await other.close();
});

await r.check('WR16', 'A night with no points shares as a quiet night, its songs marked not played', async () => {
  const page = await open();
  const said = await page.evaluate(() => {
    const v = window.__hub.view('tonights-five'), words = [], g = new Proxy({ measureText: (t) => ({ width: t.length * 6 }), fillText: (t) => words.push(t) }, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {} })), set: () => true });
    window.HUB.fiveShare.draw(g, window.HUB.fiveShare.facts(v.mine.get(v.nights[1].date), 1, true, v.nights[1].setlist, v.prices, v.run.id));
    return words;
  });
  assert(said.includes('A quiet Night 2') && said.filter((t) => t === 'NOT PLAYED').length === 5, said.join(' | '));
  await page.close();
});

await r.check('WR5', 'Colorado, still to come, shows its five nights and when they open; a five for it is refused', async () => {
  const page = await open();
  await turn(page, COLORADO.id);
  const s = await seen(page);
  assert(s.tabs === 5 && !s.open && s.note === 'Night 1 in Aspen opens for picks by noon ET on Monday 4 January, or as soon as Portland’s last setlist is in. It locks at 8:00 pm Mountain (10:00 pm Eastern) on Tuesday 5 January.', s.note);
  await page.close();
});

let colorado = [];
await r.check('WR6', 'With Portland’s last setlist in, Colorado leads: its own board, songs played in Portland on offer again, at prices that count Portland', async () => {
  clock.at = Date.parse(PORTLAND.starts[2]) + 14 * HOUR;
  await played(PORTLAND, 2, [[T[6], T[7]]]);
  const page = await open(), s = await seen(page);
  colorado = await rowsOf(page);
  assert(s.run === COLORADO.id && s.i === 0 && s.open && !s.board, JSON.stringify([s.run, s.i, s.open, s.board]));
  const of = (list, t) => list.find((x) => x.title === t);
  assert(of(colorado, T[6]) && of(colorado, T[6]).rate < of(rows, T[6]).rate, 'a song just played in Portland is not less likely');
  await pick(page, [T[0], ...colorado.map((x) => x.title).filter((t) => t !== T[0]).slice(0, 4)]);
  await page.locator('#tonights-five .sx-name').fill('Winter Fan');
  await save(page);
  assert(/until 8:00 pm Mountain \(10:00 pm Eastern\) on Tuesday 5 January\.$/.test((await seen(page)).status), (await seen(page)).status);
  await tab(page, 1);
  assert(/^Night 2 in Beaver Creek is open for picks\. Picks lock at 7:00 pm Mountain/.test((await seen(page)).note), (await seen(page)).note);
  await page.close();
});

await r.check('WR7', 'Portland’s final board and Ardmore stay a press away, each at its own prices', async () => {
  const page = await open();
  await turn(page, PORTLAND.id);
  const s = await seen(page);
  assert(/The run’s final board/i.test(s.board) && /Winter Fan/.test(s.board), String(s.board));
  assert(JSON.stringify(await rowsOf(page)) === JSON.stringify(rows), 'Portland’s prices moved');
  await turn(page, 'sixer-2026');
  const ardmore = await seen(page);
  assert(ardmore.tabs === 6 && /Sixer Card points/.test(ardmore.rules) && !/from 2 for a likely|already saved/.test(ardmore.rules), JSON.stringify(ardmore));
  const card = await page.evaluate(() => window.HUB.sixer.prices(window.__hub.view('tonights-five').ctx).rows.map((x) => x.points).join());
  assert(card === (await rowsOf(page)).map((x) => x.points).join(), 'Ardmore’s prices are not the Sixer Card’s');
  await page.close();
});

await r.check('WR8', 'Picks not yet saved for one night are still there after picking for another, and after a reload', async () => {
  const page = await open(), [a, c] = colorado.slice(-2).map((x) => x.title);
  await page.evaluate(() => window.__hub.view('tonights-five').pool.showTier('reach'));
  await tab(page, 2);
  await page.evaluate((t) => { const v = window.__hub.view('tonights-five'); v.pool.setRows(v.pool.rows.filter((x) => t.includes(x.title))); v.pool.render(); }, [a, c]);
  await pick(page, [a]);
  await tab(page, 3);
  await page.evaluate((t) => { const v = window.__hub.view('tonights-five'); v.pool.setRows(v.pool.rows.filter((x) => t.includes(x.title))); v.pool.render(); }, [a, c]);
  await pick(page, [c]);
  await tab(page, 2);
  assert(JSON.stringify((await seen(page)).picks) === JSON.stringify([a]), JSON.stringify((await seen(page)).picks));
  await page.close();
  const again = await open();
  await tab(again, 3);
  assert(JSON.stringify((await seen(again)).picks) === JSON.stringify([c]), JSON.stringify((await seen(again)).picks));
  await again.close();
});

await r.check('WR9', 'Turning to another run or night while a five is being saved says which one was saved', async () => {
  const page = await open();
  let go; const held = new Promise((resolve) => { go = resolve; });
  await page.route('**/api/game/sixer/five', async (route) => { await held; await route.continue(); });
  await tab(page, 4);
  await page.evaluate(() => { const v = window.__hub.view('tonights-five'); window.HUB.registry.get('tonights-five').tries[0].run(v); });
  await page.locator('#tonights-five .sx-save').tap();
  await turn(page, PORTLAND.id);
  go();
  await page.waitForFunction(() => /^Colorado, Night 5: Saved\. .*Saturday 9 January\.$/.test(document.querySelector('#tonights-five .sx-status').textContent), null, { timeout: 5000 });
  assert((await seen(page)).run === PORTLAND.id, 'the page left the run it was turned to');
  await page.close();
});

await r.check('WR10', 'A run that can’t be reached says so and can be pressed again', async () => {
  const page = await open();
  await page.route('**/api/game/sixer?run=*', (route) => route.abort());
  await page.locator('#tonights-five .sx-runs button[data-run="portland-2026"]').tap();
  await page.waitForFunction(() => /can’t be reached right now\. Press Portland to try again\.$/.test(document.querySelector('#tonights-five .sx-count').textContent), null, { timeout: 5000 });
  await page.unroute('**/api/game/sixer?run=*');
  await turn(page, PORTLAND.id);
  assert(/setlist is in/.test((await seen(page)).note), (await seen(page)).note);
  for (let k = errors.length - 1; k >= 0; k--) if (/ERR_FAILED/.test(errors[k])) errors.splice(k, 1);
  await page.close();
});

await r.check('WR11', 'The home screen counts down to Colorado even when its page was built thinking Portland was on', async () => {
  const page = await phone.newPage();
  await page.clock.setFixedTime(new Date(clock.at));
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => { const t = document.querySelector('a.tile[data-id="tonights-five"]'); return t && /^Night 1 locks in \d/.test(t.querySelector('.tile-count').textContent) && t.querySelector('.tile-badge').textContent === 'Colorado run'; }, null, { timeout: 15000 });
  await page.close();
});

await r.check('WR13', 'At its longest the countdown stays on one line above the tile’s picture, down to a 320 px phone', async () => {
  const at = Date.parse('2026-12-21T17:01:00Z');
  for (const width of [320, 375, 1280]) {
    const ctx = await b.newContext({ viewport: { width, height: 812 } }), page = await ctx.newPage();
    await page.route('**/api/game/sixer', (route) => route.abort());
    await page.clock.setFixedTime(new Date(at));
    await page.goto(base + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => window.__hub && window.__hub.ready && document.querySelector('.tile-count-value'), null, { timeout: 15000 });
    const box = await page.evaluate(() => {
      const tile = document.querySelector('a.tile[data-id="tonights-five"]'), n = tile.querySelector('.tile-count-value'), v = n.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(n);
      return { text: n.textContent, right: range.getBoundingClientRect().right, edge: tile.querySelector('.tile-pic').getBoundingClientRect().right, bottom: v.bottom,
        art: Math.min(...[...tile.querySelectorAll('.tile-art rect')].map((x) => x.getBoundingClientRect().top)) };
    });
    assert(/^10 days, 10 hr, 59 min$/.test(box.text) && box.right <= box.edge && box.bottom <= box.art, `${width}: ${JSON.stringify(box)}`);
    await ctx.close();
  }
});

await r.check('WR14', 'On a phone the count and a Save follow the reader down the song list, clear of the feedback button; a save there with no name goes up to the name field', async () => {
  clock.at = Date.parse('2026-12-28T17:00:00Z');
  for (const width of [320, 360, 390]) {
    const ctx = await b.newContext({ viewport: { width, height: 740 }, isMobile: true, hasTouch: true }), page = await open(ctx);
    const save = page.locator('#tonights-five .sx-bar-save'), said = page.locator('#tonights-five .sx-bar-said');
    const song = page.locator('#tonights-five .sx-song'), count = async () => (await page.locator('#tonights-five .sx-bar-n').textContent());
    const down = async () => { await song.nth(10).evaluate((n) => n.scrollIntoView({ block: 'center' })); };
    // Both Saves are filled in the cream of the page's play buttons, or neither is.
    const cream = () => page.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'var(--now)'; document.body.append(probe);
      const now = getComputedStyle(probe).color; probe.remove();
      return ['.sx-save', '.sx-bar-save'].map((s) => getComputedStyle(document.querySelector(`#tonights-five ${s}`)).backgroundColor === now).join(); });
    await down();
    assert(await cream() === 'false,false', `${width}: Save stands out before the five is full`);
    assert(await count() === '0 of 5 songs not saved yet', `${width}: ${await count()}`);
    for (let k = 8; k < 13; k++) await song.nth(k).tap();
    assert(await count() === '5 of 5 songs not saved yet', `${width}: ${await count()}`);
    assert(await cream() === 'true,true', `${width}: Save does not stand out on a full five`);
    await down();
    const at = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect(), bar = box('#tonights-five .sx-bar'), s = box('#tonights-five .sx-bar-save'), f = box('.fb-open');
      return { foot: Math.round(innerHeight - bar.bottom), clear: f.left - s.right, tall: s.height };
    });
    assert(at.foot === 0 && at.clear >= 0 && at.tall >= 44, `${width}: ${JSON.stringify(at)}`);
    await song.nth(7).tap();
    assert(await said.textContent() === 'Your five is full. Take a song off to make room.' && await said.isVisible(), `${width}: ${await said.textContent()}`);
    await song.nth(8).tap();
    assert(await said.textContent() === '' && /^4 of 5/.test(await count()), `${width}: ${await said.textContent()}, ${await count()}`);
    await song.nth(8).tap();
    await save.tap();
    const name = page.locator('#tonights-five .sx-name');
    assert(await name.evaluate((n) => { const q = n.getBoundingClientRect(); return document.activeElement === n && q.top > 48 && q.bottom < innerHeight; }), `${width}: the name field is not on screen with the focus`);
    assert(await said.textContent() === 'Give a name of 2 to 24 characters for the board.', `${width}: ${await said.textContent()}`);
    await name.fill(`Phone Fan ${width}`);
    assert(await said.textContent() === '', `${width}: with a name typed the bar still says ${await said.textContent()}`);
    await down();
    await save.tap();
    await page.waitForFunction(() => /^Saved/.test(document.querySelector('#tonights-five .sx-bar-said').textContent), null, { timeout: 5000 });
    assert(await count() === '5 of 5 songs saved', `${width}: ${await count()}`);
    assert(await cream() === 'false,false', `${width}: Save still stands out once saved`);
    await page.locator('#tonights-five .sx-tag[data-tag="opener"]').first().tap();
    assert(await said.textContent() === '' && await count() === '5 of 5 songs changes not saved', `${width}: with a tag pressed the bar still says ${await said.textContent()}, ${await count()}`);
    assert(await cream() === 'true,true', `${width}: Save does not stand out with changes not saved`);
    await ctx.close();
  }
  const desk = await b.newContext({ viewport: { width: 1280, height: 900 } }), page = await open(desk);
  assert(!await page.locator('#tonights-five .sx-bar').isVisible(), 'the bar shows beside a desktop’s two columns');
  await desk.close();
});

await r.check('WR12', 'No errors anywhere in the runs', async () => { assert(!errors.length, errors.join(' | ')); });

const failed = r.summary();
await b.close();
server.close();
await rm(dir, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
