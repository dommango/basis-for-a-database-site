// Bisco Cracked's clock: the story plays itself. Each card has its own clock, started when the card is put
// on the stage; the card builds, holds for its dwell, and the clock then starts the next hand-off exactly as a
// tap would. A card whose tape has not sounded by TAIL ms before the end of its dwell stands there for it, as long as
// the sound says it may (o.wait); once the tape sounds, or that time runs out, the rest of the dwell plays (under the
// tape) and the story moves on as it would have. A press held on the card, the pause button,
// keyboard focus coming into the card and a hidden tab all stop the clock where it stands. With motion on the hub's
// one frame loop drives it (and a stalled frame slows the story, never skips it); with reduced motion, or once the
// hub has stopped drawing frames, nothing is animated: each card is put up whole and a timer runs out its dwell.
(function () {
  const MAX_DT = 100;   // ms: the longest step one frame may take
  const RETRY = 50;     // ms: a calm dwell that runs out mid hand-off, or a card standing for its tape, looks again this soon
  const TAIL = 2000;    // ms: the end of its dwell a card keeps, standing until its tape sounds, to play under it
  const calm = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;
  // A calm story (nothing on a card moves) still changes card by itself. False: it opens paused on its first card.
  const CALM_AUTOPLAY = true;

  // o: { go(j) starts the hand-off to card j, at() the card on the stage, busy() a hand-off is running,
  //      told(state) after every change of state: { playing, paused, ended },
  //      wait() how many ms in all the card on the stage may stand for its tape (optional; 0 does not stand) }
  function play(o) {
    let card = null, held = null, ct = 0, dwell = Infinity, armed = false, last = 0;
    let stand = Infinity, waited = 0;   // where the card stands for its tape, and how long it has stood there
    let paused = !CALM_AUTOPLAY && calm(), timer = 0, since = 0, alive = true;
    const why = new Set();   // what else holds the clock: 'press' (a finger kept on the card), 'hidden' (the tab is away), 'cook' (the cooking screen is up)
    const running = () => alive && !paused && !why.size && card != null;
    const allowed = () => (o.wait ? o.wait() : 0);
    // The card's clock ms after c, having stood w ms already: [clock, stood]. At `stand` it stands while the sound
    // allows; the rest of ms then carries on from there.
    function moved(c, w, ms) {
      if (c < stand && c + ms >= stand) { ms -= stand - c; c = stand; }
      if (c === stand) { const x = Math.max(0, Math.min(ms, allowed() - w)); w += x; ms -= x; }
      return [c + ms, w];
    }
    function move(ms) { [ct, waited] = moved(ct, waited, ms); }
    const standing = () => ct === stand && waited < allowed();
    // ct is the card's clock as it stands now: under calm the timer's own running time is counted in.
    const state = () => Object.freeze({ playing: running() && dwell !== Infinity, paused, ended: dwell === Infinity,
      ct: timer ? Math.min(dwell, moved(ct, waited, performance.now() - since)[0]) : ct, dwell, stand, stood: waited });

    function paint() {
      if (!card) return;
      if (calm()) { card.at(null); card.fill(null); return; }
      card.at(ct, held);
      card.fill(dwell === Infinity ? null : ct / dwell);
    }

    function due() {
      if (!armed || ct < dwell || o.busy()) return;
      armed = false;
      o.go(o.at() + 1);
    }

    // Calm: no frame is drawn, so a timer runs out what is left of the dwell, stopping where the card stands.
    function park() {
      if (!timer) return;
      clearTimeout(timer);
      timer = 0;
      move(performance.now() - since);
    }
    function arm() {
      park();
      if (!calm() || !running() || dwell === Infinity) return;
      since = performance.now();
      timer = setTimeout(fire, standing() ? RETRY : Math.max(0, (ct < stand ? stand : dwell) - ct));
    }
    // A timer ran out: at the card's stand, or at the end of its dwell, where it moves on, or while a hand-off runs
    // looks again soon.
    function fire() {
      timer = 0;
      move(performance.now() - since);
      if (ct < dwell) { arm(); return; }
      ct = dwell;
      if (armed && o.busy()) { since = performance.now(); timer = setTimeout(fire, RETRY); return; }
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
        stand = dwell === Infinity ? Infinity : Math.max(c.parts(held).landed, dwell - TAIL);
        // A card brought up while the story is paused arrives whole: the reader stopped it to read.
        if (!keep) { ct = paused ? Math.min(c.parts(held).landed, dwell) : 0; waited = 0; }
        paint();
        sync();
      },
      frame(now) {
        const dt = Math.min(MAX_DT, Math.max(0, now - last));
        last = now;
        if (!running() || calm()) return false;
        move(dt);
        paint();
        due();
        // The last card never moves on, but its drawing and its lines still have to arrive.
        return dwell !== Infinity || ct < card.parts(held).landed;
      },
      // The motion setting changed, or the hub stopped drawing frames: carry on in the other way.
      still() { paint(); sync(); },
      pause() { paused = true; sync(); },
      resume() { paused = false; sync(); },
      toggle() { paused = !paused; sync(); },
      hold(reason, on) { if (on) why.add(reason); else why.delete(reason); sync(); },
      // The card on the stage from its start.
      again() { park(); ct = 0; waited = 0; armed = true; paint(); sync(); },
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
