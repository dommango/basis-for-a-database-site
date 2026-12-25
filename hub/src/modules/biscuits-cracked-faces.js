// Bisco Cracked's fact cards 1 to 7 (8 to 12 are in biscuits-cracked-faces-late.js): what each card
// says and draws, from HUB.crackedFacts only. Each face is (k, c, F, you) -> { figure, art(w, h, px) -> nodes,
// lines }, where k is the archive kit { D, d, P, T }, c the fan's cards, F the whole facts and you their colour.
// The art box is w by h u; pieces a hand-off carries sit on their own canvas, tagged data-carry.
(function () {
  const { el, fmt, clamp } = HUB;
  const { cv, piece, drawField, field, drawGlyph, drawMark, dayCircle, span, sweep, litAt, TAU } = HUB.crackedDraw;
  const ease = (p, a, b) => HUB.motion.easeOut(span(p, a, b));
  const { h, t, plural, word, place, stats, line, fine, eyebrow, num, chain, bars, figure } = HUB.crackedParts;

  function nights(k, c, F, you) {
    const n = c.nights, lit = new Set(F.nights.map((s) => s.i)), first = F.nights[0].i;
    const share = (n.share * 100).toFixed(n.share < 0.01 ? 2 : 1);
    const of = F.year == null ? 'they have played' : 'of ' + F.year;
    return {
      figure: figure('num', fmt(n.nights), `${word(n.nights, 'night')} in the room`),
      // Every show the band has played spirals out, then the fan's nights light in date order; the figure counts the lit ones.
      build: 2000,
      count: (at) => fmt(litAt(n.nights, at)),
      art(w, hh, px) {
        const size = Math.min(w, hh), x0 = (w - size) / 2, y0 = (hh - size) / 2, p = field(k.D)[first], r = Math.max(0.9, size / 250) * 2.3;
        return [cv(w, hh, px, (g, _w, _h, at) => drawField(g, k.D, x0, y0, size, lit, { dim: k.P.groundFill, dimAlpha: 0.5, lit: k.P.now, glow: you }, at)),
          piece('first-dot', x0 + p.u * size - 8, y0 + p.v * size - 8, 16, 16, px, (g, _w, _h, at) => {
            const q = ease(at, 0.5, 0.65);   // the ring closes in on the first night as it lights
            if (q <= 0) return;
            g.fillStyle = k.P.now; g.beginPath(); g.arc(8, 8, r, 0, TAU); g.fill();
            g.globalAlpha = q; g.strokeStyle = you; g.lineWidth = 1.5; g.beginPath(); g.arc(8, 8, Math.min(7.2, (r + 3.5) * (2 - q)), 0, TAU); g.stroke();
          })];
      },
      lines: [stats([[n.rooms, word(n.rooms, 'room')], [n.towns, word(n.towns, 'town')], [n.years, word(n.years, 'year')]]),
        fine(`${share}% of the ${fmt(n.of)} shows ${of}.${n.drummer ? ` All with ${n.drummer.who} on drums.` : ''} The ringed dot is your first.`)],
    };
  }

  function first(k, c) {
    const s = c.first.show, f = k.d.fingerprints().of(s);
    return {
      figure: figure('word', s.date, place(s)),
      // The ring is the setlist, clockwise: when no hand-off carried it in, it is swept in song by song.
      build: 1000,
      art(w, hh, px) {
        const R = Math.min(w / 2, hh / 2, 110) - 2;
        return [piece('glyph', w / 2 - R - 2, hh / 2 - R - 2, R * 2 + 4, R * 2 + 4, px,
          (g, _w, _h, at) => sweep(g, R + 2, R + 2, R + 4, ease(at, 0, 1), () => drawGlyph(g, k, s, R + 2, R + 2, R)))];
      },
      lines: f.songs
        ? [stats([[f.songs, word(f.songs, 'song')], [f.segues, word(f.segues, 'segue')], [f.allTimers, word(f.allTimers, 'all-timer')]]),
          line('It opened with ', num(k.T(s.tracks[0].song)), '.'),
          fine('The ring is the setlist, clockwise. It breaks where the band stopped and runs unbroken through a segue.')]
        : [fine('No setlist in the archive for this night.')],
    };
  }

  // Columns of day circles: all of them up to 4, then 4 to 8, 6 to 18, 8 to 32, else 10.
  const dayCols = (n) => (n <= 4 ? n : n <= 8 ? 4 : n <= 18 ? 6 : n <= 32 ? 8 : 10);

  function hours(k, c, F, you) {
    const x = c.hours, figureText = x.hours < 10 ? x.hours.toFixed(1) : String(Math.round(x.hours));
    const count = Math.max(1, Math.ceil(x.days - 1e-9)), cols = dayCols(count), rows = Math.ceil(count / cols);
    return {
      figure: figure('num', figureText, 'hours of music'),
      // The days fill one after another like clocks, as the hours count.
      build: 1500,
      count: (p) => (x.hours < 10 ? (x.hours * ease(p, 0, 1)).toFixed(1) : String(Math.round(x.hours * ease(p, 0, 1)))),
      art(w, hh, px) {
        const r = Math.min(w / (2.5 * cols - 0.5), hh / (2.5 * rows - 0.5), 34), step = r * 2.5, y0 = (hh - (rows * step - r * 0.5)) / 2;
        const at = (i) => [r + (i % cols) * step, y0 + r + Math.floor(i / cols) * step], part = (i, p) => clamp(x.days * ease(p, 0, 1) - i, 0, 1);
        return [cv(w, hh, px, (g, _w, _h, p) => { for (let i = 1; i < count; i++) dayCircle(g, k.P, ...at(i), r, part(i, p), you); }),
          piece('day0', at(0)[0] - r, at(0)[1] - r, r * 2, r * 2, px, (g, _w, _h, p) => dayCircle(g, k.P, r, r, r, part(0, p), you))];
      },
      lines: [x.take ? h('div', 'ck-box', [eyebrow('The longest take you heard'), t('p', 'ck-title', k.T(x.take.song)),
        bars([[`${HUB.mmss(x.take.secs)} · ${x.take.show.date}`, x.take.secs, true],
          [`a typical song at your shows · ${HUB.mmss(x.typical)}`, x.typical, false]], x.take.secs)]) : null,
      fine(`One circle is one day. ${fmt(x.timed)} of your ${fmt(x.tracks)} songs have a length in the archive.`)],
    };
  }

  function songs(k, c, F, you) {
    const x = c.songs, f = x.follows, top = x.top;
    return {
      figure: f ? figure('word', k.T(f.song), `follows you: ${plural(f.n, 'night')}, where the band's own rate says ${f.expected.toFixed(1)}`)
        : figure('word', k.T(top[0].song), `your most heard: ${plural(top[0].n, 'night')}`),
      art(w, hh, px) {
        const R = Math.min(hh / 2, 62), rs = top.map((s) => Math.max(15, R * Math.sqrt(s.n / top[0].n))), lap = 6;
        const total = rs.reduce((a, r) => a + r * 2, 0) - (rs.length - 1) * lap, sc = Math.min(1, w / total), base = hh / 2 + R * sc;
        let x0 = 0;
        const at = rs.map((r0) => { const r = r0 * sc, p = [x0 + r, base - r, r]; x0 += r * 2 - lap * sc; return p; });
        // A disc grows up from the line the row stands on, q of its size; its count comes once it is nearly whole.
        const disc = (g, cx, cy, r0, i, q = 1) => {
          const r = r0 * q;
          if (r <= 0) return;
          g.globalAlpha = 1 - i * 0.14; g.fillStyle = you; g.beginPath(); g.arc(cx, cy + r0 - r, r, 0, TAU); g.fill(); g.globalAlpha = 1;
          if (q < 0.85) return;
          g.fillStyle = k.P.surface; g.font = `700 ${Math.max(10, r * 0.7)}px Unbounded, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(String(top[i].n), cx, cy + r0 - r + r * 0.04);
        };
        // Right to left, so the biggest disc lies on top. Building, they come left to right, a fifth of the build apart.
        const grown = (p, i) => ease(p, i * 0.18, i * 0.18 + 0.28);
        return [cv(w, hh, px, (g, _w, _h, p) => { for (let i = at.length - 1; i >= 1; i--) disc(g, ...at[i], i, grown(p, i)); }),
          piece('disc0', at[0][0] - at[0][2], at[0][1] - at[0][2], at[0][2] * 2, at[0][2] * 2, px, (g, _w, _h, p) => disc(g, at[0][2], at[0][2], at[0][2], 0, grown(p, 0)))];
      },
      build: 1250,
      lines: [eyebrow(f ? 'Your most heard' : 'Then'), chain((f ? top : top.slice(1)).map((s) => `${k.T(s.song)} ${s.n}`), '·'),
        fine(`${fmt(x.songs)} different songs in all.`)],
    };
  }

  // The longest unbroken run as a conga line: circles on a wave, joined by the segue line. Past nine
  // songs it takes two rows, the second coming back right to left.
  function conga(k, run, you) {
    const two = run.length > 9, per = two ? Math.ceil(run.length / 2) : run.length;
    return (g, w, hh, at = 1) => {
      const rows = two ? [run.slice(0, per), run.slice(per)] : [run], rowH = hh / rows.length, pts = [];
      rows.forEach((row, ri) => {
        const rs = row.map((tr) => clamp(Math.sqrt(tr.secs || 240) / 2.6, 7, 17)), gap = 5;
        const sc = Math.min(1.7, (w - 4) / rs.reduce((a, r) => a + r * 2 + gap, 0), (rowH - 8) / 60);
        let x0 = 2;
        const placed = rs.map((r0, i) => {
          const r = r0 * sc, p = { x: x0 + r, y: rowH * ri + rowH / 2 + Math.sin(i * 1.25) * (rowH / 2 - 18 * sc - 2), r };
          x0 += r * 2 + gap * sc;
          return p;
        });
        pts.push(...(ri % 2 ? placed.map((p) => ({ ...p, x: w - p.x })) : placed));
      });
      // Building, the segue line runs from the first song to the last and each dancer joins as it reaches them.
      const reach = at >= 1 ? pts.length : at * (pts.length - 0.5), whole = Math.floor(reach), part = reach - whole;
      g.strokeStyle = k.P.segue; g.lineWidth = 2; g.lineJoin = 'round';
      g.beginPath();
      pts.forEach((p, i) => { if (i < whole || i === 0) (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); });
      if (whole >= 1 && whole < pts.length) { const a = pts[whole - 1], b = pts[whole]; g.lineTo(a.x + (b.x - a.x) * part, a.y + (b.y - a.y) * part); }
      g.stroke();
      pts.forEach((p0, i) => {
        if (i > whole) return;
        const p = i === whole ? { ...p0, r: p0.r * HUB.motion.easeOut(Math.min(1, part * 2)) } : p0;
        if (i === whole && (whole >= pts.length || p.r <= 0.5)) return;
        g.fillStyle = k.P.surface; g.beginPath(); g.arc(p.x, p.y, p.r, 0, TAU); g.fill();
        g.fillStyle = you; g.globalAlpha = 0.18; g.fill(); g.globalAlpha = 1;
        g.strokeStyle = you; g.lineWidth = 2; g.stroke();
        g.fillStyle = k.P.text; g.font = `500 ${Math.max(8, p.r * 0.9)}px "IBM Plex Mono", monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(i + 1), p.x, p.y + 0.5);
      });
    };
  }

  function segues(k, c, F, you) {
    const x = c.segues, run = x.chain.show.tracks.slice(x.chain.k0, x.chain.k0 + x.chain.len);
    return {
      figure: figure('num', fmt(x.segues), word(x.segues, 'segue')),
      build: 2000,
      count: (p) => fmt(Math.round(x.segues * ease(p, 0, 1))),
      art(w, hh, px) { return [piece('conga', 0, 0, w, hh, px, conga(k, run, you))]; },
      lines: [x.share ? line(num(HUB.pct(x.share.mine)), ' of your songs ran into the next one. Band-wide it is ', num(HUB.pct(x.share.band)), '.') : null,
        eyebrow(`Your longest unbroken run · ${x.chain.show.date}`), chain(x.chain.songs.map(k.T), '>'),
        fine(`${plural(x.chain.len, 'song')} without a stop. ${fmt(x.once)} of your segues happened only that once.`)],
    };
  }

  function bustOuts(k, c, F, you) {
    const x = c.bustOuts, max = x.busts[0].len, more = fine('');
    // The flat line of the setlists played without the song, then the beat where it came back.
    // Row i of n building: the flat line runs out for as long as the song was gone, then the beat lands.
    const pulse = (len, i, n) => (g, w, hh, at = 1) => {
      const q = at >= 1 ? 1 : span(at, (i / n) * 0.6, (i / n) * 0.6 + 0.4);
      if (q <= 0) return;
      const xx = 4 + (len / max) * (w - 52), y = hh - 7;
      if (q < 1) { g.beginPath(); g.rect(0, 0, (xx + 44) * q, hh); g.clip(); }
      g.strokeStyle = k.P.ground; g.lineWidth = 1.2; g.setLineDash([4, 4]);
      g.beginPath(); g.moveTo(0, y); g.lineTo(xx, y); g.stroke(); g.setLineDash([]);
      g.strokeStyle = you; g.lineWidth = 2; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(xx, y); g.lineTo(xx + 5, y - 14); g.lineTo(xx + 11, y + 5); g.lineTo(xx + 16, y - 7); g.lineTo(xx + 21, y); g.lineTo(xx + 44, y); g.stroke();
    };
    return {
      figure: figure('num', fmt(x.count), `${word(x.count, 'bust-out')} caught`),
      build: 1750,
      count: (p) => fmt(Math.round(x.count * ease(p, 0, 1))),
      art(w, hh, px) {
        const rows = x.busts.slice(0, Math.max(1, Math.min(5, Math.floor(hh / 52)))), rowH = Math.min(66, hh / rows.length);
        more.textContent = (x.count > rows.length ? `And ${fmt(x.count - rows.length)} more. ` : '') + 'The flat line is the setlists the band played without the song.';
        return [h('div', 'ck-rows', rows.map((b, i) => {
          const canvas = cv(w, 22, px, pulse(b.len, i, rows.length), 'ck-pulse');
          if (!i) canvas.dataset.carry = 'pulse0';
          const head = h('div', 'ck-row-h', [t('span', '', k.T(b.song)), t('em', '', `${fmt(b.len)} setlists · ${b.show.date}`)]);
          head.dataset.in = `${((i / rows.length) * 0.6).toFixed(3)},${((i / rows.length) * 0.6 + 0.2).toFixed(3)}`;
          return el('div', { class: 'ck-row', style: { height: `calc(var(--u) * ${rowH})` } }, [head, canvas]);
        }))];
      },
      lines: [more],
    };
  }

  function versions(k, c, F, you) {
    const x = c.versions, open = x.leftOpen[0];
    const cols = [[x.inverted, 'inverted', { flipY: true }], [x.dyslexic, 'dyslexic', { flipX: true }], [x.unfinished, 'unfinished', { open: 1 }]];
    return {
      figure: h('div', 'ck-figure', stats(cols.map(([n, lab]) => [n, lab]), 'three')),
      art(w, hh, px) {
        const col = (w - 24) / 3, size = Math.min(col - 6, hh - 4);
        // Each mark starts upright and whole, then turns into its version, a quarter of the build apart. A mark with nothing to count does not turn.
        return cols.map(([n, , o], i) => piece('mark' + i, i * (col + 12), (hh - size) / 2, size, size, px,
          (g, _w, _h, p) => drawMark(g, size / 2, size / 2, size, { ...o, you, fill: n ? k.P.text : k.P.groundFill, alpha: n ? 1 : 0.5,
            turn: n ? HUB.motion.easeInOut(span(p, i * 0.25, i * 0.25 + 0.5)) : 1 })));
      },
      build: 1500,
      lines: [open ? line(num(k.T(open.song)), `: you heard it left unfinished on ${open.from.date}. It was finished ${plural(open.days, 'day')} later, on a night you missed.`) : null,
        x.closed ? line(`${plural(x.closed, 'song')} you heard left unfinished, then finished.`) : null,
        fine('The archive marks each play. Upside down is inverted, mirrored is dyslexic, the missing piece is a song left unfinished.')],
    };
  }

  HUB.crackedFacesEarly = Object.freeze({ nights, first, hours, songs, segues, bustOuts, versions });
})();
