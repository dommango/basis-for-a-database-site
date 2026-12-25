// Acceptance checks for Bisco Cracked's sound: A7-recap and BS1 to BS22, on the sample fans. The story plays a
// soundtrack of six songs, so most cards carry the song on: a check that needs a card with a song of its own uses
// the first card that brings a new one in (turn).
// Usage: node tests/biscuits-cracked-sound.mjs   (after python3 -I export.py && node build.mjs)
// On its own: npm --prefix hub run test:biscuits-cracked-sound
//
// Nothing reaches the network: api.relisten.net answers with a recording built from the lengths this
// archive baked for the night asked about, and archive.org with silent clips, a byte range as a slice of the
// size it asks for. Autoplay is relaxed in this browser so a tape primed after the relisten answer arrives
// really plays.
import { serve, browser, reporter, assert, sleep } from './harness.mjs';
import { FANS, openStory, story, go, start, settle, mockTapes, ARCHIVE as ARCHIVE_HOST, RELISTEN as RELISTEN_HOST } from './cracked-story.mjs';

const { server, base } = await serve();
const r = reporter();
const b = await browser({ args: ['--autoplay-policy=no-user-gesture-required'] });
const D3 = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js';
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const RELISTEN = RELISTEN_HOST, ARCHIVE = ARCHIVE_HOST;
const TAPE = [RELISTEN, ARCHIVE];
const outside = (log) => log.requests.filter((u) => !u.startsWith(base) && !FONTS.test(u) && u !== D3 && !u.startsWith('data:') && !TAPE.some((re) => re.test(u)));
const fan = (id) => FANS.find((f) => f.id === id);
const PLAY = { play: true };   // a tape sounds only while the story plays
const FINDING = 'Finding the tape…', CARRIES = 'The tape carries on.';

const mixState = (page) => page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').sound.state());
const sounding = (s) => s.filter((x) => !x.paused && x.gain > 0.01);
const foot = (page) => page.evaluate(() => { const c = [...document.querySelectorAll('.ck-stage .ck-card')].pop(); return c ? c.querySelector('.ck-foot').textContent : null; });
const press = (page) => page.locator('.ck-stage .ck-card:last-child .ck-snd').click();
// The moment each card plays: its own, or for a carry the one it carries (null: nothing on tape anywhere).
const moments = (page) => page.evaluate(() => {
  const v = window.__hub.view('biscuits-cracked');
  const at = (i) => v.F.cards[v.ids[i]].moment;
  return v.ids.map((id, i) => {
    let x = i;
    while (x >= 0 && at(x) && at(x).carry) x--;
    const m = x >= 0 ? at(x) : null;
    return m ? { date: m.show.date, i: m.show.i, k: m.k, cue: m.cue, other: m.other, moved: m.moved, canon: m.canon, say: m.say, carry: x !== i, from: x } : null;
  });
});
// A part's backups, in the shape moments gives: what plays when card i's song will not come.
const backupsOf = (page, i) => page.evaluate((j) => {
  const v = window.__hub.view('biscuits-cracked'), m = v.F.cards[v.ids[j]].moment;
  return v.F.soundtrack.parts.find((p) => p.moment === m).backups
    .map((b) => ({ date: b.show.date, i: b.show.i, k: b.k, cue: b.cue, other: b.other, moved: b.moved, canon: b.canon, say: b.say }));
}, i);
// The first card after the first that brings a song of its own in: the soundtrack's first change of song.
const turn = (ms) => ms.findIndex((m, i) => i > 0 && m && !m.carry);
// What the tape line says for moment m, as the card's own or carried: the soundtrack's words for its part, or for a
// backup what kind of take it is.
const wanted = (page, m) => page.evaluate((x) => {
  const v = window.__hub.view('biscuits-cracked'), s = v.ctx.data.shows[x.i];
  const whose = x.carry ? 'The tape carries on.' : x.say || (x.canon ? (x.other ? 'The top-rated take of this song.' : 'The top-rated take of this song. You were there.')
    : x.other ? 'Not one of your nights.' : x.moved ? 'No tape of that night. This is another of yours.' : 'Your night.');
  return `${v.k.T(s.tracks[x.k].song)} · ${s.date}${whose}`;
}, m);
const keyOf = (m) => `${m.i}:${m.k}:${m.cue}`;
async function upAt(page, key, ms = 4000) {
  await page.waitForFunction((k) => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => x.key === k && !x.paused && x.gain > 0.85),
    key, { timeout: ms });
}
// The card on the stage starts its own clock again, so a check has the card's whole dwell before the story moves on.
const fresh = (page) => page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').clock.again());
const clockDo = (page, f, ...a) => page.evaluate(([w, x]) => window.HUB.hub.instance('biscuits-cracked').clock[w](...x), [f, a]);
// Sample the mix every 50 ms for ms: the loudest gain at each sample, and how many voices sounded.
const sample = (page, ms) => page.evaluate((span) => new Promise((done) => {
  const out = [], t0 = performance.now(), snd = window.HUB.hub.instance('biscuits-cracked').sound;
  const tick = () => {
    const s = snd.state().filter((x) => !x.paused);
    out.push({ t: performance.now() - t0, top: Math.max(0, ...s.map((x) => x.gain)), n: s.filter((x) => x.gain > 0.01).length });
    if (performance.now() - t0 < span) setTimeout(tick, 50); else done(out);
  };
  tick();
}), ms);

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

await r.check('BS1', 'Each card’s tape line names the song really playing and its date, then whose night; a carry names the tape it carries', async () => {
  const { ctx, page } = await openStory(b, base, fan('a'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  const ms = await moments(page);
  await press(page);
  const seen = new Set();
  for (let i = 0; i < ms.length; i++) {
    if (i) await go(page, i);
    await fresh(page);
    const m = ms[i];
    assert(m, `card ${i} has no tape to play`);
    await upAt(page, keyOf(m));
    await page.waitForFunction((w) => { const c = [...document.querySelectorAll('.ck-stage .ck-card')].pop(); return c.querySelector('.ck-foot').textContent === w; },
      await wanted(page, m), { timeout: 2000 }).catch(() => {});
    const got = await foot(page), want = await wanted(page, m);
    assert(got === want, `card ${i}: "${got}", wanted "${want}"`);
    seen.add(m.carry ? 'carry' : m.canon ? 'standard' : m.other ? 'other' : m.moved ? 'moved' : m.cue === 'tail' ? 'segue' : 'yours');
  }
  await ctx.close();
  return [...seen].join(', ');
});

await r.check('BS2', 'On a link where archive.org takes 1.5 s, the next card’s tape is primed while a card is up, at its cue (a slice of it, fetched by byte range), held at gain 0, and is heard within 400 ms of the hand-off; the tapes cross over 1,000 ms; a carry leaves the tape playing', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  await mockTapes(page, { delay: 1500 });
  const ms = await moments(page), { ids } = await story(page);
  await press(page);
  await upAt(page, keyOf(ms[0]), 6000);
  await fresh(page);
  const next = ms.findIndex((m, i) => i > 0 && m && keyOf(m) !== keyOf(ms[0]));
  await page.waitForFunction((k) => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => x.key === k && x.state === 'ready'), keyOf(ms[next]), { timeout: 6000 });
  const primed = (await mixState(page)).find((x) => x.key === keyOf(ms[next]));
  assert(primed.slice && primed.src.startsWith('blob:') && primed.gain < 0.001, 'the primed tape is not a slice held at 0: ' + JSON.stringify(primed));
  const cue = await page.evaluate(async (m) => {
    const s = window.__hub.ctx().data.shows[m.i], tape = await window.HUB.fetchTape(s);
    return window.HUB.tapeCue(s, tape, m.k, m.cue);
  }, ms[next]);
  assert(Math.abs(primed.pos - cue.at) < 0.5, `the primed tape is not cued at ${cue.at}: it stands at ${primed.pos}`);
  // Inside the set the two tapes cross: both sound part way through, then only the incoming one.
  const n = next;
  const heardIn = await page.evaluate(([j, k]) => new Promise((done) => {
    const inst = window.HUB.hub.instance('biscuits-cracked'), t0 = performance.now();
    window.__ckRun = inst.player.go(j);
    const tick = () => {
      if (inst.sound.state().some((x) => x.key === k && !x.paused && x.gain > 0.05)) done(performance.now() - t0);
      else if (performance.now() - t0 > 3000) done(Infinity); else setTimeout(tick, 10);
    };
    tick();
  }), [n, keyOf(ms[n])]);
  assert(heardIn < 400, `the next card's tape was heard ${Math.round(heardIn)} ms after the hand-off`);
  await sleep(400);
  const mid = sounding(await mixState(page));
  assert(mid.length === 2, `${mid.length} tapes sounding mid-segue: ${JSON.stringify(mid)}`);
  await settle(page);
  await upAt(page, keyOf(ms[n]));
  await page.waitForFunction(() => window.HUB.hub.instance('biscuits-cracked').sound.state().filter((x) => !x.paused && x.gain > 0.01).length <= 1, null, { timeout: 1500 });
  // The card after carries: the tape on the card before plays on, untouched.
  const d = n + 1;
  assert(ids[d] === 'songs' && ms[d] && ms[d].carry, 'fan B’s songs card does not carry a tape');
  await go(page, d - 1);
  await upAt(page, keyOf(ms[d - 1]), 6000);
  await fresh(page);
  await go(page, d);
  await sleep(400);
  const kept = sounding(await mixState(page));
  assert(kept.length === 1 && kept[0].key === keyOf(ms[d - 1]) && kept[0].gain > 0.85, 'the carry moved the sound: ' + JSON.stringify(kept));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `primed at ${cue.at.toFixed(1)} s, heard ${Math.round(heardIn)} ms after the hand-off`;
});

await r.check('BS3', 'A set break never goes silent: the tapes cross over 2,000 ms under the plate; a skipped stop finishes the cross in 250 ms', async () => {
  const { ctx, page } = await openStory(b, base, fan('b'), PLAY);
  await mockTapes(page);
  const ms = await moments(page), { ids } = await story(page);
  const s = ids.indexOf('songs');
  await press(page);
  await go(page, s);
  await upAt(page, keyOf(ms[s]));
  await page.waitForFunction((k) => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => x.key === k && x.state === 'ready'), keyOf(ms[s + 1]), { timeout: 4000 });
  await fresh(page);
  await start(page, s + 1);
  const run = await sample(page, 2600);
  await settle(page);
  const quiet = run.filter((x) => x.top < 0.3);
  assert(!quiet.length, `the stop fell to ${Math.min(...run.map((x) => x.top)).toFixed(2)} at ${quiet.map((x) => Math.round(x.t)).slice(0, 4).join(', ')} ms`);
  const both = run.filter((x) => x.n === 2).map((x) => x.t);
  assert(both.length && both[both.length - 1] - both[0] > 1500, `the tapes crossed for only ${both.length ? Math.round(both[both.length - 1] - both[0]) : 0} ms`);
  await upAt(page, keyOf(ms[s + 1]), 2500);
  await go(page, s);
  await upAt(page, keyOf(ms[s]), 3500);
  await page.waitForFunction(() => window.HUB.hub.instance('biscuits-cracked').sound.state().filter((x) => !x.paused && x.gain > 0.01).length <= 1, null, { timeout: 3000 });
  await fresh(page);
  await start(page, s + 1);
  await page.waitForSelector('.ck-plate', { timeout: 2000 });
  const t0 = Date.now();
  await page.evaluate(() => window.HUB.hub.instance('biscuits-cracked').player.go(99));
  await upAt(page, keyOf(ms[s + 1]), 1500);
  const skipped = Date.now() - t0;
  await settle(page);
  assert(skipped < 1000, `the skipped stop's tape took ${skipped} ms to come up`);
  await ctx.close();
  return `lowest ${Math.min(...run.map((x) => x.top)).toFixed(2)} across the stop; skipped stop up in ${skipped} ms`;
});

await r.check('BS4', 'Reduced motion changes the picture only: the tapes still cross over 1,000 ms', async () => {
  const { ctx, page } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  const ms = await moments(page), t = turn(ms);
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await go(page, t - 1);
  await page.waitForFunction((k) => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => x.key === k && x.state === 'ready'), keyOf(ms[t]), { timeout: 4000 });
  await go(page, t);
  await sleep(500);
  const mid = sounding(await mixState(page));
  assert(mid.length === 2, `${mid.length} tapes sounding 500 ms after a calm hand-off`);
  await upAt(page, keyOf(ms[t]));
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
  assert(!(await mixState(page)).some((x) => x.src), 'a tape is still being fetched after the sound was turned off');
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
  await upAt(page, keyOf(ms[3]), 6000);
  await ctx.close();
});

await r.check('BS7', 'Every card of every sample fan plays a song: none is quiet by design, and each card’s line names what plays', async () => {
  const out = [];
  for (const f of FANS) {
    const { ctx, page, log } = await openStory(b, base, f, { ...PLAY, reducedMotion: 'reduce' });
    await mockTapes(page);
    const ms = await moments(page);
    const none = ms.map((m, i) => (m ? null : i)).filter((i) => i != null);
    assert(!none.length, `fan ${f.id}: cards ${none.join(', ')} have no song`);
    await press(page);
    for (let i = 0; i < ms.length; i++) {
      if (i) await go(page, i);
      await fresh(page);
      await upAt(page, keyOf(ms[i]), 6000);
      const got = await foot(page);
      assert(got !== FINDING && got.includes(' · '), `fan ${f.id} card ${i}: "${got}"`);
    }
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    out.push(`${f.id} ${ms.length}`);
    await ctx.close();
  }
  return 'cards with a song: ' + out.join(', ');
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
  await upAt(page, keyOf(ms[1]), 3000);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS9', 'The soundtrack looks back with I Remember When from Where you saw them, then closes on Magellan, brought in by The night you missed and played on under the Photograph; Play it again brings Home Again back', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), PLAY);
  await mockTapes(page);
  const ms = await moments(page), { ids } = await story(page), last = ids.length - 1;
  const top = keyOf(ms[last]);
  const title = (m) => page.evaluate((x) => window.__hub.ctx().data.songs[window.__hub.ctx().data.shows[x.i].tracks[x.k].song].title, m);
  const song = await title(ms[last]);
  assert(song === 'Magellan' && ms[last].carry && ids[ms[last].from] === 'missed', `the Photograph plays ${song} (${top}), not Magellan carried from The night you missed`);
  assert(await title(ms[ids.indexOf('where')]) === 'I Remember When' && !ms[ids.indexOf('where')].carry, 'Where you saw them does not bring in I Remember When');
  assert(await title(ms[0]) === 'Home Again', 'the soundtrack does not open on Home Again');
  await press(page);
  await go(page, last - 1);
  await upAt(page, keyOf(ms[last - 1]), 4000);
  await go(page, last);
  await upAt(page, top, 4000);
  await sleep(3000);
  const on = sounding(await mixState(page));
  assert(on.length === 1 && on[0].key === top && on[0].gain > 0.85, 'the Photograph’s tape did not play on: ' + JSON.stringify(on));
  await page.locator('.ck-stage .ck-card:last-child .ck-pp').click();
  await upAt(page, keyOf(ms[0]), 6000);
  await page.waitForFunction(() => window.HUB.hub.instance('biscuits-cracked').player.at() === 0, null, { timeout: 4000 }).catch(() => {});
  assert((await story(page)).at === 0, 'Play it again did not go to the first card');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS10', 'A tape that will not come gives way: no relisten source falls back to the song\u2019s next best take; a tape that errors on archive.org to the next', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), { ...PLAY, reducedMotion: 'reduce' });
  const ms = await moments(page);
  const m = ms[0];
  await mockTapes(page);
  // relisten no longer knows the night of the first card's take; archive.org refuses the next take's own file.
  await page.route(RELISTEN, (route) => (route.request().url().endsWith('/' + m.date) ? route.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } }) : route.fallback()));
  const backups = await backupsOf(page, 0);
  assert(m.canon, 'the first card does not play its song\u2019s top-rated take: ' + JSON.stringify(m));
  assert(backups.length >= 2 && !backups.some((x) => x.canon), 'the first card has too few backups: ' + JSON.stringify(backups));
  await press(page);
  await upAt(page, keyOf(backups[0]), 8000);
  await page.waitForFunction(() => [...document.querySelectorAll('.ck-stage .ck-card')].pop().querySelector('.ck-foot').textContent.includes(' · '), null, { timeout: 2000 });
  const got = await foot(page), want = await wanted(page, backups[0]);
  assert(got === want, `the fallback reads "${got}", wanted "${want}"`);
  // Off and on again, with archive.org failing that take's file: the next take plays.
  await press(page);
  await sleep(400);
  const bad = `https://archive.org/download/${backups[0].date}/`;
  await page.route(ARCHIVE, (route) => (route.request().url().startsWith(bad) ? route.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } }) : route.fallback()));
  await press(page);
  await upAt(page, keyOf(backups[1]), 8000);
  assert(!outside(log).length, 'unexpected: ' + outside(log).join(', '));
  await ctx.close();
  return `top-rated ${m.date} -> ${backups[0].date} -> ${backups[1].date}`;
});

await r.check('BS11', 'A tape slow to arrive stays at gain 0 until it really plays; the tape before plays on meanwhile and the line says it is finding the tape', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  const ms = await moments(page), t = turn(ms);
  assert(ms[t].date !== ms[0].date, 'fan B’s first two songs play the same night');
  // archive.org takes 2.5 s to send the second song's tape, so it cannot be primed before the hand-off.
  const slow = `https://archive.org/download/${ms[t].date}/`;
  await page.route(ARCHIVE, async (route) => {
    if (route.request().method() !== 'HEAD' && route.request().url().startsWith(slow)) await new Promise((r) => setTimeout(r, 2500));
    return route.fallback();
  });
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await go(page, t);
  await sleep(300);
  const st = await mixState(page), inc = st.find((x) => x.key === keyOf(ms[t]));
  const line = await foot(page);
  assert(inc && inc.gain < 0.001, 'the incoming tape is not held at 0 before it plays: ' + JSON.stringify(inc));
  assert(sounding(st).some((x) => x.key === keyOf(ms[0]) && x.gain > 0.85), 'the tape before fell silent while the next was found: ' + JSON.stringify(st));
  assert(line === FINDING, `the line reads "${line}" before the tape plays`);
  await upAt(page, keyOf(ms[t]), 8000);
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS13', 'On a link slower than a card, the first tape to arrive plays even after its card has gone, until the card on the stage has its own', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  const ms = await moments(page), t = turn(ms);
  assert(ms[t].date !== ms[0].date, 'fan B’s first two songs play the same night');
  // archive.org sends card 0's tape after 1.5 s and card t's after 4 s; the story moves to card t at once.
  const slow = { [ms[0].date]: 1500, [ms[t].date]: 4000 };
  await page.route(ARCHIVE, async (route) => {
    const date = route.request().url().split('/download/')[1].split('/')[0];
    if (slow[date] && route.request().method() !== 'HEAD') await new Promise((r) => setTimeout(r, slow[date]));
    return route.fallback();
  });
  await press(page);
  await go(page, t);
  await fresh(page);
  await upAt(page, keyOf(ms[0]), 3500);
  assert((await story(page)).at === t, `the story did not stay on card ${t}`);
  const st = await mixState(page), inc = st.find((x) => x.key === keyOf(ms[t]));
  assert(!inc || inc.gain < 0.001, `card ${t}’s tape sounded before it played: ` + JSON.stringify(inc));
  await fresh(page);
  await upAt(page, keyOf(ms[t]), 6000);
  await sleep(1500);
  const after = sounding(await mixState(page)).map((x) => x.key);
  assert(after.length === 1 && after[0] === keyOf(ms[t]), `card 0’s tape did not give way to card ${t}’s: ` + JSON.stringify(after));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

await r.check('BS14', 'Turning the sound off while a tape is still being found leaves nothing to play: the tape that arrives later is not played', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  // relisten answers 1.5 s after it is asked, so the sound goes off while the first card's tape is still being found.
  await page.route(RELISTEN, async (route) => { await new Promise((done) => setTimeout(done, 1500)); return route.fallback(); });
  await press(page);
  await sleep(300);
  await press(page);
  await sleep(2500);
  const st = await mixState(page);
  assert(!sounding(st).length, 'a tape sounds with the sound off: ' + JSON.stringify(sounding(st)));
  assert(!st.some((x) => x.src), 'a tape is being fetched with the sound off: ' + JSON.stringify(st));
  assert((await foot(page)) === '', 'the tape line shows with the sound off');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

// Every <audio> the page makes, kept in window.__audios, so a check can break the stream under one.
function recordAudio() {
  const A = window.Audio;
  window.__audios = [];
  window.Audio = function (...a) { const x = new A(...a); window.__audios.push(x); return x; };
}

await r.check('BS15', 'A tape that fails after it has come (a stream that drops mid-play) gives way to the card’s next tape', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('a'), { ...PLAY, reducedMotion: 'reduce', init: recordAudio });
  await mockTapes(page);
  const m = (await moments(page))[0];
  const b0 = (await backupsOf(page, 0)).find((x) => keyOf(x) !== keyOf(m)), next = b0 && keyOf(b0);
  assert(next, 'the first card has no backup tape');
  await press(page);
  await upAt(page, keyOf(m));
  await fresh(page);
  const src = (await mixState(page)).find((x) => x.key === keyOf(m)).src;
  await page.evaluate((s) => window.__audios.find((x) => x.getAttribute('src') === s).dispatchEvent(new Event('error')), src);
  await upAt(page, next, 6000);
  await page.waitForFunction(() => [...document.querySelectorAll('.ck-stage .ck-card')].pop().querySelector('.ck-foot').textContent.includes(' · '), null, { timeout: 2000 });
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${keyOf(m)} dropped, ${next} plays`;
});

// An AudioContext that stays suspended until window.__allow is set, as one a browser will not start without a tap.
function heldContext() {
  const AC = window.AudioContext;
  window.AudioContext = class extends AC {
    constructor(...a) { super(...a); this.held = true; }
    get state() { return this.held ? 'suspended' : super.state; }
    resume() { if (window.__allow && this.held) { this.held = false; this.dispatchEvent(new Event('statechange')); } return super.resume(); }
  };
  navigator.audioSession = { type: 'auto' };
}

await r.check('BS12', 'Sound on asks for the playback audio session (the iPhone silent switch); while the browser will not let the tape sound the line offers Tap to hear it', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, init: heldContext });
  await mockTapes(page);
  const ms = await moments(page);
  await press(page);
  assert(await page.evaluate(() => navigator.audioSession.type) === 'playback', 'the audio session was not set to playback');
  await sleep(300);
  const before = await foot(page);
  assert(before === 'Tap to hear it', `the line reads "${before}" while the audio cannot sound`);
  await page.evaluate(() => { window.__allow = true; });
  await page.locator('.ck-stage .ck-card:last-child .ck-hear').click();
  await upAt(page, keyOf(ms[0]));
  await page.waitForFunction(() => [...document.querySelectorAll('.ck-stage .ck-card')].pop().querySelector('.ck-foot').textContent.includes(' · '), null, { timeout: 2000 });
  assert((await story(page)).at === 0, 'the tap moved the story on');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

// An iPhone's AudioContext sent to the background: interrupted while the tab is hidden, and woken again only by a
// resume() called inside a tap, never by one from the page's own way back.
function interruptedContext() {
  const AC = window.AudioContext, TAPS = ['click', 'pointerup', 'touchend', 'keydown'];
  window.AudioContext = class extends AC {
    constructor(...a) {
      super(...a);
      this.cut = false;
      window.__ac = this;
      document.addEventListener('visibilitychange', () => { if (document.hidden && !this.cut) { this.cut = true; this.dispatchEvent(new Event('statechange')); } });
    }
    get state() { return this.cut ? 'interrupted' : super.state; }
    resume() {
      const e = window.event;
      if (this.cut && e && e.isTrusted && TAPS.includes(e.type)) { this.cut = false; this.dispatchEvent(new Event('statechange')); }
      return super.resume();
    }
  };
}

await r.check('BS16', 'Back from the background with the audio interrupted (an iPhone), the line offers Tap to hear it; the first tap anywhere on the card wakes it and the card stays, naming its own tape; the next tap moves on', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, init: interruptedContext });
  await mockTapes(page);
  const ms = await moments(page);
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await fresh(page);
  const hide = (h) => page.evaluate((x) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  await hide(true);
  await sleep(450);
  await hide(false);
  await sleep(300);
  const { at } = await story(page);
  assert(await page.evaluate(() => window.__ac.state) === 'interrupted', 'the page woke the audio outside a tap');
  const back = await foot(page);
  assert(back === 'Tap to hear it', `back from the background the line reads "${back}"`);
  await fresh(page);
  const box = await page.locator('.ck-stage').boundingBox();
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.waitForFunction(() => [...document.querySelectorAll('.ck-stage .ck-card')].pop().querySelector('.ck-foot').textContent.includes(' · '), null, { timeout: 2000 });
  assert(await page.evaluate(() => window.__ac.state) === 'running', 'the tap on the card did not wake the audio');
  assert((await story(page)).at === at, 'the tap that woke the audio also moved the story on');
  const m = ms[at];
  assert(m && (await foot(page)) === await wanted(page, m), 'the line does not name the card\'s own tape: ' + await foot(page));
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  await sleep(30);
  await page.waitForFunction(() => !window.HUB.hub.instance('biscuits-cracked')?.player.busy(), null, { timeout: 3000 });
  assert((await story(page)).at === at + 1, 'the next tap did not move the story on');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
});

// Every go the clock makes, when, with the card’s clock, its dwell, where and how long it stood for its tape and
// the tapes really playing at that moment.
function watchGo() {
  const inst = window.HUB.hub.instance('biscuits-cracked'), go = inst.player.go;
  window.__ckGo = [];
  inst.player.go = (j) => {
    const s = inst.clock.state();
    window.__ckGo.push({ from: inst.player.at(), to: j, t: performance.now(), ct: s.ct, dwell: s.dwell, stand: s.stand, stood: s.stood,
      playing: inst.sound.state().filter((x) => x.state === 'playing').map((x) => x.key) });
    return go(j);
  };
}
// Put the card on the stage ms before the point near the end of its dwell where it would stand for its tape, and let
// its clock run from there.
const nearStand = (page, ms) => page.evaluate((before) => {
  const c = window.HUB.hub.instance('biscuits-cracked').clock;
  c.seek(c.state().stand - before);
  c.still();
}, ms);
const goneFrom = (page, i, ms) => page.waitForFunction((x) => (window.__ckGo || []).some((g) => g.from === x), i, { timeout: ms }).then(() => page.evaluate((x) => window.__ckGo.find((g) => g.from === x), i));

await r.check('BS17', 'A card whose tape has not sounded 2 s before the end of its dwell stands there for it, saying it is finding the tape; once it sounds, the last 2 s of the card play under it', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), PLAY);
  await mockTapes(page);
  const ms = await moments(page), t = turn(ms);
  assert(ms[t].date !== ms[0].date, 'fan B’s first two songs play the same night');
  // archive.org holds card t's night until the check lets it go.
  let open = null;
  const gate = new Promise((done) => { open = done; });
  const late = `https://archive.org/download/${ms[t].date}/`;
  await page.route(ARCHIVE, async (route) => { if (route.request().url().startsWith(late)) await gate; return route.fallback().catch(() => {}); });
  await press(page);
  await upAt(page, keyOf(ms[0]));
  await go(page, t);
  await page.evaluate(watchGo);
  await nearStand(page, 300);
  await sleep(1800);
  const held = await page.evaluate(() => { const s = window.HUB.hub.instance('biscuits-cracked').clock.state(); return { at: window.HUB.hub.instance('biscuits-cracked').player.at(), ct: s.ct, stand: s.stand, stood: s.stood }; });
  assert(held.at === t && held.ct === held.stand && held.stood > 1000, `the card did not stand for its tape: ${JSON.stringify(held)}`);
  assert((await foot(page)) === FINDING, `the line reads "${await foot(page)}" while the card stands`);
  await page.evaluate(() => { window.__open = performance.now(); });
  open();
  const g = await goneFrom(page, t, 5000);
  const opened = await page.evaluate(() => window.__open);
  assert(g.stood >= 1400 && g.stood < 3000, `card ${t} stood ${Math.round(g.stood)} ms for its tape`);
  assert(g.t - opened >= 2000 && g.t - opened < 3500, `card ${t} moved on ${Math.round(g.t - opened)} ms after its tape was let through`);
  assert(g.playing.includes(keyOf(ms[t])), `card ${t} moved on without its tape playing: ` + JSON.stringify(g.playing));
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `card ${t} stood ${Math.round(g.stood)} ms, then played ${Math.round(g.t - opened)} ms under its tape`;
});

await r.check('BS18', 'A card whose song never sounds stands no longer than 3,000 ms, and the card the sound was turned on at 6,000 ms; then the rest of its dwell runs out and the story moves on (reduced motion, on its timer)', async () => {
  const out = [];
  for (const [first, cap] of [[true, 6000], [false, 3000]]) {
    const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
    await mockTapes(page);
    const ms = await moments(page), card = first ? 0 : turn(ms);
    // archive.org holds every tape back far longer than the check (card 0's comes when a later card is the one checked).
    const fast = card ? `https://archive.org/download/${ms[0].date}/` : null;
    await page.route(ARCHIVE, async (route) => {
      if (!fast || !route.request().url().startsWith(fast)) await sleep(20000);
      return route.fallback().catch(() => {});
    });
    await press(page);
    if (card) { await upAt(page, keyOf(ms[0])); await go(page, card); }
    await page.evaluate(watchGo);
    const from = await page.evaluate(() => performance.now());
    await nearStand(page, 200);
    const g = await goneFrom(page, card, cap + 5000);
    const took = g.t - from, rest = g.dwell - g.stand;
    assert(Math.abs(g.stood - cap) < 1 && g.ct - g.dwell < 150, `card ${card} stood ${Math.round(g.stood)} ms, not ${cap}, and left at ${Math.round(g.ct)} of ${g.dwell}`);
    assert(took >= 200 + cap + rest - 100 && took < 200 + cap + rest + 500, `card ${card} left ${Math.round(took)} ms after the clock was put 200 ms short of its stand`);
    assert(!g.playing.includes(keyOf(ms[card])), `card ${card}'s tape played: ` + JSON.stringify(g.playing));
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    out.push(`card ${card} stood ${Math.round(g.stood)} ms`);
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BS19', 'When archive.org sits on the first song (its size never answered), the next backup is raced 2.5 s in and sounds under the first card, named as what plays; a song that comes in time is never raced', async () => {
  const out = [];
  for (const stuck of [true, false]) {
    const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
    await mockTapes(page);
    const m = (await moments(page))[0], [next] = await backupsOf(page, 0);
    assert(next && next.date !== m.date, 'the first card has no backup on another night');
    const held = `https://archive.org/download/${m.date}/`;
    await page.route(ARCHIVE, async (route) => {
      if (route.request().url().startsWith(held)) await sleep(stuck ? 20000 : 600);
      return route.fallback().catch(() => {});
    });
    const from = Date.now();
    await press(page);
    const plays = stuck ? next : m;
    await upAt(page, keyOf(plays), 6000);
    const took = Date.now() - from;
    assert((await story(page)).at === 0, 'the story left the first card before its song came');
    const got = await foot(page), want = await wanted(page, plays);
    assert(got === want, `the line reads "${got}", wanted "${want}"`);
    if (!stuck) assert(!log.requests.some((u) => u.startsWith(`https://archive.org/download/${next.date}/`)), 'a backup was asked for though the song came in time');
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    out.push(`${stuck ? 'stuck' : 'slow'}: ${took} ms`);
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BS20', 'When the first song and its backup are both stuck the third take is raced too; with the sound turned off while a song is stuck, no backup is asked for', async () => {
  const out = [];
  for (const off of [false, true]) {
    const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
    await mockTapes(page);
    const m = (await moments(page))[0], backups = await backupsOf(page, 0), of = (x) => `https://archive.org/download/${x.date}/`;
    const stuck = off ? [of(m)] : [of(m), of(backups[0])];
    await page.route(ARCHIVE, async (route) => {
      if (stuck.some((u) => route.request().url().startsWith(u))) await sleep(20000);
      return route.fallback().catch(() => {});
    });
    const from = Date.now();
    await press(page);
    if (off) {
      await sleep(1000);
      await press(page);
      await sleep(7000);
      const late = log.requests.filter((u) => ARCHIVE.test(u) && !u.startsWith(of(m)));
      assert(!late.length, 'a backup was asked for with the sound off: ' + late.join(', '));
    } else {
      await upAt(page, keyOf(backups[1]), 9000);
      out.push(`third take after ${Date.now() - from} ms`);
    }
    assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
    await ctx.close();
  }
  return out.join(', ');
});

await r.check('BS21', 'A first song that starts to come and then freezes is raced as one that never came is', async () => {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, reducedMotion: 'reduce' });
  await mockTapes(page);
  const m = (await moments(page))[0], [next] = await backupsOf(page, 0);
  // The first song's bytes: one stretch, then nothing more until it is let go.
  await page.evaluate((held) => {
    const real = window.fetch;
    window.fetch = (url, o = {}) => {
      if (!String(url).startsWith(held) || o.method === 'HEAD') return real(url, o);
      const body = new ReadableStream({ start(c) {
        c.enqueue(new Uint8Array(500));
        if (o.signal) o.signal.addEventListener('abort', () => c.error(new DOMException('let go', 'AbortError')));
      } });
      return Promise.resolve(new Response(body, { status: 206, headers: { 'content-type': 'audio/wav' } }));
    };
  }, `https://archive.org/download/${m.date}/`);
  const from = Date.now();
  await press(page);
  await upAt(page, keyOf(next), 6000);
  const took = Date.now() - from;
  assert((await story(page)).at === 0, 'the story left the first card before its song came');
  assert(!log.errors.length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return `${took} ms`;
});

// Play, with sound, from the shows step, noting each thing the first tape's line on the cooking screen said, until a
// tape sounds. first(route) answers for the pinned night's requests, and other for every other night's.
async function cookWith(first, other = (q) => q.fallback()) {
  const { ctx, page, log } = await openStory(b, base, fan('b'), { ...PLAY, phone: true });
  await mockTapes(page);
  const m = (await moments(page))[0], backups = await backupsOf(page, 0);
  const line = await page.evaluate((x) => { const v = window.__hub.view('biscuits-cracked'); return `First tape · ${v.k.T(v.ctx.data.shows[x.i].tracks[x.k].song)}`; }, m);
  for (const host of TAPE) await page.route(host, (q) => (q.request().url().includes(m.date) ? first : other)(q));
  await page.evaluate(() => window.HUB.hub.reopen('shows'));
  await page.waitForSelector('.ck-crack');
  await page.evaluate(() => {
    window.__said = [];
    new MutationObserver(() => {
      const li = document.querySelector('.ck-cook .ck-steps li:last-child'), s = li && li.innerText.replace(/\s+/g, ' ').replace(/^\S+ /, '');
      if (s && s !== window.__said[window.__said.length - 1]) window.__said.push(s);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await page.locator('.ck-crack').tap();
  await page.waitForFunction(() => window.HUB.hub.instance('biscuits-cracked').sound.state().some((x) => !x.paused && x.gain > 0.85), null, { timeout: 12000 });
  const out = { m, backups, line, said: await page.evaluate(() => window.__said), foot: await foot(page) };
  assert(!log.errors.filter((e) => !/404|Failed to load/.test(e)).length, log.errors.slice(0, 2).join('; '));
  await ctx.close();
  return out;
}

await r.check('BS22', 'The cooking screen names the take that plays: one that steps in is named as soon as it is found or arrives, and no date is given while two race', async () => {
  const wait = (ms) => async (q) => { await sleep(ms); return q.fallback().catch(() => {}); };
  const late = (ms) => (q) => (ARCHIVE.test(q.request().url()) ? wait(ms)(q) : q.fallback());
  const none = (q) => (RELISTEN.test(q.request().url()) ? q.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }) : q.fallback());
  const [missing, raced, both, plain] = await Promise.all([cookWith(none, late(300)), cookWith(late(9000), late(150)), cookWith(late(9000), late(2500)), cookWith((q) => q.fallback())]);
  const dates = (x) => x.said.map((s) => (/\d{4}-\d\d-\d\d/.exec(s) || [null])[0]), credited = (x) => /\d{4}-\d\d-\d\d/.exec(x.foot)[0];
  const tell = (x) => JSON.stringify({ said: x.said, foot: x.foot });
  for (const x of [missing, raced]) {
    const to = x.backups[0].date;
    assert(credited(x) === to && x.said.at(-1) === `${x.line}, ${to} playing`, 'the take that stepped in is not the one named: ' + tell(x));
    assert(dates(x).lastIndexOf(x.m.date) < dates(x).indexOf(to), 'the first take was named again: ' + tell(x));
  }
  assert(missing.said.includes(`${missing.line}, ${missing.backups[0].date} Found. Asking archive.org for the file.`), 'the take found is not named until it plays: ' + tell(missing));
  for (const x of [raced, both]) assert(x.said.includes(`${x.line} That tape is slow. Trying another take too.`), 'a race still names a date: ' + tell(x));
  assert(credited(both) !== both.m.date && !dates(both).slice(both.said.findIndex((s) => /Trying another/.test(s))).some(Boolean), 'a date was named that nothing had settled: ' + tell(both));
  assert(credited(plain) === plain.m.date && dates(plain).every((d) => d === plain.m.date), 'the pinned take: ' + tell(plain));
});

await b.close();
server.close();
process.exit(r.summary() ? 1 : 0);
