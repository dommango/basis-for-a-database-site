// The jam behind Follow the Tour: one long performance for the whole run of shows.
//
// Which night, which track and where its beats fall were all measured once, offline
// (hub/analyse_jam.py), so this asks api.relisten.net for exactly that recording and streams
// that one track from archive.org — the same two hosts, the same boundary check and the same
// tape reader as Hear the tape in Inside one show. Nothing is fetched until the reader presses
// play.
//
// The tape is also the tour's clock: `clock()` is where the jam is, in seconds, and the map
// draws itself from that one number. While the tape is still on its way, or when it cannot be
// read at all, the same number comes from a wall clock instead, so the tour never waits for the
// network and a silent tour keeps the jam's pace. If the tape falls behind the map — a stall, a
// slow seek — the tape is moved up to the map rather than the map back to the tape.
//
// One sound at a time: playing the tour takes the speakers from the player bar (HUB.player.take), and pressing play
// on the bar stops the tour (yielded).
(function () {
  const { el } = HUB;
  const FADE = HUB.motion.T.bar;  // how long the jam takes to fade in
  const STEPS = 12;               // volume steps in a fade; <audio> has no tween of its own
  const SLIP = 0.5;               // seconds of drift between tape and map before the tape is moved
  const CATCH = 3000;             // the least time between two such moves, so a slow tape is left to fill

  const JAM = HUB.tourJamPick;
  const where = (show) => [show.venue.name, show.venue.city, show.venue.state].filter(Boolean).join(', ');

  // The jam's night in the archive: the one show with the date and the recording it was measured on.
  function night(ctx) {
    const show = ctx.data.shows.find((s) => s.date === JAM.date && s.source === JAM.source);
    const track = show ? show.tracks[JAM.track] : null;
    return track && track.tapeSecs === Math.round(JAM.secs) ? show : null;
  }

  // Find the jam on the tape the way Inside one show does, through the baked lengths.
  function locate(show, tape) {
    const map = HUB.tapeMap(show, tape.tracks);
    const at = map ? map[JAM.track] : -1;
    return at >= 0 ? tape.tracks[at] : null;
  }

  // yielded(): the bar took the speakers, so the tour stops.
  HUB.tourJam = function tourJam(ctx, yielded = () => {}) {
    const show = night(ctx);
    const now = el('p', { class: 'ftt-now', 'aria-live': 'polite' });
    const away = el('a', { class: 'link', target: '_blank', rel: 'noopener', hidden: !show,
      text: 'Open this show on relisten.net' });
    const mute = el('button', { type: 'button', class: 'icon-btn', 'aria-pressed': 'false', 'aria-label': 'Mute the jam' },
      HUB.icon('volume'));
    const root = el('div', { class: 'ftt-sound' }, [el('div', { class: 'label', text: 'The jam' }), now, away]);
    let audio = null, track = null, asking = null, failed = !show, muted = false;
    let running = false, base = 0, since = 0, fade = 0, waiting = false, moved = 0;

    if (show) {
      away.href = HUB.relisten.SHOW + JAM.date.replace(/-/g, '/');
      now.textContent = `${JAM.song} · ${JAM.date} · ${where(show)} · ${HUB.mmss(JAM.secs)} at ${Math.round(JAM.bpm)} BPM.`
        + ' One jam behind the whole tour, streamed from archive.org. Nothing loads until you press play.';
    } else {
      now.textContent = 'No jam could be matched to this page’s recordings, so the tour runs silently.';
    }

    function element() {
      if (audio) return audio;
      audio = el('audio', { preload: 'none' });
      audio.addEventListener('error', () => {
        if (!audio.getAttribute('src')) return;
        failed = true;
        now.textContent = 'That track would not load from archive.org, so the tour runs on without it.';
      });
      root.append(audio);
      return audio;
    }

    function level(to) {
      clearInterval(fade);
      if (!audio) return;
      if (HUB.env.reducedMotion) { audio.volume = to; return; }
      const from = audio.volume;
      let step = 0;
      fade = setInterval(() => {
        step++;
        audio.volume = HUB.clamp(HUB.lerp(from, to, step / STEPS), 0, 1);
        if (step >= STEPS) clearInterval(fade);
      }, FADE / STEPS);
    }

    const wall = () => base + (performance.now() - since) / 1000;

    // Put the tape where the map is. A fresh <audio> cannot be seeked until it knows how long it
    // is, so the seek waits for that and then goes to wherever the map has reached by then. Only
    // one such wait is ever outstanding, however many times the reader jumps before it arrives.
    function drop(a) {
      if (a.readyState >= 1) { a.currentTime = wall(); return; }
      if (waiting) return;
      waiting = true;
      a.addEventListener('loadedmetadata', () => {
        waiting = false;
        if (running) a.currentTime = wall();
      }, { once: true });
    }

    // True while the tape itself can say where the jam is.
    const live = () => !!(audio && track && !failed && !audio.paused && audio.readyState >= 2);

    function move(secs) {
      base = Math.max(0, secs);
      since = performance.now();
    }

    // Where the jam is, in seconds, or -1 when the tour is not running. The tape leads whenever
    // it can, but it never pulls the tour back: one that has slipped behind the map by more than
    // SLIP — a stall, a host that will not seek — is moved up to the map instead.
    //
    // Seeking a tape that is still filling its buffer only starts the filling again, so a tape
    // behind the map is moved up only once it has enough to play on with, and never more than
    // once every CATCH. Until then the map runs on alone and the tape is left to catch up.
    function clock() {
      if (!running) return -1;
      const map = wall();
      if (!live()) return map;
      const at = audio.currentTime;
      if (at < map - SLIP) {
        const tick = performance.now();
        if (audio.readyState >= 3 && tick - moved > CATCH) { moved = tick; audio.currentTime = map; }
        return map;
      }
      move(at);
      return at;
    }

    function sound() {
      const a = element();
      if (a.getAttribute('src') !== track.url) a.src = track.url;
      const quiet = muted || HUB.env.reducedMotion;
      a.volume = quiet ? (muted ? 0 : 1) : 0.0001;
      drop(a);
      a.play().then(() => { if (!muted && !HUB.env.reducedMotion) level(1); }).catch((e) => {
        if (e.name === 'AbortError' || !running) return;
        now.textContent = 'This browser would not start the jam. Press play again.';
      });
    }

    async function fetchTape() {
      const res = await fetch(HUB.relisten.API + JAM.date, { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const tape = HUB.readTape(await res.json(), JAM.source);
      return tape ? locate(show, tape) : null;
    }

    // Ask for the tape once, whatever happens next: a pause mid-flight keeps the answer.
    function tape() {
      if (!asking) {
        asking = fetchTape().then((found) => {
          track = found;
          failed = !found;
          if (!found) {
            now.textContent = `The ${JAM.date} recording could not be read from api.relisten.net, so the tour runs silently.`;
          } else {
            now.textContent = `${JAM.song} · ${JAM.date} · ${where(show)}`;
          }
          return found;
        }).catch(() => {
          failed = true;
          now.textContent = 'api.relisten.net could not be reached, so the tour runs silently.';
          return null;
        });
      }
      return asking;
    }

    mute.addEventListener('click', () => {
      muted = !muted;
      mute.setAttribute('aria-pressed', String(muted));
      mute.setAttribute('aria-label', muted ? 'Unmute the jam' : 'Mute the jam');
      mute.replaceChildren(HUB.icon(muted ? 'muted' : 'volume'));
      if (!audio) return;
      clearInterval(fade);
      audio.volume = muted ? 0 : 1;
    });

    return {
      root,
      mute,
      clock,
      // Press play: the map starts moving at once, and the tape joins it when it arrives.
      async start(secs) {
        running = true;
        HUB.player.take('tour', yielded);
        move(secs);
        if (failed) return;
        if (track) { sound(); return; }
        now.textContent = `Asking api.relisten.net for the ${JAM.date} tape…`;
        const found = await tape();
        if (found && running) sound();
      },
      pause() {
        running = false;
        HUB.player.release('tour');
        clearInterval(fade);
        if (audio) audio.pause();
      },
      // Jump the jam to a point in itself, with no reload and no wait.
      seek(secs) {
        move(secs);
        if (audio && track) drop(audio);
      },
      destroy() {
        running = false;
        HUB.player.release('tour');
        clearInterval(fade);
        if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
      },
    };
  };
})();
