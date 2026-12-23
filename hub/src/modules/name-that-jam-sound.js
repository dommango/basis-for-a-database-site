// Call the Jam's sound: the day's take, heard for just the seconds the reader asked for. Bisco Cracked's tape path:
// the night's recording from api.relisten.net (HUB.fetchTape), the take found on it (HUB.tapeCue), and CLIP_SECS
// (name-that-jam-game.js) of it from the clip's start fetched by byte range from archive.org (HUB.crackedSlice), so
// one listen costs a few hundred KB; where a slice cannot be had the track streams from the start (a #t= fragment). One <audio> through a
// GainNode, so the clip rises over IN ms and is cut with a short fall at exactly its length even on an iPhone, where
// audio.volume cannot be set by script; how loud it rises to is worked out for each clip (name-that-jam-level.js).
//
// The page calls load() as it opens, so the slice is usually there by the first press. That only fetches: the element
// and the audio context are made, unlocked with a moment of silence and the audio session set to playback inside the
// first press of a length, the one gesture iOS needs, and nothing sounds before it. It takes the speakers from the
// player bar (HUB.player.take) while it plays.
(function () {
  const IN = 40;           // ms the clip rises over: a click-free start that still leaves a one-second clip whole
  const OUT = 60;          // ms the clip falls over at its end
  const WAIT = 10000;      // ms a clip already in memory may take to start playing before giving up
  const PATIENCE = 60000;  // ms a press waits for the tape, over twice the slowest seen (two answers of 13.3 s): the press
                           // ends then, but what it waited for stays on its way
  const NAME = 'name-that-jam';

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
  // and stops waiting for the clip, o.asking(on) when its first request to archive.org goes out and its last one ends.
  function jamSound(show, k, at, o = {}) {
    let ac = null, audio = null, gain = null, take = null, cued = null, streaming = false, asks = 0, timer = 0, wake = () => {}, token = 0, closed = false;
    const waiting = o.waiting || (() => {}), asking = o.asking || (() => {});

    function sent() {
      if (++asks === 1) asking(true);
    }

    function answered() {
      if (--asks === 0) asking(false);
    }

    function open() {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      ac = new AC();
      audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      gain = ac.createGain();
      gain.gain.value = 0;
      ac.createMediaElementSource(audio).connect(gain).connect(ac.destination);
      audio.src = HUB.SILENT_WAV;
      audio.play().catch(() => {});
      audio.pause();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    }

    // Find the take on its tape and fetch its slice: { src, from, full }, or null when there is nothing to play. Only a fetch
    // made for a press (`pressed`) settles for streaming the track when no slice can be had.
    async function fetchClip({ signal, pressed, fresh, heard }) {
      if (!take) {
        const tape = await HUB.fetchTape(show), cue = tape && HUB.tapeCue(show, tape, k, at);
        if (!cue) return null;
        take = Object.freeze({ track: tape.tracks[cue.j], at: cue.at });
      }
      if (signal.aborted) return null;
      heard();
      sent();
      const got = await HUB.crackedSlice.slice(take.track, take.at,
        { secs: () => { heard(); return HUB.jamGame.CLIP_SECS; }, signal, arrived: heard, patient: true, fresh }).finally(answered);
      if (got) return Object.freeze({ src: got.url, from: 0, full: await HUB.jamLevel.measure(got.blob), slice: true });
      return pressed ? Object.freeze({ src: HUB.crackedMixer.cueUrl(take.track.url, take.at), from: take.at, full: HUB.jamLevel.PLAIN, slice: false }) : null;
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
      if (!gain) return;
      gain.gain.cancelScheduledValues(ac.currentTime);
      gain.gain.value = 0;
      audio.pause();
    }

    // Wait for the clip for one press, until `ends`: the clip, null when it can't be had, or LATE.
    async function wanted(ends) {
      let timeout;
      const over = new Promise((done) => { timeout = setTimeout(() => done(LATE), ends - performance.now()); });
      const got = await Promise.race([tape.load({ press: true }), over]);
      clearTimeout(timeout);
      return got;
    }

    // Play `secs` seconds from the clip's start. Resolves 'played' once it is over, 'failed' when the tape would not
    // come or start, 'late' when it is still on its way after PATIENCE (load() has it once it comes), or 'stopped' when
    // another listen or the page cut it short. o.started() is called as it sounds.
    async function play(secs, o = {}) {
      stop();
      const mine = token, ends = performance.now() + PATIENCE;
      HUB.player.take(NAME, stop);
      const got = await wanted(ends);
      if (closed || mine !== token) return 'stopped';
      if (got === LATE) return 'late';
      if (!got) return 'failed';
      const left = () => (got.slice ? WAIT : ends - performance.now());   // a stream is still waiting on archive.org
      if (!got.slice) stream(true);
      const ready = await cue(got, left());
      if (closed || mine !== token) return 'stopped';
      if (ready !== YES) {
        stop();
        if (ready === LATE && !got.slice) return 'late';
        drop();
        return 'failed';
      }
      audio.currentTime = got.from;
      const started = until(audio, 'playing', left());
      audio.play().catch(() => {});
      const sounding = await started;
      if (closed || mine !== token) return 'stopped';
      if (sounding !== YES) {
        stop();
        if (sounding === LATE && !got.slice) return 'late';
        drop();
        return 'failed';
      }
      stream(false);
      const p = gain.gain, now = ac.currentTime;
      p.cancelScheduledValues(now);
      p.setValueAtTime(0, now);
      p.linearRampToValueAtTime(got.full, now + IN / 1000);
      p.setValueAtTime(got.full, now + secs - OUT / 1000);
      p.linearRampToValueAtTime(0, now + secs);
      if (o.started) o.started();
      await new Promise((done) => { wake = done; timer = setTimeout(done, secs * 1000 + 30); });
      if (mine !== token) return 'stopped';
      audio.pause();
      HUB.player.release(NAME);
      return 'played';
    }

    function close() {
      closed = true;
      stop();
      HUB.player.release(NAME);
      if (audio) audio.removeAttribute('src');
      drop();
      if (ac) ac.close().catch(() => {});
    }

    return Object.freeze({ load, open, play, stop, close });
  }

  HUB.jamSound = jamSound;
})();
