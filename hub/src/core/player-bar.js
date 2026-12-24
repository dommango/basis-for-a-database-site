// The player bar: the player (core/player.js) drawn in the page's frame, outside #main, so no view can destroy it.
// Hidden until there is a tape to play or one waiting to continue, so a reader who never listens never sees it.
// It shows the night's fingerprint disc, the song, the night (a link to it in Dissect a show), the night's tape as
// a line to seek along, each tape track as wide as it runs, and previous, play or pause, and next. A place kept from
// an earlier visit is a Continue button that names its night, which need not be the night on screen: it starts nothing by itself. That
// and a tape that failed can be closed, which forgets the place. On a phone the seek line is a 44px row with a handle and the clock (player.css). While the bar shows, the page keeps its height
// clear at the foot (--player), so it never covers the data credit or the feedback button.
(function () {
  const { el, mmss } = HUB;
  const DISC = 40;
  let ctx = null, root, link, disc, song, where, clock, prev, toggle, next, close, segs, done, head, seek, note, said, away;
  let drawn = { show: null, tape: null }, total = 0, starts = [], rows = [];
  let held = null;   // the second of the night under the reader's finger while they drag the seek line, or null

  function build(c) {
    ctx = c;
    disc = el('span', { class: 'pb-disc' });
    song = el('span', { class: 'pb-song' });
    where = el('span', { class: 'pb-where' });
    link = el('a', { class: 'pb-night', href: '#one-show' }, [disc, el('span', { class: 'pb-text' }, [song, where])]);
    link.addEventListener('click', openNight);
    clock = el('span', { class: 'pb-clock num' });
    prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous track', onclick: () => HUB.player.prev() }, HUB.icon('skipPrev', 20));
    toggle = el('button', { type: 'button', class: 'icon-btn pb-toggle', onclick: () => HUB.player.toggle() });
    next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next track', onclick: () => HUB.player.next() }, HUB.icon('skipNext', 20));
    close = el('button', { type: 'button', class: 'icon-btn pb-close', 'aria-label': 'Close the player and forget this place', onclick: () => HUB.player.close() }, HUB.icon('close'));
    segs = el('div', { class: 'pb-segs', 'aria-hidden': 'true' });
    done = el('div', { class: 'pb-done', 'aria-hidden': 'true' });
    head = el('div', { class: 'pb-head', 'aria-hidden': 'true' });
    seek = el('input', { type: 'range', class: 'pb-seek', min: 0, max: 1, value: 0, step: 1, 'aria-label': 'Seek through the night’s tape' });
    // A drag only reads out where it is; letting go moves the tape, so a pass over ten songs does not load ten.
    seek.addEventListener('input', () => { held = +seek.value; time(HUB.player.state()); });
    seek.addEventListener('change', letGo);
    addEventListener('pointerup', letGo);
    addEventListener('pointercancel', () => { if (held !== null) { held = null; time(HUB.player.state()); } });
    said = el('span', { class: 'pb-said' });
    away = el('a', { class: 'pb-away', target: '_blank', rel: 'noopener' }, el('span', { class: 'link', text: 'Open on relisten.net' }));
    note = el('p', { class: 'pb-note', 'aria-live': 'polite', hidden: true }, [said, away]);
    root = el('section', { class: 'pb', 'aria-label': 'Player', hidden: true }, [
      el('div', { class: 'pb-tape' }, [segs, done, head, seek]),
      el('div', { class: 'pb-in' }, [link, clock, el('div', { class: 'pb-tr' }, [prev, toggle, next, close])]),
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

  function letGo() {
    if (held === null) return;
    const at = held;
    held = null;
    HUB.player.seek(at);
    time(HUB.player.state());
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

  // The same line in parts, so a phone, short of room, keeps the date and the city alone (player.css).
  function drawPlace(s) {
    const v = s.show.venue || {}, all = placeOf(s), both = !!(v.name && v.city), town = v.city || v.name || '';
    const main = [s.show.date, town].filter(Boolean).join(' · ').length + (both ? v.name.length + 2 : 0);
    where.replaceChildren(el('span', { class: town ? 'pb-date' : '', text: s.show.date + (town ? ' · ' : '') }),
      el('span', { class: 'pb-venue', text: both ? v.name + ', ' : '' }), town, el('span', { class: 'pb-set', text: all.slice(main) }));
  }

  function render(s) {
    const shown = s.state !== 'idle';
    root.dataset.state = s.state;
    root.hidden = !shown;
    document.body.classList.toggle('has-player', shown);
    sized();
    if (!shown) return;
    if (drawn.show !== s.show) disc.replaceChildren(HUB.nightBadge.make(ctx, s.show, DISC));
    link.href = '#one-show-' + ctx.data.showKey[s.show.i];
    link.setAttribute('aria-label', `${songOf(s)}, ${placeOf(s)}. Open this night in Dissect a show`);
    drawPlace(s);
    dressToggle(s);
    prev.disabled = next.disabled = s.state !== 'ready';
    close.hidden = s.state !== 'saved' && s.state !== 'failed';
    said.textContent = s.state === 'failed' ? 'Could not get this tape.' : s.note;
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
      toggle.replaceChildren(HUB.icon('play', 16, true), el('span', { class: 'pb-go-t' }, ['Continue ', el('span', { class: 'pb-go-date', text: s.show.date })]));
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
    held = null;
    rows = s.tape ? HUB.tapeRows(s.show, s.tape) : [];
    const lengths = s.tape ? s.tape.tracks.map((t) => t.secs) : s.show.tracks.map((t) => t.tapeSecs || 0).filter((x) => x > 0);
    let at = 0;
    starts = lengths.map((x) => { const from = at; at += x; return from; });
    total = at;
    segs.replaceChildren(...lengths.map((x) => el('i', { style: { flexGrow: String(x) } })));
    seek.max = String(Math.max(1, Math.round(total)));
  }

  // What the player holds, or while the seek line is dragged, the song and the second in it under the finger.
  function under(s) {
    if (held === null || s.state !== 'ready') return s;
    const j = starts.filter((from) => from <= held).length - 1;
    return { ...s, j, k: rows[j], at: held - starts[j], secs: s.tape.tracks[j].secs };
  }

  function time(now) {
    const s = under(now), ready = s.state === 'ready' && s.tape;
    root.classList.toggle('pb-drag', held !== null);
    if (song.textContent !== songOf(s)) song.textContent = songOf(s);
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
