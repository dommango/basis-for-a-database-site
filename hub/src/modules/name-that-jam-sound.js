// Name That Jam's sound: the day's take, heard for just the seconds the reader asked for. Bisco Cracked's tape path:
// the night's recording from api.relisten.net (HUB.fetchTape), the take found on it (HUB.tapeCue), and SLICE seconds
// of it from the clip's start fetched by byte range from archive.org (HUB.crackedSlice), so one listen costs a few
// hundred KB; where a slice cannot be had the track streams from the start (a #t= fragment). One <audio> through a
// GainNode, so the clip rises over IN ms and is cut with a short fall at exactly its length even on an iPhone, where
// audio.volume cannot be set by script. The element and the audio context are made, unlocked with a moment of silence
// and the audio session set to playback inside the first press of a length, the one gesture iOS needs; nothing is
// fetched until then. It takes the speakers from the player bar (HUB.player.take) while it plays.
(function () {
  const SLICE = 17;        // seconds fetched: the longest clip and its fall
  const IN = 40;           // ms the clip rises over: a click-free start that still leaves a one-second clip whole
  const OUT = 60;          // ms the clip falls over at its end
  const WAIT = 10000;      // ms to wait for the tape to start playing before giving up
  const FULL = 0.9;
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
    let ac = null, audio = null, gain = null, ready = null, src = null, from = 0, timer = 0, wake = () => {}, token = 0, closed = false;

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

    // Find the take on its tape and fetch its slice, once: resolves true when there is something to play.
    function load() {
      if (!ready) {
        ready = (async () => {
          const tape = await HUB.fetchTape(show);
          const cue = tape && HUB.tapeCue(show, tape, k, at);
          if (!cue || closed) return false;
          const track = tape.tracks[cue.j];
          const got = await HUB.crackedSlice.slice(track, cue.at, { secs: () => SLICE });
          if (closed) { if (got) URL.revokeObjectURL(got.url); return false; }
          src = got ? got.url : HUB.crackedMixer.cueUrl(track.url, cue.at);
          from = got ? 0 : cue.at;
          audio.src = src;
          return until(audio, 'loadedmetadata');
        })();
        ready.then((ok) => { if (!ok) ready = null; });
      }
      return ready;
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
      if (!(await load())) return closed || mine !== token ? 'stopped' : 'failed';
      if (closed || mine !== token) return 'stopped';
      audio.currentTime = from;
      const started = until(audio, 'playing');
      audio.play().catch(() => {});
      if (!(await started)) { stop(); return mine === token ? 'failed' : 'stopped'; }
      if (closed || mine !== token) return 'stopped';
      const p = gain.gain, now = ac.currentTime;
      p.cancelScheduledValues(now);
      p.setValueAtTime(0, now);
      p.linearRampToValueAtTime(FULL, now + IN / 1000);
      p.setValueAtTime(FULL, now + secs - OUT / 1000);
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
      if (src && src.startsWith('blob:')) URL.revokeObjectURL(src);
      if (ac) ac.close().catch(() => {});
    }

    return Object.freeze({ open, play, stop, close });
  }

  HUB.jamSound = jamSound;
})();
