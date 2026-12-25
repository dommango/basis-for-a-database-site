// The setlist as tape: one strip per set, each song as wide as it ran on the recording, and a run
// of songs the band segued through drawn as one unbroken length of tape. Every set shares one
// scale, so a long Set II reads longer than a short Set I. A song the recording has no length for
// is a short dashed stub, not to scale; a night with no lengths at all draws no tape.
(function () {
  const { svg } = HUB;
  const GAP = 6, STUB = 12, ROW = 34, BAR = 22;

  // Sets in order, each with its tracks and the runs of songs joined by segues.
  function setsOf(show) {
    const sets = [];
    for (const t of show.tracks) {
      if (!sets.length || sets[sets.length - 1].set !== t.set) sets.push({ set: t.set, tracks: [] });
      sets[sets.length - 1].tracks.push(t);
    }
    return sets.map(({ set, tracks }) => {
      const runs = [];
      tracks.forEach((t, i) => {
        if (i === 0 || !tracks[i - 1].segue) runs.push([]);
        runs[runs.length - 1].push(t);
      });
      return { set, tracks, runs, secs: tracks.reduce((a, t) => a + t.secs, 0) };
    });
  }

  // Where every song and run sits, or null when the night has no lengths to draw. `width` is the
  // whole strip; the set names take the left `label` pixels of it.
  HUB.tapeLayout = function tapeLayout(show, width) {
    if (!show.timed) return null;
    const label = width < 640 ? 52 : 76;
    const sets = setsOf(show);
    const free = (s) => width - label - 4 - (s.runs.length - 1) * GAP;
    const untimed = (s) => s.tracks.filter((t) => !t.secs).length;
    const stub = Math.max(2, Math.min(STUB, ...sets.map((s) => free(s) / 2 / Math.max(1, untimed(s)))));
    const room = (s) => free(s) - untimed(s) * stub;
    const scale = Math.max(0, Math.min(...sets.filter((s) => s.secs).map((s) => room(s) / s.secs)));
    const rows = sets.map((s, r) => {
      let x = label;
      const cells = [], runs = [];
      for (const run of s.runs) {
        const from = x;
        for (const t of run) {
          const w = t.secs ? t.secs * scale : stub;
          cells.push({ k: t.k, x, w, timed: !!t.secs });
          x += w;
        }
        runs.push({ x: from, w: x - from, segued: run.length > 1 });
        x += GAP;
      }
      return { set: s.set, secs: s.secs, y: r * ROW, cells, runs };
    });
    return { rows, label, scale, W: width, H: rows.length * ROW, bar: BAR };
  };

  HUB.tapeDraw = function tapeDraw(host, ctx) {
    const root = svg('svg', { class: 'tape-svg', role: 'img' });
    host.append(HUB.el('div', { class: 'label', text: 'Setlist as tape · each song as long as it ran, segues joined' }), root);
    let show = null;

    function cellNode(c, y) {
      const t = show.tracks[c.k], title = HUB.drumJam.lineTitle(ctx.data.songs[t.song]);
      const g = svg('g', { class: 'tape-cell' + (c.timed ? '' : ' untimed'), 'data-k': c.k });
      g.append(svg('rect', { x: c.x, y, width: c.w, height: BAR, 'data-k': c.k }));
      const fits = Math.floor((c.w - 8) / 6.6);
      if (c.timed && fits >= 3) {
        const short = title.length > fits ? title.slice(0, fits - 1) + '…' : title;
        g.append(svg('text', { class: 'tape-t', x: c.x + 4, y: y + BAR / 2 + 4, 'data-k': c.k, text: short }));
      }
      return g;
    }

    function render(s, width) {
      show = s;
      root.replaceChildren();
      const G = HUB.tapeLayout(s, width);
      host.hidden = !G;
      if (!G) return null;
      root.setAttribute('width', G.W); root.setAttribute('height', G.H); root.setAttribute('viewBox', `0 0 ${G.W} ${G.H}`);
      const untimed = ctx.derived.songsOf(s).length - ctx.derived.timedSongs(s);
      root.setAttribute('aria-label', `Setlist of ${s.date} as tape, each song as long as it ran${untimed ? `; ${untimed} songs have no length on tape` : ''}`);
      for (const row of G.rows) {
        const y = row.y + 2;
        root.append(svg('text', { class: 'tape-set', x: 0, y: y + 10, text: ctx.data.setNames[row.set].toUpperCase() }));
        if (row.secs) root.append(svg('text', { class: 'tape-len', x: 0, y: y + 22, text: HUB.hm(row.secs) }));
        for (const c of row.cells) root.append(cellNode(c, y));
        for (const run of row.runs) {
          root.append(svg('rect', { class: 'tape-run' + (run.segued ? ' segued' : ''), x: run.x, y, width: run.w, height: BAR }));
        }
      }
      root.append(svg('rect', { class: 'tape-head', width: 0, height: BAR, visibility: 'hidden' }));
      setCursor(-1);
      return G;
    }

    // Played songs fill in, and the playhead rings the current one.
    function setCursor(k) {
      root.querySelectorAll('g.tape-cell').forEach((g) => g.classList.toggle('played', +g.dataset.k <= k));
      const head = root.querySelector('.tape-head'), cell = root.querySelector(`g.tape-cell[data-k="${k}"] rect`);
      if (!head) return;
      head.setAttribute('visibility', cell ? 'visible' : 'hidden');
      if (cell) ['x', 'y', 'width'].forEach((a) => head.setAttribute(a, cell.getAttribute(a)));
    }

    return { root, render, setCursor };
  };
})();
