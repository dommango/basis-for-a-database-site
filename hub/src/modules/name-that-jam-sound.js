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
  const WAIT = 10000;      // ms to wait for the tape to start playing before giving up
  const PATIENCE = 20000;  // ms a press waits for the slice before that fetch is dropped, so the next press asks afresh
  const NAME = 'name-that-jam';

  // Resolve true once el has fired `ok`, false on `bad` or after WAIT.
  const until = (el, ok, bad = 'error') => new Promise((done) => {
    const end = (x) => () => { clearTimeout(timer); el.removeEventListener(ok, yes); el.removeEventListener(bad, no); done(x); };
    const yes = end(true), no = end(false), timer = setTimeout(end(false), WAIT);
    el.addEventListener(ok, yes, { once: true });
    el.addEventListener(bad, no, { once: true });
  });

  // The take (show, k) starting `at` seconds in. Call open() inside a press.
  function jamSound(show, k, at) {
    let ac = null, audio = null, gain = null, fetching = null, clip = null, cued = null, timer = 0, wake = () => {}, token = 0, closed = false;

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
    async function fetchClip(signal, pressed) {
      const tape = await HUB.fetchTape(show);
      const cue = tape && HUB.tapeCue(show, tape, k, at);
      if (!cue || signal.aborted) return null;
      const track = tape.tracks[cue.j];
      const got = await HUB.crackedSlice.slice(track, cue.at, { secs: () => HUB.jamGame.CLIP_SECS, signal });
      if (!got && !pressed) return null;
      const full = got ? await HUB.jamLevel.measure(got.blob) : HUB.jamLevel.PLAIN;
      if (signal.aborted) { if (got) URL.revokeObjectURL(got.url); return null; }
      return Object.freeze(got ? { src: got.url, from: 0, full } : { src: HUB.crackedMixer.cueUrl(track.url, cue.at), from: cue.at, full });
    }

    // Ask for the clip, once: a later call joins the fetch under way or has its answer. A failure is not kept.
    function load() {
      if (!fetching) {
        const ctl = new AbortController(), p = fetchClip(ctl.signal, !!ac);
        fetching = { p, ctl };
        p.then((got) => { if (fetching && fetching.p === p) { if (got) clip = got; else fetching = null; } });
      }
      return fetching.p;
    }

    // Let the clip go, fetched or on its way, so the next load() starts again.
    function drop() {
      if (fetching) fetching.ctl.abort();
      if (clip && clip.src.startsWith('blob:')) URL.revokeObjectURL(clip.src);
      fetching = clip = cued = null;
    }

    // The clip for the press `mine`: null once PATIENCE runs out. A fetch begun before the press and lost is tried once more.
    async function wanted(mine) {
      const early = !!fetching;
      let late;
      const over = new Promise((done) => { late = setTimeout(() => { if (mine === token) drop(); done(null); }, PATIENCE); });
      const got = await Promise.race([load().then((x) => x || (early && mine === token ? load() : null)), over]);
      clearTimeout(late);
      return got;
    }

    // Put the clip in the element, once: resolves true when it can play.
    async function cue(got) {
      if (cued === got) return true;
      audio.src = got.src;
      if (!(await until(audio, 'loadedmetadata'))) return false;
      cued = got;
      return true;
    }

    function stop() {
      token++;
      clearTimeout(timer);
      wake();
      if (!gain) return;
      gain.gain.cancelScheduledValues(ac.currentTime);
      gain.gain.value = 0;
      audio.pause();
    }

    // Play `secs` seconds from the clip's start. Resolves 'played' once it is over, 'failed' when the tape would not
    // come or start, or 'stopped' when another listen or the page cut it short. o.started() is called as it sounds.
    async function play(secs, o = {}) {
      stop();
      const mine = token;
      HUB.player.take(NAME, stop);
      const got = await wanted(mine);
      if (closed || mine !== token) return 'stopped';
      if (!got) return 'failed';
      const cueable = await cue(got);
      if (closed || mine !== token) return 'stopped';
      if (!cueable) { drop(); return 'failed'; }
      audio.currentTime = got.from;
      const started = until(audio, 'playing');
      audio.play().catch(() => {});
      const sounding = await started;
      if (closed || mine !== token) return 'stopped';
      if (!sounding) { stop(); drop(); return 'failed'; }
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
