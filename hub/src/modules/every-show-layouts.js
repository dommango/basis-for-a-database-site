// Six flat walls for the same 1,966 nights: by date, by rating, by best tape, by place, by day of year,
// and by look-alikes. (Every show opens on the clock in the mark's solid, every-show-3d.js, which took the
// place of the old by-year wall.) Each layout returns { H, x, y (Float32Array by show index), r, pitch, labels, tiles }.
(function () {
  const TILES = {
    AK: [0, 0], ME: [11, 0], WI: [5, 1], VT: [9, 1], NH: [10, 1],
    WA: [0, 2], ID: [1, 2], MT: [2, 2], ND: [3, 2], MN: [4, 2], IL: [5, 2], MI: [6, 2], NY: [8, 2], MA: [9, 2],
    OR: [0, 3], NV: [1, 3], WY: [2, 3], SD: [3, 3], IA: [4, 3], IN: [5, 3], OH: [6, 3], PA: [7, 3], NJ: [8, 3], CT: [9, 3], RI: [10, 3],
    CA: [0, 4], UT: [1, 4], CO: [2, 4], NE: [3, 4], MO: [4, 4], KY: [5, 4], WV: [6, 4], VA: [7, 4], MD: [8, 4], DE: [9, 4],
    AZ: [1, 5], NM: [2, 5], KS: [3, 5], AR: [4, 5], TN: [5, 5], NC: [6, 5], SC: [7, 5], DC: [8, 5],
    OK: [3, 6], LA: [4, 6], MS: [5, 6], AL: [6, 6], GA: [7, 6],
    HI: [0, 7], TX: [3, 7], FL: [8, 7],
    BC: [0, -1], ON: [7, -1],
  };
  // Overseas shows have no state; place them by city (hand-made list, see About the data).
  const ABROAD = { 'Puerto Morelos': 'MEX', Tulum: 'MEX', 'Carretera Uvero Alto': 'DOM', 'Punta Cana': 'DOM', 'Runaway Bay': 'JAM',
    Amsterdam: 'NLD', Reykjavik: 'ISL', Asagiri: 'JPN', Naeba: 'JPN', London: 'GBR', Glasgow: 'GBR', Berlin: 'DEU',
    Copenhagen: 'DNK', 'Malmö': 'SWE' };
  const STRIP = ['MEX', 'DOM', 'JAM', 'NLD', 'ISL', 'GBR', 'JPN', 'DEU', 'DNK', 'SWE', '?'];

  function placeKey(s) {
    const st = s.venue.state;
    if (TILES[st]) return st;
    if (st === 'Baja California Sur') return 'MEX';
    return ABROAD[s.venue.city] || '?';
  }

  // Stack a group of shows into a block of `per` columns starting at (x0, yBottom), growing upward.
  function stack(list, x0, yBottom, per, pitch, X, Y) {
    list.forEach((s, k) => {
      X[s.i] = x0 + (k % per) * pitch + pitch / 2;
      Y[s.i] = yBottom - Math.floor(k / per) * pitch - pitch / 2;
    });
  }
  // Grid-pack a group into a square cell, filling rows top to bottom.
  function pack(list, x0, y0, side, pitch, X, Y) {
    list.forEach((s, k) => {
      X[s.i] = x0 + (k % side) * pitch + pitch / 2;
      Y[s.i] = y0 + Math.floor(k / side) * pitch + pitch / 2;
    });
  }
  function rating(shows, W) {
    const bins = 31, n = bins + 2; // a "no votes" column, a gap, then 2.0..5.0
    const colW = W / n, groups = Array.from({ length: bins + 1 }, () => []);
    for (const s of shows) {
      if (!s.countable || !s.votes) groups[0].push(s);
      else groups[1 + HUB.clamp(Math.round((s.cal - 2) * 10), 0, bins - 1)].push(s);
    }
    const maxN = Math.max(...groups.map((g) => g.length));
    let per = 1;
    while (per < 12 && Math.ceil(maxN / per) * ((colW * 0.86) / per) > 460) per++;
    const pitch = (colW * 0.86) / per;
    const H = Math.ceil(Math.ceil(maxN / per) * pitch + 34);
    const X = new Float32Array(shows.length), Y = new Float32Array(shows.length);
    groups.forEach((g, gi) => {
      const col = gi === 0 ? 0 : gi + 1;
      stack(g.sort((a, b) => a.i - b.i), col * colW + (colW - per * pitch) / 2, H - 26, per, pitch, X, Y);
    });
    const labels = [{ x: colW / 2, y: H - 8, text: 'none', align: 'center' }];
    for (let v = 2; v <= 5.001; v += 0.5) labels.push({ x: (2 + Math.round((v - 2) * 10) + 0.5) * colW, y: H - 8, text: v.toFixed(1), align: 'center' });
    return { H, x: X, y: Y, r: pitch * 0.38, pitch, labels, tiles: [] };
  }

  // By the best relisten rating of the night's tapes, in half points from 5 (and under) to 10, with
  // nights with no rated tape matched in a column of their own. The most-taped nights sit at the foot of each column.
  function tapes(shows, W) {
    const bins = 11, n = bins + 2;
    const colW = W / n, groups = Array.from({ length: bins + 1 }, () => []);
    for (const s of shows) {
      if (!s.bestTape) groups[0].push(s);
      else groups[1 + HUB.clamp(Math.round((s.bestTape - 5) * 2), 0, bins - 1)].push(s);
    }
    const maxN = Math.max(...groups.map((g) => g.length));
    let per = 1;
    while (per < 12 && Math.ceil(maxN / per) * ((colW * 0.86) / per) > 460) per++;
    const pitch = (colW * 0.86) / per;
    const H = Math.ceil(Math.ceil(maxN / per) * pitch + 34);
    const X = new Float32Array(shows.length), Y = new Float32Array(shows.length);
    groups.forEach((g, gi) => {
      const col = gi === 0 ? 0 : gi + 1;
      stack(g.sort((a, b) => b.tapes - a.tapes || a.i - b.i), col * colW + (colW - per * pitch) / 2, H - 26, per, pitch, X, Y);
    });
    const labels = [{ x: colW / 2, y: H - 8, text: 'none', align: 'center' }];
    for (let v = 5; v <= 10; v++) labels.push({ x: (2 + (v - 5) * 2 + 0.5) * colW, y: H - 8, text: v === 5 ? '≤5' : String(v), align: 'center' });
    return { H, x: X, y: Y, r: pitch * 0.38, pitch, labels, tiles: [] };
  }

  function place(shows, W) {
    const cols = 12, tile = W / cols, gap = Math.max(2, tile * 0.06);
    const groups = new Map();
    for (const s of shows) { const k = placeKey(s); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
    const maxN = Math.max(...[...groups.values()].map((g) => g.length));
    const side = Math.ceil(Math.sqrt(maxN)), inner = tile - gap * 2 - 4, pitch = inner / side;
    const top = tile; // one row above the grid for Canada
    const stripY = top + 8 * tile + 18;
    const H = Math.ceil(stripY + tile + 8);
    const X = new Float32Array(shows.length), Y = new Float32Array(shows.length), tiles = [], labels = [];
    for (const [k, list] of groups) {
      let tx, ty;
      if (TILES[k]) { tx = TILES[k][0] * tile; ty = top + TILES[k][1] * tile; }
      else { tx = (STRIP.indexOf(k) % cols) * tile; ty = stripY; }
      tiles.push({ x: tx + gap, y: ty + gap, w: tile - gap * 2, h: tile - gap * 2, label: k, n: list.length });
      pack(list.sort((a, b) => a.i - b.i), tx + gap + 2, ty + gap + 2, side, pitch, X, Y);
    }
    labels.push({ x: 0, y: stripY - 6, text: 'OUTSIDE THE US AND CANADA', align: 'left' });
    return { H, x: X, y: Y, r: pitch * 0.38, pitch, labels, tiles };
  }

  function day(shows, W) {
    const lab = Math.max(28, W * 0.04), cellW = (W - lab) / 31;
    const groups = new Map();
    for (const s of shows) { const k = s.date.slice(5); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
    const maxN = Math.max(...[...groups.values()].map((g) => g.length));
    const side = Math.ceil(Math.sqrt(maxN)), pitch = (cellW * 0.9) / side, cellH = side * pitch + Math.max(3, cellW * 0.1);
    const top = 18, H = Math.ceil(top + 12 * cellH + 4);
    const X = new Float32Array(shows.length), Y = new Float32Array(shows.length);
    for (const [k, list] of groups) {
      const m = +k.slice(0, 2) - 1, d = +k.slice(3) - 1;
      pack(list.sort((a, b) => a.i - b.i), lab + d * cellW, top + m * cellH, side, pitch, X, Y);
    }
    const labels = 'JFMAMJJASOND'.split('').map((c, m) => ({ x: 0, y: top + m * cellH + cellH / 2 + 4, text: c, align: 'left' }));
    for (const d of [1, 10, 20, 31]) labels.push({ x: lab + (d - 0.5) * cellW, y: 11, text: String(d), align: 'center' });
    return { H, x: X, y: Y, r: pitch * 0.38, pitch, labels, tiles: [] };
  }

  // The two walls, where a night is big enough to read its fingerprint: rows of nights, a band per group,
  // each band on a new row with its name in the gutter. The cell shrinks until the wall fits the height it
  // is given, never below WALL_MIN, so a phone scrolls rather than draws specks.
  const WALL_MAX = 30, WALL_MIN = 14, WALL_STEP = 0.5, GUTTER = 44;

  // bands: [{ label, items }], items shows; a null item leaves its cell empty.
  function rows(bands, n, W, pitch) {
    const cols = Math.max(1, Math.floor((W - GUTTER) / pitch)), X = new Float32Array(n), Y = new Float32Array(n), labels = [];
    let row = 0;
    for (const band of bands) {
      labels.push({ x: 2, y: (row + 0.5) * pitch + 4, text: band.label, align: 'left' });
      let c = 0;
      for (const s of band.items) {
        if (s === null) { c++; continue; }
        if (c >= cols) { c = 0; row++; }
        X[s.i] = GUTTER + (c + 0.5) * pitch; Y[s.i] = (row + 0.5) * pitch;
        c++;
      }
      row++;
    }
    return { cols, x: X, y: Y, labels, H: row * pitch };
  }

  function wall(bands, n, W, height) {
    let pitch = WALL_MAX, at = rows(bands, n, W, pitch);
    while (at.H > height && pitch > WALL_MIN) {
      pitch -= WALL_STEP;
      at = rows(bands, n, W, pitch);
    }
    const span = at.cols * pitch;
    return { ...at, pitch, r: pitch * 0.44, tiles: [], col: (s) => Math.min(31, Math.floor((32 * (at.x[s.i] - GUTTER)) / span)) };
  }

  // By date: a band of rows per year, the year in the gutter.
  function date(shows, W, range, eras, stretches, fp, height) {
    const years = [];
    for (const s of shows) {
      const last = years[years.length - 1];
      if (last && last.year === s.year) last.items.push(s);
      else years.push({ year: s.year, label: String(s.year), items: [s] });
    }
    return wall(years, shows.length, W, height);
  }

  // By look-alikes (fp: derived.fingerprints()): the families biggest first, run together with an empty
  // cell between two and a shaded strip under each row a family covers; then the nights like no other;
  // then the nights with no setlist to compare.
  function alike(shows, W, range, eras, stretches, fp, height) {
    const families = fp.families(), fams = families.filter((fam) => fam.length > 1).map((fam) => fam.map((f) => f.show));
    const alone = families.filter((fam) => fam.length === 1).map((fam) => fam[0].show);
    const placed = new Set(families.flat().map((f) => f.show.i));
    const L = wall([{ label: 'alike', items: fams.flatMap((fam, k) => (k ? [null, ...fam] : fam)) },
      { label: 'alone', items: alone }, { label: 'none', items: shows.filter((s) => !placed.has(s.i)) }], shows.length, W, height);
    const tiles = fams.flatMap((fam) => {
      const at = new Map();
      for (const s of fam) {
        const y = L.y[s.i], x = L.x[s.i], r = at.get(y);
        at.set(y, r ? [Math.min(r[0], x), Math.max(r[1], x)] : [x, x]);
      }
      return [...at].map(([y, [x0, x1]]) => ({ x: x0 - L.pitch / 2, y: y - L.pitch / 2, w: x1 - x0 + L.pitch, h: L.pitch, label: '' }));
    });
    return { ...L, tiles };
  }

  HUB.dotLayouts = Object.freeze({ date, rating, tapes, place, day, alike,
    NAMES: ['date', 'rating', 'tapes', 'place', 'day', 'alike'], TILES, STRIP, placeKey });
})();
