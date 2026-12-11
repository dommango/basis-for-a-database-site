// One requestAnimationFrame for the whole hub. It runs only while a tween is in flight
// or the active module asks for another frame, and never under reduced motion.
(function () {
  const tweens = new Set();
  let active = null; // { id, inst }
  let raf = 0;
  let wakeTimer = 0;
  const frameTimes = [];

  function running() { return raf !== 0; }

  // Degrade ladder. Over 20 ms on the rolling 30-frame average: halve particles; still over: drop textures
  // and trails; still over: stop the loop and hold the last frame. Content is never dropped.
  let level = 0, sinceStep = 0, calm = 0;
  const QUALITY = [1, 0.5, 0.25, 0];
  function ladder() {
    sinceStep++;
    if (frameTimes.length < 30 || sinceStep < 30) return;
    const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
    if (avg > 20 && level < 3) { setLevel(level + 1); sinceStep = 0; calm = 0; }
    else if (avg < 6 && level > 0 && level < 3 && ++calm > 240) { setLevel(level - 1); sinceStep = 0; calm = 0; }
  }

  // Once the loop stops for good, the active view is told, so anything waiting on frames can finish still.
  function setLevel(n) {
    const was = level;
    level = n;
    if (level >= 3 && was < 3 && active && active.inst.still) active.inst.still();
  }

  function tick(now) {
    raf = 0;
    const t0 = performance.now();
    for (const tw of [...tweens]) {
      const p = HUB.clamp((now - tw.start) / tw.dur, 0, 1);
      tw.fn(p);
      if (p >= 1) { tweens.delete(tw); tw.resolve(); }
    }
    let more = false;
    if (active && active.inst.frame && !HUB.env.reducedMotion && level < 3) more = active.inst.frame(now) === true;
    frameTimes.push(performance.now() - t0);
    if (frameTimes.length > 30) frameTimes.shift();
    ladder();
    if (!raf && (tweens.size || more) && !document.hidden) raf = requestAnimationFrame(tick);
  }

  function wake() {
    if (!raf && !document.hidden) raf = requestAnimationFrame(tick);
  }

  // Tween p from 0 to 1 over dur ms. Under reduced motion it jumps to the end state at once.
  function animate(dur, fn) {
    if (HUB.env.reducedMotion || dur <= 0) { fn(1); return Promise.resolve(); }
    return new Promise((resolve) => {
      tweens.add({ start: performance.now(), dur, fn, resolve });
      wake();
    });
  }

  function setActive(id, inst) {
    active = inst ? { id, inst } : null;
    if (active) wake();
  }

  // Ask for frames again after a pause (e.g. the next top-show pulse).
  function wakeAt(ms) {
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(wake, ms);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; } else wake();
  });

  HUB.clock = Object.freeze({
    animate, wake, wakeAt, setActive,
    loops: () => (running() ? 1 : 0),
    quality: () => QUALITY[level],
    level: () => level,
    // Test hook: force a ladder step as if frames had run long.
    degrade: (n) => setLevel(HUB.clamp(n, 0, 3)),
    activeId: () => (active ? active.id : null),
    frameAvg: () => (frameTimes.length ? frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length : 0),
  });
})();
