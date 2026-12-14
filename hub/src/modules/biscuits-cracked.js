// Bisco Cracked: the reader's own marked nights played back as a story, one card at a time. Every
// fact comes from HUB.crackedFacts; the cards, their drawings and the hand-offs between them are in the
// sibling biscuits-cracked-*.js files. A reader with no marked shows, or one who asks to edit them, gets the shows
// step first (biscuits-cracked-shows.js); the story itself reads the marked shows from this browser and stores
// nothing. Its address is #biscuits-cracked and nothing more. It asks no host for anything until the reader
// presses its sound button, or Crack it, with sound on the shows step; then, like Hear the tape, only
// api.relisten.net and archive.org.
(function () {
  const { el } = HUB;
  const CARD_W = 390;

  // The reader's marked nights that are shows in this archive, oldest first.
  function markedNights(ctx) {
    const by = ctx.derived.showByKey();
    return HUB.attended.load().attended.map((k) => by.get(k)).filter((i) => i != null).map((i) => ctx.data.shows[i]).sort((a, b) => a.i - b.i);
  }

  // The card's size on this screen. A phone card is the full width of the screen, between the top bar and the player
  // bar and add-to-Home-Screen hint while those show; wider screens get a 9:16 card between 600 and 860 px tall, centred.
  function sizeOf() {
    const deck = (parseFloat(HUB.css('--deck-h')) || 48) + (parseFloat(HUB.css('--player')) || 0) + (parseFloat(HUB.css('--pwa-hint')) || 0);
    if (HUB.env.phone) {
      const width = document.documentElement.clientWidth, u = width / CARD_W;
      return { u, width, height: Math.max(600 * u, innerHeight - deck) };
    }
    const height = HUB.clamp(innerHeight - deck - 48, 600, 860), width = (height * 9) / 16;
    return { u: width / CARD_W, width, height };
  }

  function poster(root, ctx, at = {}) {
    const nights = markedNights(ctx);
    if (!nights.length || at.step === 'shows') return HUB.crackedShows.build(root, ctx);
    const F = HUB.crackedFacts(ctx, nights), C = HUB.crackedCards, ids = C.shown(F);
    const k = { D: ctx.data, d: ctx.derived, P: ctx.palette, T: (i) => ctx.data.songs[i].title };
    const you = C.colourOf(F, ctx.palette).colour;
    const v = { ctx, F, ids, k, you, nights, size: sizeOf() };
    v.stage = el('div', { class: 'ck-stage', role: 'group', 'aria-roledescription': 'story', 'aria-label': 'Your nights, one card at a time' });
    v.prev = el('button', { type: 'button', class: 'icon-btn ck-step', 'aria-label': 'Back' }, HUB.icon('prev', 22));
    v.next = el('button', { type: 'button', class: 'icon-btn ck-step', 'aria-label': 'Next' }, HUB.icon('next', 22));
    v.said = el('p', { class: 'sr-only', 'aria-live': 'polite' });
    v.clock = el('a', { href: '#every-show', class: 'ck-clock', text: 'See your nights in Every show' });
    v.clock.hidden = true;
    v.edit = el('button', { type: 'button', class: 'ck-edit', text: 'Edit my shows' });
    v.after = el('p', { class: 'ck-after' }, [v.edit, v.clock]);
    root.append(el('div', { class: 'ck-play' }, [v.prev, v.stage, v.next]), v.after, v.said);
    root.closest('.mod')?.classList.add('ck-on');
    v.stage.style.setProperty('--you', you);
    fit(v);
    v.sound = HUB.crackedSound.sound(v);
    v.first = make(v, 0);
    v.stage.append(v.first.root);
    v.first.draw();
    return v;
  }

  function fit(v) {
    v.size = sizeOf();
    v.stage.style.setProperty('--u', v.size.u + 'px');
    v.stage.style.width = v.size.width + 'px';
    v.stage.style.height = v.size.height + 'px';
  }

  function make(v, i) {
    const card = HUB.crackedCards.build(v.k, v.F, v.ids[i], { u: v.size.u, height: v.size.height, you: v.you, ids: v.ids });
    v.sound.dress(card.root, i);
    dress(v, card.root);
    if (v.ids[i] === 'card') HUB.crackedFilm.dress(card.root, v);
    return card;
  }

  // The pause button in row 1, left of the sound button. On the last card, where the story has stopped, it plays it again.
  function dress(v, root) {
    const where = root.querySelector('.ck-where');
    let ctl = where.querySelector('.ck-ctl'), btn = where.querySelector('.ck-pp');
    if (!btn) {
      btn = el('button', { type: 'button', class: 'ck-pp' });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!v.run) return;
        if (v.run.state().ended) { v.run.resume(); v.player.go(0); } else v.run.toggle();
      });
      ctl = el('span', { class: 'ck-ctl' }, [btn]);
      where.append(ctl);
      const snd = where.querySelector('.ck-snd');
      if (snd) ctl.append(snd);
    }
    const s = v.run ? v.run.state() : { paused: false, ended: false }, play = s.paused || s.ended;
    btn.replaceChildren(HUB.icon(play ? 'play' : 'pause', 18, true));
    btn.setAttribute('aria-label', s.ended ? 'Play it again' : s.paused ? 'Play' : 'Pause');
  }

  function plateOf(v, id) {
    const C = HUB.crackedCards, set = C.SET_OF[id];
    return HUB.crackedPlayer.plate(set, v.ids.filter((x) => C.SET_OF[x] === set).map((x) => C.nameOf(x, v.F.cards)));
  }

  function changed(v, at) {
    const C = HUB.crackedCards, id = v.ids[at];
    v.prev.disabled = at === 0;
    v.next.disabled = at === v.ids.length - 1;
    // Once the story has reached its last card, the way out into the clock stays under it.
    if (at === v.ids.length - 1) {
      v.clock.hidden = false;
      if (!v.made) { v.made = true; HUB.visits.event('cracked/made'); }
    }
    v.said.textContent = `${C.nameOf(id, v.F.cards)}. ${C.plainOf(id, v.F.cards)}. ${C.SETS[C.SET_OF[id]]}, ${at + 1} of ${v.ids.length}.`;
  }

  // Every show opens on the clock with only the reader's nights lit, the way search lights a venue's
  // nights there; they stay lit until the reader picks a night or a Try.
  function toClock(v, e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    HUB.hub.open('every-show', { focus: true });
    const ev = HUB.hub.view('every-show');
    if (!ev) return;
    HUB.everyShowApi.light(ev, v.nights);
    HUB.clock.wake();
  }

  function mount(v, ctx) {
    if (v.ramp) return HUB.crackedShows.mount(v, ctx);
    let alive = true, p = null;
    const told = (s) => { for (const c of v.stage.querySelectorAll('.ck-card')) dress(v, c); v.sound.played(s); };
    const clock = HUB.crackedPlay.play({ go: (j) => p.go(j), at: () => p.at(), busy: () => p.busy(), told, wait: () => (p ? v.sound.wait(p.at()) : 0) });
    v.run = clock;
    p = HUB.crackedPlayer.player(v.stage, { ids: v.ids, first: v.first, make: (i) => make(v, i), plate: (id) => plateOf(v, id), changed: (at) => changed(v, at),
      handoff: v.sound.handoff, skipped: v.sound.skipped, wake: v.sound.wake, entered: (c, key, keep) => { clock.entered(c, key, keep); v.sound.redress(); },
      again: clock.again, hold: (on) => clock.hold('press', on), toggle: clock.toggle });
    v.player = p;
    clock.entered(v.first, null);
    // Keyboard focus coming into the card from outside pauses the story, as it does a carousel: it plays again
    // only when the reader says so. A hidden tab stops the clock until the tab is back.
    const onFocus = (e) => { if (e.target.matches(':focus-visible') && !v.stage.contains(e.relatedTarget)) clock.pause(); };
    const onHidden = () => clock.hold('hidden', document.hidden);
    v.stage.addEventListener('focusin', onFocus);
    document.addEventListener('visibilitychange', onHidden);
    v.prev.addEventListener('click', () => p.go(p.at() - 1));
    v.next.addEventListener('click', () => p.go(p.at() + 1));
    v.clock.addEventListener('click', (e) => toClock(v, e));
    v.edit.addEventListener('click', () => HUB.hub.reopen('shows'));
    // A drawing with words in it waits for the page's fonts.
    if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (alive) p.redraw(); });
    return {
      player: p,
      clock,
      frame: (now) => clock.frame(now),
      // The hub has stopped drawing frames: the story carries on without animation.
      still() { clock.still(); },
      update(_state, what) { if (what.includes('motion')) clock.still(); },
      resize() { fit(v); p.redraw(); },
      sound: v.sound,
      destroy() {
        alive = false;
        v.stage.removeEventListener('focusin', onFocus);
        document.removeEventListener('visibilitychange', onHidden);
        clock.destroy(); p.destroy(); v.sound.destroy();
      },
    };
  }

  // The tile: a stack of ticket stubs, the front one with the mark printed on it and its perforation torn.
  const STUB = 'M0 2 Q0 0 2 0 H50 A3 3 0 0 0 56 0 H70 Q72 0 72 2 V30 Q72 32 70 32 H56 A3 3 0 0 0 50 32 H2 Q0 32 0 30 Z';
  function art() {
    const stub = (x, y, fill, stroke) => ['path', { d: STUB, transform: `translate(${x} ${y})`, fill, stroke, 'stroke-width': 0.6 }];
    const root = HUB.tileArt([
      stub(30, 4, 'var(--surface-raised)', 'var(--rule)'), stub(26, 8, 'var(--surface-raised)', 'var(--ground)'), stub(22, 12, 'var(--now)', 'var(--now)'),
      ['line', { x1: 75, y1: 13, x2: 75, y2: 43, stroke: 'var(--surface)', 'stroke-width': 0.7, 'stroke-dasharray': '1.4 1.4' }],
      ['rect', { x: 58, y: 18, width: 12, height: 2, fill: 'var(--surface)' }], ['rect', { x: 58, y: 23, width: 9, height: 1.4, fill: 'var(--ground-fill)' }],
      ['rect', { x: 58, y: 27, width: 11, height: 1.4, fill: 'var(--ground-fill)' }], ['rect', { x: 79, y: 20, width: 10, height: 2, fill: 'var(--return)' }],
      ['rect', { x: 79, y: 25, width: 7, height: 1.4, fill: 'var(--ground-fill)' }],
    ]);
    const mark = HUB.mark.make(26, null).root;
    mark.setAttribute('x', 29);
    mark.setAttribute('y', 15);
    mark.style.color = 'var(--surface)';
    root.append(mark);
    return root;
  }

  HUB.register({ id: 'biscuits-cracked', by: 'dommango', order: 5, group: 'shows', title: 'Bisco Cracked',
    badge: 'Beta — work in progress', does: 'Paste your shows and watch them played back.',
    how: 'It plays itself. Hold the card to pause it; tap the right for the next card and the left for the one before.',
    art, poster, mount });
})();
