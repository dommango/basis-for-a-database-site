// Call the Jam's controls: the strip of five lengths, which is also the scoreboard for the song, the one play button
// under it with what the page says of the tape, and, once the song is settled and both have gone, the line that says the
// tape plays on, or the button that starts it again. The rules are name-that-jam-game.js's and the sound name-that-jam-sound.js's; this file only draws what
// it is told and says what was pressed.
(function () {
  const { el, svg } = HUB;
  const TONES = Object.freeze({ named: 'named', wrong: 'missed', heard: 'heard' });
  const GLYPHS = Object.freeze({ play: 'M8 5.2v13.6L19 12z', again: 'M20 5v5h-5M18.2 14.5A7 7 0 1 1 16.6 7L20 10' });

  const points = (n) => `${n} point${n === 1 ? '' : 's'}`;

  function glyph(name) {
    return svg('svg', { class: 'nj-glyph', viewBox: '0 0 24 24', 'aria-hidden': 'true', 'data-glyph': name }, [svg('path', { d: GLYPHS[name] })]);
  }

  // One part of the strip: its length over its points, or over how it went.
  function part(secs) {
    const says = el('span', { class: 'nj-pts mono' });
    const button = el('button', { type: 'button', class: 'nj-len', 'data-secs': secs }, [
      el('span', { class: 'nj-secs num', text: `${secs} s` }), says, el('i', { class: 'nj-fill', 'aria-hidden': 'true' })]);
    return Object.freeze({ secs, button, says });
  }

  // `wait` is the waiting line's element, which stands under the button.
  function jamDeck({ wait }) {
    const G = HUB.jamGame, parts = G.LADDER.map(part);
    const strip = el('div', { class: 'nj-ladder', role: 'group', 'aria-label': 'The five lengths' }, parts.map((p) => p.button));
    const label = el('span', { class: 'nj-play-says mono' });
    const face = el('span', { class: 'nj-face' }, [glyph('play'), glyph('again'), label]);
    const ring = svg('svg', { class: 'nj-ring', viewBox: '0 0 148 148', 'aria-hidden': 'true' }, [
      svg('circle', { cx: 74, cy: 74, r: 71 }), svg('circle', { class: 'nj-arc', cx: 74, cy: 74, r: 71, pathLength: 1 })]);
    const play = el('button', { type: 'button', class: 'nj-play' }, [ring, face]);
    const said = el('p', { class: 'nj-status mono muted', role: 'status' });
    const onSays = el('span', { role: 'status' });
    const bars = el('span', { class: 'nj-bars', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]);
    const halt = el('button', { type: 'button', class: 'btn nj-stop', text: 'Stop' });
    const on = el('div', { class: 'nj-on', hidden: true }, [bars, onSays, halt]);
    const replay = el('button', { type: 'button', class: 'btn nj-replay', text: 'Play the tape', hidden: true });
    const deck = el('div', { class: 'nj-deck' }, [play, said, wait, on, replay]);

    function drawStrip(g, now, next) {
      const states = G.states(g);
      parts.forEach(({ secs, button, says }, i) => {
        const state = states[i], pts = G.POINTS[secs];
        for (const s of Object.keys(TONES)) button.classList.toggle(s, state === s);
        button.classList.toggle('up', !g.r && secs === next);
        button.classList.toggle('playing', !!now && now.phase === 'play' && now.secs === secs);
        says.textContent = state === 'wrong' ? TONES.wrong : state === 'named' ? `+${pts}` : `${pts} pt${pts === 1 ? '' : 's'}`;
        button.setAttribute('aria-label', `${secs} s: ${state === 'wrong' ? '' : points(pts)}${state === 'heard' ? ', ' : ''}${state === 'named' ? ', ' : ''}${TONES[state] || ''}`);
      });
    }

    // The button says what a press does; while a clip is fetched or playing it says that instead and takes no press.
    function drawPlay({ now, secs, again, first }) {
      const cueing = !!now && now.phase === 'cue', playing = !!now && now.phase === 'play';
      const short = first ? '1 second' : `${secs} s`;
      label.textContent = cueing ? 'Cueing' : playing ? `${now.secs} s` : again ? 'Again' : short;
      play.setAttribute('aria-label', cueing ? 'Cueing the tape' : playing ? `Playing ${now.secs} s` : again ? `Again: play ${secs} s` : `Play ${short} of the tape`);
      play.setAttribute('aria-disabled', String(cueing || playing));
      play.classList.toggle('cueing', cueing);
      face.dataset.shows = again && !cueing && !playing ? 'again' : 'play';
    }

    // g: the game; now: what the sound is doing, { phase: 'cue' or 'play', secs, on, whole }, or null, `on` set where the
    // tape plays on past the song and `whole` where it is the whole jam, which the result's own button stops; secs: the
    // length the button plays; again: whether it was heard; over: whether the day is; says: the status line.
    function render({ g, now, secs, again, over, says }) {
      if (!g.r) drawStrip(g, now, G.next(g));
      strip.hidden = play.hidden = !!g.r;
      if (!g.r) drawPlay({ now, secs, again, first: !g.h });
      if (said.textContent !== says) said.textContent = says;
      said.hidden = !!g.r && !says;
      const onNow = !!now && now.on, words = !onNow ? '' : now.phase === 'cue' ? 'Cueing the tape…' : now.whole ? 'The whole jam plays.' : 'The tape plays on.';
      on.hidden = !onNow;
      halt.hidden = onNow && !!now.whole;
      replay.hidden = !g.r || over || onNow;
      bars.hidden = !onNow || now.phase === 'cue';
      if (onSays.textContent !== words) onSays.textContent = words;
    }

    // How much of the clip has played, 0 to 1: the ring and the strip's part fill together.
    function fill(f) {
      for (const n of [strip, play]) n.style.setProperty('--nj-f', f.toFixed(4));
    }

    // A wrong name: the button shakes, from the start each time.
    function shake() {
      play.classList.remove('nj-shake');
      void play.offsetWidth;
      play.classList.add('nj-shake');
    }

    function wire(listen, { onPlay, onLength, onReplay, onStop }) {
      listen(strip, 'click', (e) => { const b = e.target.closest('.nj-len'); if (b) onLength(+b.dataset.secs); });
      listen(play, 'click', () => { if (play.getAttribute('aria-disabled') !== 'true') onPlay(); });
      listen(halt, 'click', onStop);
      listen(replay, 'click', () => { onReplay(); halt.focus({ preventScroll: true }); });
    }

    return Object.freeze({ strip, el: deck, render, fill, shake, wire, focusPlay: () => play.focus(), focusReplay: () => replay.focus({ preventScroll: true }) });
  }

  HUB.jamDeck = jamDeck;
})();
