// Bisco Cracked's fact cards 8 to 12: whose drums, the rarest night, where, the white whale and
// the night missed. The same shape as biscuits-cracked-faces.js: (k, c, F, you) -> { figure, art, lines }.
(function () {
  const { el, fmt, clamp } = HUB;
  const { cv, piece, drawGlyph, drumHead, span, sweep, TAU } = HUB.crackedDraw;
  const ease = (p, a, b) => HUB.motion.easeOut(span(p, a, b));
  const { t, plural, word, nth, place, stats, line, fine, num, figure } = HUB.crackedParts;
  const MONO = (px) => `500 ${px}px "IBM Plex Mono", monospace`;
  const venueCache = new WeakMap();   // every placed venue the band has played, once per archive

  // The fan's nights per year, split by drummer era (-1 for none), for the strip of their years.
  function yearRows(F) {
    const by = new Map();
    for (const s of F.nights) {
      const e = HUB.eraOf(HUB.lineup.eras, s.date), k = e ? HUB.lineup.eras.indexOf(e) : -1, row = new Map(by.get(s.year) || []);
      by.set(s.year, row.set(k, (row.get(k) || 0) + 1));
    }
    return by;
  }

  // One bar per year from the fan's first to their last, as tall as that year's share of the busiest.
  function yearStrip(k, F, byYear) {
    const ys = F.nights.map((s) => s.year), y0 = Math.min(...ys), y1 = Math.max(...ys), G = HUB.fingerprintGlyph;
    // Building, the years come up left to right, one after another.
    return (g, w, hh, at = 1) => {
      const n = y1 - y0 + 1, bw = Math.min(22, (w - (n - 1) * 3) / n);
      const peak = Math.max(...[...byYear.values()].map((r) => [...r.values()].reduce((a, b) => a + b, 0)));
      for (let y = y0; y <= y1; y++) {
        const row = byYear.get(y), xx = (y - y0) * (bw + 3);
        if (!row) { g.fillStyle = k.P.rule; g.fillRect(xx, hh - 13, bw, 1); continue; }
        let yy = hh - 12;
        for (const [era, cnt] of [...row].sort((a, b) => a[0] - b[0])) {
          const bh = (cnt / peak) * (hh - 14) * ease(at, ((y - y0) / n) * 0.7, ((y - y0) / n) * 0.7 + 0.3);
          g.fillStyle = era < 0 ? k.P.ground : G.eraColour(k.P, era);
          g.fillRect(xx, yy - bh, bw, bh);
          yy -= bh;
        }
      }
      g.fillStyle = k.P.textMuted; g.font = MONO(10); g.textBaseline = 'alphabetic';
      g.textAlign = 'left'; g.fillText(String(y0), 0, hh - 1);
      if (y1 > y0) { g.textAlign = 'right'; g.fillText(String(y1), Math.min(w, (y1 - y0) * (bw + 3) + bw), hh - 1); }
    };
  }

  // A drum head's label in its slot: "NAME COUNT" in 11u capitals when it fits, else the name over the
  // count, the name stepping down to 8u until it fits too.
  const LABEL_GAP = 6;
  let measurer = null;
  function headLabel(q, room) {
    if (!measurer) measurer = document.createElement('canvas').getContext('2d');
    const wide = (s, size) => { measurer.font = MONO(size); return measurer.measureText(s).width; };
    const name = q.name.toUpperCase(), one = `${name} ${fmt(q.n)}`;
    if (wide(one, 11) <= room) return { size: 11, lines: [one] };
    let size = 11;
    while (size > 8 && wide(name, size) > room) size -= 0.5;
    return { size, lines: [name, fmt(q.n)] };
  }

  // A drum's label counts up with the headline, so the leading drummer's label and the big figure agree on every frame.
  function counted(label, n, p) {
    const to = fmt(n);
    return label.slice(0, label.length - to.length) + fmt(Math.round(n * ease(p, 0, 1)));
  }

  function drums(k, c, F) {
    const x = c.drums, G = HUB.fingerprintGlyph, eras = [...x.eras].sort((a, b) => b.n - a.n), top = eras[0], rest = eras.slice(1);
    const heads = [...eras.map((e) => ({ n: e.n, name: e.who, colour: G.eraColour(k.P, e.k) })),
      ...x.stretches.map((s) => ({ n: s.n, name: s.name, colour: k.P.return, hatched: true }))].slice(0, 4);
    const byYear = yearRows(F);
    return {
      figure: figure('num', fmt(top.n), `${word(top.n, 'night')} with ${top.who} on drums`),
      // Each drum is hit in turn: it lands with the spring's one overshoot, and its name comes with it.
      build: 1500,
      count: (p) => fmt(Math.round(top.n * ease(p, 0, 1))),
      art(w, hh, px) {
        const slot = w / heads.length, labels = heads.map((q) => headLabel(q, slot - LABEL_GAP)), labelH = labels.some((l) => l.lines.length > 1) ? 31 : 18;
        const stripH = 46, headH = hh - stripH - 8 - labelH, maxN = Math.max(...heads.map((q) => q.n));
        const R = Math.min(headH / 2, 76, slot / 2 - 4), hr = heads.map((q) => Math.max(14, R * Math.sqrt(q.n / maxN)));
        const hit = (p, i) => (p >= 1 ? 1 : HUB.motion.settle(Math.max(0, p * 1500 - i * 250)));
        return [cv(w, headH + labelH, px, (g, _w, _h, p) => {
          heads.forEach((q, i) => {
            const s = hit(p, i);
            if (i && hr[i] * s > 2) drumHead(g, slot * i + hr[i], headH - hr[i] * s, hr[i] * s, q.colour, q.hatched);
            g.globalAlpha = Math.min(1, s);
            g.fillStyle = k.P.textMuted; g.font = MONO(labels[i].size); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
            labels[i].lines.forEach((t, j) => g.fillText(j === labels[i].lines.length - 1 ? counted(t, q.n, p) : t, slot * i, headH + 14 + j * 13));
            g.globalAlpha = 1;
          });
        }), piece('head0', 0, headH - hr[0] * 2, hr[0] * 2, hr[0] * 2, px, (g, _w, _h, p) => {
          const s = Math.min(1, hit(p, 0));
          if (hr[0] * s > 2) drumHead(g, hr[0], hr[0] * (2 - s), hr[0] * s, heads[0].colour, heads[0].hatched);
        }),
        piece('years', 0, hh - stripH, w, stripH, px, yearStrip(k, F, byYear))];
      },
      lines: [rest.length ? line(...rest.flatMap((e, i) => [i ? ' · ' : '', num(fmt(e.n)), ` with ${e.who}`]), '.') : null,
        x.stretches.length ? line(...x.stretches.flatMap((s, i) => [i ? ' · ' : '', num(fmt(s.n)), ` ${s.name} ${word(s.n, 'night')}`]), '.') : null,
        x.peak ? fine(`Each bar is a year of yours. Busiest: ${x.peak.y}, ${plural(x.peak.n, 'night')}.`) : null],
    };
  }

  // The fan's nights left to right by date, each star as high as its setlist is rare; the rarest lit.
  // The sky is two layers: `stars`, every night (the piece a hand-off carries), and `hero`, the rarest night and
  // its date, which is never carried and so always lights.
  function sky(k, F, x, you, layer) {
    const rar = k.d.rarity(), stars = layer === 'stars';
    // Building, the nights come out left to right over the first 0.6, then the rarest lights.
    return (g, w, hh, at = 1) => {
      const t0 = HUB.datePos(F.nights[0].date), t1 = HUB.datePos(F.nights[F.nights.length - 1].date), years = Math.max(1e-6, t1 - t0);
      const X = (s) => 8 + (F.nights.length > 1 ? (HUB.datePos(s.date) - t0) / years : 0.5) * (w - 16), floor = hh - 10, top = Math.sqrt(x.avg);
      const edge = at >= 1 ? Infinity : 8 + span(at, 0, 0.6) * (w - 16), lit = ease(at, 0.6, 1);
      if (stars) {
      const Y = (s) => floor - 6 - (Math.sqrt(rar.of(s).avg) / top) * (floor - 24);
      g.strokeStyle = k.P.rule; g.lineWidth = 1; g.beginPath(); g.moveTo(0, floor + 0.5); g.lineTo(w, floor + 0.5); g.stroke();
      for (const s of F.nights) {
        if (X(s) > edge) continue;
        if (!rar.of(s)) { g.fillStyle = k.P.ground; g.beginPath(); g.arc(X(s), floor, 1.2, 0, TAU); g.fill(); continue; }
        if (s === x.show) continue;
        g.fillStyle = k.d.allTimersIn(s) ? k.P.segue : k.P.text; g.beginPath(); g.arc(X(s), Y(s), 1.8, 0, TAU); g.fill();
      }
      if (x.best && x.best.show !== x.show && rar.of(x.best.show) && X(x.best.show) <= edge) {
        g.strokeStyle = k.P.now; g.lineWidth = 1; g.beginPath(); g.arc(X(x.best.show), Y(x.best.show), 5.5, 0, TAU); g.stroke();
      }
      }
      if (stars || lit <= 0) return;
      const hx = X(x.show), hy = 18, right = hx > w - 96;
      g.shadowColor = you; g.shadowBlur = 14 * lit; g.fillStyle = you; g.beginPath(); g.arc(hx, hy, 5 * lit, 0, TAU); g.fill(); g.shadowBlur = 0;
      g.globalAlpha = lit;
      g.fillStyle = k.P.text; g.font = MONO(11); g.textBaseline = 'middle'; g.textAlign = right ? 'right' : 'left';
      g.fillText(x.show.date, hx + (right ? -11 : 11), hy + 0.5);
      g.globalAlpha = 1;
    };
  }

  function rarest(k, c, F, you) {
    const x = c.rarest, [n, suf] = nth(x.rank);
    return {
      figure: figure('nth', [n, suf], `rarest setlist of ${fmt(x.of)} scored`, `${x.show.date} · ${place(x.show)}`),
      build: 1000,
      art(w, hh, px) { return [piece('sky', 0, 0, w, hh, px, sky(k, F, x, you, 'stars')), cv(w, hh, px, sky(k, F, x, you, 'hero'))]; },
      lines: [x.best && x.best.show !== x.show ? line('Best rated: ', num(x.best.show.date), `, ${x.best.show.venue.name}. ${nth(x.best.rank).join('')} of ${fmt(x.best.of)}.`) : null,
        x.allTimers ? line(num(fmt(x.allTimers)), ` ${word(x.allTimers, 'all-timer')} on ${plural(x.allTimerNights, 'night')} of yours.`) : null,
        fine('Left to right is time. Higher is a rarer setlist. Blue nights hold an all-timer; the ring is your best rated.')],
    };
  }

  const venues = (k) => {
    if (!venueCache.has(k.D)) venueCache.set(k.D, [...new Set(k.d.countable().map((s) => s.venue))].filter((v) => v.lat != null));
    return venueCache.get(k.D);
  };

  // The basemap framed on the fan's own placed venues: their box grown by 36%, never under 30 projected units.
  function map(k, x, you) {
    let outlines = null;   // the two outline paths, read once: a build draws them every frame
    // Building, the band's ground comes up first, then the fan's route is drawn show to show and each room lights as it is reached.
    return (g, w, hh, p = 1) => {
      const M = HUB.tourMapBase, at = (v) => M.project(v.lon, v.lat), mine = x.placed.map((s) => at(s.venue));
      if (!mine.length) return;
      const ground = span(p, 0, 0.2), reach = p >= 1 ? mine.length : span(p, 0.15, 1) * (mine.length - 0.999), whole = Math.floor(reach), part = reach - whole;
      const xs = mine.map((p) => p[0]), ys = mine.map((p) => p[1]);
      const [ax, ay, bx, by] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const cx = (ax + bx) / 2, cy = (ay + by) / 2, bw = Math.max(30, (bx - ax) * 1.36), bh = Math.max(30 * hh / w, (by - ay) * 1.36), s = Math.min(w / bw, hh / bh);
      g.save();
      g.beginPath(); g.rect(0, 0, w, hh); g.clip();
      g.translate(w / 2, hh / 2); g.scale(s, s); g.translate(-cx, -cy);
      if (!outlines) { const o = M.outlines(); outlines = [new Path2D(o.countries), new Path2D(o.states)]; }
      g.globalAlpha = ground;
      g.strokeStyle = k.P.rule; g.lineWidth = 1 / s; g.stroke(outlines[0]); g.stroke(outlines[1]);
      g.fillStyle = k.P.ground; g.globalAlpha = 0.75 * ground;
      for (const v of venues(k)) { const [vx, vy] = at(v); g.beginPath(); g.arc(vx, vy, 1.2 / s, 0, TAU); g.fill(); }
      g.globalAlpha = 0.6; g.strokeStyle = you; g.lineWidth = 1 / s; g.lineJoin = 'round';
      g.beginPath();
      mine.forEach((q, j) => { if (j <= whole) (j ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); });
      if (whole + 1 < mine.length && part > 0) { const a = mine[whole], b = mine[whole + 1]; g.lineTo(a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part); }
      g.stroke();
      g.globalAlpha = 1; g.fillStyle = k.P.now; g.shadowColor = you; g.shadowBlur = 6;
      mine.forEach((q, j) => { if (j <= whole && p > 0.15) { g.beginPath(); g.arc(q[0], q[1], 2.4 / s, 0, TAU); g.fill(); } });
      g.restore();
    };
  }

  function where(k, c, F, you) {
    const x = c.where, far = x.miles >= 1, rooms = c.nights.rooms;
    return {
      figure: far ? figure('num', fmt(Math.round(x.miles)), 'miles, show to show') : figure('num', fmt(x.towns), word(x.towns, 'town')),
      // The miles count as the route is drawn.
      build: 2500,
      count: (p) => fmt(Math.round((far ? x.miles : x.towns) * span(p, 0.15, 1))),
      art(w, hh, px) { return [piece('map', 0, 0, w, hh, px, map(k, x, you))]; },
      lines: [stats(far ? [[x.states, word(x.states, 'state')], [x.towns, word(x.towns, 'town')], [rooms, word(rooms, 'room')]]
        : [[x.states, word(x.states, 'state')], [rooms, word(rooms, 'room')]]),
      fine('The line is your own route, one show to the next. The grey dots are everywhere the band has played.')],
    };
  }

  function whale(k, c, F, you) {
    const x = c.whale, N = k.D.shows.length;
    const played = k.d.countable().filter((s) => s.tracks.some((tr) => tr.song === x.song));
    return {
      figure: figure('word', k.T(x.song), `${x.expected.toFixed(1)} catches expected at your shows. None yet.`),
      build: 2000,
      art(w, hh, px) {
        const y = Math.round(hh * 0.56), X = (i) => 2 + (i / N) * (w - 4), lift = clamp(hh / 130, 1, 2.4);
        // Building, the spouts blow left to right through the band's years over the first 0.75, then the fan's nights surface below.
        return [cv(w, hh, px, (g, _w, _h, p) => {
          const edge = p >= 1 ? Infinity : span(p, 0, 0.75) * w, under = ease(p, 0.7, 1);
          g.strokeStyle = k.P.text; g.lineWidth = 1.1; g.globalAlpha = 0.8;
          for (const s of played) {
            const sx = X(s.i), up = p >= 1 ? 1 : HUB.clamp((edge - sx) / 24, 0, 1);
            if (up <= 0) continue;
            g.beginPath(); g.moveTo(sx, y - 2); g.quadraticCurveTo(sx + 2, y - 30 * lift * up, sx + 6 * up, y - 14 * lift * up); g.stroke();
          }
          g.globalAlpha = under; g.fillStyle = you;
          for (const s of F.nights) { g.beginPath(); g.arc(X(s.i), y + 14 * lift, 2.4, 0, TAU); g.fill(); }
          g.globalAlpha = 1;
          g.fillStyle = k.P.textMuted; g.font = MONO(10); g.textBaseline = 'alphabetic';
          g.textAlign = 'left'; g.fillText(String(k.D.shows[0].year), 0, y + 14 * lift + 24);
          g.textAlign = 'right'; g.fillText(String(k.D.shows[N - 1].year), w, y + 14 * lift + 24);
        }), piece('line', 0, y - 3, w, 6, px, (g) => {
          g.strokeStyle = k.P.text; g.lineWidth = 1.2; g.beginPath();
          for (let xx = 0; xx <= w; xx += 3) g[xx ? 'lineTo' : 'moveTo'](xx, 3 + Math.sin(xx / 9) * 1.6);
          g.stroke();
        })];
      },
      lines: [x.next ? line('Next chance: ', num(x.next.date), `, ${[x.next.venue, x.next.city, x.next.state].filter(Boolean).join(', ')}.`) : null,
        fine('Each spout is a night the band played it. The dots under the water are your nights.')],
    };
  }

  function missed(k, c) {
    const x = c.missed, both = [x.songs ? plural(x.songs, 'song') : null, x.segues ? plural(x.segues, 'segue') : null].filter(Boolean).join(' and ');
    const open = (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      HUB.hub.openShow(x.like.i);
    };
    return {
      figure: figure('word', x.show.date, place(x.show)),
      build: 1500,
      art(w, hh, px) {
        const R = Math.min(w / 4 - 10, (hh - 22) / 2), cy = (hh - 22) / 2;
        // Yours is swept in clockwise and the one you missed anticlockwise, at once: each the other's reflection.
        const glyph = (key, s, cx, back) => piece(key, cx - R - 2, cy - R - 2, R * 2 + 4, R * 2 + 4, px,
          (g, _w, _h, p) => sweep(g, R + 2, R + 2, R + 4, ease(p, 0, 0.85), () => drawGlyph(g, k, s, R + 2, R + 2, R), back));
        const lab = (text, left) => el('span', { class: 'ck-lab', text, 'data-in': '0.8,1', style: { left: `calc(var(--u) * ${left})`, width: `calc(var(--u) * ${w / 2})` } });
        return [glyph('mine', x.like, w / 4, false), glyph('theirs', x.show, (3 * w) / 4, true), el('i', { class: 'ck-axis', 'data-carry': 'axis' }),
          lab(`yours · ${x.like.date}`, 0), lab(`missed · ${x.show.date}`, w / 2)];
      },
      lines: [line('It reads most like your ', num(x.like.date), both ? `: ${both} in common.` : '.'),
        el('a', { class: 'ck-link', href: '#one-show-' + k.D.showKey[x.like.i], text: 'Open that show →', onclick: open })],
    };
  }

  HUB.crackedFacesLate = Object.freeze({ drums, rarest, where, whale, missed });
})();
