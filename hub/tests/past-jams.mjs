// Acceptance checks for Past jams: PJ1 to PJ8. The tape hosts are answered in the page (cracked-story.mjs's
// mockTapes). Needs an archive with tapes, so this suite runs with the real one. The clock is set to days whose jams
// may still be to come, so a day past those over when this was written is played on a stand-in take, an early day's,
// and no check's own line names a song or a night.
// Usage: node tests/past-jams.mjs   (after a build)
// On its own: npm --prefix hub run test:past-jams
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { mockTapes, RELISTEN, ARCHIVE, PHONE, DESK } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const LIVE = 'long-segue:jam', FUN = 'long-segue:jam-past';
const noon = (day) => Date.UTC(2026, 11, 11 + day, 17);   // noon in Philadelphia on the day of a jam
const won = (secs, more = {}) => ({ h: secs, g: [[secs, 'A song']], r: 'won', ...more });
const lost = { h: 16, g: [[16, 'Another song']], r: 'lost' };

async function open({ at = noon(12), live = {}, fun = {}, view = 'past-jams', size = DESK, standIn = false, timezoneId = 'America/New_York', ...more } = {}) {
  const ctx = await b.newContext({ ...size, timezoneId, permissions: ['clipboard-read', 'clipboard-write'], ...more });
  await ctx.addInitScript((kept) => { for (const [k, days] of kept) if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify({ days })); }, [[LIVE, live], [FUN, fun]]);
  const page = await ctx.newPage(), log = { errors: [], requests: [] };
  await page.clock.setFixedTime(at);
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('request', (q) => log.requests.push(q.url()));
  await mockTapes(page);
  await page.goto(`${base}/#${standIn ? 'about' : view}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__hub && window.__hub.ready, null, { timeout: 20000 });
  if (standIn) await page.evaluate((v) => { const { pick } = HUB.jamGame; HUB.jamGame = Object.freeze({ ...HUB.jamGame, pick: (p) => pick(p, 3) }); window.__hub.open(v); }, view);
  await sleep(200);
  r.setPage(page);
  return { ctx, page, log };
}
const api = (log) => log.requests.filter((u) => u.startsWith(base + '/api/'));
const tape = (log) => log.requests.filter((u) => RELISTEN.test(u) || ARCHIVE.test(u));
const cells = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('button.nj-day')].map((x) =>
  [x.dataset.day, { tone: x.className.replace('nj-day', '').trim(), says: [...x.children].slice(1).map((y) => y.textContent.replaceAll('\u00ad', '')).join(' | '), label: x.getAttribute('aria-label') }])));
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).days, key);
const day = (page, n) => page.click(`button.nj-day[data-day="${n}"]`);
const playing = (page) => page.evaluate(() => { const v = window.__hub.view('past-jams'); return v && v.p ? v.p.day : null; });
const doTry = (page, i) => page.click(`#past-jams [data-try="${i}"]`);
const answer = (page) => page.textContent('#past-jams .try-answer');
const songs = (page) => page.evaluate(() => { const v = window.__hub.view(window.__hub.active()), D = window.__hub.ctx().data;
  return { i: v.p.take.song, title: v.p.title, date: v.p.take.show.date, venue: v.p.take.show.venue.name, key: D.showKey[v.p.take.show.i],
    wrong: D.songs.filter((s) => s.i !== v.p.take.song && s.timesPlayed >= 40 && /^[A-Za-z ]+$/.test(s.title)).slice(0, 5).map((s) => ({ i: s.i, title: s.title })) }; });
async function listen(page, secs) {
  await page.click(`.nj-len[data-secs="${secs}"]`);
  await page.waitForFunction((s) => document.querySelector('.nj-status').textContent === `Heard ${s} s.`, secs, { timeout: 20000 });
}
async function name(page, s) {
  await page.fill('.nj-find', s.title);
  await page.click(`.nj-opt[data-i="${s.i}"]`);
  await sleep(50);
}

const MIXED = { live: { 3: won(2), 4: lost, 11: won(4), 12: won(1) }, fun: { 4: won(8), 5: won(1), 6: { h: 2, g: [], r: '' } } };

await r.check('PJ1', 'The calendar shows a month: a day played on its day says how it went, one played here says fun, one never played only its number, today is today; no cell names a song or a night, and nothing is asked of any host', async () => {
  const { ctx, page, log } = await open(MIXED);
  const c = await cells(page);
  assert(await page.textContent('.nj-calhead h2') === 'December 2026' && Object.keys(c).join() === '1,2,3,4,5,6,7,8,9,10,11,12', JSON.stringify(c));
  const want = { 1: ['', '#1'], 3: ['live', '#3 | 2 s'], 4: ['live', '#4 | missed it | fun 2'], 5: ['fun', '#5 | fun 5'], 6: ['', '#6'], 10: ['', '#10'], 11: ['live', '#11 | 4 s'], 12: ['today', '#12 | today'] };
  for (const [d, [tone, says]] of Object.entries(want)) assert(c[d].tone === tone && c[d].says === says, `#${d}: ${JSON.stringify(c[d])}`);
  assert(c[1].label === 'Jam 1, Saturday, December 12: not played', c[1].label);
  const leaks = await page.evaluate(() => { const D = window.__hub.ctx().data, G = HUB.jamGame, pools = G.archivePools(D), html = document.querySelector('.nj-cal').outerHTML;
    return Array.from({ length: 12 }, (_, i) => G.pick(pools, i + 1)).filter((t) => [D.songs[t.song].title, t.show.date, t.show.venue.name].some((x) => html.includes(x))).length; });
  assert(!leaks, `${leaks} days’ songs or nights are in the calendar`);
  assert(!api(log).length && !tape(log).length && !log.errors.length, [...api(log), ...tape(log), ...log.errors].join('; '));
  const tones = await page.evaluate(() => { const at = (q) => getComputedStyle(document.querySelector(`button[data-day="${q}"]`)); return { live: at(3).boxShadow, fun: at(5).boxShadow, today: at(12).backgroundColor }; });
  assert(/248, 172, 61/.test(tones.live) && /129, 201, 233/.test(tones.fun) && tones.today === 'rgb(251, 242, 208)', JSON.stringify(tones));
  // A day begun here and left looks unplayed, but opens where it was left.
  await day(page, 6);
  assert(await page.textContent('.nj-status') === 'Heard 2 s.', await page.textContent('.nj-status'));
  await ctx.close();
});

await r.check('PJ2', 'A day is locked until it is over everywhere: its cell says when it opens and a press opens nothing, though a game played on the day still shows; at that moment it opens', async () => {
  const early = await open({ at: Date.UTC(2026, 11, 23, 11, 59), live: { 11: won(4) } });
  let c = await cells(early.page);
  assert(c[11].tone === 'locked live' && c[11].says === '#11 | 4 s | opens 7 AM' && c[10].tone === '', JSON.stringify([c[10], c[11]]));
  await day(early.page, 11);
  assert(await playing(early.page) === null && /^Jam #11 .* opens here at 7:00 AM, your time\.$/.test(await early.page.textContent('.nj-calsaid')), await early.page.textContent('.nj-calsaid'));
  assert(!tape(early.log).length, 'a locked day asked for its tape');
  await early.page.clock.setFixedTime(Date.UTC(2026, 11, 23, 12, 0));
  await early.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  c = await cells(early.page);
  assert(c[11].tone === 'live' && c[11].says === '#11 | 4 s', JSON.stringify(c[11]));
  await day(early.page, 11);
  assert(await playing(early.page) === 11, 'the day did not open once it was over');
  await early.ctx.close();
  // Just past midnight in the first time zone to turn, two days are still being played behind it.
  const far = await open({ at: Date.UTC(2026, 11, 23, 10, 30), timezoneId: 'Pacific/Kiritimati' });
  c = await cells(far.page);
  assert(c[13].tone === 'today' && c[12].tone === 'locked' && c[11].tone === 'locked' && c[10].tone === '', JSON.stringify([c[10], c[11], c[12], c[13]]));
  for (const [n, cellSays, saidAt] of [[11, 'opens 2 AM', '2:00 AM'], [12, 'opens 2 AM tomorrow', '2:00 AM tomorrow']]) {
    await day(far.page, n);
    const said = await far.page.textContent('.nj-calsaid');
    assert(c[n].says === `#${n} | ${cellSays}` && c[n].label.endsWith(`: opens at ${saidAt}`) && said.endsWith(` opens here at ${saidAt}, your time.`), JSON.stringify([c[n], said]));
  }
  await far.ctx.close();
});

await r.check('PJ3', 'A past jam starts cold and is all blue under its ribbon; its result has no streak, countdown or board, and its share text says it was for fun', async () => {
  const live = { 3: won(2), 9: won(1), 10: won(1), 11: won(1) };
  const { ctx, page, log } = await open({ live });
  await day(page, 3);
  const s = await songs(page);
  const start = await page.evaluate(() => ({ text: document.querySelector('#past-jams').innerText, play: getComputedStyle(document.querySelector('.nj-play')).backgroundColor, up: getComputedStyle(document.querySelector('.nj-len.up')).boxShadow }));
  assert(/Just for fun · nothing here counts/.test(start.text) && /past jam · #3 · Mon, Dec 14, 2026/i.test(start.text) && !start.text.includes(s.title) && !start.text.includes(s.date), 'the start: ' + start.text.replace(s.title, '…'));
  assert(start.play === 'rgb(129, 201, 233)' && /129, 201, 233/.test(start.up), JSON.stringify([start.play, start.up]));
  await listen(page, 1);
  await name(page, s);
  const end = await page.evaluate(() => ({ text: document.querySelector('#past-jams').innerText, card: getComputedStyle(document.querySelector('.nj-card')).backgroundColor,
    extra: document.querySelectorAll('.nj-next,.nj-week,.nj-board,.nj-streak,.nj-count').length, score: document.querySelector('.nj-badge-score').textContent }));
  assert(end.score === '5 of 5' && end.card === 'rgb(214, 238, 249)' && !end.extra && !/streak|next jam|board/i.test(end.text) && /Just for fun/.test(end.text), JSON.stringify({ ...end, text: '' }));
  await page.click('.nj-share');
  await sleep(200);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert(/^Call the Jam #3 \(past jam, for fun\) · 5\/5\n🎵 🟩⬛⬛⬛⬛\n127[^\n]+\/#past-jams$/u.test(text), JSON.stringify(text));
  // Kept apart, and told to nobody.
  assert(JSON.stringify(await stored(page, LIVE)) === JSON.stringify(live), 'the day’s own games changed');
  assert((await stored(page, FUN))[3].r === 'won' && !api(log).length, api(log).join('; '));
  assert(await page.evaluate(() => localStorage.getItem('long-segue:jam-steps') === null && localStorage.getItem('long-segue:jam-key') === null), 'a step or a key was kept');
  await page.click('.nj-allpast');
  const c = await cells(page);
  assert(c[3].says === '#3 | 2 s | fun 5' && !log.errors.length, JSON.stringify(c[3]) + log.errors.join('; '));
  await ctx.close();
});

await r.check('PJ4', 'A missed day named here mends no streak and earns no points or badge on Call the Jam or its tile', async () => {
  const live = { 10: won(1), 12: { h: 1, g: [], r: '' } };
  const said = async (fun) => {
    const { ctx, page } = await open({ live, fun, view: 'name-that-jam' });
    const s = await songs(page);
    await name(page, s);
    const out = await page.evaluate(() => [document.querySelector('.nj-streak').textContent, document.querySelector('.nj-stats').textContent, document.querySelector('.nj-next .nj-dots').getAttribute('aria-label'), JSON.stringify(HUB.jamTile.now().badge)].join(' / '));
    await ctx.close();
    return out;
  };
  const without = await said({}), withPast = await said({ 11: won(1), 9: won(1), 8: won(1) });
  assert(without === withPast && /^1 \/ Played 2 /.test(without), JSON.stringify({ without, withPast }));
  return without.split(' / ')[1];
});

await r.check('PJ5', 'Each day plays by the rules it had: no hint on an early day, the year from #8, and the night from #15, scored out of ten with a badge', async () => {
  for (const [n, hint, standIn] of [[3, false, false], [9, true, false], [16, true, true]]) {
    const { ctx, page, log } = await open({ at: noon(20), standIn });
    await day(page, n);
    const s = await songs(page);
    await listen(page, 1);
    await name(page, s.wrong[0]);
    assert(await page.locator('.nj-clue').count() === (hint ? 1 : 0), `#${n}: the hints are not the day’s own`);
    await listen(page, 2);
    await name(page, s);
    const nights = await page.locator('.nj-nights').isVisible();
    assert(nights === (n >= 15), `#${n}: the night is ${nights ? '' : 'not '}asked for`);
    if (nights) {
      await page.click(`.nj-night[data-key="${s.key}"]`);
      await page.waitForFunction(() => !document.querySelector('.nj-ncall').disabled);
      await page.click('.nj-ncall');
      assert(await page.textContent('.nj-badge-score') === '9 of 10' && await page.textContent('.nj-badge-name') === 'Bisco Elite', await page.textContent('.nj-badge-score'));
      await page.click('.nj-allpast');
      assert((await cells(page))[16].says === '#16 | fun 9', JSON.stringify((await cells(page))[16]));
    } else assert(await page.textContent('.nj-badge-score') === '4 of 5', `#${n}: ${await page.textContent('.nj-badge-score')}`);
    assert(!api(log).length && !log.errors.length, [...api(log), ...log.errors].join('; '));
    await ctx.close();
  }
});

await r.check('PJ6', 'Deal me one opens a day never played, never today’s, a locked one or a played one, and says so when none is left', async () => {
  const all = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, won(1)]));
  const { 7: _, ...but7 } = all;
  const { ctx, page } = await open({ at: Date.UTC(2026, 11, 23, 6), live: { 1: won(1), 2: lost }, fun: but7 });
  for (let i = 0; i < 4; i++) {
    await doTry(page, 0);
    assert(await playing(page) === 7 && await answer(page) === 'Dealt: jam #7, first played on December 18.', `${await playing(page)}: ${await answer(page)}`);
  }
  await ctx.close();
  const done = await open({ at: Date.UTC(2026, 11, 23, 6), fun: all });
  await doTry(done.page, 0);
  assert(await playing(done.page) === null && /^No past jam is left to play, up to #10\./.test(await answer(done.page)), await answer(done.page));
  await done.ctx.close();
});

await r.check('PJ7', 'Today’s cell opens the real game, whose page leads back here; a month turns no further than the first jam’s and today’s, and a past jam comes back to its own month', async () => {
  const { ctx, page, log } = await open({ at: Date.UTC(2027, 0, 10, 17), standIn: true });
  assert(await page.textContent('.nj-calhead h2') === 'January 2027' && await page.isDisabled('.nj-calhead button:last-child'), 'not on this month');
  await page.click('.nj-calhead button:first-child');
  assert(await page.textContent('.nj-calhead h2') === 'December 2026' && await page.isDisabled('.nj-calhead button:first-child'), 'not on the first month');
  assert(await page.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'The month after', 'the focus was lost');
  await day(page, 5);
  await page.click('.nj-allpast');
  assert(await page.textContent('.nj-calhead h2') === 'December 2026', 'not back on the month of the jam');
  await page.click('.nj-calhead button:last-child');
  await page.click('button.nj-day.today');
  await page.waitForFunction(() => window.__hub.active() === 'name-that-jam');
  assert(await page.evaluate(() => location.hash === '#name-that-jam' && !document.querySelector('.nj-ribbon,.nj-past')), 'today’s cell opened a past game');
  await page.click('.nj-topast');
  await page.waitForFunction(() => window.__hub.active() === 'past-jams');
  assert(!log.errors.length, log.errors.join('; '));
  await ctx.close();
});

await r.check('PJ8', 'At every width, light or dark, the calendar’s words stay inside their cells, every cell is big enough to tap and nothing scrolls sideways', async () => {
  const seen = [];
  // In the Chatham Islands a day opens after midnight, so its cell has the most to say: "opens 1:45 AM tomorrow".
  for (const size of [{ ...PHONE, viewport: { width: 320, height: 640 } }, PHONE, DESK]) for (const colorScheme of ['light', 'dark']) for (const timezoneId of ['Asia/Kolkata', 'Pacific/Chatham']) {
    const { ctx, page } = await open({ ...MIXED, at: Date.UTC(2026, 11, 23, 11), timezoneId, live: { ...MIXED.live, 11: lost, 12: lost }, size, colorScheme });
    const at = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, surface: getComputedStyle(document.body).backgroundColor,
      bad: [...document.querySelectorAll('button.nj-day')].filter((x) => x.scrollWidth > x.clientWidth || x.scrollHeight > x.clientHeight || x.offsetHeight < 44 || x.offsetWidth < 36
        || [...x.children].some((y) => { const q = document.createRange(); q.selectNodeContents(y); const a = q.getBoundingClientRect(), c = x.getBoundingClientRect(); return a.left < c.left || a.right > c.right; })).map((x) => x.dataset.day) }));
    assert(at.wide <= 0 && !at.bad.length, `${size.viewport.width} px, ${timezoneId}: ${JSON.stringify(at)}`);
    seen.push(at.surface);
    await ctx.close();
  }
  assert(new Set(seen).size === 1, 'the page is not the one dark look: ' + seen.join());
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
