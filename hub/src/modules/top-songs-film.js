// The film in Top songs over the years: the story of the board (top-songs-story.js) played on a stage of its own
// (top-songs-stage.js) with the tapes under it (top-songs-film-sound.js). It is a mode of the view, not a page: Watch
// the story puts the stage over the view, and when the film ends, or To the board is pressed, the board is back,
// standing after the show the film had reached.
//  - One clock, the film's second, read off wall time: a slow or busy page skips on to where the film should be and
//    never falls behind its tape. A hidden page pauses it.
//  - With sound, the film waits at its start for the first tape, WAIT ms at most, then plays whether or not it came.
//  - Motion off does not stop it: each line is one still, held for as long as the line would be up, and the frame
//    cuts where it would glide. Motion switched while it plays carries on from the same second.
//  - The real controls are buttons: pause and play, scene before, next scene, start again, and one button a scene
//    in the bar, which also takes a drag. Keys: space, left and right (one line back or on), Home, Escape.
// An archive with no story to tell (top-songs-story.js) has no film, and the view offers none.
(function () {
  const { el } = HUB;
  const WAIT = 4000;      // ms the start waits for the first tape, at most
  const TICK = 200;       // ms between looks at the clock while no frames run
  const BACK = 1;         // seconds into a line within which "a line back" means the line before it
  const DRAG = 6;         // px a finger moves on the bar before it is a drag and not a tap

  const length = (secs) => `${Math.floor(secs / 60)} min${secs % 60 ? ` ${Math.round(secs % 60)} s` : ''}`;

  function wayIn(story) {
    const said = el('span', { text: 'Watch the story' });
    const go = el('button', { type: 'button', class: 'tsf-go' }, [HUB.icon('play', 18, true), el('span', {}, [said, el('small', { text: `${length(story.cuts.full.total)} · with sound` })])]);
    const quiet = el('button', { type: 'button', class: 'tsf-quiet', text: 'Watch without sound' });
    const short = el('button', { type: 'button', class: 'tsf-quiet', text: `The ${Math.round(story.cuts.short.total / 60)}-minute cut` });
    return { root: el('div', { class: 'tsf-way' }, [go, quiet, short]), go, quiet, short, said };
  }

  // v: the view (its run and root). hooks.stand(i, ended): the film is over, and the board stands after show i.
  HUB.topSongsFilm = function topSongsFilm(v, ctx, hooks) {
    const story = HUB.topSongsStory(v.run, ctx.data.songs);
    if (!story) return null;
    const titleOf = (song) => ctx.data.songs[song].title;
    const stage = HUB.topSongsStage(v.run, story, titleOf), n = stage.nodes, way = wayIn(story), off = [];
    // t: the film's second. While it plays, that is base plus the wall time since `since`; waiting: when the start
    // began to wait for the first tape, 0 once the film runs.
    let on = false, cut = story.cuts.full, t = 0, playing = false, base = 0, since = 0, waiting = 0, timer = 0, last = 0, m = null, dragged = false;
    const sound = HUB.topSongsFilmSound({ run: v.run, story, titleOf, now: () => t, told: () => { if (on) dress(); } });
    const calm = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;
    const listen = (node, e, f, opt) => { node.addEventListener(e, f, opt); off.push(() => node.removeEventListener(e, f, opt)); };

    function hold(at) { t = at; base = at; since = performance.now(); }
    function dress() { stage.setSound(sound.on()); if (m) stage.setTape(sound.line(m)); }
    function render(jump = false) { m = stage.paint(t, { still: calm(), jump }); dress(); }

    // Look at the clock and draw where the film is.
    function tick() {
      if (!on) return;
      if (waiting && (sound.settled() || performance.now() - waiting >= WAIT)) { waiting = 0; hold(t); }
      if (playing && !waiting) {
        t = base + (performance.now() - since) / 1000;
        if (t >= cut.total) { finish(); return; }
        sound.at(t);
      }
      render();
    }

    function run(yes) {
      if (playing === yes) return;
      playing = yes;
      hold(t);
      clearInterval(timer);
      if (yes) { timer = setInterval(tick, TICK); HUB.clock.wake(); }
      sound.played(yes);
      stage.setPlaying(yes);
    }

    // Go to second `to` of the cut, by a button, a key or the bar: the picture and the tape cut straight there.
    function seek(to) {
      waiting = 0;
      hold(Math.min(Math.max(0, to), cut.total - 0.05));
      sound.at(t, true);
      render(true);
      HUB.clock.wake();
    }

    // The start of the scene before or after the one on stage, and of the line before or after the one that is up.
    function scene(dir) {
      const p = cut.parts[m.n + dir];
      if (dir > 0 && !p) return;
      seek(dir > 0 ? p.t0 : m.local > BACK || !p ? m.part.t0 : p.t0);
    }
    function line(dir) {
      const { part, n: at } = m, starts = part.lay.lineAt, before = cut.parts[at - 1], after = cut.parts[at + 1];
      if (dir > 0) { if (m.line + 1 < starts.length) seek(part.t0 + starts[m.line + 1]); else if (after) seek(after.t0); return; }
      if (m.local - starts[m.line] > BACK || (m.line === 0 && !before)) seek(part.t0 + starts[m.line]);
      else seek(m.line ? part.t0 + starts[m.line - 1] : before.t0 + before.lay.lineAt.at(-1));
    }

    // Inside a press. id: which cut; heard: with the tapes.
    function open(id, heard) {
      if (on) return;
      on = true;
      cut = story.cuts[id];
      stage.setCut(cut);
      sound.setCut(cut);
      v.root.append(stage.root);
      document.body.classList.add('tsf-on');
      m = null;
      hold(0);
      if (heard !== sound.on()) sound.toggle(0);
      waiting = heard ? performance.now() : 0;
      render(true);
      run(true);
      n.ctl.main.focus({ preventScroll: true });
    }

    // Leave the stage. ended: the film played out, and its tape has gone to the player bar.
    function close(ended = false) {
      if (!on) return;
      const i = m ? m.i : v.run.last;
      run(false);
      on = false;
      if (sound.on()) sound.toggle(t);
      stage.root.remove();
      document.body.classList.remove('tsf-on');
      if (ended) way.said.textContent = 'Watch it again';
      hooks.stand(i, ended);
      way.go.focus({ preventScroll: true });
    }

    function finish() {
      t = cut.total;
      sound.handOff(t);
      close(true);
    }

    // The second of the cut under x px across the bar.
    function under(x) {
      const segs = [...n.bar.children], at = Math.max(0, segs.findLastIndex((s) => s.getBoundingClientRect().left <= x));
      const box = segs[at].getBoundingClientRect(), p = cut.parts[at];
      return p.t0 + Math.min(1, Math.max(0, (x - box.left) / box.width)) * p.dur;
    }

    function wireBar() {
      let from = null;
      listen(n.bar, 'pointerdown', (e) => { from = e.clientX; dragged = false; n.bar.setPointerCapture(e.pointerId); });
      listen(n.bar, 'pointermove', (e) => {
        if (from === null || (!dragged && Math.abs(e.clientX - from) < DRAG)) return;
        dragged = true;
        seek(under(e.clientX));
      });
      for (const name of ['pointerup', 'pointercancel']) listen(n.bar, name, (e) => { if (from !== null && !dragged && name === 'pointerup') seek(cut.parts[Math.max(0, [...n.bar.children].findLastIndex((s) => s.getBoundingClientRect().left <= e.clientX))].t0); from = null; });
      // A key on a scene's button (no pointer came first) jumps to that scene.
      listen(n.bar, 'click', (e) => { const seg = e.target.closest('[data-part]'); if (seg && e.detail === 0) seek(cut.parts[+seg.dataset.part].t0); });
    }

    function keys(e) {
      if (!on || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, select, textarea')) return;
      const act = { ' ': e.target.closest('button') ? null : () => run(!playing), ArrowLeft: () => line(-1), ArrowRight: () => line(1), Home: () => seek(0), Escape: () => close() }[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    }

    listen(way.go, 'click', () => open('full', true));
    listen(way.quiet, 'click', () => open('full', false));
    listen(way.short, 'click', () => open('short', true));
    listen(n.root, 'click', () => sound.wake(), true);
    listen(n.ctl.main, 'click', () => run(!playing));
    listen(n.ctl.prev, 'click', () => scene(-1));
    listen(n.ctl.next, 'click', () => scene(1));
    listen(n.ctl.again, 'click', () => { seek(0); run(true); });
    listen(n.sound, 'click', () => sound.toggle(t));
    listen(n.exit, 'click', () => close());
    listen(n.board, 'click', () => run(!playing));
    listen(document, 'keydown', keys);
    listen(document, 'visibilitychange', () => { if (on && document.hidden) run(false); });
    wireBar();

    return Object.freeze({
      way: way.root,
      on: () => on,
      open,
      close,
      seek,
      // One frame at ms: the clock is read, and the frame and the rows glide on. True while it wants another.
      frame(ms) {
        if (!on) return false;
        const dt = last ? Math.min(0.1, (ms - last) / 1000) : 0;
        last = ms;
        tick();
        return on && (stage.frame(dt) || playing);
      },
      // Motion turned on or off, or the window changed size: the same second, drawn again from scratch.
      redraw() { if (on) { stage.resized(); last = 0; render(true); HUB.clock.wake(); } },
      // For the tests: where the film is.
      state: () => ({ on, cut: cut.id, t, total: cut.total, playing, waiting: !!waiting, still: calm(), sound: sound.on(),
        scene: m ? m.scene.id : null, date: m ? v.run.shows[m.i].date : null, line: m ? m.text : null, voices: sound.state() }),
      story,
      destroy() {
        clearInterval(timer);
        on = false;
        off.forEach((f) => f());
        sound.destroy();
        document.body.classList.remove('tsf-on');
      },
    });
  };
})();
