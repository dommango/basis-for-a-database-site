// Teases: the songs quoted inside other songs, which songs carry them, the Biscuits songs
// that turn up inside other ones, and the songs quoted in a sung line.
(function () {
  const { el, fmt } = HUB;
  const SHOWN = 15;   // rows in the chart before the reader asks for the rest
  const KIND = { tease: ['tease', 'teases'], sample: ['sample', 'samples'], jam: ['jam', 'jams'],
    fakeout: ['fake-out', 'fake-outs'], intro: ['intro', 'intros'], lyrics: ['lyric quote', 'lyric quotes'] };

  const place = (s) => [s.venue.name, s.venue.city].filter(Boolean).join(', ');
  const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;
  const kindsOf = (r) => r.kinds.map(([kind, n]) => `${fmt(n)} ${KIND[kind][n === 1 ? 0 : 1]}`).join(' · ');
  const quoted = (q) => (q.artist ? `${q.title} (${q.artist})` : q.title);
  const songBy = (s) => (s.kind === 'original' ? 'band' : s.author ? 'other' : 'unnamed');

  // The four charts: what is teased most, which songs carry the most, Biscuits songs inside others,
  // and the songs quoted in a sung line, kept apart from the teases.
  const quotedSong = { name: (ctx, r) => r.key.title,
    sub: (ctx, r) => (r.key.by !== 'band' ? r.key.artist || 'artist not named' : r.key.song === null ? 'Biscuits segment' : 'Biscuits song'),
    by: (ctx, r) => r.key.by,
    among: 'different song', at: (ctx, t) => `in ${ctx.data.songs[t.host].title}` };
  const MODES = [
    { id: 'teased', label: 'Most teased', h: 'Songs quoted most, by times', ...quotedSong },
    { id: 'hosts', label: 'Carries teases', h: 'Songs that carry the most teases', name: (ctx, r) => ctx.data.songs[r.key].title,
      sub: (ctx, r) => plural(r.others, 'song') + ' quoted', by: (ctx, r) => songBy(ctx.data.songs[r.key]),
      among: 'different song', at: (ctx, t) => quoted(t.teased) },
    { id: 'inside', label: 'Biscuits inside others', h: 'Biscuits songs and segments quoted inside a different song', name: (ctx, r) => r.key.title,
      sub: (ctx, r) => `inside ${plural(r.others, 'other song')}`, by: () => 'band',
      among: 'different song', at: (ctx, t) => `in ${ctx.data.songs[t.host].title}` },
    { id: 'lyrics', label: 'Lyric quotes', h: 'Songs quoted in a sung line, by times', ...quotedSong },
  ];
  const rowsOf = (v) => v.t[v.mode.id];

  function poster(root, ctx) {
    const t = ctx.derived.teases();
    const v = { ctx, t, mode: MODES[0], shown: SHOWN, i: 0 };
    const n = (by) => fmt(t.quoted.filter((r) => r.key.by === by).length);
    v.head = el('p', { class: 'lede' }, [el('b', { text: fmt(t.all.length) }), ' teases on ', el('b', { text: fmt(t.nights) }),
      ' nights, quoting ', el('b', { text: fmt(t.quoted.length) }), ` songs: ${n('band')} of the band’s own, ${n('other')} by other artists and ${n('unnamed')} with no artist named.`]);
    v.opts = el('div', { class: 'switch tz-opts', role: 'group', 'aria-label': 'Which chart' },
      MODES.map((m, n) => el('button', { type: 'button', 'data-mode': String(n), 'aria-pressed': String(n === 0), text: m.label })));
    v.h = el('h2', { class: 'label tz-h' });
    v.listEl = el('ol', { class: 'tz-list' });
    v.more = el('button', { type: 'button', class: 'link tz-more' });
    v.card = el('div', { class: 'tz-card', 'aria-live': 'polite' });
    root.append(v.head, v.opts,
      el('div', { class: 'legend' }, [
        el('span', {}, [el('i', { class: 'line', style: { background: ctx.palette.return } }), 'a Biscuits song']),
        el('span', {}, [el('i', { class: 'line', style: { background: ctx.palette.segue } }), 'another artist’s song']),
        el('span', {}, [el('i', { class: 'line', style: { background: ctx.palette.ground } }), 'artist not named'])]),
      v.h, v.listEl, v.more, v.card);
    setMode(v, 0, SHOWN);
    return v;
  }

  function setMode(v, n, shown = SHOWN) {
    v.mode = MODES[n];
    for (const b of v.opts.querySelectorAll('button')) b.setAttribute('aria-pressed', String(+b.dataset.mode === n));
    v.h.textContent = `${v.mode.h} · click one`;
    renderList(v, shown);
    pick(v, 0);
  }

  function renderList(v, n) {
    const rows = rowsOf(v), ctx = v.ctx, most = rows.length ? rows[0].count : 1;
    v.shown = Math.min(n, rows.length);
    v.listEl.replaceChildren(...rows.slice(0, v.shown).map((r, i) => el('li', {},
      el('button', { type: 'button', class: 'tz-row', 'data-i': i, 'aria-pressed': String(i === v.i) }, [
        el('span', { class: 'num rk', text: String(i + 1) }),
        el('span', { class: 'nm', text: v.mode.name(ctx, r) }),
        el('span', { class: 'muted sb', text: v.mode.sub(ctx, r) }),
        el('span', { class: 'tz-bar' }, el('i', { class: v.mode.by(ctx, r), style: { width: `${(100 * r.count / most).toFixed(1)}%` } })),
        el('span', { class: 'mono ct', text: fmt(r.count) }),
      ]))));
    v.more.hidden = v.shown >= rows.length;
    v.more.textContent = `Show all ${fmt(rows.length)}`;
  }

  // One tease in the picked song's card: when, where, the other song, the kind, and a way in.
  function teaseRow(v, t) {
    return el('li', { class: 'tz-one' }, [
      el('span', { class: 'num tz-when', text: t.show.date }),
      el('span', { class: 'muted tz-where', text: place(t.show) }),
      el('span', { class: 'tz-at', text: v.mode.at(v.ctx, t) }),
      el('span', { class: 'chip', text: KIND[t.kind][0] }),
      el('button', { type: 'button', class: 'link tz-open', 'data-show': t.show.i, 'data-k': t.k, text: 'Open this show' }),
    ]);
  }

  function card(v, r) {
    return [
      el('h2', { class: 'tz-name', text: v.mode.name(v.ctx, r) }),
      el('p', { class: 'tz-sum' }, [el('b', { text: plural(r.count, 'time') }), ` on ${plural(r.nights, 'night')}, among ${plural(r.others, v.mode.among)}; first ${r.first.show.date}, last ${r.last.show.date}`]),
      el('p', { class: 'tz-sum muted', text: kindsOf(r) }),
      el('ol', { class: 'tz-ones' }, r.list.map((t) => teaseRow(v, t))),
    ];
  }

  function pick(v, i) {
    const r = rowsOf(v)[i];
    v.i = i;
    v.card.replaceChildren(...(r ? card(v, r) : []));
    for (const b of v.listEl.querySelectorAll('.tz-row')) b.setAttribute('aria-pressed', String(+b.dataset.i === i));
  }

  // Bring a row reached from a Try onto its chart, into the list, then onto the screen.
  function reveal(v, n, i) {
    if (v.mode !== MODES[n]) setMode(v, n, Math.max(SHOWN, i + 1));
    else if (i >= v.shown) renderList(v, i + 1);
    pick(v, i);
    const btn = v.listEl.querySelector(`.tz-row[data-i="${i}"]`);
    if (btn) btn.scrollIntoView({ block: 'nearest', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
  }

  function mount(v) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    on(v.opts, 'click', (e) => {
      const b = e.target.closest('button[data-mode]');
      if (b) { HUB.hub.clearTry(); setMode(v, +b.dataset.mode); }
    });
    on(v.listEl, 'click', (e) => {
      const b = e.target.closest('.tz-row');
      if (b) { HUB.hub.clearTry(); pick(v, +b.dataset.i); }
    });
    on(v.card, 'click', (e) => {
      const b = e.target.closest('button.tz-open');
      if (b) HUB.hub.openShow(+b.dataset.show, +b.dataset.k);
    });
    on(v.more, 'click', () => renderList(v, rowsOf(v).length));
    return { destroy() { off.forEach((f) => f()); } };
  }

  const tries = [
    { label: 'The most-teased song', run(v) {
      const r = v.t.teased[0];
      reveal(v, 0, 0);
      return `${quoted(r.key)}: quoted ${plural(r.count, 'time')} on ${plural(r.nights, 'night')} (${kindsOf(r)}), `
        + `inside ${plural(r.others, 'song')}, from ${r.first.show.date} to ${r.last.show.date}.`;
    } },
    { label: 'The song that carries the most', run(v) {
      const r = v.t.hosts[0], ctx = v.ctx;
      reveal(v, 1, 0);
      return `${ctx.data.songs[r.key].title} has carried ${plural(r.count, 'tease')} on ${plural(r.nights, 'night')}, `
        + `quoting ${plural(r.others, 'different song')}.`;
    } },
    { label: 'The Biscuits song most teased inside others', run(v) {
      const r = v.t.inside[0], ctx = v.ctx;
      const top = rankHosts(r)[0];
      reveal(v, 2, 0);
      return `${r.key.title}: quoted ${plural(r.count, 'time')} inside ${plural(r.others, 'other song')}, `
        + `most often in ${ctx.data.songs[top[0]].title} (${plural(top[1], 'time')}).`;
    } },
    { label: 'The newest tease', run(v) {
      const t = v.t.all[v.t.all.length - 1], ctx = v.ctx, n = t.kind === 'lyrics' ? 3 : 0;
      reveal(v, n, rowsOf({ t: v.t, mode: MODES[n] }).findIndex((r) => r.key === t.teased));
      return `${t.show.date} at ${place(t.show)}: ${quoted(t.teased)}, a ${KIND[t.kind][0]} in ${ctx.data.songs[t.host].title}.`;
    } },
  ];
  const rankHosts = (r) => [...r.list.reduce((m, t) => m.set(t.host, (m.get(t.host) || 0) + 1), new Map())]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);

  // The tile: the six most-teased songs, each a bar with the quote set inside it.
  function art(ctx) {
    const top = ctx.derived.teases().teased.slice(0, 6), max = top.length ? top[0].count : 1;
    return HUB.tileArt(top.flatMap((row, i) => {
      const y = 6 + i * 6.6, w = 12 + (row.count / max) * 92;
      return [['rect', { x: 8, y, width: w, height: 3.6, fill: 'var(--ground-fill)' }],
        ['rect', { x: 8 + w * 0.42, y, width: w * 0.16, height: 3.6, fill: i % 2 ? 'var(--segue)' : 'var(--return)' }]];
    }));
  }

  HUB.register({ id: 'teases', by: 'dommango', preview: true, order: 13, group: 'songs', title: 'Teases', does: 'The songs quoted inside other songs.',
    how: 'Pick a chart, then a song, for every time it was quoted and where.',
    art, tries, poster, mount });
})();
