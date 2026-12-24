// The player bar: the player (core/player.js) drawn in the page's frame, outside #main, so no view can destroy it.
// Hidden until there is a tape to play or one waiting to continue, so a reader who never listens never sees it.
// It shows the night's fingerprint disc, the song, the night (a link to it in Dissect a show), the night's tape as
// a line to seek along, each tape track as wide as it runs, and previous, play or pause, and next. A place kept from
// an earlier visit is a Continue button that names its night, which need not be the night on screen: it starts nothing by itself. While the bar shows, the page keeps its height
// clear at the foot (--player), so it never covers the data credit or the feedback button.
(function () {
  const { el, mmss } = HUB;
  const DISC = 40;
  let ctx = null, root, link, disc, song, where, clock, prev, toggle, next, segs, done, head, seek, note, said, away;
  let drawn = { show: null, tape: null }, total = 0, starts = [];

  function build(c) {
    ctx = c;
    disc = el('span', { class: 'pb-disc' });
    song = el('span', { class: 'pb-song' });
    where = el('span', { class: 'pb-where' });
    link = el('a', { class: 'pb-night', href: '#one-show' }, [disc, el('span', { class: 'pb-text' }, [song, where])]);
    link.addEventListener('click', openNight);
    clock = el('span', { class: 'pb-clock num' });
    prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous track', onclick: () => HUB.player.prev() }, HUB.icon('prev'));
    toggle = el('button', { type: 'button', class: 'icon-btn pb-toggle', onclick: () => HUB.player.toggle() });
    next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next track', onclick: () => HUB.player.next() }, HUB.icon('next'));
    segs = el('div', { class: 'pb-segs', 'aria-hidden': 'true' });
    done = el('div', { class: 'pb-done', 'aria-hidden': 'true' });
    head = el('div', { class: 'pb-head', 'aria-hidden': 'true' });
    seek = el('input', { type: 'range', class: 'pb-seek', min: 0, max: 1, value: 0, step: 1, 'aria-label': 'Seek through the night’s tape' });
    seek.addEventListener('input', () => HUB.player.seek(+seek.value));
    said = el('span');
    away = el('a', { class: 'link', target: '_blank', rel: 'noopener', text: 'Open this show on relisten.net' });
    note = el('p', { class: 'pb-note', 'aria-live': 'polite', hidden: true }, [said, away]);
    root = el('section', { class: 'pb', 'aria-label': 'Player', hidden: true }, [
      el('div', { class: 'pb-tape' }, [segs, done, head, seek]),
      el('div', { class: 'pb-in' }, [link, clock, el('div', { class: 'pb-tr' }, [prev, toggle, next])]),
      note,
    ]);
    document.body.append(root);
    if (typeof ResizeObserver === 'function') new ResizeObserver(sized).observe(root);
    HUB.player.subscribe((kind, s) => (kind === 'time' ? time(s) : render(s)));
    render(HUB.player.state());
  }

  // The page keeps the bar's height clear at its foot while the bar shows.
  function sized() {
    const h = root.hidden ? 0 : root.offsetHeight;
    document.documentElement.style.setProperty('--player', h + 'px');
  }

  function openNight(e) {
    const s = HUB.player.state();
    if (!s.show || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    HUB.hub.openShow(s.show.i, s.k);
  }

  const title = (s) => ctx.data.songs[s.show.tracks[s.k].song].title;
  function songOf(s) {
    if (s.state === 'finding') return 'Finding the tape…';
    if (s.state === 'failed') return 'No tape to play';
    if (s.k >= 0) return title(s);
    return s.tape && s.tape.tracks[s.j] ? s.tape.tracks[s.j].title : `Track ${s.j + 1}`;
  }
  function placeOf(s) {
    const v = s.show.venue || {}, set = s.k >= 0 ? ctx.data.setNames[s.show.tracks[s.k].set] : '';
    return [s.show.date, [v.name, v.city].filter(Boolean).join(', '), set].filter(Boolean).join(' · ');
  }

  function render(s) {
    const shown = s.state !== 'idle';
    root.hidden = !shown;
    document.body.classList.toggle('has-player', shown);
    sized();
    if (!shown) return;
    if (drawn.show !== s.show) disc.replaceChildren(HUB.nightBadge.make(ctx, s.show, DISC));
    link.href = '#one-show-' + ctx.data.showKey[s.show.i];
    link.setAttribute('aria-label', `${songOf(s)}, ${placeOf(s)}. Open this night in Dissect a show`);
    song.textContent = songOf(s);
    where.textContent = placeOf(s);
    dressToggle(s);
    prev.disabled = next.disabled = s.state !== 'ready';
    said.textContent = s.note;
    away.href = HUB.relisten.SHOW + s.show.date.replace(/-/g, '/');
    note.hidden = !s.note;
    drawTape(s);
    time(s);
  }

  // Play and pause name what they will do; a kept place reads Continue and the date of its own night, with where it stopped.
  function dressToggle(s) {
    const go = s.state === 'saved';
    toggle.classList.toggle('pb-go', go);
    toggle.disabled = s.state === 'finding';
    if (go) {
      toggle.replaceChildren(HUB.icon('play', 16, true), el('span', { class: 'pb-go-t' }, ['Continue ', el('span', { class: 'pb-go-date num', text: s.show.date })]));
      toggle.setAttribute('aria-label', `Continue ${s.show.date}, the show you were playing: ${songOf(s)}, ${mmss(s.at)} in`);
      toggle.title = `Picks up ${s.show.date} where you stopped, whatever night is on screen`;
      return;
    }
    toggle.removeAttribute('title');
    toggle.replaceChildren(HUB.icon(s.playing ? 'pause' : 'play', 18, true));
    toggle.setAttribute('aria-label', s.playing ? 'Pause' : 'Play');
  }

  // The night's tape as the seek line: its tape tracks once the recording is in, until then the setlist's own
  // lengths, which were read off that recording.
  function drawTape(s) {
    if (drawn.show === s.show && drawn.tape === s.tape) return;
    drawn = { show: s.show, tape: s.tape };
    const lengths = s.tape ? s.tape.tracks.map((t) => t.secs) : s.show.tracks.map((t) => t.tapeSecs || 0).filter((x) => x > 0);
    let at = 0;
    starts = lengths.map((x) => { const from = at; at += x; return from; });
    total = at;
    segs.replaceChildren(...lengths.map((x) => el('i', { style: { flexGrow: String(x) } })));
    seek.max = String(Math.max(1, Math.round(total)));
  }

  function time(s) {
    const ready = s.state === 'ready' && s.tape;
    const at = ready ? (starts[s.j] || 0) + s.at : 0;
    const share = ready && total ? at / total : 0;
    seek.disabled = !ready;
    seek.value = String(Math.round(at));
    seek.setAttribute('aria-valuetext', ready ? `${mmss(s.at)} into ${songOf(s)}` : 'Nothing playing yet');
    done.style.width = (share * 100).toFixed(2) + '%';
    head.style.left = (share * 100).toFixed(2) + '%';
    head.hidden = !ready;
    const lit = ready ? s.j : -1;
    for (const [n, seg] of [...segs.children].entries()) seg.classList.toggle('on', n === lit);
    clock.textContent = s.state === 'saved' ? `${mmss(s.at)} in` : ready ? `${mmss(s.at)} / ${mmss(s.secs)}` : '';
  }

  HUB.playerBar = Object.freeze({ build });
})();
