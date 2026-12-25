// Bisco Cracked's mixer: three <audio> elements, each through a MediaElementAudioSourceNode into its
// own GainNode, so a fade works on an iPhone, where audio.volume cannot be set by script. A fade is an
// equal-power curve (cos going out, sin coming in) of 32 points, started from the gain as it is, so a
// tap during a fade picks it up where it stands. A fade in waits, its gain held at 0, until the tape is
// really playing (the element's `playing`), so a tape that is slow to come never cuts in at full level;
// a crossfade starts the outgoing tape's fall at that same moment. The elements are made, and unlocked with
// a moment of silence, inside the press of the sound button, the one gesture iOS needs; nothing is fetched
// until a tape is asked for.
//
// A tape is primed before it is wanted: load() puts it on an element at its cue and plays it at gain 0. Where the
// browser and host allow it the element holds a slice of the track (HUB.crackedSlice: 12 s from the cue, fetched by
// byte range and played from memory); once it is really playing it is held paused at the cue, ready, since it has
// its music and rolling on would spend it. Otherwise it streams from the cue (a #t= media fragment, so the element
// never plays the top of the track first) and, once really playing, rolls on there silent and ready, so a fade in
// starts at once: a paused stream is not sure to have its data. Its promise says whether it came: false on an
// error, or when nothing of it has arrived for WAIT ms and it is not playing.
// A slice that sounds fetches the stretch after it AHEAD seconds before it runs out, and the tape runs on into it.
// A tape already wanted when its size comes (nothing primed it: the first card, or a link slower than a card) is cut
// FIRST seconds long, so it sounds as soon as those few bytes are in; the stretch after it is asked for at once.
// The Top songs film plays its tapes through here too, with a longer head start than either (o.ahead, at mixer below).
// A tape let go stops downloading (a slice's fetch aborted; a stream's source removed and the element loaded empty).
(function () {
  const FULL = 0.9;
  const POINTS = 32;
  const WAIT = 10000;   // ms a tape may go with nothing arriving and not playing before it is given up
  const AHEAD = 5;      // seconds before a sounding slice runs out that the stretch after it is fetched
  const FIRST = 4;      // seconds in the first slice of a tape wanted before it came
  const LEAD = 0.005;   // seconds between holding a gain and the curve that starts from it
  // A 1 ms silent wave (core/player.js), played and paused in the press so each element may play later without a gesture.
  const SILENT = HUB.SILENT_WAV;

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
  // became free for another tape. o.failed(owner): the tape on owner's voice failed. o.ahead: a head start longer than
  // AHEAD for the stretch after a slice, for a caller whose tapes play long; a first slice is then no shorter than it.
  function mixer(o = {}) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    const told = () => { if (o.told) o.told(); };
    const headStart = o.ahead || AHEAD, shortest = Math.max(FIRST, o.ahead || 0);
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
        timer: 0, tape: null, j: -1, state: 'idle', waiting: null, outOpt: null, done: null, wait: 0,
        slice: null, blob: null, ctl: null, feed: 0, feeding: false, ahead: null };
      audio.addEventListener('playing', () => onPlaying(v));
      // A tape still coming in is not given up: its wait starts again with every stretch of it that arrives.
      audio.addEventListener('progress', () => { if (v.state === 'loading') kick(v); });
      for (const e of ['pause', 'waiting', 'emptied']) audio.addEventListener(e, () => { v.sounding = false; });
      audio.addEventListener('error', () => { if (v.tape) fail(v); });
      audio.addEventListener('timeupdate', () => ahead(v));
      // The tape runs on: when what the element holds runs out, the next stretch or tape track plays.
      audio.addEventListener('ended', () => { if (v.tape && !v.feeding) follow(v); });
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
        // At the very second a curve ends the hold already stands at the curve's last value, and Chrome refuses a new event there.
        try { p.setValueAtTime(g, now); } catch (e) { /* held where the curve left it */ }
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

    // The element is really playing: a primed stream that is not wanted yet rolls on silent, ready, and a primed
    // slice is held there; a wanted tape starts the fade that was waiting for it.
    function onPlaying(v) {
      if (!v.tape) return;
      v.sounding = true;
      if (v.state === 'loading') {
        v.state = v.want ? 'playing' : 'ready';
        settleLoad(v, true);
      } else if (v.want) v.state = 'playing';
      if (!v.want && v.slice && v.state === 'ready') { v.audio.pause(); v.sounding = false; }
      const w = v.waiting;
      v.waiting = null;
      if (w && v.want) run(v, w);
      told();
    }

    function stalled(v) { if (v.state === 'loading' || v.feeding) fail(v); }
    // Something of v's tape arrived: its wait starts again.
    function kick(v) { if (v.wait) { clearTimeout(v.wait); v.wait = setTimeout(() => stalled(v), WAIT); } }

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
      unfeed(v);
      unblob(v);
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
      unfeed(v);
      if (v.audio.getAttribute('src')) { v.audio.removeAttribute('src'); v.audio.load(); }
      unblob(v);
    }

    // Stop fetching for v: a slice on its way, and the stretch fetched ahead, are let go.
    function unfeed(v) {
      v.feed++;
      v.feeding = false;
      if (v.ctl) { v.ctl.abort(); v.ctl = null; }
      if (v.ahead) { v.ahead.p.then((s) => { if (s) URL.revokeObjectURL(s.url); }); v.ahead = null; }
    }
    function signal(v) { if (!v.ctl) v.ctl = new AbortController(); return v.ctl.signal; }
    // The slice v's element held is no longer needed in memory.
    function unblob(v) { v.slice = null; if (v.blob) { URL.revokeObjectURL(v.blob); v.blob = null; } }

    // Put tape track j of v's tape on its element from second at: a slice of it where one can be had (or the one
    // fetched ahead, `got`), else the stream from there. Once it is there it plays if v is being primed or is wanted.
    // A stretch the tape runs on into that does not come within WAIT ms fails the tape, as a stream that errors does.
    // o.race: how a tape's first slice is had instead, when the caller may let another tape win it. The slice it
    // gives then says whose it is (as: { key, tape, j }), and the voice takes that tape on.
    function put(v, j, at, got, race) {
      const gen = ++v.feed, track = v.tape.tracks[j], first = v.state === 'loading';
      v.j = j;
      v.feeding = true;
      if (!first) { clearTimeout(v.wait); v.wait = setTimeout(() => stalled(v), WAIT); }
      const secs = () => (first && v.want ? shortest : 0);
      const o1 = { signal: signal(v), arrived: () => kick(v), secs };
      (got || (race ? race(o1) : HUB.crackedSlice.slice(track, at, o1))).then((s) => {
        if (v.feed !== gen) { if (s) URL.revokeObjectURL(s.url); return; }
        v.feeding = false;
        if (s && s.as) { v.key = s.as.key; v.tape = s.as.tape; v.j = s.as.j; }
        if (v.state !== 'loading') { clearTimeout(v.wait); v.wait = 0; }
        const old = v.blob;
        v.slice = s;
        v.blob = s ? s.url : null;
        v.audio.src = s ? s.url : cueUrl(track.url, at);
        if (old) URL.revokeObjectURL(old);
        if (v.state === 'loading' || v.want || (v.state === 'ready' && !s)) start(v);
      });
    }

    // Where v's tape goes on from once its element runs out: the stretch after its slice, else the next tape track
    // from its top; null at the end of the tape.
    function after(v) {
      if (v.slice && !v.slice.last) return { j: v.j, at: v.slice.at + v.slice.secs };
      return v.j + 1 < v.tape.tracks.length ? { j: v.j + 1, at: 0 } : null;
    }

    // A slice that is wanted fetches the stretch after it once it has headStart seconds left.
    function ahead(v) {
      if (!v.slice || !v.want || !v.tape || v.feeding || v.ahead || v.slice.secs - v.audio.currentTime > headStart) return;
      const n = after(v);
      if (n) v.ahead = { ...n, p: HUB.crackedSlice.slice(v.tape.tracks[n.j], n.at, { signal: signal(v), arrived: () => kick(v) }) };
    }

    // v's element ran out: the tape runs on into what comes after it.
    function follow(v) {
      const n = after(v), a = v.ahead;
      v.ahead = null;
      const got = a && n && a.j === n.j && a.at === n.at ? a.p : null;
      if (a && !got) a.p.then((s) => { if (s) URL.revokeObjectURL(s.url); });
      if (n) put(v, n.j, n.at, got);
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
      if (v.feeding) return;
      v.audio.play().catch((e) => {
        if (!e || e.name !== 'NotAllowedError') return;
        v.refused = true;
        clearTimeout(v.wait);
        told();
      });
    }

    // Prime voice v with tape track at.j of tape from second at.at: resolve true once it is really playing
    // (paused there unless it is wanted by then), false if it errors or has not played within WAIT ms.
    function load(v, key, tape, at, race) {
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
      v.audio.pause();
      unfeed(v);
      hold(v);
      v.gain.gain.setValueAtTime(0, ac.currentTime + LEAD);
      const p = new Promise((done) => { v.done = done; });
      v.wait = setTimeout(() => stalled(v), WAIT);
      put(v, at.j, at.at, null, race);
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
        if (v.live || v.state !== 'ready' || !v.tape || v.slice) continue;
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
      // For the tests: each voice's key, gain, whether it plays and where its tape is (time on the element; pos in the
      // tape track, which for a slice counts from the second it was cut at).
      state: () => voices.map((v) => ({ key: v.key, gain: v.gain.gain.value, live: v.live, paused: v.audio.paused, src: v.audio.getAttribute('src'),
        time: v.audio.currentTime, pos: (v.slice ? v.slice.at : 0) + v.audio.currentTime, slice: !!v.slice, state: v.state, want: v.want })),
      close() {
        for (const v of voices) { v.token++; clearTimeout(v.timer); clearTimeout(v.wait); unfeed(v); v.audio.pause(); v.audio.removeAttribute('src'); unblob(v); }
        ac.close().catch(() => {});
      },
    };
  }

  HUB.crackedMixer = Object.freeze({ mixer, FULL, WAIT, FIRST, curve, cueUrl, SILENT });
})();
