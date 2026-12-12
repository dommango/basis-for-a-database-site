// Bisco Cracked's clock: the story plays itself. Each card has its own clock, started when the card is put
// on the stage; the card builds, holds for its dwell, and the clock then starts the next hand-off exactly as a
// tap would. A card whose tape has not sounded by the end of its dwell stays for it, as long as the sound says it may
// (o.wait), and moves on the moment it sounds or that time runs out. A press held on the card, the pause button,
// keyboard focus coming into the card and a hidden tab all stop the clock where it stands. With motion on the hub's
// one frame loop drives it (and a stalled frame slows the story, never skips it); with reduced motion, or once the
// hub has stopped drawing frames, nothing is animated: each card is put up whole and a timer runs out its dwell.
(function () {
  const MAX_DT = 100;   // ms: the longest step one frame may take
  const RETRY = 50;     // ms: a calm dwell that runs out mid hand-off, or on a card waiting for its tape, looks again this soon
  const calm = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;
  // A calm story (nothing on a card moves) still changes card by itself. False: it opens paused on its first card.
  const CALM_AUTOPLAY = true;

  // o: { go(j) starts the hand-off to card j, at() the card on the stage, busy() a hand-off is running,
  //      told(state) after every change of state: { playing, paused, ended },
  //      wait() how many ms past its dwell the card on the stage may still stay for its tape (optional; 0 moves on) }
  function play(o) {
    let card = null, held = null, ct = 0, dwell = Infinity, armed = false, last = 0;
    let paused = !CALM_AUTOPLAY && calm(), timer = 0, since = 0, alive = true;
    const why = new Set();   // what else holds the clock: 'press' (a finger kept on the card), 'hidden' (the tab is away)
    const running = () => alive && !paused && !why.size && card != null;
    // Where the card's clock moves on: its dwell, and past it any wait for its tape.
    const end = () => dwell + (o.wait ? o.wait() : 0);
    // ct is the card's clock as it stands now: under calm the timer's own running time is counted in.
    const state = () => Object.freeze({ playing: running() && dwell !== Infinity, paused, ended: dwell === Infinity,
      ct: timer ? Math.min(end(), ct + performance.now() - since) : ct, dwell });

    function paint() {
      if (!card) return;
      if (calm()) { card.at(null); card.fill(null); return; }
      card.at(ct, held);
      card.fill(dwell === Infinity ? null : ct / dwell);
    }

    function due() {
      if (!armed || ct < dwell || o.busy() || ct < end()) return;
      armed = false;
      o.go(o.at() + 1);
    }

    // Calm: no frame is drawn, so a timer runs out what is left of the dwell.
    function park() {
      if (!timer) return;
      clearTimeout(timer);
      timer = 0;
      ct += performance.now() - since;
    }
    function arm() {
      park();
      if (!calm() || !running() || dwell === Infinity) return;
      since = performance.now();
      timer = setTimeout(fire, Math.max(0, dwell - ct));
    }
    // The dwell is out: move on, or while a hand-off runs or the card waits for its tape, look again soon.
    function fire() {
      timer = 0; ct = Math.max(dwell, ct + performance.now() - since);
      if (armed && (o.busy() || ct < end())) { since = performance.now(); timer = setTimeout(fire, RETRY); return; }
      due();
    }

    function sync() {
      if (running()) { last = performance.now(); arm(); HUB.clock.wake(); } else park();
      o.told(state());
    }

    return {
      // A card has been put on the stage; `key` is the piece a hand-off carried in. `keep` keeps the clock
      // where it stands (the same card drawn again at a new size).
      entered(c, key, keep) {
        park();
        card = c; held = key || null; dwell = c.dwell(held); armed = true;
        // A card brought up while the story is paused arrives whole: the reader stopped it to read.
        if (!keep) ct = paused ? Math.min(c.parts(held).landed, dwell) : 0;
        paint();
        sync();
      },
      frame(now) {
        const dt = Math.min(MAX_DT, Math.max(0, now - last));
        last = now;
        if (!running() || calm()) return false;
        ct += dt;
        paint();
        due();
        return dwell !== Infinity;
      },
      // The motion setting changed, or the hub stopped drawing frames: carry on in the other way.
      still() { paint(); sync(); },
      pause() { paused = true; sync(); },
      resume() { paused = false; sync(); },
      toggle() { paused = !paused; sync(); },
      hold(reason, on) { if (on) why.add(reason); else why.delete(reason); sync(); },
      // The card on the stage from its start.
      again() { park(); ct = 0; armed = true; paint(); sync(); },
      // For the tests and the sheets: put the card's clock at ms, or at rest (null), without running it.
      seek(ms) {
        park();
        if (ms == null) { card.at(null); card.fill(null); return; }
        ct = ms;
        card.at(ct, held);
        card.fill(dwell === Infinity ? null : ct / dwell);
      },
      state,
      held: () => held,
      destroy() { alive = false; park(); },
    };
  }

  HUB.crackedPlay = Object.freeze({ play });
})();
