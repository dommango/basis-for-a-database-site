// What a fingerprint shows: one small card, opened from a show's or a song's large fingerprint, with
// "What's this?" under it, or from Every show's legend. It closes when another night or song loads.
// The night's badge (core/night-badge.js) or the song's disc (core/song-disc.js) is drawn big, its
// parts numbered and named below, with that night's or song's own facts. The centre here is always the
// badge's own: setlist rarity for a night, how often it segued for a song.
(function () {
  const { el, svg, fmt } = HUB;
  const ASK = "What's this?";
  const ART = 200, CHIP = 10, OUT = ART / 2 + 12, BOX = 2 * (OUT + CHIP + 2);   // px: the drawing, a number, how far out it sits, the whole
  const TOP = -Math.PI / 2, TAU = 2 * Math.PI;
  const CLEAR = 0.35;   // radians kept between two numbers where the fingerprint allows it
  const ARCS_MIN = 8;   // the fewest places on the ring of songs a number can point at
  const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;

  const apart = (a, b) => { const d = Math.abs(a - b) % TAU; return Math.min(d, TAU - d); };
  // The first angle clear of those taken, else the one farthest from them; null when there is none to choose.
  function place(angles, taken) {
    const room = (a) => Math.min(TAU, ...taken.map((t) => apart(a, t)));
    if (!angles.length) return null;
    return angles.find((a) => room(a) >= CLEAR) ?? angles.reduce((a, b) => (room(b) > room(a) ? b : a));
  }
  // Where each part's number goes, the part with the fewest places first. `parts`: [name, angles] in that order.
  function spread(parts) {
    return parts.reduce((at, [name, angles]) => ({ ...at, [name]: place(angles, Object.values(at).filter((a) => a !== null)) }), {});
  }

  // Night f's numbers: an all-timer, a stop (between two songs if there is one, else the top), and the ring.
  function nightSpots(f) {
    const share = TAU / f.songs, each = Math.ceil(ARCS_MIN / f.songs);
    const stops = f.plays.flatMap((p, k) => (p.stop && k < f.songs - 1 ? [TOP + (k + 1) * share] : []));
    return spread([
      ['allTimer', f.plays.flatMap((p, k) => (p.allTimer ? [TOP + (k + 0.5) * share] : []))],
      ['stop', [...stops, TOP]],
      ['ring', Array.from({ length: f.songs * each }, (_, j) => TOP + ((j + 0.5) / each) * share)],
    ]);
  }
  // A song disc's numbers: its biggest year's bar, a change of drummer, and the ring between two years.
  function songSpots(L, { Y0, Y1, breaks }) {
    const years = Y1 - Y0 + 1, at = (y) => TOP + ((y - Y0) / years) * TAU;
    const big = L.bars.reduce((a, b) => (a && a.r1 >= b.r1 ? a : b), null);
    return { big, ...spread([
      ['bar', big ? [big.a] : []],
      ['drummer', breaks.map(at)],
      ['ring', Array.from({ length: years }, (_, k) => at(Y0 + k))],
    ]) };
  }

  // A number beside the drawing at `angle`, its line reaching in to radius `to`; in the middle without an angle.
  function chip(n, angle, to) {
    const c = BOX / 2, on = (r) => [c + r * Math.cos(angle), c + r * Math.sin(angle)];
    const [x, y] = angle == null ? [c, c] : on(OUT), [x1, y1] = angle == null ? [c, c] : on(to);
    return svg('g', { 'data-part': n }, [svg('line', { x1, y1, x2: x, y2: y }), svg('circle', { cx: x, cy: y, r: CHIP }),
      svg('text', { x, y, dy: '.35em', 'text-anchor': 'middle', text: String(n) })]);
  }

  // parts: { text, angle, to, centre }. A part with nowhere to point on this fingerprint has its words alone.
  function body(art, parts, facts) {
    const pointed = (p) => p.centre || p.angle != null;
    return [
      el('div', { class: 'fp-art', 'aria-hidden': 'true' }, [art, svg('svg', { width: BOX, height: BOX, viewBox: `0 0 ${BOX} ${BOX}` },
        parts.flatMap((p, i) => (pointed(p) ? [chip(i + 1, p.centre ? null : p.angle, p.to)] : [])))]),
      el('ol', { class: 'fp-parts', role: 'list' }, parts.map((p, i) => el('li', {}, [el('span', { class: 'fp-n num', 'aria-hidden': 'true', text: String(i + 1) }), el('span', { text: p.text })]))),
      el('ul', { class: 'fp-facts', role: 'list' }, facts.filter(Boolean).map((text) => el('li', { text }))),
    ];
  }

  let sheet = null;
  function close() { if (sheet) sheet.close(); }

  function open(title, nodes) {
    close();
    const x = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close },
      svg('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'aria-hidden': 'true' },
        svg('path', { d: 'M6 6l12 12M18 6L6 18' })));
    const mine = el('dialog', { class: 'fb-sheet fp-sheet', 'aria-labelledby': 'fp-title' },
      el('div', { class: 'fb-form' }, [el('div', { class: 'fb-head' }, [el('h2', { id: 'fp-title', text: title }), x]), ...nodes]));
    mine.addEventListener('click', (e) => { if (e.target === mine) mine.close(); });
    mine.addEventListener('close', () => { mine.remove(); if (sheet === mine) sheet = null; });
    sheet = mine;
    document.body.append(mine);
    mine.showModal();
  }

  function rareFact(ctx, f) {
    if (!f.rare) return null;
    const gap = HUB.everyShowPanel.gapLine(f.rare);
    return `${gap[0].toUpperCase()}${gap.slice(1)}: rarer than ${ctx.derived.rarity().rarerThan(f.rare)}% of scored nights`;
  }

  // Night s's card. by: what Every show fills its discs with at the moment, when it is not setlist rarity.
  function openShow(ctx, s, by = 'rarity') {
    const f = ctx.derived.fingerprints().of(s), at = nightSpots(f), R = ART / 2, edge = R * 0.89;
    const other = { rating: 'fan rating', era: 'drummer era' }[by];
    open(`${s.date}, ${s.venue.name}`, body(HUB.nightBadge.make(ctx, s, ART), [
      { text: 'The ring is the setlist, clockwise from the top. An unbroken stretch is songs played straight through.', angle: at.ring, to: edge },
      { text: 'A gap is where the band stopped.', angle: at.stop, to: R * 0.76 },
      { text: f.allTimers ? 'Blue is an all-timer.' : 'Blue is an all-timer. This night has none marked.', angle: at.allTimer, to: edge },
      { text: f.rare ? 'The centre is how rare the setlist was: grey (heavy rotation), purple, pink, orange, then amber (long gone).'
        : `The centre is how rare the setlist was. This night isn’t scored, so it stays grey: under ${ctx.derived.RARITY_MIN} songs played before, only one set, or not a counted show.`, centre: true },
    ], [
      `${plural(f.songs, 'song')}, ${fmt(f.segues)} segued into the next`,
      f.allTimers ? HUB.everyShowPanel.allTimerLine(ctx, s, true) : null,
      rareFact(ctx, f),
      other ? `You have Every show coloured by ${other}. Here the centre is setlist rarity, as it is everywhere else.` : null,
    ]));
  }

  function openSong(ctx, song) {
    const D = HUB.songDisc, scale = D.scale(ctx.derived), byYear = ctx.derived.songYearly().get(song) || new Map();
    const row = ctx.derived.songSegues().get(song), nights = ctx.derived.songNights().get(song), share = D.seguedShare(ctx, song);
    const L = D.layout(byYear, scale, ART), at = songSpots(L, scale);
    const drummers = ctx.derived.eras().filter((e) => e.drums !== 'guest drummers').map((e) => e.name.replace(/ era$/, ''));
    const shows = [...byYear.values()].reduce((a, n) => a + n, 0);
    open(ctx.data.songs[song].title, body(D.make(ctx, song, ART), [
      { text: `The ring is ${scale.Y0} to ${scale.Y1}, clockwise from the top. Each year gets a slice.`, angle: at.ring, to: L.rb },
      { text: 'A longer bar is a year they played it more. No bar, they didn’t play it.', angle: at.bar, to: at.big ? at.big.r1 + 2 : 0 },
      ...(scale.breaks.length ? [{ text: `A break in the ring is a new drummer: ${drummers.join(', then ')}.`, angle: at.drummer, to: L.rb }] : []),
      { text: share ? 'The centre is how often it ran straight into the next song: the deeper the blue, the more often.'
        : 'The centre is how often it ran straight into the next song: the deeper the blue, the more often. This one never has, so it stays grey.', centre: true },
    ], [
      at.big ? `Played at ${plural(shows, 'show')} across ${plural(byYear.size, 'year')}. Biggest year: ${at.big.year}, with ${fmt(byYear.get(at.big.year))}` : null,
      row ? `Segued out of ${fmt(row.segued)} of ${plural(row.plays, 'play')}, reprises included (${HUB.pct(share)})` : null,
      nights ? `First known setlist ${nights.debut.date}, latest ${nights.last.date}` : null,
    ]));
  }

  // A large fingerprint with "What's this?" under it, one button for both.
  const ask = (art, whose, onclick) => el('button', { type: 'button', class: 'fp-ask', 'aria-haspopup': 'dialog',
    'aria-label': `${ASK} The fingerprint for ${whose}`, onclick }, [art, el('span', { class: 'fp-ask-t', text: ASK })]);

  HUB.store.subscribe(['show', 'song'], close);

  HUB.fingerprintCard = Object.freeze({
    ASK, openShow, close, nightSpots, songSpots,
    night: (ctx, s) => ask(HUB.nightBadge.make(ctx, s, HUB.nightBadge.SIZE.header), s.date, () => openShow(ctx, s)),
    song: (ctx, song) => ask(HUB.songDisc.make(ctx, song, HUB.songDisc.SIZE.header), ctx.data.songs[song].title, () => openSong(ctx, song)),
  });
})();
