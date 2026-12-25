// Motion tokens and easing, on the films' 120 BPM grid.
(function () {
  const BEAT = 500;
  const T = Object.freeze({ beat: BEAT, tick: BEAT / 4, step: BEAT / 2, bar: BEAT * 4, hold: BEAT * 8, lead: 83 });

  const smooth = (x) => x * x * (3 - 2 * x);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3); // close to cubic-bezier(.2,.8,.2,1) for JS tweens
  const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  // Camera moves: half linear, half smoothstep, so a flight never stalls.
  const glide = (p) => HUB.lerp(p, smooth(p), 0.5);
  // Damped spring from 0 to 1: one visible overshoot, then rest (omega 28, zeta 0.5).
  function springRelease(tSec, omega = 28, zeta = 0.5) {
    if (tSec <= 0) return 0;
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * omega * tSec) * (Math.cos(wd * tSec) + (zeta * omega / wd) * Math.sin(wd * tSec));
  }
  const settle = (ms) => springRelease(ms / 1000);
  const stagger = (n) => Math.min(40, T.bar / Math.max(1, n));

  const mq = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const phone = matchMedia('(max-width: 760px)');

  // The top bar's Motion control overrides the system setting for people whose setting says the wrong thing.
  function userChoice() { return HUB.storage.get('motion'); }
  const env = {
    get reducedMotion() {
      const u = userChoice();
      if (u === 'off') return true;
      if (u === 'on') return false;
      return mq.matches;
    },
    get finePointer() { return fine.matches; },
    get phone() { return phone.matches; },
  };
  function setMotion(on) {
    HUB.storage.set('motion', on ? 'on' : 'off');
    document.documentElement.classList.toggle('rm', !on);
  }
  document.documentElement.classList.toggle('rm', env.reducedMotion && !mq.matches);

  HUB.motion = Object.freeze({ T, smooth, easeOut, easeInOut, glide, springRelease, settle, stagger, setMotion });
  HUB.env = env;
  // What a hand does to a thing on the page, for the lines that ask for it: a finger taps, a mouse clicks.
  HUB.press = () => (matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click');
})();
