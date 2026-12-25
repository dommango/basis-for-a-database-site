// Guests: who sat in with the band, how often, and on which songs.
(function () {
  const { el, fmt } = HUB;
  const SHOWN = 12;   // guests in the list before the reader asks for the rest

  const place = (s) => [s.venue.name, s.venue.city].filter(Boolean).join(', ');
  const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;
  const span = (p) => (p.first.year === p.last.year ? String(p.first.year) : `${p.first.year}–${p.last.year}`);
  const tally = (p) => `${plural(p.nights.length, 'night')} · ${plural(p.credits, 'song')}`;
  const songsOf = (ctx, n) => n.ks.map((k) => HUB.drumJam.lineTitle(ctx.data.songs[n.show.tracks[k].song]));

  function poster(root, ctx) {
    const g = ctx.derived.guests();
    const v = { ctx, g, shown: SHOWN, i: 0 };
    v.head = el('p', { class: 'lede' }, [el('b', { text: fmt(g.players.length) }), ' guests sat in on ',
      el('b', { text: fmt(g.nights.length) }), ' nights, on ', el('b', { text: fmt(g.credits) }), ' songs between them.']);
    v.stage = el('div', { class: 'stage gst-stage' });
    v.strip = HUB.guestsStrip(v.stage, ctx);
    v.card = el('div', { class: 'gst-card', 'aria-live': 'polite' });
    v.listEl = el('ol', { class: 'gst-list' });
    v.more = el('button', { type: 'button', class: 'link gst-more', text: `Show all ${fmt(g.players.length)}` });
    root.append(v.head, v.stage,
      el('div', { class: 'legend' }, [
        el('span', {}, [el('i', { class: 'line', style: { background: ctx.palette.return } }), 'a night this guest sat in']),
        el('span', { text: `taller tick · more guests that night · ${HUB.press().toLowerCase()} one` })]),
      v.card, el('h2', { class: 'label gst-h', text: `Most nights first · ${HUB.press().toLowerCase()} one` }), v.listEl, v.more);
    renderList(v, SHOWN);
    pick(v, 0);
    return v;
  }

  function renderList(v, n) {
    v.shown = n;
    v.listEl.replaceChildren(...v.g.players.slice(0, n).map((p, i) => el('li', {},
      el('button', { type: 'button', class: 'gst-row', 'data-i': i, 'aria-pressed': String(i === v.i) }, [
        el('span', { class: 'num rk', text: String(i + 1) }),
        el('span', { class: 'nm', text: p.name }),
        el('span', { class: 'muted pl', text: p.plays.join(', ') }),
        el('span', { class: 'mono ct', text: tally(p) }),
        el('span', { class: 'mono muted yr', text: span(p) }),
      ]))));
    v.more.hidden = n >= v.g.players.length;
  }

  // One night in the guest's card: when, where, and the songs they were on.
  function nightRow(ctx, n) {
    const songs = songsOf(ctx, n);
    return el('li', { class: 'gst-night' }, [
      el('span', { class: 'num gst-when', text: n.show.date }),
      el('span', { class: 'muted gst-where', text: place(n.show) }),
      el('span', { class: 'gst-songs', text: songs.length ? songs.join(', ') : 'all night; the songs aren’t named' }),
      n.show.tracks.length
        ? el('button', { type: 'button', class: 'link gst-open', 'data-show': n.show.i, 'data-k': n.ks.length ? n.ks[0] : -1, text: 'Open this show' })
        : el('span', { class: 'muted gst-open', text: 'no setlist' }),
    ]);
  }

  function card(v, p) {
    const ctx = v.ctx, top = p.songs.slice(0, 3).map(([song, n]) => `${ctx.data.songs[song].title}${n > 1 ? ` ×${n}` : ''}`);
    return [
      el('div', { class: 'gst-top' }, [el('h2', { class: 'gst-name', text: p.name }),
        ...p.plays.map((x) => el('span', { class: 'chip', text: x }))]),
      el('p', { class: 'gst-sum' }, [el('b', { text: tally(p) }), `, first ${p.first.date}, last ${p.last.date}`,
        p.whole ? ` · ${plural(p.whole, 'night')} in the lineup with no songs named` : '']),
      top.length ? el('p', { class: 'gst-sum muted', text: `Most often on: ${top.join(', ')}` }) : null,
      el('ol', { class: 'gst-nights' }, p.nights.map((n) => nightRow(ctx, n))),
    ].filter(Boolean);
  }

  // Read one guest: the card, their nights on the strip, and their row in the list.
  function pick(v, i) {
    const p = v.g.players[i];
    v.i = i;
    v.card.replaceChildren(...card(v, p));
    v.strip.select(p);
    for (const b of v.listEl.querySelectorAll('.gst-row')) b.setAttribute('aria-pressed', String(+b.dataset.i === i));
  }

  // Bring a guest reached from the strip or a Try into the list, then onto the screen.
  function reveal(v, i) {
    if (i >= v.shown) renderList(v, Math.max(v.shown, i + 1));
    pick(v, i);
    const btn = v.listEl.querySelector(`.gst-row[data-i="${i}"]`);
    if (btn) btn.scrollIntoView({ block: 'nearest', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
  }
  const indexOf = (v, guest) => v.g.players.findIndex((p) => p.guest === guest);
  // The guest a night on the strip is best read by: the one of its guests with the most nights overall.
  const leadOf = (v, show) => Math.min(...v.g.sitIns(show).map((x) => indexOf(v, x.guest)));
  const namesOn = (v, show) => [...new Set(v.g.sitIns(show).map((x) => x.guest))]
    .sort((a, b) => indexOf(v, a) - indexOf(v, b)).map((x) => x.name);

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const size = () => { v.strip.render(v.stage.clientWidth || 900); v.strip.select(v.g.players[v.i]); };
    size();
    on(v.strip.root, 'click', (e) => {
      const i = v.strip.showAt(e.target.closest('.gst-hit'));
      if (i >= 0) { HUB.hub.clearTry(); reveal(v, leadOf(v, ctx.data.shows[i])); }
    });
    on(v.strip.root, 'pointermove', (e) => {
      const i = v.strip.showAt(e.target.closest('.gst-hit'));
      if (i < 0) { ctx.tip.hide(); return; }
      const s = ctx.data.shows[i];
      ctx.tip.show([[s.date, ''], ['', place(s)], ['', namesOn(v, s).join(', ')]], e.clientX, e.clientY);
    });
    on(v.strip.root, 'pointerleave', () => ctx.tip.hide());
    on(v.listEl, 'click', (e) => {
      const b = e.target.closest('.gst-row');
      if (b) { HUB.hub.clearTry(); pick(v, +b.dataset.i); }
    });
    on(v.card, 'click', (e) => {
      const b = e.target.closest('button.gst-open');
      if (b) HUB.hub.openShow(+b.dataset.show, +b.dataset.k);
    });
    on(v.more, 'click', () => renderList(v, v.g.players.length));
    return {
      resize: size,
      destroy() { off.forEach((f) => f()); ctx.tip.hide(); },
    };
  }

  const tries = [
    { label: 'Who sat in most', run(v) {
      const p = v.g.players[0];
      reveal(v, 0);
      return `${p.name} sat in on ${plural(p.nights.length, 'night')} and ${plural(p.credits, 'song')}, `
        + `from ${p.first.date} at ${place(p.first)} to ${p.last.date} at ${place(p.last)}.`;
    } },
    { label: 'The song guests join most', run(v) {
      const top = v.g.songs[0], ctx = v.ctx;
      const best = v.g.players.reduce((a, p, i) => {
        const n = (p.songs.find(([song]) => song === top.song) || [0, 0])[1];
        return n > a.n ? { i, n } : a;
      }, { i: 0, n: 0 });
      reveal(v, best.i);
      return `${ctx.data.songs[top.song].title}: ${plural(top.credits, 'time')} a guest sat in on it, by ${plural(top.guests, 'different guest')}. `
        + `${v.g.players[best.i].name} joined it most, ${plural(best.n, 'time')}.`;
    } },
    { label: 'The night with the most guests', run(v) {
      const s = v.g.busiest, names = namesOn(v, s);
      reveal(v, leadOf(v, s));
      return `${s.date} at ${place(s)}: ${names.length} guests sat in, ${names.join(', ')}.`;
    } },
    { label: 'The newest sit-in', run(v) {
      const s = v.g.nights[v.g.nights.length - 1], names = namesOn(v, s);
      reveal(v, leadOf(v, s));
      const songs = new Set(v.g.sitIns(s).flatMap((x) => x.ks).filter((k) => v.ctx.derived.isSong(s.tracks[k].song))).size;
      return `${s.date} at ${place(s)}: ${names.join(', ')} sat in${songs ? `, on ${plural(songs, 'song')}` : ''}.`;
    } },
  ];

  // The tile: every night someone sat in, along the archive, taller for more guests.
  function art(ctx) {
    const g = ctx.derived.guests(), n = ctx.data.shows.length, crowds = g.nights.map((s) => [s.i, g.crowd(s)]);
    const max = Math.max(1, ...crowds.map(([, c]) => c));
    return HUB.tileArt([
      ['line', { x1: 4, y1: 40, x2: 116, y2: 40, stroke: 'var(--ground)', 'stroke-width': 0.6 }],
      ...crowds.map(([i, c]) => ['line', { x1: HUB.tileX(i, n), y1: 40, x2: HUB.tileX(i, n), y2: 36 - (c / max) * 30,
        stroke: c === max ? 'var(--return)' : 'var(--segue)', 'stroke-width': 0.5, opacity: 0.45 + (0.55 * c) / max }]),
    ]);
  }

  HUB.register({ id: 'guests', by: 'dommango', preview: true, order: 7, group: 'shows', title: 'Guests', does: 'Who sat in, how often, and on which songs.',
    art, tries, poster, mount });
})();
