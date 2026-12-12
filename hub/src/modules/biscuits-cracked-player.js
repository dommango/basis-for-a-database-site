// Bisco Cracked's player: one card at a time on a dark stage, and the hand-off between two cards.
// Inside a set the cards segue (a view transition carries the name, the figure and one piece of the
// drawing into the next card's); between sets the band stops (dark, the set's plate, the next card).
// With reduced motion every hand-off is one 125 ms cross-fade, read afresh at each hand-off so the top
// bar's Motion button takes effect at once. The night you missed and the Photograph meet in a camera flash. Times
// are the page's motion tokens.
(function () {
  const { h, t } = HUB.crackedParts;
  const EASE = 'cubic-bezier(.2,.8,.2,1)';
  const SWIPE = 48;
  const HOLD = 200;     // ms a press stays down before it is a hold, which pauses, and not a tap
  const SLOP = 10;      // px a press may drift and still become a hold; past it the press is a swipe
  // The carried pieces of each neighbouring pair: [from, to, piece on the first card, piece on the second].
  const PAIRS = Object.freeze([['nights', 'first', 'first-dot', 'glyph'], ['first', 'hours', 'glyph', 'day0'], ['hours', 'songs', 'take-bar', 'disc0'],
    ['segues', 'bustOuts', 'conga', 'pulse0'], ['bustOuts', 'versions', 'pulse0', 'mark0'], ['versions', 'drums', 'mark0', 'head0'],
    ['drums', 'rarest', 'years', 'sky'], ['where', 'whale', 'map', 'line'], ['whale', 'missed', 'line', 'axis']]);

  // The pieces that carry from card a to card b; going back plays the same pair the other way round.
  function carried(a, b) {
    for (const [x, y, p, q] of PAIRS) {
      if (x === a && y === b) return [p, q];
      if (x === b && y === a) return [q, p];
    }
    return [null, null];
  }

  // The night you missed and the Photograph meet in a camera flash, either way round.
  const FLASH = Object.freeze(['missed', 'card']);

  function kindOf(a, b) {
    const { SET_OF } = HUB.crackedCards;
    if (HUB.env.reducedMotion) return 'calm';
    if (FLASH.includes(a) && FLASH.includes(b)) return 'flash';
    if (SET_OF[a] !== SET_OF[b]) return 'stop';
    return typeof document.startViewTransition === 'function' ? 'segue' : 'fade';
  }

  // fill: 'both' holds a faded-out node dark until it leaves the stage; the last fade of a hand-off holds nothing.
  const fade = (node, from, to, ms, easing, fill = 'both') => node.animate({ opacity: [from, to] }, { duration: ms, easing, fill });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pieceOf = (card, key) => (key && card.querySelector(`[data-carry="${key}"]`)) || null;

  // The names a segue gives the outgoing card before it starts and the incoming card inside it.
  function name(card, key) {
    card.style.viewTransitionName = 'ck-stage';
    card.querySelector('.ck-name').style.viewTransitionName = 'ck-name';
    const fig = card.querySelector('.ck-figure');
    if (fig) fig.style.viewTransitionName = 'ck-figure';
    (pieceOf(card, key) || card.querySelector('.ck-art')).style.viewTransitionName = 'ck-carry';
  }
  const unname = (card) => { for (const n of [card, ...card.querySelectorAll('*')]) if (n.style && n.style.viewTransitionName) n.style.viewTransitionName = ''; };

  // stage: the element the card sits in. o.make(i) -> a built card for story position i (with root and
  // draw), o.first the first card already on the stage, o.ids the story's cards, o.plate(id) the plate of
  // card id's set, o.changed(i) after every hand-off; optional o.handoff(i, j) at the tap that starts one
  // and o.skipped() when a tap skips a stop, for the sound; o.wake() first at a tap on the card, true when the tap
  // went to letting the sound play (the card stays).
  function player(stage, o) {
    const T = HUB.motion.T;
    let at = 0, card = o.first, busy = false, stale = false, skipStop = null, alive = true;
    o.changed(0);

    const entered = (c, key, keep) => { if (o.entered) o.entered(c, key, keep); };
    function put(c, keep) { stage.replaceChildren(c.root); c.draw(); entered(c, null, keep); }
    function show(i, keep) { at = i; card = o.make(i); put(card, keep); o.changed(at); }

    // A segue: the incoming card is built and drawn off to the side first, so both pieces are known before
    // the transition starts; a pair missing either piece carries the whole drawing row instead.
    async function segue(j) {
      const next = o.make(j);
      next.root.style.visibility = 'hidden';
      stage.append(next.root);
      next.draw();
      next.root.remove();
      next.root.style.visibility = '';
      const [p, q] = carried(o.ids[at], o.ids[j]), both = pieceOf(card.root, p) && pieceOf(next.root, q);
      name(card.root, both ? p : null);
      const vt = document.startViewTransition(() => { stage.replaceChildren(next.root); name(next.root, both ? q : null); entered(next, both ? q : null); });
      await vt.finished.catch(() => {});
      unname(next.root);
      card = next;
    }

    // A stop: the card fades to dark, the set's plate comes and holds one beat, then the next card. A tap
    // or key during it skips: what is on screen fades in a tick and the next card comes up in a step.
    async function stop(j) {
      const next = o.make(j), plate = o.plate(o.ids[j]);
      let skipped = false, anim = null;
      const skip = new Promise((r) => { skipStop = () => { skipped = true; r(); }; });
      const phase = async (a) => { anim = a; await Promise.race([a.finished, skip]); };
      await phase(fade(card.root, 1, 0, T.beat, EASE));
      if (!skipped) { stage.replaceChildren(plate); await phase(fade(plate, 0, 1, T.step, EASE)); }
      if (!skipped) await Promise.race([wait(T.beat), skip]);
      if (!skipped) await phase(fade(plate, 1, 0, T.step, EASE));
      skipStop = null;
      if (skipped) {
        const on = stage.firstElementChild, from = on ? +getComputedStyle(on).opacity : 0;
        anim.cancel();
        if (on && from > 0) await fade(on, from, 0, T.tick, 'linear').finished;
      }
      if (!alive) return;
      put(next);
      await fade(next.root, 0, 1, skipped ? T.step : T.beat, EASE, 'none').finished;
      card = next;
    }

    // One cross-fade of opacity: the new card over the old. Nothing moves.
    async function cross(j, ms) {
      const next = o.make(j), old = card;
      stage.append(next.root);
      next.draw();
      entered(next, null);
      await next.root.animate({ opacity: [0, 1] }, { duration: ms, easing: 'linear' }).finished;
      old.root.remove();
      card = next;
    }

    // The flash: a layer of the paper colour comes up over the card in a tick, the card is swapped under
    // it, and the layer goes in a beat, so the picture develops.
    async function flash(j) {
      const next = o.make(j), paper = h('div', 'ck-flash');
      stage.append(paper);
      await fade(paper, 0, 1, T.tick, 'linear').finished;
      if (!alive) return;
      stage.replaceChildren(next.root, paper);
      next.draw();
      entered(next, null);
      await fade(paper, 1, 0, T.beat, EASE).finished;
      paper.remove();
      card = next;
    }

    const RUN = { segue, stop, flash, fade: (j) => cross(j, T.step), calm: (j) => cross(j, T.tick) };

    // The sound follows the story but never holds it up: a failing fade must not stop the card moving.
    function quiet(f) {
      try { f(); } catch { /* the tape misses this hand-off; the next one picks it up */ }
    }

    async function go(j) {
      if (busy) { if (skipStop) { skipStop(); if (o.skipped) quiet(o.skipped); } return; }
      // Back from the first card starts it again.
      if (j < 0 && alive) { if (o.again) o.again(); return; }
      if (j >= o.ids.length || j === at || !alive) return;
      if (o.handoff) quiet(() => o.handoff(at, j));
      busy = true;
      try {
        await RUN[kindOf(o.ids[at], o.ids[j])](j);
      } finally {
        busy = false;
      }
      if (!alive) return;
      at = j;
      if (stale) { stale = false; show(at, true); } else o.changed(at);
    }

    // Input: a tap on the right 70% of the card is next and on the left 30% back; a swipe of 48 px or more;
    // the arrow keys, Space, Home and End. Links and buttons inside a card do not advance it.
    // A press held still for HOLD ms pauses the story until it is let go, and is not a tap; a press that moves
    // past SLOP is a swipe and never a hold.
    let downX = null, downY = null, swiped = false, press = 0, holding = false, wasHeld = false;
    const letGo = () => { clearTimeout(press); press = 0; if (holding) { holding = false; if (o.hold) o.hold(false); } };
    const onClick = (e) => {
      if (wasHeld) { wasHeld = false; return; }
      if (swiped) { swiped = false; return; }
      if (e.target.closest('a, button')) return;
      if (o.wake && o.wake()) return;
      const r = stage.getBoundingClientRect();
      go(at + ((e.clientX - r.left) / r.width < 0.3 ? -1 : 1));
    };
    const onDown = (e) => {
      downX = e.clientX; downY = e.clientY; swiped = false; wasHeld = false;
      clearTimeout(press);
      if (!e.target.closest('a, button')) press = setTimeout(() => { holding = true; wasHeld = true; if (o.hold) o.hold(true); }, HOLD);
    };
    const onMove = (e) => {
      if (press && !holding && downX != null && Math.hypot(e.clientX - downX, e.clientY - downY) > SLOP) { clearTimeout(press); press = 0; }
    };
    const onUp = (e) => {
      letGo();
      if (wasHeld) { downX = null; return; }
      if (downX != null && Math.abs(e.clientX - downX) >= SWIPE && !e.target.closest('a, button')) { swiped = true; go(at + (e.clientX < downX ? 1 : -1)); }
      downX = null;
    };
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const on = (sel) => e.target.closest && e.target.closest(sel);
      if (on('input, textarea, select, [contenteditable], dialog')) return;
      // Space pauses and plays, as it does a video; on a focused button or link it presses that instead.
      if (e.key === ' ') { if (on('button, a')) return; e.preventDefault(); if (o.toggle) o.toggle(); return; }
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: o.ids.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      go(to);
    };
    stage.addEventListener('click', onClick);
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', letGo);
    stage.addEventListener('pointerleave', letGo);
    // A long press must not open the phone's own menu over the card.
    const onMenu = (e) => { if (!e.target.closest('a, button')) e.preventDefault(); };
    stage.addEventListener('contextmenu', onMenu);
    document.addEventListener('keydown', onKey);

    return {
      go,
      show,
      at: () => at,
      card: () => card,
      busy: () => busy,
      // Rebuild the card on screen at a new size, with no hand-off.
      redraw() { if (busy) stale = true; else show(at, true); },
      destroy() {
        alive = false;
        if (skipStop) skipStop();
        clearTimeout(press);
        stage.removeEventListener('pointercancel', letGo);
        stage.removeEventListener('pointerleave', letGo);
        stage.removeEventListener('contextmenu', onMenu);
        stage.removeEventListener('click', onClick);
        stage.removeEventListener('pointerdown', onDown);
        stage.removeEventListener('pointermove', onMove);
        stage.removeEventListener('pointerup', onUp);
        document.removeEventListener('keydown', onKey);
      },
    };
  }

  // The set plate: the set's name, and its cards' names written as a setlist line.
  function plate(set, names) {
    return h('div', 'ck-plate', [t('b', '', HUB.crackedCards.SETS[set]),
      h('p', '', names.flatMap((n, i) => [t('span', '', n), i < names.length - 1 ? t('i', '', '>') : null]))]);
  }

  HUB.crackedPlayer = Object.freeze({ player, plate, carried, kindOf, PAIRS, FLASH });
})();
