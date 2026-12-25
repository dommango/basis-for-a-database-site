// The sound of the Top songs film: under each scene the tape of the song it is about (the story's tape rule,
// top-songs-story.js), streamed from archive.org through api.relisten.net as Hear the tape does. Nothing is fetched
// until the reader presses Watch the story or the film's Sound button; watched without sound, no host is asked for
// anything.
//  - The tapes go through Bisco Cracked's mixer (HUB.crackedMixer): a scene's tape crosses in over the one before
//    once it is really playing, and the next scene's tape is found and held ready AHEAD seconds before it is due.
//  - A tape starts where top-songs-film-starts.js sets it by hand, else inside the music (the 'jam' cue of
//    HUB.tapeCue's rule), and is one take for as long as the scenes it plays under run on: the finish and the scene
//    after it are one take of one night.
//  - The film is the clock. A tape is cued to where the film is and follows it on a jump, once the jumping has
//    stopped for SETTLE ms (a drag along the bar is many jumps); the film never waits for a tape once it has started.
//  - A tape that will not come gives way to the song's other takes, nearest first, and the tape line says which
//    tape would not play and what this one is. When none comes the scene is silent and says so.
//  - One sound at a time: the film takes the speakers from the player bar (HUB.player.take), and pressing play on
//    the bar turns the film's sound off. When the film ends its tape is handed to the bar, which plays it on.
(function () {
  const IN = 1000, CROSS = 1500, AWAY = 250, OUT = 1200;   // ms: the first tape in, one tape into the next, pause, the end
  const AHEAD = 8;                                         // seconds before a scene that its tape is found and held ready
  const SETTLE = 180;                                      // ms after the last jump before the tape is cued to it
  const SLOW = 4000;                                       // ms a tape may be looked for before the line calls it slow
  const place = ({ name, city, state }) => [name, city, state].filter(Boolean).join(', ');

  // The stretches of a cut that play under one tape, each { tape, t0, t1 } in the cut's seconds.
  function stretches(cut) {
    const out = [];
    for (const p of cut.parts) {
      if (p.carries) out[out.length - 1] = { ...out.at(-1), t1: p.t0 + p.dur };
      else out.push({ tape: p.tape, t0: p.t0, t1: p.t0 + p.dur });
    }
    return out;
  }

  // run, story: the film's; titleOf(song); now(): the film's second; told(): the tape line may have changed.
  HUB.topSongsFilmSound = function topSongsFilmSound({ run, story, titleOf, now, told }) {
    const { shows } = run, tapes = new Map();
    let on = false, mix = null, alive = true, playing = true, ending = false, cut = null, parts = [], settling = 0;
    // A slot is one asking for a stretch's tape: its takes in order, the one tried now (c) and its voice.
    let heard = null, wanted = null, primed = null;

    const owns = (s) => !!(s && s.voice && s.voice.owner === s);
    const keep = () => [heard, wanted, primed].filter(owns).map((s) => s.voice);
    const stretchAt = (t) => parts.findLast((s) => s.t0 <= t) || parts[0];
    const slot = (st) => ({ st, takes: st.tape ? [st.tape, ...st.tape.backups] : [], c: 0, voice: null, state: 'idle', want: false, token: 0, since: 0 });
    // Where in a take the film's second t falls: from the take's start, as far in as the stretch has run.
    const secsInto = (s, take, t) => Math.min(HUB.topSongsFilmStart(shows[take.show], titleOf(s.st.tape.song), take.secs) + Math.max(0, t - s.st.t0), take.secs);

    function tapeOf(show) {
      if (!tapes.has(show.i)) tapes.set(show.i, HUB.fetchTape(show));
      return tapes.get(show.i);
    }

    // Bring slot s in once its tape is really playing, crossing from the tape that sounds at that moment.
    function bringIn(s) {
      if (!playing || !owns(s) || s.voice.want) return;
      mix.fade(s.voice, 'in', heard && heard !== s ? CROSS : IN, { cross: () => (heard && heard !== s && owns(heard) ? heard.voice : null),
        then: () => { heard = s; told(); } });
    }

    // Try slot s's takes in order until one plays, cued to where the film is (or, held ready, to its stretch's start).
    async function find(s) {
      if (s.state !== 'idle') return;
      s.state = 'finding';
      const token = ++s.token, stale = () => !alive || !on || !mix || s.token !== token;
      for (; s.c < s.takes.length; s.c++) {
        const take = s.takes[s.c], show = shows[take.show], tape = await tapeOf(show);
        if (stale()) return;
        const cue = tape && HUB.tapeCue(show, tape, take.k, secsInto(s, take, s.want ? now() : s.st.t0));
        if (!cue) continue;
        const key = `${take.show}:${take.k}:${s.token}`;
        s.voice = mix.take(key, s, keep());
        const loaded = mix.load(s.voice, key, tape, cue);
        if (s.want) bringIn(s);
        const ok = await loaded;
        if (stale()) return;
        if (ok && owns(s)) { s.state = 'found'; if (s.want) bringIn(s); if (!playing) mix.idle(false); told(); return; }
      }
      s.state = 'failed';
      if (s === wanted) quiet();
      told();
    }

    // The scene has no tape that will play: the tape before it does not play on under it.
    function quiet() {
      if (owns(heard) && heard !== wanted) mix.fade(heard.voice, 'out', CROSS);
      if (heard !== wanted) heard = null;
    }

    // Slot s is not asked for any more: a tape it was finding, or was about to bring in, is let go.
    function unwant(s) {
      if (!s || s === heard) return;
      s.want = false;
      s.token++;
      if (!owns(s)) return;
      if (s.voice.live) mix.fade(s.voice, 'out', AWAY); else mix.drop(s.voice);
    }

    // Slot s is the one the film wants now.
    function want(s) {
      if (wanted && wanted !== s) unwant(wanted);
      wanted = s;
      s.want = true;
      s.since = performance.now();
      if (!s.takes.length) s.state = 'failed';
      if (s.state === 'idle') find(s);
      else if (s.state === 'found') bringIn(s);
      else if (s.state === 'failed') { quiet(); told(); }
    }

    // Cue the tape for second t. again: whatever sounds, ask for the tape again at that second.
    function cue(t, again) {
      const st = stretchAt(t);
      if (!again && wanted && wanted.st === st) return;
      const ready = !again && primed && primed.st === st ? primed : slot(st);
      if (primed && primed !== ready) unwant(primed);
      primed = null;
      want(ready);
    }

    // The film is at second t. jump: it did not get there by playing, so the tape is cued again to where it is.
    function at(t, jump = false) {
      if (!on || !mix || !cut) return;
      if (jump) { clearTimeout(settling); settling = setTimeout(() => { settling = 0; if (on) cue(now(), true); }, SETTLE); return; }
      if (settling) return;
      cue(t, false);
      const next = parts[parts.indexOf(wanted.st) + 1];
      if (next && next.tape && !primed && next.t0 - t <= AHEAD && wanted.state !== 'finding' && mix.spare(keep())) { primed = slot(next); find(primed); }
    }

    function off(ms) {
      on = false;
      clearTimeout(settling);
      settling = 0;
      HUB.player.release('film');
      if (mix) mix.hush(ms);
      for (const s of [heard, wanted, primed]) if (s) s.token++;
      heard = null;
      wanted = null;
      primed = null;
    }

    // Inside a press: the mixer is made there, so a phone lets the tapes play, and the audio session is set to
    // playback so an iPhone's silent switch does not mute them.
    function turnOn(t) {
      on = true;
      ending = false;
      // The bar takes the speakers back: at once when the reader presses its Play, gently when the film hands it its tape.
      HUB.player.take('film', () => { if (on) { off(ending ? OUT : AWAY); told(); } });
      HUB.player.arm();
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      if (!mix) mix = HUB.crackedMixer.mixer({ told, failed: lost });
      mix.resume();
      cue(t, true);
    }

    // A tape that had come fails later (the stream drops): the slot moves on to its next take.
    function lost(s) {
      if (!on || !s || s.state !== 'found') return;
      s.state = 'idle';
      s.c++;
      if (s === heard) heard = null;
      if (s.want) find(s);
      told();
    }

    // What the tape line says while the film stands on moment m: the take that sounds, or is about to. While
    // another scene's tape still sounds under this one, the line names that tape and says so.
    function line(m) {
      if (!on) return { off: true };
      const st = stretchAt(m.part.t0), s = [heard, wanted].find((x) => x && x.st === st && (x === heard || x.state === 'found'));
      const named = (x, said) => { const show = shows[x.takes[x.c].show]; return { head: `${titleOf(x.st.tape.song)} · ${show.date} · ${place(show.venue)}`, text: said.text, substitute: said.substitute, credit: HUB.lmaLine(show) || 'archive.org' }; };
      if (s) return named(s, story.tapeSaid(m.part, m, s.takes[s.c]));
      if (!st.tape) return { note: 'No tape of this song is in the archive, so this scene plays without sound.' };
      if (wanted && wanted.st === st && wanted.state === 'failed') return { note: 'The tape could not be reached, so the film is playing without sound. Press Sound twice to try again.' };
      if (owns(heard) && heard.voice.live) return named(heard, { text: 'Still the last tape, until this scene’s own lands.', substitute: false });
      return { note: wanted && performance.now() - wanted.since > SLOW ? 'The tape is slow. The film plays on; the sound joins when it lands.' : 'Finding the tape…' };
    }

    return Object.freeze({
      on: () => on,
      line,
      at,
      setCut(next) { cut = next; parts = stretches(next); },
      // The Sound button, and Watch the story's own press. t: the film's second.
      toggle(t) { if (on) off(AWAY); else turnOn(t); told(); },
      // Does a tape sound, or is there none to wait for? The film's start waits on this, a few seconds at most.
      settled: () => !on || (owns(heard) && heard.voice.live) || (!!wanted && wanted.state === 'failed'),
      // The film paused or plays on: the tape stops where it is, and plays on from there.
      played(yes) {
        if (playing === yes) return;
        playing = yes;
        if (!on || !mix) return;
        mix.idle(yes);
        if (!yes) { for (const v of mix.live()) mix.fade(v, 'out', AWAY, { keep: true }); return; }
        mix.resume();
        if (owns(heard)) mix.fade(heard.voice, 'in', AWAY);
        if (wanted && wanted !== heard) bringIn(wanted);
      },
      // Inside any press on the stage: wake audio the browser has put to sleep.
      wake() { if (on && mix) mix.resume(); },
      // The film ended: the take that sounds goes to the player bar, at the second it had reached.
      handOff(t) {
        if (!on || !owns(heard)) return false;
        const take = heard.takes[heard.c], secs = secsInto(heard, take, t);
        ending = true;
        HUB.player.play(shows[take.show], take.k, secs);
        return true;
      },
      state: () => (mix ? mix.state() : []),
      destroy() {
        alive = false;
        const m = mix;
        off(AWAY);
        if (m) setTimeout(() => m.close(), AWAY + 50);
      },
    });
  };
})();
