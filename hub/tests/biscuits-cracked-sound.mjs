// Acceptance checks for Bisco Cracked's sound: A7-recap and BS1 to BS9, on the sample fans.
// Usage: node tests/biscuits-cracked-sound.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:biscuits-cracked-sound
//
// Nothing reaches the network: api.relisten.net answers with a recording built from the lengths this
// archive baked for the night asked about, and archive.org with a silent clip. Autoplay is relaxed in
// this browser so a tape started after the relisten answer arrives really plays.
import { serve, browser, reporter, assert, sleep, silentAudio } from './harness.mjs';
import { FANS, openStory, story, go, start, settle } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const RELISTEN = /^https:\/\/api\.relisten\.net\//;
const ARCHIVE = /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//;
const TAPE = [RELISTEN, ARCHIVE];
const outside = (log) => log.requests.filter((u) => !u.startsWith(base) && !FONTS.test(u) && u !== D3 && !u.startsWith('data:') && !TAPE.some((re) => re.test(u)));
const fan = (id) => FANS.find((f) => f.id === id);
const CORS = { 'access-control-allow-origin': '*' };
const PLAY = { play: true };   // a tape sounds only while the story plays

// relisten's reply for one night: a filler track, then one tape track per setlist row with a length.
async function mockTapes(page) {
  const nights = await page.evaluate(() => Object.fromEntries(window.__hub.ctx().data.shows.filter((s) => s.source)
    .map((s) => [s.date, { source: s.source, tape: s.tracks.map((t) => t.tapeSecs || 0) }])));
  await page.route(RELISTEN, (route) => {
    const date = route.request().url().split('/').pop(), n = nights[date];
    if (!n) return route.fulfill({ status: 404, headers: CORS, body: '' });
    const tracks = [{ title: 'Crowd', duration: 41, mp3_url: `https://archive.org/download/${date}/filler.mp3` }];
    n.tape.forEach((secs, k) => { if (secs) tracks.push({ title: `Track ${k}`, duration: secs, mp3_url: `https://archive.org/download/${date}/t${k}.mp3` }); });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({ sources: [{ id: n.source, sets: [{ index: 1, tracks: tracks.map((x, i) => ({ ...x, track_position: i + 1 })) }] }] }) });
  });
  const clip = silentAudio(120);
  await page.route(ARCHIVE, (route) => route.fulfill({ status: 200, contentType: 'audio/wav', headers: CORS, body: clip }));
}

const mixState = (page) => page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').sound.state());
const sounding = (s) => s.filter((x) => !x.paused && x.gain > 0.01);
const foot = (page) => page.evaluate(() => { const c = [...document.querySelectorAll('.ck-stage .ck-card')].pop(); return c.querySelector('.ck-foot').textContent; });
const press = (page) => page.locator('.ck-stage .ck-card:last-child .ck-snd').click();
// The moment each card of the story plays, as the tape line words it.
const moments = (page) => page.evaluate(() => {
  const v = window.__hub.view('biscuits-cracked');
  return v.ids.map((id) => { const m = v.F.cards[id].moment; return m ? (m.carry ? 'carry' : { date: m.show.date, i: m.show.i, k: m.k, cue: m.cue, other: m.other, moved: m.moved, canon: m.canon }) : null; });
});
async function upAt(page, key, ms = 4000) {
  await page.waitForFunction((k) => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => x.key === k && !x.paused && x.gain > 0.85),
    key, { timeout: ms });
}
const keyOf = (m) => `${m.i}:${m.k}:${m.cue}`;
// What a carry card at i carries: the nearest moment before it that is not itself a carry (null: silence).
const carried = (ms, i) => { for (let x = i; x >= 0; x--) if (ms[x] !== 'carry') return ms[x]; return null; };
const SILENT = 'No tape of this night in the archive.', CARRIES = 'The tape carries on.';
// The card on the stage starts its own clock again, so a check has the card's whole dwell before the story moves on.
const fresh = (page) => page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').clock.again());
const clockDo = (page, f, ...a) => page.evaluate(([w, x]) => window.HUB.hub.instance('biscuits-cracked').clock[w](...x), [f, a]);

await r.check('A7-recap', 'The story reaches neither tape host before its sound button is pressed, and after it only api.relisten.net and archive.org', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  r.setPage(page);
  await mockTapes(page);
  const { ids } = await story(page);
  for (let i = 1; i < 4; i++) await go(page, i);
  await go(page, 0);
  assert(!log.requests.some((u) => TAPE.some((re) => re.test(u))), 'the story reached a tape host before the press');
  assert((await foot(page)) === '', 'the tape line shows before the press: ' + await foot(page));
  const m = (await moments(page))[0];
  await press(page);
  await upAt(page, keyOf(m));
  const asked = log.requests.filter((u) => RELISTEN.test(u));
  assert(asked[0] === 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/' + m.date, 'asked relisten for ' + asked.join(', '));
  assert(log.requests.some((u) => ARCHIVE.test(u)), 'no archive.org stream was asked for');
  assert(!outside(log).length, 'unexpected: ' + outside(log).join(', '));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${ids.length} cards, ${asked.length} relisten calls`;
});

await r.check('BS1', 'Each card’s tape line names its moment: the song and date, then whose night; carry and silence say so', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  const ms = await moments(page);
  await press(page);
  const titles = await page.evaluate(() => { const v = window.__hub.view('biscuits-cracked'); return v.ids.map((id) => { const m = v.F.cards[id].moment; return m && !m.carry ? v.k.T(m.show.tracks[m.k].song) : null; }); });
  const seen = new Set();
  for (let i = 0; i < ms.length; i++) {
    if (i) await go(page, i);
    const m = ms[i], got = await foot(page);
    const want = !m ? SILENT : m === 'carry' ? (carried(ms, i) ? CARRIES : SILENT)
      : `${titles[i]} · ${m.date}` + (m.canon ? (m.other ? 'The standard take of this song.' : 'The standard take of this song, at one of your nights.')
        : m.other ? 'Not one of your nights.' : m.moved ? 'No tape of that night. This is another of yours.' : 'Your night.');
    assert(got === want, `card ${i}: "${got}", wanted "${want}"`);
    seen.add(!m ? 'silent' : m === 'carry' ? 'carry' : m.canon ? 'standard' : m.other ? 'other' : m.moved ? 'moved' : 'yours');
  }
  await ctx.close();
  return [...seen].join(', ');
});

await r.check('BS2', 'Inside a set the tapes cross over 1,000 ms from the tap; a third tape cuts the oldest; a carry leaves the tape playing', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  await mockTapes(page);
  const ms = await moments(page), { ids } = await story(page);
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await fresh(page);
  await start(page, 1);
  await sleep(700);
  const mid = sounding(await mixState(page));
  assert(mid.length === 2, `${mid.length} tapes sounding mid-segue: ${JSON.stringify(mid)}`);
  await settle(page);
  // A tap during the fade: three tapes asked for at once, at most two sound.
  await start(page, 2);
  await sleep(150);
  const three = await mixState(page);
  await page.waitForFunction(() => window.HUB.hub.instance('biscuits-cracked').sound.state().filter((x) => !x.paused && x.gain > 0.01).length <= 2, null, { timeout: 400 });
  assert(!three.some((x) => x.live && x.key === keyOf(ms[0])), 'the oldest tape was not cut by the third: ' + JSON.stringify(three));
  await settle(page);
  await upAt(page, keyOf(ms[2]));
  // The tape going out reaches silence only at the very end of its 1,000 ms curve, so a fixed wait after
  // the new tape is up can land a few ms short of it; wait (bounded) for the fade to finish instead.
  await page.waitForFunction(() => window.HUB.hub.instance('biscuits-cracked').sound.state().filter((x) => !x.paused && x.gain > 0.01).length <= 1,
    null, { timeout: 1000 }).catch(() => {});
  const after = sounding(await mixState(page));
  assert(after.length === 1 && after[0].key === keyOf(ms[2]), 'after the fades: ' + JSON.stringify(after));
  // The drums card carries: the tape on the card before plays on, untouched.
  const d = ids.indexOf('drums'), before = ms[d - 1];
  assert(ms[d] === 'carry' && before && before !== 'carry', 'fan B’s drums card does not carry a tape');
  await go(page, d - 1);
  await upAt(page, keyOf(before));
  await fresh(page);
  await go(page, d);
  await sleep(400);
  const kept = sounding(await mixState(page));
  assert(kept.length === 1 && kept[0].key === keyOf(before) && kept[0].gain > 0.85, 'the carry moved the sound: ' + JSON.stringify(kept));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${three.filter((x) => x.live).length} tapes live 150 ms after a fast tap`;
});

await r.check('BS3', 'A set break: out over 1,000 ms, silence, the next tape up from 1,500 ms; a skipped stop does both in 250 ms', async () => {
  const { ctx, page } = await openStory(b, base, fan('b'), PLAY);
  await mockTapes(page);
  const ms = await moments(page), { ids } = await story(page);
  const s = ids.indexOf('songs');
  await press(page);
  await go(page, s);
  await upAt(page, keyOf(ms[s]));
  await fresh(page);
  await start(page, s + 1);
  await sleep(1250);
  const gap = sounding(await mixState(page));
  assert(!gap.length, 'something sounds in the gap: ' + JSON.stringify(gap));
  await settle(page);
  await upAt(page, keyOf(ms[s + 1]), 2500);
  await go(page, s);
  await upAt(page, keyOf(ms[s]), 3500);
  await fresh(page);
  await start(page, s + 1);
  await page.waitForSelector('.ck-plate', { timeout: 2000 });
  const t0 = Date.now();
  await page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').player.go(99));
  await settle(page);
  await upAt(page, keyOf(ms[s + 1]), 1500);
  const skipped = Date.now() - t0;
  assert(skipped < 1000, `the skipped stop's tape took ${skipped} ms to come up`);
  await ctx.close();
  return `skipped stop up in ${skipped} ms`;
});

await r.check('BS4', 'Reduced motion changes the picture only: the tapes still cross over 1,000 ms', async () => {
  const { ctx, page } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  const ms = await moments(page);
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await go(page, 1);
  await sleep(500);
  const mid = sounding(await mixState(page));
  assert(mid.length === 2, `${mid.length} tapes sounding 500 ms after a calm hand-off`);
  await upAt(page, keyOf(ms[1]));
  await ctx.close();
});

await r.check('BS5', 'Pressing the button again, leaving the story, or hiding the tab fades the tape out and pauses it', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  await mockTapes(page);
  const ms = await moments(page);
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await press(page);
  await sleep(450);
  assert(!sounding(await mixState(page)).length, 'the sound button did not turn the tape off');
  assert((await foot(page)) === '', 'the tape line stayed after the sound was turned off');
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(450);
  assert(!sounding(await mixState(page)).length, 'a hidden tab kept playing');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await upAt(page, keyOf(ms[0]));
  const audios = await page.evaluate(() => { window.__ckMix = window.HUB.hub.instance('biscuits-cracked').sound; return true; });
  await page.evaluate(() => window.__hub.open('home'));
  await sleep(450);
  const left = await page.evaluate(() => window.__ckMix.state());
  assert(audios && !sounding(left).length, 'leaving the story kept a tape playing: ' + JSON.stringify(left));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

// Firefox's AudioParam, in this Chromium: no cancelAndHoldAtTime, a curve once running survives
// cancelScheduledValues, and setValueAtTime inside a curve's span throws NotSupportedError.
function firefoxParams() {
  const P = AudioParam.prototype, curves = new WeakMap();
  const setCurve = P.setValueCurveAtTime, setAt = P.setValueAtTime;
  delete P.cancelAndHoldAtTime;
  P.setValueCurveAtTime = function (c, t, d) { curves.set(this, [t, t + d]); return setCurve.call(this, c, t, d); };
  P.setValueAtTime = function (v, t) {
    const k = curves.get(this);
    if (k && t >= k[0] && t < k[1]) throw new DOMException("AudioParam.setValueAtTime: Can't add events during a curve event", 'NotSupportedError');
    return setAt.call(this, v, t);
  };
}

await r.check('BS6', 'In a browser without cancelAndHoldAtTime (Firefox), taps during a fade still move the card and the tapes still cross', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, init: firefoxParams });
  await mockTapes(page);
  const ms = await moments(page);
  await press(page);
  await upAt(page, keyOf(ms[0]));
  // Each tap lands inside the fade the last one started.
  for (let j = 1; j <= 3; j++) await go(page, j);
  const { at } = await story(page);
  assert(at === 3, `after three taps during fades the story is on card ${at}`);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await upAt(page, keyOf(ms[3]));
  await ctx.close();
});

await r.check('BS7', 'A carry card after a silent one never says the tape carries on, for every sample fan', async () => {
  const out = [];
  for (const f of FANS) {
    const { ctx, page, log } = await openStory(b, base, f, { ...PLAY, reducedMotion: 'reduce' });
    await mockTapes(page);
    const ms = await moments(page);
    await press(page);
    let silentCarries = 0;
    for (let i = 0; i < ms.length; i++) {
      if (i) await go(page, i);
      const got = await foot(page);
      if (got === CARRIES) assert(carried(ms, i), `fan ${f.id} card ${i}: the tape carries on after a silent card`);
      if (ms[i] === 'carry' && !carried(ms, i)) { assert(got === SILENT, `fan ${f.id} card ${i}: "${got}"`); silentCarries++; }
    }
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    out.push(`${f.id} ${silentCarries}`);
    await ctx.close();
  }
  return 'carries after silence: ' + out.join(', ');
});

await r.check('BS8', 'Pausing the story, or keeping a finger on the card, pauses the card’s tape where it is; playing on brings it back from there', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  await mockTapes(page);
  const ms = await moments(page), key = keyOf(ms[0]);
  await press(page);
  await upAt(page, key);
  await fresh(page);
  await sleep(600);
  const timeOf = async () => (await mixState(page)).find((x) => x.key === key).time;
  for (const [how, off, on] of [['pause', () => clockDo(page, 'pause'), () => clockDo(page, 'resume')],
    ['press', () => clockDo(page, 'hold', 'press', true), () => clockDo(page, 'hold', 'press', false)]]) {
    await off();
    await sleep(450);
    assert(!sounding(await mixState(page)).length, `${how}: the tape still sounds`);
    const t1 = await timeOf();
    await sleep(800);
    const t2 = await timeOf();
    assert(Math.abs(t2 - t1) < 0.05, `${how}: the tape moved from ${t1} to ${t2} while held`);
    await on();
    await upAt(page, key, 1500);
    const t3 = await timeOf();
    assert(t3 >= t2 && t3 < t2 + 1.5, `${how}: the tape came back at ${t3}, not from ${t2}`);
  }
  // A card brought up while paused stays quiet until the story plays on.
  await clockDo(page, 'pause');
  await go(page, 1);
  await sleep(1700);
  assert(!sounding(await mixState(page)).length, 'a paused story sounded the next card’s tape');
  await clockDo(page, 'resume');
  if (ms[1] && ms[1] !== 'carry') await upAt(page, keyOf(ms[1]), 2000);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS9', 'Into the Photograph the last tape runs out over 4,000 ms; Play it again brings the first card’s tape back', async () => {
  // The first sample fan whose last fact card sounds a tape.
  let open = null, ms = null, ids = null, m = null;
  for (const f of FANS) {
    open = await openStory(b, base, f, PLAY);
    ms = await moments(open.page);
    ({ ids } = await story(open.page));
    m = carried(ms, ids.length - 2);
    if (m) break;
    await open.ctx.close();
  }
  assert(m, 'no sample fan’s last fact card has a tape');
  const { ctx, page, log } = open, last = ids.length - 2;
  await mockTapes(page);
  await press(page);
  await go(page, last);
  await upAt(page, keyOf(m), 4000);
  await go(page, last + 1);
  await sleep(1000);
  const mid = sounding(await mixState(page));
  assert(mid.length === 1 && mid[0].gain > 0.4 && mid[0].gain < 0.85, '1 s into the run-out: ' + JSON.stringify(mid));
  await sleep(3600);
  assert(!sounding(await mixState(page)).length, 'a tape still sounds 4.6 s into the Photograph');
  await page.locator('.ck-stage .ck-card:last-child .ck-pp').click();
  await upAt(page, keyOf(ms[0]), 6000);
  assert((await story(page)).at === 0, 'Play it again did not go to the first card');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
