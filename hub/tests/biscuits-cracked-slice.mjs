// Acceptance checks for Bisco Cracked's tape slices, SL1 to SL5: a card's tape is fetched as a slice by byte range
// and plays from memory (a short first one when it is wanted at once), runs on into the next stretch, streams as
// before where ranges are refused (but not for a slice lost mid-read), and is let go with its tape.
// Usage: node tests/biscuits-cracked-slice.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:biscuits-cracked-slice
//
// Nothing reaches the network: the tape hosts are answered in the page (mockTapes), archive.org as it answers a
// HEAD and a byte range.
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { FANS, openStory, story, go, settle, start, mockTapes, rangeOf, ARCHIVE } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const fan = (id) => FANS.find((f) => f.id === id);
const PLAY = { play: true };
const WAV_RATE = 8000;   // the mock's tape tracks: one byte a sample, so a track of secs seconds is 44 + 8000 secs bytes

const mixState = (page) => page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').sound.state());
const press = (page) => page.locator('.ck-stage .ck-card:last-child .ck-snd').click();
const fresh = (page) => page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').clock.again());
async function upAt(page, key, ms = 4000) {
  await page.waitForFunction((k) => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => x.key === k && !x.paused && x.gain > 0.85),
    key, { timeout: ms });
}
// Every archive.org request the page makes: its address, method and byte range, and whether it failed.
function record(page) {
  const asked = [];
  page.on('request', (q) => { if (ARCHIVE.test(q.url())) asked.push({ q, url: q.url(), method: q.method(), range: rangeOf(q), failed: null }); });
  page.on('requestfailed', (q) => { const a = asked.find((x) => x.q === q); if (a) a.failed = (q.failure() || {}).errorText || 'failed'; });
  return asked;
}
// Card i's moment (for a carry, the one it carries), its tape track's address and length, and its cue there.
const cueOf = (page, i) => page.evaluate(async (n) => {
  const v = window.__hub.view('biscuits-cracked'), at = (x) => v.F.cards[v.ids[x]].moment;
  let x = n;
  while (at(x).carry) x--;
  const m = at(x), tape = await window.HUB.fetchTape(m.show), cue = window.HUB.tapeCue(m.show, tape, m.k, m.cue);
  return { key: `${m.show.i}:${m.k}:${m.cue}`, url: tape.tracks[cue.j].url, secs: tape.tracks[cue.j].secs, at: cue.at };
}, i);

// The first card after the first to bring a song of its own in: the soundtrack's first change of song.
const turnOf = (page) => page.evaluate(() => {
  const v = window.__hub.view('biscuits-cracked');
  return v.ids.findIndex((id, i) => i > 0 && v.F.cards[id].moment && !v.F.cards[id].moment.carry);
});

// The byte ranges asked for one tape track, once at least n have been asked (3 s at most), each with its length in seconds.
async function rangesOf(asked, c, n) {
  const per = (44 + WAV_RATE * c.secs) / c.secs;
  for (let i = 0; i < 30 && asked.filter((a) => a.url === c.url && a.range).length < n; i++) await sleep(100);
  return asked.filter((a) => a.url === c.url && a.range).map((a) => ({ from: a.range[0], to: a.range[1], secs: (a.range[1] + 1 - a.range[0]) / per, per }));
}

await r.check('SL1', 'A card’s tape is fetched as a slice: one HEAD for the file’s size, then a byte range from its cue (4 s for the tape asked for at the press, then the 12 s after it at once; 12 s for the next card’s, primed), and it plays from memory; no whole file is asked for', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  r.setPage(page);
  const asked = record(page);
  await mockTapes(page);
  const c = await cueOf(page, 0), c1 = await cueOf(page, await turnOf(page));
  assert(c.key !== c1.key, 'fan B’s first two songs play the same tape');
  const { FIRST, SECS } = await page.evaluate(() => ({ FIRST: window.HUB.crackedMixer.FIRST, SECS: window.HUB.crackedSlice.SECS }));
  await press(page);
  await upAt(page, c.key);
  const st = (await mixState(page)).find((x) => x.key === c.key);
  assert(st.slice && st.src.startsWith('blob:'), 'the tape does not play from memory: ' + JSON.stringify(st));
  assert(st.pos >= c.at && st.pos < c.at + 2, `the tape plays at ${st.pos}, not from its cue ${c.at}`);
  const heads = asked.filter((a) => a.url === c.url && a.method === 'HEAD');
  assert(heads.length === 1, `${heads.length} HEADs for the tape track`);
  const got = await rangesOf(asked, c, 2);
  assert(got.length === 2 && got[0].from === Math.floor(got[0].per * c.at), `the slices were asked as ${JSON.stringify(got)}, not from byte ${Math.floor(got[0].per * c.at)}`);
  assert(Math.abs(got[0].secs - FIRST) < 0.01 && Math.abs(got[1].secs - SECS) < 0.01 && got[1].from === got[0].to + 1,
    `the first slice holds ${got[0].secs.toFixed(2)} s and the next ${got[1].secs.toFixed(2)} s from byte ${got[1].from}`);
  // The next card's tape, primed meanwhile, is a whole slice, held paused at 0.
  await page.waitForFunction((k) => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => x.key === k && x.state === 'ready'), c1.key, { timeout: 4000 });
  const primed = (await mixState(page)).find((x) => x.key === c1.key);
  assert(primed.slice && primed.paused && primed.gain < 0.001, 'the next card’s tape is not a slice held paused at 0: ' + JSON.stringify(primed));
  const next = await rangesOf(asked, c1, 1);
  assert(next.length === 1 && Math.abs(next[0].secs - SECS) < 0.01, `the primed tape was asked as ${JSON.stringify(next)}`);
  const whole = asked.filter((a) => a.method === 'GET' && !a.range);
  assert(!whole.length, 'a whole file was asked for: ' + whole.map((a) => a.url).join(', '));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `HEAD, then ${got[0].secs.toFixed(1)} s and ${got[1].secs.toFixed(1)} s from ${c.at.toFixed(1)} s; the primed tape ${next[0].secs.toFixed(1)} s`;
});

await r.check('SL2', 'A tape heard past its slice runs on: on a link where archive.org takes 1.5 s, the next stretch is asked for from the byte after the slice before it runs out, and plays on with no gap over 300 ms (the Photograph, which plays its tape on)', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), PLAY);
  r.setPage(page);
  const asked = record(page);
  await mockTapes(page, { delay: 1500 });
  const { ids } = await story(page), last = ids.length - 1;
  const c = await cueOf(page, last);
  await press(page);
  await go(page, last);
  await upAt(page, c.key, 8000);
  // Every 50 ms for 16 s: where the Photograph's tape stands, and whether it plays.
  const run = await page.evaluate(([k, span]) => new Promise((done) => {
    const out = [], t0 = performance.now(), snd = window.HUB.hub.instance('biscuits-cracked').sound;
    const tick = () => {
      const x = snd.state().find((y) => y.key === k);
      out.push({ t: performance.now() - t0, pos: x ? x.pos : -1, on: !!x && !x.paused && x.gain > 0.85 });
      if (performance.now() - t0 < span) setTimeout(tick, 50); else done(out);
    };
    tick();
  }), [c.key, 16000]);
  let gap = 0, longest = 0;
  for (let i = 1; i < run.length; i++) {
    const moving = run[i].on && run[i].pos > run[i - 1].pos;
    gap = moving ? 0 : gap + (run[i].t - run[i - 1].t);
    longest = Math.max(longest, gap);
  }
  const end = run[run.length - 1].pos;
  assert(end > c.at + 14, `the tape stopped at ${end.toFixed(1)} s, ${(end - c.at).toFixed(1)} s past its cue`);
  assert(longest <= 300, `the tape went quiet for ${Math.round(longest)} ms`);
  const gets = asked.filter((a) => a.url === c.url && a.range);
  assert(gets.length >= 2, `${gets.length} byte ranges asked for the Photograph’s tape track`);
  assert(gets[1].range[0] - gets[0].range[1] === 1, `the next stretch starts at byte ${gets[1].range[0]}, the slice ended at ${gets[0].range[1]}`);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `ran ${(end - c.at).toFixed(1)} s past its cue over ${gets.length} slices, longest quiet ${Math.round(longest)} ms`;
});

await r.check('SL3', 'Where archive.org answers a range with the whole file, the tape streams from its cue as before (a #t= fragment), and no tape after it asks for a range', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  r.setPage(page);
  const asked = record(page);
  await mockTapes(page, { ranges: false });
  const t = await turnOf(page), c0 = await cueOf(page, 0), c1 = await cueOf(page, t);
  assert(c0.key !== c1.key, 'fan B’s first two songs play the same tape');
  await press(page);
  await upAt(page, c0.key, 6000);
  const st = (await mixState(page)).find((x) => x.key === c0.key);
  assert(!st.slice && st.src === `${c0.url}#t=${c0.at.toFixed(2)}`, 'the tape does not stream from its cue: ' + JSON.stringify(st));
  await fresh(page);
  await go(page, t);
  await upAt(page, c1.key, 6000);
  const st1 = (await mixState(page)).find((x) => x.key === c1.key);
  assert(!st1.slice && st1.src === `${c1.url}#t=${c1.at.toFixed(2)}`, 'the next tape does not stream from its cue: ' + JSON.stringify(st1));
  const ranges = asked.filter((a) => a.range);
  assert(ranges.length === 1, `${ranges.length} byte ranges asked for after the first was refused`);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `one range refused, then ${asked.filter((a) => a.method === 'GET' && !a.range).length} streams`;
});

await r.check('SL4', 'A slice is let go with its tape: turning the sound off aborts one still on its way, and a tape crossed out of is freed from memory', async () => {
  // archive.org takes 2 s to send any tape, so the sound goes off while the first slice is on its way.
  const one = await openStory(b, base, fan('b'), PLAY);
  r.setPage(one.page);
  const asked = record(one.page);
  await mockTapes(one.page);
  await one.page.route(ARCHIVE, async (route) => {
    if (route.request().method() !== 'HEAD') await sleep(2000);
    return route.fallback().catch(() => {});
  });
  const c = await cueOf(one.page, 0);
  await press(one.page);
  await one.page.waitForFunction((u) => performance.getEntriesByType('resource').some((e) => e.name === u), c.url, { timeout: 3000 }).catch(() => {});
  await sleep(600);
  await press(one.page);
  await sleep(2500);
  const st = await mixState(one.page);
  assert(!st.some((x) => !x.paused && x.gain > 0.01), 'a tape sounds with the sound off: ' + JSON.stringify(st));
  assert(!st.some((x) => x.src), 'a tape is on an element with the sound off: ' + JSON.stringify(st));
  const slice = asked.find((a) => a.url === c.url && a.range);
  assert(slice && slice.failed, 'the slice on its way was not aborted: ' + JSON.stringify(slice && { range: slice.range, failed: slice.failed }));
  assert(!one.log.errors.length, one.log.errors.slice(0, 2).join('; '));
  await one.ctx.close();
  // The first song's slice, once the story has crossed to the next song's tape, can no longer be read.
  const two = await openStory(b, base, fan('b'), PLAY);
  r.setPage(two.page);
  await mockTapes(two.page);
  const t = await turnOf(two.page), c0 = await cueOf(two.page, 0), c1 = await cueOf(two.page, t);
  await press(two.page);
  await upAt(two.page, c0.key);
  const was = (await mixState(two.page)).find((x) => x.key === c0.key).src;
  const readable = (u) => two.page.evaluate((x) => fetch(x).then((res) => res.ok, () => false), u);
  assert(await readable(was), 'a playing slice cannot be read');
  await fresh(two.page);
  await start(two.page, t);
  await settle(two.page);
  await upAt(two.page, c1.key, 6000);
  await sleep(1500);
  assert(!(await mixState(two.page)).some((x) => x.key === c0.key), 'the first card’s tape is still on a voice');
  assert(!(await readable(was)), 'the first card’s slice is still held in memory');
  // Reading the freed slice is refused, and the browser says so in the console: that one is this check's own.
  const errors = two.log.errors.filter((e) => !e.includes('net::ERR_FILE_NOT_FOUND'));
  assert(!errors.length, errors.slice(0, 2).join('; '));
  await two.ctx.close();
  return `slice aborted (${slice.failed}); a crossed-out slice freed`;
});

await r.check('SL5', 'Only a range refused before any answer ends slices: two slices whose bytes stop mid-read leave the next tape still asking for a byte range, while two ranges refused outright end slices for the session', async () => {
  // In the page, a range GET is answered by `how` until it is put back: 'drop' answers 206 and fails mid-body,
  // 'refuse' rejects with no answer, as a refused CORS preflight does. A HEAD, and a range once put back, go out.
  const tried = async (how) => {
    const { ctx, page } = await openStory(b, base, fan('b'));
    r.setPage(page);
    const asked = record(page);
    await mockTapes(page);
    const c0 = await cueOf(page, 0), c1 = await cueOf(page, await turnOf(page));
    const out = await page.evaluate(async ([kind, t0, t1]) => {
      const real = window.fetch, slice = window.HUB.crackedSlice.slice;
      window.fetch = (url, init = {}) => {
        if (!(init.headers && init.headers.Range)) return real(url, init);
        if (kind === 'refuse') return Promise.reject(new TypeError('Failed to fetch'));
        const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(64)); c.error(new TypeError('network error')); } });
        return Promise.resolve(new Response(body, { status: 206, headers: { 'content-type': 'audio/wav' } }));
      };
      const lost = [await slice(t0, t0.at), await slice(t1, t1.at)];
      window.fetch = real;
      const after = await slice(t0, t0.at);
      if (after) URL.revokeObjectURL(after.url);
      return { lost: lost.filter(Boolean).length, after: !!after };
    }, [how, c0, c1]);
    const ranges = asked.filter((a) => a.range).length;
    await ctx.close();
    return { ...out, ranges };
  };
  const drop = await tried('drop');
  assert(drop.lost === 0, `${drop.lost} slices came back from a body that failed mid-read`);
  assert(drop.after && drop.ranges === 1, `after two dropped bodies the next tape ${drop.after ? 'got' : 'did not get'} a slice, ${drop.ranges} ranges asked`);
  const refuse = await tried('refuse');
  assert(refuse.lost === 0, `${refuse.lost} slices came back from refused ranges`);
  assert(!refuse.after && refuse.ranges === 0, `after two refused ranges the next tape ${refuse.after ? 'got a slice' : 'got none'}, ${refuse.ranges} ranges asked`);
  return 'dropped bodies: slices go on; refused ranges: slices end';
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
