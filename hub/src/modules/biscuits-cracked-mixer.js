// Bisco Cracked's mixer: three <audio> elements, each through a MediaElementAudioSourceNode into its
// own GainNode, so a fade works on an iPhone, where audio.volume cannot be set by script. A fade is an
// equal-power curve (cos going out, sin coming in) of 32 points, started from the gain as it is, so a
// tap during a fade picks it up where it stands. A fade in waits, its gain held at 0, until the tape is
// really playing (the element's `playing`), so a tape that is slow to come never cuts in at full level;
// a crossfade starts the outgoing tape's fall at that same moment. The elements are made, and unlocked with
// a moment of silence, inside the press of the sound button, the one gesture iOS needs; nothing is fetched
// until a tape is asked for.
//
// A tape is primed before it is wanted: load() puts it on an element at its cue (a #t= media fragment, so
// the element starts there and never plays the top of the track first) and plays it at gain 0. Once it is
// really playing it rolls on there, silent and ready, so a fade in starts at once: a paused element is not sure
// to have its data. Its promise says whether it came: false on an error, or when nothing of it has arrived for
// WAIT ms and it is not playing.
// A tape let go stops downloading (its source removed and the element loaded empty).
(function () {
  const FULL = 0.9;
  const POINTS = 32;
  const WAIT = 10000;   // ms a tape may go with nothing arriving and not playing before it is given up
  const LEAD = 0.005;   // seconds between holding a gain and the curve that starts from it
  // A 1 ms silent wave, played and paused in the press so each element may play later without a gesture.
  const SILENT = 'data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA==';

  // The curve from gain g to its end: out falls on cos to 0, in rises on sin to FULL.
  function curve(g, dir) {
    const c = new Float32Array(POINTS);
    for (let i = 0; i < POINTS; i++) {
      const x = (i / (POINTS - 1)) * (Math.PI / 2);
      c[i] = dir === 'out' ? g * Math.cos(x) : g + (FULL - g) * Math.sin(x);
    }
    return c;
  }

  // The address of tape track j from second at: a media fragment, so the element starts at the cue.
  const cueUrl = (url, at) => (at > 0 ? `${url}#t=${at.toFixed(2)}` : url);

  // o.told(): a voice started playing, failed or went quiet (the tape line may change). o.freed(): a voice
  // became free for another tape. o.failed(owner): the tape on owner's voice failed.
  function mixer(o = {}) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    const told = () => { if (o.told) o.told(); };
    let used = 0;
    const voices = [0, 1, 2].map(() => {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      const gain = ac.createGain();
      gain.gain.value = 0;
      const src = ac.createMediaElementSource(audio);
      src.connect(gain).connect(ac.destination);
      const v = { audio, src, gain, key: null, owner: null, live: false, want: false, sounding: false, refused: false, used: 0, token: 0,
        timer: 0, tape: null, j: -1, state: 'idle', waiting: null, outOpt: null, done: null, wait: 0 };
      audio.addEventListener('playing', () => onPlaying(v));
      // A tape still coming in is not given up: its wait starts again with every stretch of it that arrives.
      audio.addEventListener('progress', () => { if (v.state === 'loading' && v.wait) { clearTimeout(v.wait); v.wait = setTimeout(() => stalled(v), WAIT); } });
      for (const e of ['pause', 'waiting', 'emptied']) audio.addEventListener(e, () => { v.sounding = false; });
      audio.addEventListener('error', () => { if (v.tape) fail(v); });
      // The tape runs on: when one tape track ends, the next one plays.
      audio.addEventListener('ended', () => { if (v.tape && v.j + 1 < v.tape.tracks.length) next(v); });
      return v;
    });
    for (const v of voices) {
      v.audio.src = SILENT;
      v.audio.play().catch(() => {});
      v.audio.pause();
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    ac.addEventListener('statechange', told);

    // Hold the gain where it is now and return it. Without cancelAndHoldAtTime (Firefox) a running curve
    // cannot be cancelled and refuses new events, so a fresh GainNode at that level takes the voice over.
    function hold(v) {
      const p = v.gain.gain, now = ac.currentTime;
      const g = p.value;
      if (p.cancelAndHoldAtTime) {
        p.cancelAndHoldAtTime(now);
        p.setValueAtTime(g, now);
        return g;
      }
      const gain = ac.createGain();
      gain.gain.value = g;
      gain.connect(ac.destination);
      v.src.disconnect();
      v.src.connect(gain);
      v.gain.disconnect();
      v.gain = gain;
      return g;
    }

    function settleLoad(v, ok) {
      clearTimeout(v.wait);
      v.wait = 0;
      const d = v.done;
      v.done = null;
      if (d) d(ok);
    }

    // The element is really playing: a primed tape that is not wanted yet rolls on silent, ready; a wanted one
    // starts the fade that was waiting for it.
    function onPlaying(v) {
      if (!v.tape) return;
      v.sounding = true;
      if (v.state === 'loading') {
        v.state = v.want ? 'playing' : 'ready';
        settleLoad(v, true);
      } else if (v.want) v.state = 'playing';
      const w = v.waiting;
      v.waiting = null;
      if (w && v.want) run(v, w);
      told();
    }

    function stalled(v) { if (v.state === 'loading') fail(v); }

    function fail(v) {
      if (v.state === 'failed') return;
      v.state = 'failed';
      v.waiting = null;
      v.want = false;
      v.live = false;
      v.sounding = false;
      v.audio.pause();
      v.audio.removeAttribute('src');
      v.tape = null;
      settleLoad(v, false);
      if (o.failed && v.owner) o.failed(v.owner);
      told();
    }

    // Run a fade in that its tape was waiting for, and the fall of the tape it crosses from.
    function run(v, w) {
      const g = hold(v);
      v.gain.gain.setValueCurveAtTime(curve(g, 'in'), ac.currentTime + LEAD, w.ms / 1000);
      const from = typeof w.cross === 'function' ? w.cross() : w.cross;
      if (from && from !== v && from.live) fade(from, 'out', w.ms, { keep: w.keep });
      if (w.then) w.then();
    }

    // Fade voice v out or in over ms. Going out, it is paused once silent and, unless o.keep, gives up its
    // tape; coming in, a paused tape plays on from where it stopped, and the curve starts only once it is
    // really playing. o.cross: the voice to fade out over the same ms from that moment, or a function that names it
    // then; o.then: called then.
    function fade(v, dir, ms, opt = {}) {
      const token = ++v.token;
      clearTimeout(v.timer);
      if (dir === 'in') {
        v.live = true;
        v.want = true;
        v.used = ++used;
        const w = { ms, cross: opt.cross || null, keep: !!opt.keep, then: opt.then || null };
        if (v.sounding && !v.audio.paused) { v.waiting = null; if (v.tape && v.state === 'ready') v.state = 'playing'; run(v, w); told(); return; }
        // Not playing yet: silent until it is.
        hold(v);
        v.gain.gain.setValueAtTime(0, ac.currentTime + LEAD);
        v.waiting = w;
        if (v.tape && v.audio.paused && v.state !== 'loading') start(v);
        return;
      }
      v.want = false;
      v.waiting = null;
      v.outOpt = opt;
      // A tape still being primed goes on being primed, silent: it is not given up.
      if (v.state === 'loading') { v.live = false; if (!opt.keep) { release(v); if (o.freed) o.freed(); } return; }
      const g = hold(v);
      if (g <= 0.0001) return settle(v, token, opt);
      v.gain.gain.setValueCurveAtTime(curve(g, 'out'), ac.currentTime + LEAD, ms / 1000);
      v.timer = setTimeout(() => settle(v, token, opt), ms);
    }

    function settle(v, token, opt) {
      if (v.token !== token) return;
      v.audio.pause();
      v.live = false;
      if (opt.keep) { if (v.state === 'playing') v.state = 'ready'; } else release(v);
      told();
      if (o.freed) o.freed();
    }

    // Let voice v's tape go: no more is downloaded for it.
    function release(v) {
      settleLoad(v, false);
      v.key = null;
      v.owner = null;
      v.tape = null;
      v.j = -1;
      v.state = 'idle';
      v.waiting = null;
      v.want = false;
      v.refused = false;
      if (v.audio.getAttribute('src')) { v.audio.removeAttribute('src'); v.audio.load(); }
    }

    // Tape track j+1 of v's tape, from its top, as the last one ran out.
    function next(v) {
      v.j += 1;
      v.audio.src = v.tape.tracks[v.j].url;
      if (v.want || v.state === 'ready') start(v);
    }

    // A voice for a new tape, owned by `owner`. keep: voices reserved (the tape sounding, the one asked for, the
    // next card's primed one), never handed out while another will do. One that is not sounding and not kept, the
    // longest unused first; failing that the oldest not kept, cut where it stands; failing that the oldest silent one.
    function take(key, owner, keep = []) {
      const old = (list) => list.sort((a, b) => a.used - b.used)[0];
      const v = old(voices.filter((x) => !x.live && !keep.includes(x))) || old(voices.filter((x) => !keep.includes(x)))
        || old(voices.filter((x) => !x.live)) || old([...voices]);
      v.token++;
      clearTimeout(v.timer);
      v.audio.pause();
      v.live = false;
      release(v);
      v.key = key;
      v.owner = owner;
      return v;
    }

    // Play v's element. A browser that refuses (no gesture yet) is not the tape's fault: its wait is stopped
    // until a tap lets it play (resume).
    function start(v) {
      v.audio.play().catch((e) => {
        if (!e || e.name !== 'NotAllowedError') return;
        v.refused = true;
        clearTimeout(v.wait);
        told();
      });
    }

    // Prime voice v with tape track at.j of tape from second at.at: resolve true once it is really playing
    // (paused there unless it is wanted by then), false if it errors or has not played within WAIT ms.
    function load(v, key, tape, at) {
      settleLoad(v, false);
      v.key = key;
      v.tape = tape;
      v.j = at.j;
      v.state = 'loading';
      v.sounding = false;
      v.refused = false;
      v.want = false;
      v.live = false;
      v.waiting = null;
      hold(v);
      v.gain.gain.setValueAtTime(0, ac.currentTime + LEAD);
      v.audio.src = cueUrl(tape.tracks[at.j].url, at.at);
      const p = new Promise((done) => { v.done = done; });
      v.wait = setTimeout(() => stalled(v), WAIT);
      start(v);
      return p;
    }

    // Every fade under way, and every fade still waiting for its tape, finishes in ms instead.
    function hurry(ms) {
      for (const v of voices) {
        if (v.waiting) v.waiting.ms = ms;
        else if (v.live && v.want && v.sounding) fade(v, 'in', ms);
        else if (v.live && !v.want) fade(v, 'out', ms, v.outOpt || {});
      }
    }

    // The story stopped (false) or plays on (true): primed tapes stop rolling, or roll on.
    function idle(rolling) {
      for (const v of voices) {
        if (v.live || v.state !== 'ready' || !v.tape) continue;
        if (rolling) start(v); else v.audio.pause();
      }
    }

    // Let voice v's tape go, unless it is sounding.
    function drop(v) {
      if (v.live) return;
      v.token++;
      clearTimeout(v.timer);
      v.audio.pause();
      release(v);
    }

    // Every tape out over ms, and every one being primed let go.
    function hush(ms) {
      for (const v of voices) {
        if (v.live) { fade(v, 'out', ms); continue; }
        v.token++;
        clearTimeout(v.timer);
        v.audio.pause();
        release(v);
      }
    }

    return {
      fade,
      take,
      load,
      hurry,
      hush,
      idle,
      drop,
      // Is a voice free for another tape: not sounding and not one of keep.
      spare: (keep = []) => voices.some((v) => !v.live && !keep.includes(v)),
      // Every voice that sounds or is fading.
      live: () => voices.filter((v) => v.live),
      // Is the audio able to sound: the context running and no element refused to play.
      running: () => ac.state === 'running' && !voices.some((v) => v.refused),
      // Inside a gesture: wake the context, and play again any tape the browser refused.
      resume() {
        if (ac.state !== 'running') ac.resume().catch(() => {});
        for (const v of voices) {
          if (!v.refused || !v.tape) continue;
          v.refused = false;
          if (v.state === 'loading') v.wait = setTimeout(() => stalled(v), WAIT);
          if (v.state === 'loading' || v.want) start(v);
        }
      },
      // For the tests: each voice's key, gain, whether it plays and where its tape is.
      state: () => voices.map((v) => ({ key: v.key, gain: v.gain.gain.value, live: v.live, paused: v.audio.paused, src: v.audio.getAttribute('src'),
        time: v.audio.currentTime, state: v.state, want: v.want })),
      close() {
        for (const v of voices) { v.token++; clearTimeout(v.timer); clearTimeout(v.wait); v.audio.pause(); v.audio.removeAttribute('src'); }
        ac.close().catch(() => {});
      },
    };
  }

  HUB.crackedMixer = Object.freeze({ mixer, FULL, WAIT, curve, cueUrl, SILENT });
})();
