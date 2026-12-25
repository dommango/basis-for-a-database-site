// Top songs over the years: the whole history played show by show, on plays so far from the first show on
// (top-songs-run.js), as a leaderboard of the ten most-played songs (top-songs-board.js). The year slider only
// jumps: to where things stood at the end of a year. Play (top-songs-play.js) goes on from there, one show at a time.
// The picked song's disc (core/song-disc.js) sits under the board. Where the archive has a story to tell, Watch the
// story plays it as a film over the view (top-songs-film.js), and leaves the board standing where the film stopped.
(function () {
  const { el, fmt } = HUB;
  const HINT = 'The number on the right is every show so far that had the song. An arrow marks a song that just changed places.';
  const PLAY = 'Play every show';
  const placeName = ({ name, city, state }) => [name, city, state].filter(Boolean).join(', ');

  function poster(root, ctx) {
    const { Y0, Y1 } = ctx.derived.range(), run = HUB.songRun(ctx.derived);
    // at: the show the board stands after.
    const v = { root, ctx, run, at: run.last, board: HUB.topSongsBoard(run, (song) => ctx.data.songs[song].title) };
    v.play = el('button', { type: 'button', class: 'pill' }, [HUB.icon('play', 14, true), PLAY]);
    v.scrub = el('input', { type: 'range', id: 'rot-year', min: Y0, max: Y1, step: 1, 'aria-label': 'Jump to the end of a year' });
    v.yearEl = el('span', { class: 'rot-year num' });
    v.eraStrip = HUB.eraStrip(ctx);
    v.after = el('p', { class: 'rot-after' });
    v.speed = el('select', { class: 'pick', id: 'rot-speed', 'aria-label': 'Playing speed' });
    v.picked = el('div', { class: 'rot-picked' });
    v.player = player(v);
    fillSpeeds(v);
    root.append(
      el('div', { class: 'rot-controls' }, [v.play, el('div', { class: 'rot-scrub' }, [v.scrub, v.eraStrip.root]), el('div', { class: 'rot-at' }, [v.yearEl, v.speed])]),
      v.after, v.board.root, el('p', { class: 'view-hint', text: HINT }), v.picked);
    draw(v);
    showPicked(v);
    return v;
  }

  // Playback over every show, and the button that says whether it is running.
  function player(v) {
    return HUB.songsPlayer({
      length: v.run.shows.length,
      show(at) { v.at = at; draw(v); },
      changed(playing) {
        v.play.replaceChildren(HUB.icon(playing ? 'pause' : 'play', 14, true), playing ? 'Pause' : PLAY);
        if (!playing) draw(v);
      },
    });
  }

  // The speeds on offer (fewer with motion off), each with how long it takes to play every show.
  function fillSpeeds(v) {
    const long = (secs) => (secs < 100 ? `${Math.max(5, Math.round(secs / 5) * 5)} sec` : `${Math.round(secs / 60)} min`);
    v.speed.replaceChildren(...v.player.speeds().map((s) => el('option', { value: s, text: `${s} show${s === 1 ? '' : 's'} a second · ${long(v.player.lasts(s))} in all` })));
    v.speed.value = String(v.player.speed());
  }

  // The picked song, wherever it was picked, as its disc and name under the chart.
  function showPicked(v) {
    const song = HUB.store.get().song;
    v.picked.hidden = song == null;
    v.picked.replaceChildren(...(song == null ? [] : [HUB.fingerprintCard.song(v.ctx, song),
      el('span', { class: 'rot-picked-t', text: v.ctx.data.songs[song].title })]));
  }

  function draw(v) {
    const { run, at } = v;
    if (v.said !== at) {
      const { year, date, venue } = run.shows[at];
      v.said = at;
      v.scrub.value = year;
      v.yearEl.textContent = String(year);
      v.after.replaceChildren(`After show ${fmt(at + 1)} of ${fmt(run.shows.length)} · `, el('span', { class: 'rot-date', text: date }), ` · ${placeName(venue)}`);
      v.eraStrip.mark(year, year);
    }
    v.board.show(at, HUB.store.get().song, v.player.playing() ? 1000 / v.player.speed() : 0);
  }

  // Stop any playback and stand after one show.
  function standAt(v, at) {
    v.player.stop();
    v.at = at;
    draw(v);
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    on(v.play, 'click', () => {
      HUB.hub.clearTry();
      if (v.player.playing()) v.player.stop();
      else v.player.play(v.at >= v.run.last ? 0 : v.at);
    });
    on(v.scrub, 'input', () => { HUB.hub.clearTry(); standAt(v, v.run.endOf(+v.scrub.value)); });
    on(v.speed, 'change', () => v.player.setSpeed(+v.speed.value));
    on(v.board.root, 'click', (e) => {
      const b = e.target.closest('[data-song]');
      if (!b) return;
      HUB.hub.clearTry();
      ctx.store.set({ song: +b.dataset.song }, 'top-songs');
    });
    const unsub = ctx.store.subscribe(['song'], () => { draw(v); showPicked(v); });
    // The film, where there is one: its way in leads the view, and the board's own playback stops for it.
    const film = HUB.topSongsFilm(v, ctx, { stand: (at) => standAt(v, at) });
    if (film) {
      v.root.prepend(film.way);
      on(film.way, 'click', () => { if (film.on()) { HUB.hub.clearTry(); v.player.stop(); } });
    }
    const filming = () => !!film && film.on();
    return {
      loop: true,
      film,
      frame: (t) => (filming() ? film.frame(t) : v.player.frame(t)),
      still() { v.player.still(); fillSpeeds(v); if (filming()) film.redraw(); },
      // Motion turned on or off: the board's playback stops where it is, and the speeds on offer change. The film
      // carries on from the same second.
      update(st, changed) {
        if (!changed.includes('motion')) return;
        v.player.stop();
        fillSpeeds(v);
        draw(v);
        if (filming()) film.redraw();
      },
      resize() { if (filming()) film.redraw(); },
      // The home screen's year door: open on the end of that year.
      showYear(y) { standAt(v, v.run.endOf(y)); },
      destroy() { off.forEach((f) => f()); unsub(); v.player.stop(); if (film) film.destroy(); },
    };
  }

  // Show a Try's song after a show.
  function pick(v, ctx, at, song) {
    standAt(v, at);
    ctx.store.set({ song }, 'top-songs');
  }
  // Each unbroken stretch a song spent at the top of the board: { song, from, to }, both shows included.
  function reigns(run) {
    const out = [];
    run.shows.forEach((s, i) => {
      const song = run.leader(i), last = out.at(-1);
      if (last && last.song === song) out[out.length - 1] = { ...last, to: i };
      else out.push({ song, from: i, to: i });
    });
    return out;
  }

  const tries = [
    { label: 'The longest time at the top', run(v, ctx) {
      const { song, from, to } = reigns(v.run).reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a)), { shows, last } = v.run;
      pick(v, ctx, to, song);
      return `${ctx.data.songs[song].title}, for ${fmt(to - from + 1)} shows in a row, from ${shows[from].date} ${to === last ? 'on' : 'to ' + shows[to].date}.`;
    } },
    { label: 'The last time the top song changed', run(v, ctx) {
      const all = reigns(v.run), now = all.at(-1), before = all.at(-2), title = (r) => ctx.data.songs[r.song].title;
      pick(v, ctx, now.from, now.song);
      if (!before) return `Never: ${title(now)} has led from the first show.`;
      const { date, venue } = v.run.shows[now.from];
      return `${title(now)} passed ${title(before)} on ${date} at ${placeName(venue)}.`;
    } },
    { label: 'The top song at the end of 1999', run(v, ctx) {
      const at = v.run.endOf(1999), song = v.run.leader(at);
      pick(v, ctx, at, song);
      return `${ctx.data.songs[song].title}, with ${fmt(v.run.plays(song, at))} plays by then.`;
    } },
  ];

  // The tile: the first five rows of the board as it opens, a bar each.
  function art(ctx) {
    const run = HUB.songRun(ctx.derived), top = run.board(run.last).rows.slice(0, 5), fill = ['var(--return-fill)', 'var(--segue-fill)', 'var(--segue-fill)', 'var(--rating-3)', 'var(--rating-3)'];
    return HUB.tileArt(top.flatMap(({ n }, i) => {
      const y = 4 + i * 8;
      return [['circle', { cx: 9, cy: y + 2.5, r: 1.6, fill: 'var(--text-muted)' }], ['rect', { x: 16, y, width: (98 * n) / top[0].n, height: 5, fill: fill[i] }]];
    }));
  }

  HUB.register({ id: 'top-songs', by: 'dommango', order: 10, group: 'songs', title: 'Top songs over the years', does: 'Play every show, watch the all-time favourites trade places.',
    art, tries, loop: true, reads: ['song'], poster, mount });
})();
