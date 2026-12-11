// Bisco Cracked's mixer: three <audio> elements, each through a MediaElementAudioSourceNode into its
// own GainNode, so a fade works on an iPhone, where audio.volume cannot be set by script. A fade is an
// equal-power curve (cos going out, sin coming in) of 32 points, started from the gain as it is, so a
// tap during a fade picks it up where it stands. At most two tapes sound at once: a third cuts the
// oldest in 125 ms. The elements are made, and unlocked with a moment of silence, inside the press of
// the sound button, the one gesture iOS needs; nothing is fetched until a tape is asked for.
(function () {
  const FULL = 0.9;
  const POINTS = 32;
  const CUT = 125;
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

  function mixer() {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    let used = 0;
    const voices = [0, 1, 2].map(() => {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      const gain = ac.createGain();
      gain.gain.value = 0;
      const src = ac.createMediaElementSource(audio);
      src.connect(gain).connect(ac.destination);
      const v = { audio, src, gain, key: null, live: false, used: 0, token: 0, timer: 0, tape: null, j: -1, seek: null };
      // The tape runs on: when one tape track ends, the next one plays.
      audio.addEventListener('ended', () => { if (v.tape && v.j + 1 < v.tape.tracks.length) load(v, v.j + 1, 0); });
      return v;
    });
    for (const v of voices) {
      v.audio.src = SILENT;
      v.audio.play().catch(() => {});
      v.audio.pause();
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});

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

    // Fade voice v out or in over ms. Going out, it is paused once silent and, unless o.keep, gives up
    // its tape; coming in, a paused tape plays on from where it stopped.
    function fade(v, dir, ms, o = {}) {
      const token = ++v.token;
      clearTimeout(v.timer);
      const g = hold(v);
      if (dir === 'in') {
        v.live = true;
        v.used = ++used;
        if (v.audio.paused && v.tape) v.audio.play().catch(() => {});
      }
      if (dir === 'out' && g <= 0.0001) return settle(v, token, o);
      v.gain.gain.setValueCurveAtTime(curve(g, dir), ac.currentTime + LEAD, ms / 1000);
      if (dir === 'out') v.timer = setTimeout(() => settle(v, token, o), ms);
    }

    // Move voice v to `share` of full level over ms, on the sin curve, from the gain as it is. The tape plays on.
    function level(v, share, ms) {
      v.token++;
      clearTimeout(v.timer);
      const g = hold(v), to = FULL * share, c = new Float32Array(POINTS);
      for (let i = 0; i < POINTS; i++) c[i] = g + (to - g) * Math.sin((i / (POINTS - 1)) * (Math.PI / 2));
      v.gain.gain.setValueCurveAtTime(c, ac.currentTime + LEAD, ms / 1000);
    }

    function settle(v, token, o) {
      if (v.token !== token) return;
      v.audio.pause();
      v.live = false;
      if (!o.keep) v.key = null;
    }

    // Put tape track j of v's tape on v's element, from second `at`.
    function load(v, j, at) {
      v.audio.removeEventListener('loadedmetadata', v.seek);
      v.j = j;
      v.seek = at > 0 ? () => { v.audio.currentTime = at; } : null;
      v.audio.src = v.tape.tracks[j].url;
      if (v.seek) v.audio.addEventListener('loadedmetadata', v.seek, { once: true });
      if (v.live) v.audio.play().catch(() => {});
    }

    // A voice for a new tape: one that is not sounding, else the oldest. If that leaves three sounding,
    // the oldest of the others is cut in 125 ms.
    function take(key) {
      const free = voices.filter((v) => !v.live).sort((a, b) => a.used - b.used);
      const v = free[0] || [...voices].sort((a, b) => a.used - b.used)[0];
      v.token++;
      clearTimeout(v.timer);
      v.audio.pause();
      v.audio.removeAttribute('src');
      v.tape = null;
      v.j = -1;
      v.key = key;
      const others = voices.filter((x) => x !== v && x.live).sort((a, b) => a.used - b.used);
      if (others.length >= 2) fade(others[0], 'out', CUT);
      return v;
    }

    // The tape has arrived for voice v: start it at the cue, if v still wants it.
    function cue(v, key, tape, at) {
      if (v.key !== key || !tape || !at) return;
      v.tape = tape;
      load(v, at.j, at.at);
    }

    return {
      fade,
      level,
      take,
      cue,
      live: () => voices.filter((v) => v.live),
      resume() { if (ac.state !== 'running') ac.resume().catch(() => {}); },
      // For the tests: each voice's key, gain, whether it plays and where its tape is.
      state: () => voices.map((v) => ({ key: v.key, gain: v.gain.gain.value, live: v.live, paused: v.audio.paused, src: v.audio.getAttribute('src'), time: v.audio.currentTime })),
      close() {
        for (const v of voices) { v.token++; clearTimeout(v.timer); v.audio.pause(); v.audio.removeAttribute('src'); }
        ac.close().catch(() => {});
      },
    };
  }

  HUB.crackedMixer = Object.freeze({ mixer, FULL, CUT, curve, SILENT });
})();
