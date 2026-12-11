// Bisco Cracked's sound: each card plays its own moment (HUB.crackedFacts), streamed from archive.org through
// api.relisten.net as Hear the tape does. A card about one night or one take plays it from the reader's own
// tape; Shadow / Sound One, a card about a song in general, plays the standard take of that song. Nothing is
// fetched until the sound button is pressed. Every clip starts inside the music (HUB.tapeCue's 'jam'); the
// segue card's starts on its real transition. Inside a set the tapes cross on equal-power curves over 1,000 ms
// from the hand-off; at a set break the tape falls over 1,000 ms, there is silence, and the next one rises over
// 1,000 ms from 1,500 ms, when the next card comes up (250 ms each when the stop is skipped). A card that carries
// leaves the tape playing. A paused or held story pauses the tape where it is; under the Photograph the last
// tape runs out over 4,000 ms. Reduced motion changes the picture only.
(function () {
  const { t } = HUB.crackedParts;
  const SEGUE = 1000, OUT = 1000, GAP = 1500, SKIP = 250, AWAY = 250, END = 4000;

  const keyOf = (m) => (m && !m.carry ? `${m.show.i}:${m.k}:${m.cue}` : null);

  // v: the story (F, ids, k).
  function sound(v) {
    const C = HUB.crackedCards;
    let on = false, mix = null, active = null, pending = null, alive = true;
    let playing = true, ended = false;   // the story's own state, as the clock last told it
    const tapes = new Map();

    const momentOf = (i) => (v.F.cards[v.ids[i]] || {}).moment || null;
    // What card i plays: its own moment, or for a carry the nearest moment before it.
    function heard(i) {
      for (let x = i; x >= 0; x--) { const m = momentOf(x); if (!m || !m.carry) return m; }
      return null;
    }

    function tapeOf(show) {
      if (!tapes.has(show.i)) tapes.set(show.i, HUB.fetchTape(show));
      return tapes.get(show.i);
    }

    // The next card's recording is asked for while this one plays, so its tape is ready at the hand-off.
    function ahead(i) { const m = i + 1 < v.ids.length ? heard(i + 1) : null; if (m) tapeOf(m.show); }

    // A voice for moment m, its tape asked for and cued when it arrives.
    function voiceFor(m) {
      const key = keyOf(m), voice = mix.take(key);
      tapeOf(m.show).then((tape) => { if (alive) mix.cue(voice, key, tape, HUB.tapeCue(m.show, tape, m.k, m.cue, HUB.crackedFacts.TAIL_SECS)); });
      return voice;
    }

    // Bring card i's tape up from silence, over ms; a paused story keeps it quiet until it plays on.
    function up(i, ms) {
      const m = heard(i);
      if (!m || !on) { active = null; return; }
      if (!active || active.key !== keyOf(m)) active = voiceFor(m);
      if (playing) mix.fade(active, 'in', ms);
    }

    function down(ms, keep) { for (const x of mix.live()) mix.fade(x, 'out', ms, { keep }); }

    // Called at the start of the hand-off from card i to card j.
    function handoff(i, j) {
      if (!on || !mix) return;
      clearTimeout(pending && pending.timer);
      pending = null;
      mix.resume();
      ahead(j);
      // Into the Photograph: the last tape runs out under it.
      if (v.ids[j] === 'card') { down(END, false); active = null; return; }
      const stop = C.SET_OF[v.ids[i]] !== C.SET_OF[v.ids[j]], m = momentOf(j);
      const out = active, carry = (m && m.carry) || (m && out && out.key === keyOf(m));
      if (!stop) {
        if (carry) return;
        if (out) mix.fade(out, 'out', SEGUE);
        active = m ? voiceFor(m) : null;
        if (active && playing) mix.fade(active, 'in', SEGUE);
        return;
      }
      // A stop: out, silence, in. A carried tape is paused, kept, and comes back from where it stopped.
      if (out) mix.fade(out, 'out', OUT, { keep: carry });
      active = carry ? out : m ? voiceFor(m) : null;
      const rise = (ms) => { if (active && on && playing) mix.fade(active, 'in', ms); pending = null; };
      pending = { rise, out, timer: setTimeout(() => rise(OUT), GAP) };
    }

    // A tap during a stop skips it: both fades shorten to 250 ms.
    function skipped() {
      if (!pending) return;
      const p = pending;
      clearTimeout(p.timer);
      if (p.out && p.out !== active && p.out.live) mix.fade(p.out, 'out', SKIP);
      p.rise(SKIP);
    }

    // The clock's state changed: a held or paused story (or a hidden tab) pauses the tape where it is, and
    // playing on brings it back from there. The Photograph's run-out is the hand-off's.
    function played(s) {
      const was = playing;
      playing = s.playing || (s.ended && !s.paused);
      ended = s.ended;
      if (!on || !mix || ended || playing === was) return;
      if (playing) { mix.resume(); if (active && !pending) mix.fade(active, 'in', AWAY); return; }
      clearTimeout(pending && pending.timer);
      pending = null;
      down(AWAY, true);
    }

    function line(i) {
      const m = momentOf(i);
      if (!m) return [t('span', 'ck-tape', 'No tape of this night in the archive.')];
      // A carry only carries a tape that was sounding: after a silent card there is nothing to carry.
      if (m.carry) return [t('span', 'ck-tape', heard(i) ? 'The tape carries on.' : 'No tape of this night in the archive.')];
      const whose = m.canon ? (m.other ? 'The standard take of this song.' : 'The standard take of this song, at one of your nights.')
        : m.other ? 'Not one of your nights.' : m.moved ? 'No tape of that night. This is another of yours.' : 'Your night.';
      return [t('span', 'ck-tape on', `${v.k.T(m.show.tracks[m.k].song)} · ${m.show.date}`), t('span', 'ck-tape', whose)];
    }

    // The sound button in row 1 and, once it is pressed, the tape line in row 6.
    function dress(root, i) {
      const where = root.querySelector('.ck-where'), foot = root.querySelector('.ck-foot');
      let btn = where.querySelector('.ck-snd');
      if (!btn) {
        btn = HUB.el('button', { type: 'button', class: 'ck-snd' });
        // The icon is swapped inside the press, so the stage could no longer tell the tap was on a button.
        btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(+btn.dataset.i); });
        (where.querySelector('.ck-ctl') || where).append(btn);
      }
      btn.dataset.i = i;
      btn.replaceChildren(HUB.icon(on ? 'volume' : 'muted'));
      btn.setAttribute('aria-pressed', String(on));
      btn.setAttribute('aria-label', on ? 'Sound on: each card plays its moment on tape' : 'Sound off: press to hear each card’s moment on tape');
      foot.classList.toggle('on', on);
      foot.replaceChildren(...(on ? line(i) : []));
    }

    function redress() { for (const c of v.stage.querySelectorAll('.ck-card')) dress(c, v.ids.indexOf(c.dataset.card)); }

    // The press: the mixer is made inside it, so iOS lets the tapes play.
    function toggle(i) {
      on = !on;
      if (on) {
        if (!mix) mix = HUB.crackedMixer.mixer();
        mix.resume();
        active = null;
        if (!ended) { up(i, SEGUE); ahead(i); }
      } else if (mix) {
        clearTimeout(pending && pending.timer);
        pending = null;
        down(AWAY, false);
        active = null;
      }
      redress();
    }

    return {
      dress,
      handoff,
      skipped,
      played,
      on: () => on,
      state: () => (mix ? mix.state() : []),
      destroy() {
        alive = false;
        clearTimeout(pending && pending.timer);
        if (!mix) return;
        const m = mix;
        for (const x of m.live()) m.fade(x, 'out', AWAY);
        setTimeout(() => m.close(), AWAY + 50);
      },
    };
  }

  HUB.crackedSound = Object.freeze({ sound, keyOf });
})();
