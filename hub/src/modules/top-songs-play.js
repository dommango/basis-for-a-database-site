// The playback of Top songs over the years: one show after another at so many shows a second. It's Good to Have You
// in the Band plays its first times by it too, a song to a step, at speeds of its own. Each show gets
// its turn: a slow or sleeping page falls behind rather than skipping any. With motion off, or once the page has
// proved too slow for frames (core/clock.js), there are none: only a timer that shows the next show, and never
// more than CALM of them a second.
(function () {
  const SPEEDS = Object.freeze([1, 3, 8, 24]), USUAL = 3, CALM = 3;

  // length: how many steps there are. show(i): draw step i; while frames run it is called on each of them.
  // changed(playing): playback started or stopped. all, usual: the speeds on offer and the one it opens on.
  HUB.songsPlayer = function songsPlayer({ length, show, changed, all = SPEEDS, usual = USUAL }) {
    let rate = usual, at = 0, due = 0, was = null, timer = 0, playing = false;
    const calm = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;
    const speeds = () => all.filter((s) => !calm() || s <= CALM);
    const speed = () => (calm() ? Math.min(rate, CALM) : rate);

    function stop() {
      clearTimeout(timer);
      if (!playing) return;
      playing = false;
      changed(false);
    }
    function next() {
      at += 1;
      if (at < length - 1) return;
      show(at);
      stop();
    }
    function tickCalmly() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        next();
        if (!playing) return;
        show(at);
        tickCalmly();
      }, 1000 / speed());
    }

    function play(from) {
      at = from; due = 0; was = null; playing = true;
      changed(true);
      show(at);
      if (at >= length - 1) stop();
      else if (calm()) tickCalmly();
      else HUB.clock.wake();
    }
    function setSpeed(s) {
      rate = s;
      if (playing && calm()) tickCalmly();
    }
    // Frames have stopped for good: carry on by the timer.
    function still() {
      if (playing) tickCalmly();
    }
    // One frame at time t, in ms. True while it wants another.
    function frame(t) {
      if (!playing || calm()) return false;
      due += was === null ? 0 : ((t - was) / 1000) * rate;
      was = t;
      if (due >= 1) { due = Math.min(due - 1, 0.99); next(); }
      if (playing) show(at);
      return playing;
    }

    return Object.freeze({ play, stop, frame, still, setSpeed, speeds, speed, playing: () => playing,
      // How long every show takes at a speed, in seconds.
      lasts: (s) => length / s });
  };
})();
