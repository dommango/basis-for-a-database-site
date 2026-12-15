// Record book: the all-time records, one ranked board at a time. Every row is a night, so
// clicking it opens that night in Inside one show with the playhead on the song that holds the
// record. The boards and their copy live in record-book-boards.js; the rankings in records.js.
(function () {
  const { el, fmt } = HUB;
  const ROWS = 12;   // the board opens this long, with the rest a click away
  const DEPTH = 150; // and never goes deeper than this: a record book is the top of a list, and
                     // the longest takes alone would otherwise put 14,808 rows on the page

  // Case-, accent- and apostrophe-insensitive, so "Mulberry's Dream" finds "Mulberry’s Dream".
  const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’‘`]/g, '').toLowerCase();
  const boardOf = (id) => HUB.recordBoards.find((b) => b.id === id) || HUB.recordBoards[0];

  function poster(root, ctx) {
    const v = { ctx, board: HUB.recordBoards[0], opt: 0, shown: ROWS, find: '', lit: -1, cache: new Map(), rows: [] };
    v.pick = el('select', { class: 'pick', 'aria-label': 'The board' },
      HUB.recordBoards.map((b) => el('option', { value: b.id, text: b.label })));
    v.opts = el('div', { class: 'switch rec-opts', role: 'group', 'aria-label': 'How to rank it' });
    v.findBox = el('input', { type: 'text', class: 'rec-find', autocomplete: 'off', 'aria-label': 'Find a song on this board' });
    v.note = el('p', { class: 'muted rec-note', 'aria-live': 'polite' });
    v.listEl = el('ol', { class: 'rec-list', 'data-tip-anchor': '' });
    v.empty = el('p', { class: 'muted rec-empty', hidden: true });
    v.more = el('button', { type: 'button', class: 'link rec-more' });
    root.append(
      el('div', { class: 'rec-controls' }, [el('span', { class: 'label', text: 'The board' }), v.pick, v.opts, v.findBox]),
      v.note, el('p', { class: 'view-hint', text: 'Click a row to open that night.' }), v.listEl, v.empty, v.more);
    render(v);
    return v;
  }

  // One board's rows, drawn once per board and ranking and kept, so filtering and growing the
  // list never recompute them. The rank travels with the row, so a filtered list still ranks
  // against the whole board.
  function ranked(v) {
    const key = v.board.id + ':' + v.opt;
    if (!v.cache.has(key)) {
      v.cache.set(key, v.board.rows(v.ctx, v.opt).map((x, i) => {
        const row = v.board.row(x, v.ctx);
        return Object.freeze({ ...row, rank: i + 1, haystack: fold(row.lead) });
      }));
    }
    return v.cache.get(key);
  }

  function render(v) {
    const { ctx, board } = v;
    v.opts.hidden = !board.option;
    if (board.option) {
      v.opts.replaceChildren(...board.option.map((label, i) => el('button', { type: 'button', 'data-opt': String(i),
        'aria-pressed': String(v.opt === i), text: label })));
    }
    v.findBox.hidden = !board.find;
    if (board.find) v.findBox.setAttribute('placeholder', board.find);
    v.note.textContent = board.note(ctx, v.opt);
    // A search reaches the whole board, and the cap falls on what it found.
    const all = ranked(v), needle = fold(v.find.trim());
    const matched = needle ? all.filter((r) => r.haystack.includes(needle)) : all;
    v.capped = matched.length > DEPTH;
    v.rows = v.capped ? matched.slice(0, DEPTH) : matched;
    drawRows(v);
  }

  function drawRows(v) {
    v.listEl.replaceChildren(...v.rows.slice(0, v.shown).map((r, i) => el('li', {}, el('button', { type: 'button', class: 'rec-row',
      'data-i': String(i), 'aria-current': r.rank === v.lit ? 'true' : null }, [
      el('span', { class: 'rk num', text: fmt(r.rank) }),
      el('span', { class: 'rl', text: r.lead }),
      el('span', { class: 'rs muted', text: r.sub }),
      el('span', { class: 'rv num', text: r.value }),
    ]))));
    v.empty.hidden = !!v.rows.length;
    v.empty.textContent = v.rows.length ? '' : 'No row on this board matches that.';
    v.more.hidden = v.shown >= v.rows.length;
    v.more.textContent = v.capped ? `Show the top ${fmt(DEPTH)}` : `Show all ${fmt(v.rows.length)} rows`;
  }

  // Move the board. A Try calls this, and so does the picker. opt is the switch's place: 0 its first.
  function show(v, id, opt = 0) {
    v.board = boardOf(id);
    v.opt = +opt;
    v.pick.value = v.board.id;
    v.find = '';
    v.findBox.value = '';
    v.shown = ROWS;
    render(v);
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const rowAt = (e) => {
      const b = e.target.closest('.rec-row');
      return b ? v.rows[+b.dataset.i] : null;
    };
    on(v.pick, 'change', () => { HUB.hub.clearTry(); v.lit = -1; show(v, v.pick.value); });
    on(v.opts, 'click', (e) => {
      const b = e.target.closest('[data-opt]');
      if (!b) return;
      HUB.hub.clearTry();
      v.lit = -1;
      v.opt = +b.dataset.opt;
      v.shown = ROWS;
      render(v);
    });
    on(v.findBox, 'input', () => { HUB.hub.clearTry(); v.lit = -1; v.find = v.findBox.value; v.shown = ROWS; render(v); });
    on(v.more, 'click', () => { v.shown = v.rows.length; drawRows(v); });
    on(v.listEl, 'click', (e) => {
      const row = rowAt(e);
      if (row) HUB.hub.openShow(row.show.i, row.k);
    });
    on(v.listEl, 'pointermove', (e) => {
      const row = HUB.env.finePointer ? rowAt(e) : null;
      if (!row) { HUB.preview.hide(); return; }
      HUB.preview.float(row.show, ctx, e, `${row.lead} · ${row.value} · ${row.show.date}`);
    });
    on(v.listEl, 'pointerleave', () => HUB.preview.hide());
    return { destroy() { off.forEach((f) => f()); HUB.preview.hide(); } };
  }

  // A Try moves the board and reads its leader back. The row stays marked until the reader
  // moves the board another way, which is when the answer stops describing it.
  function top(v, id, opt = 0) {
    show(v, id, opt);
    v.lit = 1;
    drawRows(v);
    return v.rows[0];
  }

  const tries = [
    { label: 'The longest thing on tape', run(v) {
      const r = top(v, 'takes');
      return `${r.lead} ran ${r.value}${r.relisten ? ` (${HUB.FROM_RELISTEN})` : ''} on ${r.show.date} at ${[r.show.venue.name, r.show.venue.city].filter(Boolean).join(', ')}, the longest take any tape holds.`;
    } },
    { label: 'The deepest room', run(v) {
      const rooms = v.ctx.derived.allTimers().rooms;
      if (!rooms.length) return `No room has ${fmt(v.ctx.derived.ROOM_MIN)} charted nights to rank.`;
      top(v, 'rooms');
      const x = rooms[0], n = x.best.allTimers;
      return `${x.venue.name}, ${x.venue.city}: ${fmt(x.marked)} of its ${fmt(x.shows)} nights hold an all-timer (${Math.round(100 * x.share)}%), the deepest of the ${fmt(rooms.length)} rooms with ${fmt(v.ctx.derived.ROOM_MIN)} nights or more, charted through ${v.ctx.derived.allTimers().frontier.date}. ${x.best.date} there holds ${fmt(n)} all-timer${n === 1 ? '' : 's'}.`;
    } },
    { label: 'The longest night', run(v) {
      const r = top(v, 'nights');
      return `${r.lead} at ${r.sub} ran ${r.value}, the longest show of the ${fmt(v.ctx.derived.records.counts().timedNights)} the tape can time.`;
    } },
    { label: 'The rarest night', run(v) {
      const ranked = v.ctx.derived.rarity().ranked;
      if (!ranked.length) return 'No night has enough of a setlist to be scored.';
      const r = top(v, 'rarity'), x = ranked[0];
      return `${r.lead} at ${[r.show.venue.name, r.show.venue.city].filter(Boolean).join(', ')}: its songs had gone ${x.avg.toFixed(1)} setlists unplayed on average, the rarest setlist of the ${fmt(ranked.length)} nights that can be scored. ${v.ctx.data.songs[x.top].title} came back after ${fmt(x.longest)}.`;
    } },
    { label: 'The biggest sandwich', run(v) {
      const r = top(v, 'sandwiches');
      return `${r.lead} came back round with ${r.value}, on ${r.show.date} at ${[r.show.venue.name, r.show.venue.city].filter(Boolean).join(', ')}.`;
    } },
    { label: 'The most songs in a night', run(v) {
      const r = top(v, 'most');
      return `${r.lead} at ${r.sub}: ${r.value}, more than any other night in the archive.`;
    } },
    { label: 'The last one-off', run(v) {
      const r = top(v, 'oneoffs');
      return `${r.lead}, played at ${r.sub} on ${r.value}, its only counted show, the most recent of the ${fmt(v.ctx.derived.records.counts().oneOffs)} one-offs.`;
    } },
  ];

  // The tile: the six best-rated nights with twenty votes or more, the record at the top.
  function art(ctx) {
    const top = ctx.derived.countable().filter((s) => s.votes >= 20).sort((a, b) => b.cal - a.cal).slice(0, 6);
    if (!top.length) return HUB.tileArt([]);
    const lo = top[top.length - 1].cal - 0.1, span = Math.max(0.1, top[0].cal - lo);
    return HUB.tileArt([
      ...top.map((s, i) => ['rect', { x: 8, y: 5 + i * 6.4, width: 8 + ((s.cal - lo) / span) * 96, height: 3.8,
        fill: i ? `var(--rating-${5 - Math.min(3, i)})` : 'var(--return-fill)' }]),
      ['line', { x1: 112, y1: 3, x2: 112, y2: 43, stroke: 'var(--rule)', 'stroke-width': 0.6 }],
    ]);
  }

  HUB.register({ id: 'record-book', by: 'dommango', preview: true, order: 16, group: 'segues', title: 'Record book', does: 'The all-time records, board by board.',
    how: 'The all-time records, board by board.',
    art, tries, poster, mount });
})();
