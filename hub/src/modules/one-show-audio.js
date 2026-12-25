// Hear the tape: Dissect a show's way into the player (core/player.js). Pressing it hands this night to the player
// in the page's frame, from the song at the playhead; the player asks api.relisten.net for the recording and streams
// its archive.org mp3s, and the bar at the foot of the page plays it on whatever page the reader goes to. While the
// player holds this night the arcs follow its tape, and a song on the arcs jumps the tape to it. If the request
// fails, or the host the page is published on blocks it, the line says so quietly and offers the show on
// relisten.net instead. Nothing loads until the button is pressed.
(function () {
  const { el } = HUB;

  HUB.showAudio = function showAudio(ctx, hooks = {}) {
    const start = el('button', { type: 'button', class: 'btn aud-start' }, [HUB.icon('play', 14, true), 'Hear the tape']);
    const status = el('p', { class: 'aud-status muted', 'aria-live': 'polite' });
    const away = el('a', { class: 'link', target: '_blank', rel: 'noopener', text: 'Open this show on relisten.net' });
    const root = el('div', { class: 'aud' }, [el('div', { class: 'aud-head' }, [start, status, away])]);
    let show = null, row = -1, opened = false;

    function say(text, offer) {
      status.textContent = text;
      away.hidden = !offer;
    }

    function streaming(tape) {
      if (!tape.map) return 'Streaming from archive.org, in order. This recording does not match the lengths on this page, so a song on the arcs cannot jump to its place on the tape.';
      if (!tape.map.some((j) => j >= 0)) return 'Streaming from archive.org, in order. This tape has no track lengths, so a song on the arcs cannot jump to its place on it.';
      return `Streaming from archive.org into the player below. ${HUB.press()} a song on the arcs to jump to it.`;
    }

    function idle(s) {
      start.hidden = false;
      start.disabled = !s.source;
      start.replaceChildren(HUB.icon('play', 14, true), 'Hear the tape');
      say(!s.source ? 'No relisten.net recording could be matched to this night, so there is nothing to stream.'
        : s.tapeTimed ? 'Streams this night’s recording on relisten.net from archive.org. Nothing loads until you press it.'
          : 'Streams this night’s recording from archive.org, in order. Its tape has no track lengths to find a song by. Nothing loads until you press it.', false);
    }

    // The line under the controls tells what the player is doing with this night, if it holds it.
    function render(p) {
      if (!show) return;
      if (!HUB.player.holds(show) || p.state === 'saved') { idle(show); row = -1; return; }
      if (p.state === 'finding') {
        start.hidden = false;
        start.disabled = true;
        start.replaceChildren('Finding the tape…');
        say('Asking api.relisten.net for this night’s recording.', false);
        return;
      }
      if (p.state === 'failed') { idle(show); say(p.note, true); return; }
      start.hidden = true;
      say(p.note || streaming(p.tape), true);
      if (!opened) { opened = true; if (hooks.onOpen) hooks.onOpen(); }
      if (p.k >= 0 && p.k !== row) { row = p.k; if (hooks.onTrack) hooks.onTrack(row); }
    }

    const unsub = HUB.player.subscribe((kind, p) => { if (kind === 'state') render(p); });

    function reset(s) {
      show = s;
      opened = HUB.player.holds(s) && HUB.player.state().state === 'ready';
      row = HUB.player.holds(s) ? HUB.player.state().k : -1;
      away.href = HUB.relisten.SHOW + s.date.replace(/-/g, '/');
      render(HUB.player.state());
    }

    // The reader asked for a song on the arcs: with this night's tape on the player and the song found on it, the
    // tape jumps there.
    function playTrack(k) {
      const p = HUB.player.state();
      if (!HUB.player.holds(show) || p.state !== 'ready' || !p.tape.map || !(p.tape.map[k] >= 0)) return false;
      HUB.player.play(show, k, 0);
      return true;
    }

    start.addEventListener('click', () => {
      if (!show || !show.source) return;
      HUB.visits.event('tape/play');
      opened = false;
      HUB.player.play(show, ctx.store.get().cursor, 0);
    });

    return {
      root,
      reset,
      playTrack,
      // The song the player's tape is on, while it holds this night, or -1.
      row: () => (show && HUB.player.holds(show) && HUB.player.state().state === 'ready' ? HUB.player.state().k : -1),
      // Leaving the view lets the line go; the tape plays on in the bar.
      destroy() { unsub(); },
    };
  };
})();
