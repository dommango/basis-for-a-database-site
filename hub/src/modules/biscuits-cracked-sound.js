// Bisco Cracked's sound: the story's soundtrack, six songs across the cards (HUB.crackedSoundtrack), streamed
// from archive.org through api.relisten.net as Hear the tape does; nothing is fetched until the reader asks for
// sound, with the sound button or with Play, with sound, on the shows step, whose press is this one's (start).
// The cooking screen follows the first tape on its way (follow): found, arriving, playing, or not coming at all.
// A card plays its moment (HUB.crackedFacts): the first card of each of the soundtrack's parts brings that part's
// song in, and the cards after it carry it on, so the song changes only at a part's first card, not at every card.
// A tape that will not come (relisten has no source for it, it errors, or nothing of it arrives for
// HUB.crackedMixer.WAIT ms) gives way to the part's backups: a category song's spare, then the song's other takes
// on tape. Before that, a tape that is stuck is raced: after HEDGE ms with nothing arriving while nothing sounds
// (RELAY ms while another song plays on), the part's next backup is asked for beside it, then the one after, and the
// first to come plays. archive.org can sit for 10 s on one file while it answers at once for another.
// While a card is up the next card's tape is found and primed at its cue, ready at gain 0 (HUB.crackedMixer), so at
// the hand-off it plays at once. While nothing sounds yet (a slow link), a tape an earlier card was still finding
// stays wanted, so the first to come plays rather than each being dropped at the next hand-off. Every hand-off is a crossfade on equal-power curves that starts once the
// incoming tape is really playing: SEGUE ms inside a set, SET ms across a set break, under the plate (SKIP when
// the stop is skipped). Until then the outgoing tape plays on, so the story never falls silent between songs. A
// card that carries leaves the tape playing, and so does a card none of whose tapes would play. A paused or held
// story, or a hidden tab, pauses the tape where it is. A card whose own tape has not sounded near the end of its dwell
// stands there for it (wait, and HUB.crackedPlay's TAIL), so the last of the card plays under its tape: WAIT ms at
// most, FIRST ms for the card the sound was turned on at, whose tape nothing could prime. Reduced motion changes the
// picture only. The tape line under
// the card names only a song that is really playing: "Finding the tape…" until it plays, and "Tap to hear it" while
// the browser will not let it sound. Back from the background an iPhone may leave the audio stopped, and waking it
// is refused outside a tap: the line offers Tap to hear it, and the first tap anywhere on the card wakes it and
// plays the card's own tape there rather than moving the story on (a second tap moves on, should it still not sound).
// One sound at a time: turning the sound on takes the speakers from the player bar (HUB.player.take), and pressing
// play on the bar turns the story's sound off.
(function () {
  const { t } = HUB.crackedParts;
  const IN = 1000, SEGUE = 1000, SET = 2000, SKIP = 250, AWAY = 250, WAIT = 3000, FIRST = 6000;
  const HEDGE = 2500, RELAY = 6000, LOOK = 250;

  const keyOf = (m) => (m && !m.carry ? `${m.show.i}:${m.k}:${m.cue}` : null);

  // v: the story (F, ids, k, stage).
  function sound(v) {
    const C = HUB.crackedCards;
    let on = false, mix = null, alive = true, at = 0;
    let heard = null, wanted = null;      // the slot sounding, and the one the card on the stage asks for
    let ahead = null;                     // the next card's slot, primed while this card is up
    let playing = true;                   // the story's own state, as the clock last told it
    let woke = false;                     // a tap on the card has tried to wake the audio since it last sounded
    let first = -1;                       // the card the sound was turned on at, until the story leaves it
    let onStep = null, step = 0;          // who follows the first tape, and how far it has got
    let coming;                           // the moment they were last told is coming; null while two takes race for it
    const tapes = new Map(), slots = new Map();

    const momentOf = (i) => (v.F.cards[v.ids[i]] || {}).moment || null;
    // What plays when m's tape will not come: its soundtrack part's backups, else the other takes of its song.
    function backupsOf(m) {
      const part = ((v.F.soundtrack || {}).parts || []).find((p) => p.moment === m);
      return part ? part.backups : HUB.crackedSoundtrack.backups(v.k.d, v.F.nights, m);
    }
    // The card whose moment card i plays: itself, or for a carry the nearest card before it; -1 when none.
    function sourceOf(i) {
      for (let x = i; x >= 0; x--) { const m = momentOf(x); if (!m) return -1; if (!m.carry) return x; }
      return -1;
    }

    // One slot per moment: the tapes to try in order, the one tried now (c) and its voice. Two cards with the same
    // moment share a slot, so the second carries the first's tape. state: idle, finding, found or failed.
    function slotOf(i) {
      const x = sourceOf(i);
      if (x < 0) return null;
      const m = momentOf(x), key = keyOf(m);
      if (!slots.has(key)) {
        const seen = new Set([key]), cands = [m];
        for (const b of backupsOf(m)) if (!seen.has(keyOf(b))) { seen.add(keyOf(b)); cands.push(b); }
        slots.set(key, { key, cands, c: 0, m: null, voice: null, state: 'idle', token: 0, want: false, ms: IN });
      }
      return slots.get(key);
    }

    const owns = (s) => !!(s && s.voice && s.voice.owner === s);
    // A found slot whose voice has since gone to another tape starts again from the tape that came.
    function fresh(s) {
      if (s && s.state === 'found' && !owns(s)) { s.state = 'idle'; s.voice = null; s.token++; }
      return s;
    }
    const keep = () => [heard, ahead, ...[...slots.values()].filter((x) => x.want)].filter(owns).map((s) => s.voice);
    const audible = () => owns(heard) && heard.voice.live && heard.voice.state === 'playing';

    // Slot x is no longer asked for: a tape it has stops coming in (one still being primed goes on, silent).
    function unwant(x) {
      x.want = false;
      if (owns(x) && x.voice.want) mix.fade(x.voice, 'out', SKIP, { keep: true });
    }

    // The first tape has got to step n: 1 relisten.net has it, 2 its bytes are coming, 3 it plays; -1 none will play.
    // m: the moment that is coming, told again whenever it changes; null while two takes race and either may play.
    function reach(s, n, m = s.m) {
      if (!onStep || (step === 3 && n < 3) || s !== slots.get(keyOf(momentOf(0)))) return;
      if (n > 0 && n <= step && m === coming) return;
      if (n > 0) { step = Math.max(step, n); coming = m; }
      onStep(n > 0 ? step : n, m);
    }

    // Slot s is sounding now. A tape that came for a card already gone gives way to the stage card's own once that
    // comes; any other still on its way is not wanted any more.
    function nowHeard(s) {
      if (heard && heard !== s) heard.want = false;
      heard = s;
      reach(s, 3);
      for (const x of slots.values()) if (x !== s && x !== wanted && x.want) unwant(x);
      redress();
    }

    function tapeOf(show) {
      if (!tapes.has(show.i)) tapes.set(show.i, HUB.fetchTape(show));
      return tapes.get(show.i);
    }

    // The first slice of slot s's tape s.c, raced against its next backup once nothing has come for a time (HEDGE while
    // the story is silent, RELAY while another song plays on), at the start or part way. The first to come is given, and
    // the others let go; a tape that keeps coming in, however slowly, is never raced. o: what the mixer asks a slice with.
    function race(s, tape, cue, o) {
      const runs = [], slice = HUB.crackedSlice.slice;
      let began = performance.now(), next = s.c + 1, over = false, timer = 0;
      let lead = null;   // the run whose bytes came first since the last one joined
      return new Promise((done) => {
        const end = (won, got) => {
          if (over) { if (got) URL.revokeObjectURL(got.url); return; }
          if (!got && lead === won) lead = null;
          if (!got && runs.some((x) => x !== won && !x.done)) return;
          over = true;
          clearTimeout(timer);
          for (const x of runs) if (x !== won) x.ctl.abort();
          if (got && won.c !== s.c) { s.c = won.c; s.m = won.m; got = { ...got, as: { key: keyOf(won.m), tape: won.tape, j: won.cue.j } }; }
          if (got) reach(s, 2);
          done(got);
        };
        const enter = (c, tp, q) => {
          const x = { c, m: s.cands[c], tape: tp, cue: q, ctl: new AbortController(), done: false };
          runs.push(x);
          slice(tp.tracks[q.j], q.at, { signal: x.ctl.signal, secs: o.secs, arrived: () => { began = performance.now(); lead = lead || x; reach(s, 2, lead.m); o.arrived(); } })
            .then((got) => { x.done = true; end(x, got); });
        };
        // The next backup with a tape joins; nothing changes when none is left.
        const join = async () => {
          while (next < s.cands.length) {
            const c = next++, tp = await tapeOf(s.cands[c].show), q = tp && HUB.tapeCue(s.cands[c].show, tp, s.cands[c].k, s.cands[c].cue);
            if (over) return;
            if (q) { lead = null; reach(s, 1, null); enter(c, tp, q); began = performance.now(); timer = setTimeout(look, LOOK); return; }
          }
        };
        const look = () => {
          if (over) return;
          if (performance.now() - began >= (s.want && !audible() ? HEDGE : RELAY)) { join(); return; }
          timer = setTimeout(look, LOOK);
        };
        o.signal.addEventListener('abort', () => {
          if (over) return;
          over = true;
          clearTimeout(timer);
          for (const x of runs) x.ctl.abort();
          done(null);
        }, { once: true });
        enter(s.c, tape, cue);
        timer = setTimeout(look, LOOK);
      });
    }

    // Try slot s's tapes in order from s.c until one plays, priming it on a voice of its own.
    async function find(s) {
      if (s.state !== 'idle') return;
      s.state = 'finding';
      const token = ++s.token;
      for (; s.c < s.cands.length; s.c++) {
        const m = s.cands[s.c], tape = await tapeOf(m.show);
        if (!alive || !mix || !on || s.token !== token) return;
        const cue = tape && HUB.tapeCue(m.show, tape, m.k, m.cue);
        if (!cue) continue;
        s.m = m;
        reach(s, 1);
        if (!owns(s)) s.voice = mix.take(keyOf(m), s, keep());
        const loaded = mix.load(s.voice, keyOf(m), tape, cue, (o) => race(s, tape, cue, o));
        if (s.want) bringIn(s);
        const ok = await loaded;
        if (!alive || !on || s.token !== token) return;
        if (!owns(s)) { s.state = 'idle'; s.voice = null; return; }
        if (ok) { s.state = 'found'; if (s.want) bringIn(s); redress(); tend(); return; }
      }
      s.state = 'failed';
      reach(s, -1);
      redress();
      tend();
    }

    // Slot s's tape failed after it came (a later tape track errors, or the stream drops): it moves on to its
    // next tape, as a tape that would not load does.
    function lost(s) {
      if (!on || !s || s.state !== 'found' || !owns(s)) return;
      s.state = 'idle';
      s.c++;
      if (s.want) find(s);
      tend();
    }

    // Bring slot s in over s.ms once its tape is really playing, crossing from the tape sounding at that moment.
    function bringIn(s) {
      if (!playing || !owns(s) || s.voice.want) return;
      mix.fade(s.voice, 'in', s.ms, { cross: () => (heard && heard !== s && owns(heard) ? heard.voice : null), then: () => nowHeard(s) });
    }

    // Card j is coming up: its slot is wanted, over ms. A carry, or a card with nothing that will play, leaves
    // the tape that sounds playing on. While nothing sounds yet (a slow link), the tape the card before was still
    // finding stays wanted (only the oldest such one, the nearest to coming): whichever comes first plays, so the
    // story is not silent until one card's tape wins.
    function bring(j, ms) {
      const s = fresh(slotOf(j));
      if (wanted && wanted !== s && wanted !== heard) {
        const older = [...slots.values()].some((x) => x.want && x !== wanted && x !== heard && x !== s);
        if (older || wanted.state !== 'finding' || audible()) unwant(wanted);
      }
      wanted = s;
      if (!s || s.state === 'failed') return;
      s.want = true;
      if (s === heard) { if (playing && owns(s) && !s.voice.want) mix.fade(s.voice, 'in', AWAY); return; }
      s.ms = ms;
      if (s.state === 'idle') find(s); else if (s.state === 'found') bringIn(s);
    }

    // Keep the next tape ready: the card on the stage first; once its tape has come (or failed), or while another
    // tape already sounds (a slow link, where waiting would leave every next card behind), the next card's own
    // tape is found and primed, while a voice is free for it. A tape no card near the stage wants is let go, so it
    // stops downloading.
    function tend() {
      if (!on || !mix || !alive) return;
      const s = fresh(slotOf(at));
      ahead = null;
      for (let j = at + 1; j < v.ids.length && !ahead; j++) { const n = fresh(slotOf(j)); if (n && n !== s) ahead = n; }
      for (const x of slots.values()) if (owns(x) && x !== heard && !x.want && x !== ahead && x !== s) mix.drop(x.voice);
      if (s && s.state === 'idle') find(s);
      if (s && s.state !== 'found' && s.state !== 'failed' && !audible()) return;
      if (ahead && ahead.state === 'idle' && mix.spare(keep().filter((x) => x !== ahead.voice))) find(ahead);
    }

    // How many ms in all card i may stand for its own tape: none once that tape sounds, when it has none that will
    // play, or while the browser will not let a tape sound.
    function wait(i) {
      if (!on || !mix || !mix.running()) return 0;
      const s = slotOf(i);
      if (!s || s.state === 'failed' || (s === heard && audible())) return 0;
      return i === first ? FIRST : WAIT;
    }

    // Called at the start of the hand-off from card i to card j.
    function handoff(i, j) {
      at = j;
      first = -1;
      if (!on || !mix) return;
      mix.resume();
      bring(j, C.SET_OF[v.ids[i]] === C.SET_OF[v.ids[j]] ? SEGUE : SET);
      tend();
    }

    // A tap during a stop skips it: the crossfade finishes in 250 ms.
    function skipped() { if (on && mix) mix.hurry(SKIP); }

    // The clock's state changed: a held or paused story (or a hidden tab) pauses the tape where it is, and
    // playing on brings it back from there. The Photograph plays its tape on.
    function played(st) {
      const was = playing;
      playing = st.playing || (st.ended && !st.paused);
      if (!on || !mix || playing === was) return;
      mix.idle(playing);
      if (playing) {
        mix.resume();
        if (owns(heard)) mix.fade(heard.voice, 'in', AWAY);
        bring(at, SEGUE);
        redress();
        return;
      }
      for (const x of mix.live()) mix.fade(x, 'out', AWAY, { keep: true });
    }

    // The tape line: what is really playing under card i, which need not be the song on the card's ♪ line, and
    // whose it is: the soundtrack's own words for its part (say), or for a backup what kind of take it is.
    const whose = (m) => m.say || (m.canon ? (m.other ? 'The top-rated take of this song.' : 'The top-rated take of this song. You were there.')
      : m.other ? 'Not one of your nights.' : m.moved ? 'No tape of that night. This is another of yours.' : 'Your night.');
    const named = (m, w) => [t('span', 'ck-tape on', `${v.k.T(m.show.tracks[m.k].song)} · ${m.show.date}`), t('span', 'ck-tape', w)];

    function hear() {
      const b = HUB.el('button', { type: 'button', class: 'ck-tape ck-hear', text: 'Tap to hear it' });
      b.addEventListener('click', (e) => { e.stopPropagation(); if (mix) mix.resume(); redress(); });
      return b;
    }

    // A tap on the card while the browser will not let the tape sound: inside the tap the audio is woken and the
    // card stays, so its own tape plays. True when the tap went to that; once per stretch the audio cannot sound.
    function wake() {
      if (!on || !mix || mix.running() || woke) return false;
      woke = true;
      mix.resume();
      redress();
      return true;
    }

    // A slot whose tape is sounding (or fading), or is the one held where it stopped while the story is paused.
    const sounds = (s) => owns(s) && s.m && ((s.voice.live && s.voice.state === 'playing') || (!playing && s === heard));

    function line(i) {
      if (!mix) return [];
      if (!mix.running()) return [hear()];
      const s = slotOf(i);
      if (sounds(s)) return named(s.m, momentOf(i).carry ? 'The tape carries on.' : whose(s.m));
      if (s && s.state !== 'failed') return [t('span', 'ck-tape', 'Finding the tape…')];
      if (sounds(heard)) return named(heard.m, 'The tape carries on.');
      return [t('span', 'ck-tape', s ? 'This tape would not play here.' : 'No tape of this night in the archive.')];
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
      btn.setAttribute('aria-label', on ? 'Sound on: your soundtrack, six songs on tape' : 'Sound off: press to hear your soundtrack, six songs on tape');
      foot.classList.toggle('on', on);
      foot.replaceChildren(...(on ? line(i) : []));
    }

    function told() { if (mix && mix.running()) woke = false; redress(); }

    function redress() { if (alive) for (const c of v.stage.querySelectorAll('.ck-card')) dress(c, v.ids.indexOf(c.dataset.card)); }

    // The press: the mixer is made inside it, so iOS lets the tapes play; the audio session is set to playback
    // there too, so an iPhone's silent switch does not mute them (Safari 16.4 on).
    function toggle(i) {
      on = !on;
      if (on) {
        HUB.player.take('cracked', () => { if (on) toggle(at); });
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
        if (!mix) mix = HUB.crackedMixer.mixer({ told, freed: tend, failed: lost });
        mix.resume();
        at = i;
        first = i;
        bring(i, IN);
        tend();
      } else if (mix) {
        HUB.player.release('cracked');
        mix.hush(AWAY);
        for (const x of slots.values()) { x.token++; x.want = false; }
        slots.clear();
        heard = null;
        wanted = null;
        ahead = null;
      }
      redress();
    }

    return {
      dress,
      // The tape line on every card on the stage, as it stands now (a card put up after a stop's plate).
      redress,
      handoff,
      skipped,
      played,
      wake,
      wait,
      // Play, with sound: the sound button's press, made inside the press of Play.
      start() { if (!on) toggle(at); },
      follow(f) { onStep = f; },
      on: () => on,
      state: () => (mix ? mix.state() : []),
      destroy() {
        alive = false;
        HUB.player.release('cracked');
        if (!mix) return;
        const m = mix;
        m.hush(AWAY);
        setTimeout(() => m.close(), AWAY + 50);
      },
    };
  }

  HUB.crackedSound = Object.freeze({ sound, keyOf });
})();
