// Call the Jam's sound: the day's take, heard for just the seconds the reader asked for. Bisco Cracked's tape path:
// the night's recording from api.relisten.net (HUB.fetchTape), the take found on it (HUB.tapeCue), and CLIP_SECS
// (name-that-jam-game.js) of it from the clip's start fetched by byte range from archive.org (HUB.crackedSlice), so
// one listen costs a few hundred KB; where a slice cannot be had the track streams from the start (a #t= fragment). One <audio> through a
// GainNode, so the clip rises over IN ms and is cut with a short fall at exactly its length even on an iPhone, where
// audio.volume cannot be set by script; how loud it rises to is worked out for each clip (name-that-jam-level.js).
//
// The page calls load() as it opens, so the slice is usually there by the first press. That only fetches: the element
// and the audio context are made, unlocked with a moment of silence and the audio session set to playback inside the
// first press, the one gesture iOS needs, and nothing sounds before it. It takes the speakers from the
// player bar (HUB.player.take) while it plays.
//
// Once the song is settled the tape plays on (playOn): the slice again from its start, uncut, and then the rest of the
// track, streamed from archive.org by a second element, which is asked for nothing before that. The whole jam (playWhole)
// is streamed by that same element, from the take's first second.
(function () {
  const IN = 40;           // ms the clip rises over: a click-free start that still leaves a one-second clip whole
  const OUT = 60;          // ms the clip falls over at its end
  const WAIT = 10000;      // ms a clip already in memory may take to start playing before giving up
  const PATIENCE = 60000;  // ms a press waits for the tape, over twice the slowest seen (two answers of 13.3 s): the press
                           // ends then, but what it waited for stays on its way
  const JOIN = 1;          // s before the slice ends that the streamed rest of the track comes in over it
  const CROSS = 300;       // ms the one gives way to the other over
  const NAME = 'name-that-jam';

  const SPLIT = 5;         // s of a take left over after a tape track that mean it runs on into the next one

  const EVER = 2 ** 31 - 1;  // the longest a timer can run
  const YES = 'yes', NO = 'no', LATE = 'late';

  // Resolve YES once el has fired `ok`, NO on an error, LATE after ms.
  const until = (el, ok, ms) => new Promise((done) => {
    const end = (x) => () => { clearTimeout(timer); el.removeEventListener(ok, yes); el.removeEventListener('error', no); done(x); };
    const yes = end(YES), no = end(NO), timer = setTimeout(end(LATE), Math.max(0, ms));
    el.addEventListener(ok, yes, { once: true });
    el.addEventListener('error', no, { once: true });
  });

  // The take (show, k) starting `at` seconds in. Call open() inside a press. o.waiting(on) is told when the page starts
  // and stops waiting for the clip, o.asking(on) when its first request to archive.org goes out and its last one ends. o.day: the day it is the take of.
  function jamSound(show, k, at, o = {}) {
    let ac = null, audio = null, gain = null, take = null, finding = null, cued = null, streaming = false, led = false, asks = 0, timer = 0, wake = () => {}, token = 0, closed = false;
    let rest = null, restGain = null, span = null;   // span: the clip sounding now, { from, secs } on the context's clock
    const waiting = o.waiting || (() => {}), asking = o.asking || (() => {});

    function sent() {
      if (++asks === 1) asking(true);
    }

    function answered() {
      if (--asks === 0) asking(false);
    }

    // An element through a gain of its own, unlocked by a moment of silence: only inside a press.
    function unlocked(into) {
      const a = new Audio(), g = ac.createGain();
      a.crossOrigin = 'anonymous';
      a.preload = 'auto';
      g.gain.value = 0;
      ac.createMediaElementSource(a).connect(g).connect(into);
      a.src = HUB.SILENT_WAV;
      a.play().catch(() => {});
      a.pause();
      return [a, g];
    }

    function open() {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      ac = new AC();
      [audio, gain] = unlocked(ac.destination);
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    }

    // Every tape track the take runs over: one, or more where the taper split it.
    function runOf(tape) {
      const { j } = HUB.tapeCue(show, tape, k, 0), out = [];
      for (let i = j, left = show.tracks[k].tapeSecs; i < tape.tracks.length && (i === j || left > SPLIT); i++) {
        out.push(tape.tracks[i]);
        left -= tape.tracks[i].secs;
      }
      return Object.freeze(out);
    }

    // The take on its tape, { track, at, run } or null: looked up once for the tries that go out together, and again for a
    // `fresh` one.
    function find(fresh) {
      if (!finding || fresh) {
        const p = HUB.fetchTape(show).then((tape) => {
          const cue = tape && HUB.tapeCue(show, tape, k, at);
          return cue ? Object.freeze({ track: tape.tracks[cue.j], at: cue.at, run: runOf(tape) }) : null;
        }).catch(() => null);
        finding = p;
        p.then((got) => { if (!got && finding === p) finding = null; });
      }
      return finding;
    }

    // The track on its item's own server. The page's server is asked where that is on the first try only, so an item that
    // has moved since is found by archive.org's own word on the next.
    function ownServer(url, { signal, sent: asked }) {
      const day = led ? undefined : o.day;
      led = true;
      return HUB.jamServer.find(url, { signal, day, sent: asked });
    }

    // Find the take on its tape and fetch its slice, from its item's own server where `own`: { src, from, full }, or null when
    // there is nothing to play. Only a fetch made for a press (`pressed`), by the usual address, settles for streaming the track when no slice can be had.
    async function fetchClip({ signal, pressed, fresh, own, heard }) {
      if (!take) {
        const found = await find(fresh);
        if (!found) return null;
        take = found;
      }
      if (signal.aborted) return null;
      heard();
      let out = false;   // whether this try has a request to archive.org counted; one by the item's own server may first ask ours
      const asked = () => { if (!out) { out = true; sent(); } };
      if (!own) asked();
      const got = await HUB.crackedSlice.slice(take.track, take.at,
        { secs: () => { heard(); return HUB.jamGame.CLIP_SECS; }, signal, arrived: heard, patient: true, fresh, sent: asked, head: own ? ownServer : null }).finally(() => { if (out) answered(); });
      if (got) return Object.freeze({ src: got.url, from: 0, full: await HUB.jamLevel.measure(got.blob), slice: true });
      return pressed && !own ? Object.freeze({ src: HUB.crackedMixer.cueUrl(take.track.url, take.at), from: take.at, full: HUB.jamLevel.PLAIN, slice: false }) : null;
    }

    const tape = HUB.jamFetch.make({ one: fetchClip, waiting,
      free: (got) => { if (got.slice) URL.revokeObjectURL(got.src); } });

    function drop() {
      tape.drop();
      cued = null;
    }

    // Put the clip in the element, once, and wait up to ms for it: YES when it can play. A stream still loading when an
    // earlier press stopped waiting is left to load.
    async function cue(got, ms) {
      if (cued !== got) { cued = got; audio.src = got.src; }
      if (audio.error) return NO;
      return audio.readyState >= HTMLMediaElement.HAVE_METADATA ? YES : until(audio, 'loadedmetadata', ms);
    }

    // A stream's own wait on archive.org, which starts only once the page has settled for one.
    function stream(on) {
      if (streaming === on) return;
      streaming = on;
      waiting(on);
      if (on) sent(); else answered();
    }

    // Resolve true once the clip can be played at once, false when it can't be had; however long it takes.
    async function load() {
      const got = await tape.load();
      if (!got || got.slice || closed) return !!got;
      stream(true);
      const ready = await cue(got, EVER) === YES
        && (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA || await until(audio, 'canplay', EVER) === YES);
      stream(false);
      if (!ready && cued === got) drop();
      return ready;
    }

    function stop() {
      token++;
      clearTimeout(timer);
      wake();
      stream(false);
      span = null;
      if (!gain) return;
      hush(audio, gain);
      if (!rest) return;
      hush(rest, restGain);
      rest.removeAttribute('src');
      rest.load();   // lets go of the stream
    }

    function hush(a, g) {
      g.gain.cancelScheduledValues(ac.currentTime);
      g.gain.value = 0;
      a.pause();
    }

    // Bring a gain from `from` to `to` over ms. Answers when that began, on the context's clock.
    function ramp(g, from, to, ms) {
      const now = ac.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(from, now);
      g.gain.linearRampToValueAtTime(to, now + ms / 1000);
      return now;
    }

    // Wait for the clip for one press, until `ends` or `halted`: the clip, null when it can't be had, or LATE.
    async function wanted(ends, halted) {
      let timeout;
      const over = new Promise((done) => { timeout = setTimeout(() => done(LATE), ends - performance.now()); });
      const got = await Promise.race([tape.load({ press: true }), over, halted]);
      clearTimeout(timeout);
      return got;
    }

    // Get the clip going from its start, still silent, for the listen `mine`: { got, halted }, `halted` settling at
    // the next stop(), or { out }, how it ended instead.
    async function begin(mine) {
      const ends = performance.now() + PATIENCE, halted = new Promise((done) => { wake = done; });
      const got = await wanted(ends, halted);
      if (closed || mine !== token) return { out: 'stopped' };
      if (got === LATE) return { out: 'late' };
      if (!got) return { out: 'failed' };
      const left = () => (got.slice ? WAIT : ends - performance.now());   // a stream is still waiting on archive.org
      if (!got.slice) stream(true);
      const ready = await Promise.race([cue(got, left()), halted]);
      if (closed || mine !== token) return { out: 'stopped' };
      if (ready !== YES) {
        stop();
        if (ready === LATE && !got.slice) return { out: 'late' };
        drop();
        return { out: 'failed' };
      }
      audio.currentTime = got.from;
      const started = until(audio, 'playing', left());
      audio.play().catch(() => {});
      const sounding = await Promise.race([started, halted]);
      if (closed || mine !== token) return { out: 'stopped' };
      if (sounding !== YES) {
        stop();
        if (sounding === LATE && !got.slice) return { out: 'late' };
        drop();
        return { out: 'failed' };
      }
      stream(false);
      return { got, halted };
    }

    // Play `secs` seconds from the clip's start. Resolves 'played' once it is over, 'failed' when the tape would not
    // come or start, 'late' when it is still on its way after PATIENCE (load() has it once it comes), or 'stopped' when
    // another listen or the page cut it short. o.started() is called as it sounds.
    async function play(secs, o = {}) {
      stop();
      const mine = token;
      HUB.player.take(NAME, stop);
      const { got, halted, out } = await begin(mine);
      if (!got) return out;
      const now = ramp(gain, 0, got.full, IN);
      gain.gain.setValueAtTime(got.full, now + secs - OUT / 1000);
      gain.gain.linearRampToValueAtTime(0, now + secs);
      span = Object.freeze({ from: now, secs });
      if (o.started) o.started();
      await Promise.race([new Promise((done) => { timer = setTimeout(done, secs * 1000 + 30); }), halted]);
      if (mine !== token) return 'stopped';
      span = null;
      audio.pause();
      HUB.player.release(NAME);
      return 'played';
    }

    // How much of the clip has sounded, 0 to 1.
    const progress = () => (span ? HUB.clamp((ac.currentTime - span.from) / span.secs, 0, 1) : 0);

    // The second element, which streams. The slice's gain was worked out from the slice alone, so the jam getting louder
    // after it is held back here.
    function makeRest() {
      if (rest) return;
      const limit = ac.createDynamicsCompressor();
      limit.threshold.value = -6;
      limit.ratio.value = 20;
      limit.connect(ac.destination);
      [rest, restGain] = unlocked(limit);
    }

    // Play the whole take from its first second to the end of its tape, at the gain worked out for the clip. Call it
    // inside a press; it resolves as play() does.
    async function playWhole(o = {}) {
      stop();
      const mine = token, live = () => !closed && mine === token;
      HUB.player.take(NAME, stop);
      makeRest();
      const ends = performance.now() + PATIENCE, halted = new Promise((done) => { wake = done; });
      const got = await wanted(ends, halted);
      if (!live()) return 'stopped';
      if (got === LATE) return 'late';
      if (!got) return 'failed';
      for (const [i, track] of take.run.entries()) {
        stream(true);
        rest.src = track.url;
        const playing = until(rest, 'playing', i ? PATIENCE : ends - performance.now());
        rest.play().catch(() => {});
        const came = await Promise.race([playing, halted]);
        if (!live()) return 'stopped';
        if (came !== YES) { stop(); return 'failed'; }
        stream(false);
        if (!i) {
          ramp(restGain, 0, got.full, IN);
          if (o.started) o.started();
        }
        await Promise.race([until(rest, 'ended', EVER), halted]);
        if (!live()) return 'stopped';
      }
      stop();
      HUB.player.release(NAME);
      return 'played';
    }

    // Play the tape on from the clip's start with nothing to cut it, until the track ends. Call it inside a press; it
    // resolves as play() does.
    async function playOn(o = {}) {
      stop();
      const mine = token;
      HUB.player.take(NAME, stop);
      makeRest();
      const { got, halted, out } = await begin(mine);
      if (!got) return out;
      ramp(gain, 0, got.full, IN);
      if (o.started) o.started();
      if (got.slice) await carryOn(got, halted, () => mine === token);
      else await Promise.race([until(audio, 'ended', EVER), halted]);
      if (mine !== token) return 'stopped';
      stop();
      HUB.player.release(NAME);
      return 'played';
    }

    // The slice is sounding: the rest of its track is made ready behind it and takes over just before it ends, or as
    // soon as archive.org has sent it. A rest that never comes ends the tape with the slice.
    async function carryOn(got, halted, live) {
      const at = take.at + HUB.jamGame.CLIP_SECS - JOIN, length = Number.isFinite(audio.duration) ? audio.duration : HUB.jamGame.CLIP_SECS;
      const over = until(audio, 'ended', EVER);
      let joined = false;
      rest.src = HUB.crackedMixer.cueUrl(take.track.url, at);
      const near = new Promise((done) => { timer = setTimeout(done, Math.max(0, length - JOIN - audio.currentTime) * 1000); });
      await Promise.race([near, over, halted]);
      if (!live()) return;
      if (rest.error) { await Promise.race([over, halted]); return; }
      const playing = until(rest, 'playing', PATIENCE);
      rest.play().catch(() => {});
      over.then(() => { if (live() && !joined) stream(true); });
      const came = await Promise.race([playing, halted]);
      if (!live()) return;
      joined = true;
      stream(false);
      if (came !== YES) { if (!audio.ended) await Promise.race([over, halted]); return; }
      ramp(restGain, 0, got.full, CROSS);
      ramp(gain, got.full, 0, CROSS);
      await Promise.race([until(rest, 'ended', EVER), halted]);
    }

    function close() {
      closed = true;
      stop();
      HUB.player.release(NAME);
      if (audio) audio.removeAttribute('src');
      drop();
      if (ac) ac.close().catch(() => {});
    }

    return Object.freeze({ load, open, play, playOn, playWhole, progress, stop, close });
  }

  HUB.jamSound = jamSound;
})();
