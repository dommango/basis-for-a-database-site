// Unfinished: songs the band left open one night and finished on a later night, as discobiscuits.net
// links them, and how many more plays it marks unfinished with no finish named.
(function () {
  const { el, fmt, mmss } = HUB;
  const SHOWN = 10;   // rows in the list before the reader asks for the rest

  const title = (ctx, row) => ctx.data.songs[row.song].title;
  const place = (s) => [s.venue.name, s.venue.city].filter(Boolean).join(', ');
  // A length relisten stood in for says so (core/util.js).
  const from = (track) => (track.relisten ? `, ${HUB.FROM_RELISTEN}` : '');
  const length = (track) => (track.secs ? `${mmss(track.secs)} on tape${from(track)}` : 'no length on tape');
  const timed = (track) => (track.secs ? ` (${mmss(track.secs)}${from(track)})` : '');
  // The source's own marks on a play, after its length: "· ending only".
  const marked = (track) => HUB.markWords(track.marks).map((w) => ` · ${w}`).join('');
  const chip = (row) => (row.sameRun ? el('span', { class: 'chip', text: 'same run' }) : null);

  // How long the band left it hanging, in the words a fan would use.
  function gap(row) {
    if (!row.days) return 'the same day, at a second show';
    return row.days === 1 ? 'the next night' : `${fmt(row.days)} nights later`;
  }
  function between(row) {
    return row.len ? `, ${fmt(row.len)} setlist${row.len === 1 ? '' : 's'} in between` : '';
  }
  const waited = (row) => `finished ${gap(row)}${between(row)}`;

  // The song in its segue, as a setlist reads it: what it came out of, or went into.
  function around(ctx, show, k) {
    const d = ctx.derived, name = (j) => ctx.data.songs[show.tracks[j].song].title;
    const out = [];
    if (k > 0 && d.segueAt(show, k - 1)) out.push(name(k - 1), el('span', { class: 'unf-chev', text: '>' }));
    out.push(el('b', { text: name(k) }));
    if (d.segueAt(show, k)) out.push(el('span', { class: 'unf-chev', text: '>' }), name(k + 1));
    return out;
  }

  function half(ctx, label, show, track, tail) {
    return el('div', { class: 'unf-half' }, [
      el('div', { class: 'label', text: label }),
      el('div', { class: 'num unf-when', text: show.date }),
      el('div', { class: 'muted unf-where', text: place(show) }),
      el('div', { class: 'mono unf-seg' }, around(ctx, show, track.k)),
      el('div', { class: 'muted unf-secs', text: tail }),
    ]);
  }

  function poster(root, ctx) {
    const rows = ctx.derived.unfinished();
    const v = { ctx, rows, shown: SHOWN, i: 0 };
    const sameRun = rows.filter((r) => r.sameRun).length;
    const songs = new Set(rows.map((r) => r.song)).size;
    v.head = el('p', { class: 'lede' }, [el('b', { text: fmt(rows.length) }),
      ' times the band left a song unfinished and finished it on a later night — ',
      el('b', { text: fmt(songs) }), ' different songs, ',
      el('b', { text: fmt(sameRun) }), ' of them finished on a later night of the same ', HUB.term('run'), '. Another ',
      el('b', { text: fmt(ctx.derived.leftHanging().length) }), ' plays are marked unfinished with no finish named.']);
    v.stage = el('div', { class: 'stage unf-stage' });
    v.strip = HUB.unfinishedStrip(v.stage, ctx);
    v.card = el('div', { class: 'unf-card', 'aria-live': 'polite' });
    v.leftBtn = el('button', { type: 'button', class: 'btn', text: 'Open the night it was left' });
    v.doneBtn = el('button', { type: 'button', class: 'btn', text: 'Open the night it was finished' });
    v.listEl = el('ol', { class: 'unf-list' });
    v.more = el('button', { type: 'button', class: 'link unf-more', text: `Show all ${fmt(rows.length)}` });
    root.append(v.head, v.stage,
      el('div', { class: 'legend' }, [
        el('span', {}, [el('i', { class: 'line', style: { background: ctx.palette.return } }), 'left open, then finished']),
        el('span', { text: 'taller arc · longer wait' }),
        el('span', {}, ['dashed · finished on a later night of the same ', HUB.term('run')])]),
      v.card, el('div', { class: 'unf-open' }, [v.leftBtn, v.doneBtn]),
      el('h2', { class: 'label unf-h', text: 'Longest wait first · click one' }), v.listEl, v.more);
    renderList(v, SHOWN);
    show(v, 0);
    return v;
  }

  function rowText(ctx, row) {
    const next = row.from.tracks[row.open.k + 1];
    const into = next ? ` > ${ctx.data.songs[next.song].title}` : '';
    return { open: `left open ${row.from.date}${timed(row.open)}${into}`,
      done: `finished ${row.to.date}${timed(row.ending)}` };
  }

  function renderList(v, n) {
    const ctx = v.ctx;
    v.shown = n;
    v.listEl.replaceChildren(...v.rows.slice(0, n).map((row, i) => {
      const t = rowText(ctx, row);
      return el('li', {},
        el('button', { type: 'button', class: 'unf-row', 'data-i': i, 'aria-pressed': String(i === v.i) }, [
          el('span', { class: 'num rk', text: String(i + 1) }),
          el('span', { class: 'st', text: title(ctx, row) }),
          el('span', { class: 'mono op muted', text: t.open }),
          el('span', { class: 'fn muted' }, [el('span', { class: 'mono', text: t.done }), ` · ${gap(row)}`]),
          chip(row),
        ]));
    }));
    v.more.hidden = n >= v.rows.length;
  }

  // Draw one pair: the card, the arc it belongs to, and the row in the list.
  function show(v, i) {
    const ctx = v.ctx, row = v.rows[i];
    v.i = i;
    v.card.replaceChildren(
      el('div', { class: 'unf-top' }, [el('h2', { class: 'unf-song', text: title(ctx, row) }), chip(row)]),
      el('div', { class: 'unf-halves' }, [
        half(ctx, 'Left open', row.from, row.open, length(row.open) + marked(row.open)),
        half(ctx, 'Finished', row.to, row.ending, length(row.ending) + marked(row.ending))]),
      el('p', { class: 'unf-wait', text: `Finished ${gap(row)}${between(row)}.` }));
    v.strip.select(i);
    for (const b of v.listEl.querySelectorAll('.unf-row')) b.setAttribute('aria-pressed', String(+b.dataset.i === i));
  }

  // Bring a pair the reader reached from the strip or a Try into the list, then onto the screen.
  function reveal(v, i) {
    if (i >= v.shown) renderList(v, Math.max(v.shown, i + 1));
    show(v, i);
    const btn = v.listEl.querySelector(`.unf-row[data-i="${i}"]`);
    if (btn) btn.scrollIntoView({ block: 'nearest', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const size = () => v.strip.render(v.stage.clientWidth || 900);
    size();
    v.strip.select(v.i);
    on(v.strip.root, 'click', (e) => {
      const i = v.strip.rowAt(e.target.closest('.unf-hit'));
      if (i >= 0) { HUB.hub.clearTry(); reveal(v, i); }
    });
    on(v.strip.root, 'pointermove', (e) => {
      const i = v.strip.rowAt(e.target.closest('.unf-hit'));
      if (i < 0) { ctx.tip.hide(); return; }
      const row = v.rows[i];
      ctx.tip.show([[title(ctx, row), ''], ['', `left open ${row.from.date}`],
        ['', `finished ${row.to.date}, ${gap(row)}`], row.sameRun ? ['', 'same run'] : null].filter(Boolean), e.clientX, e.clientY);
    });
    on(v.strip.root, 'pointerleave', () => ctx.tip.hide());
    on(v.listEl, 'click', (e) => {
      const b = e.target.closest('.unf-row');
      if (b) { HUB.hub.clearTry(); show(v, +b.dataset.i); }
    });
    on(v.listEl, 'pointermove', (e) => {
      const b = HUB.env.finePointer ? e.target.closest('.unf-row') : null;
      if (!b) { HUB.preview.hide(); return; }
      const row = v.rows[+b.dataset.i];
      HUB.preview.float(row.to, ctx, e, `${row.to.date} · ${title(ctx, row)} finished here`);
    });
    on(v.listEl, 'pointerleave', () => HUB.preview.hide());
    on(v.more, 'click', () => renderList(v, v.rows.length));
    on(v.leftBtn, 'click', () => HUB.hub.openShow(v.rows[v.i].from.i, v.rows[v.i].open.k));
    on(v.doneBtn, 'click', () => HUB.hub.openShow(v.rows[v.i].to.i, v.rows[v.i].ending.k));
    return {
      resize() { size(); v.strip.select(v.i); },
      destroy() { off.forEach((f) => f()); ctx.tip.hide(); HUB.preview.hide(); },
    };
  }

  const said = (v, row) => `${title(v.ctx, row)}: left open ${row.from.date} at ${place(row.from)}, ${waited(row)}.`;
  // Every Try draws the pair it is talking about, then says it in one line.
  const pick = (v, row) => { reveal(v, v.rows.indexOf(row)); return row; };

  const tries = [
    { label: 'The longest wait for an ending', run(v) { return said(v, pick(v, v.rows[0])); } },
    { label: 'The song they leave hanging most', run(v) {
      const count = new Map();
      for (const row of v.rows) count.set(row.song, (count.get(row.song) || 0) + 1);
      const song = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      const first = v.rows.filter((r) => r.song === song).reduce((a, b) => (b.from.date < a.from.date ? b : a));
      const row = pick(v, first);
      return `${title(v.ctx, row)} is the one they leave hanging most: ${count.get(song)} nights left open and finished later. `
        + `The first was ${row.from.date}, ${waited(row)}.`;
    } },
    { label: 'A New Year’s cliffhanger', run(v) {
      const nye = v.rows.filter((r) => r.from.date.slice(5) === '12-31');
      return `${fmt(nye.length)} songs were left open on New Year’s Eve. ${said(v, pick(v, nye[0]))}`;
    } },
  ];

  // The tile: every song left open one night and finished on another, each an arc over the line of setlists,
  // taller for a longer wait.
  function art(ctx) {
    const list = ctx.derived.setlists(), pos = new Map(list.map((s, p) => [s.i, p])), n = list.length, base = 41;
    const rows = ctx.derived.unfinished().map((u) => [pos.get(u.from.i), pos.get(u.to.i)]).filter(([a, b]) => a != null && b != null);
    const span = ([a, b]) => Math.log(1 + Math.abs(b - a));
    const most = Math.max(Math.log(2), ...rows.map(span));
    // A cubic arc peaks three quarters of the way to its control points: the tallest stays inside the canvas.
    const reach = (row) => Math.min(base - 2, (5 + (22 * span(row)) / most) * 1.33) / 0.75;
    return HUB.tileArt([
      ['line', { x1: 4, y1: base, x2: 116, y2: base, stroke: 'var(--ground)', 'stroke-width': 0.6 }],
      ...rows.map(([a, b]) => {
        const x1 = HUB.tileX(a, n), x2 = HUB.tileX(b, n), top = base - reach([a, b]);
        return ['path', { d: `M${x1} ${base} C${x1} ${top}, ${x2} ${top}, ${x2} ${base}`, fill: 'none', stroke: 'var(--return)', 'stroke-width': 0.35, opacity: 0.4 }];
      }),
    ]);
  }

  HUB.register({ id: 'unfinished', by: 'dommango', order: 12, group: 'songs', title: 'Unfinished', does: 'Songs left open one night, finished on another.',
    how: 'Each arc runs from the night a song was left hanging to the night it was finished; a taller arc waited longer. Click one.',
    art, tries, poster, mount });
})();
