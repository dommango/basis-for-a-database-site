// The mark as a solid: the unit ball cut front to back by the mark's channel (core/mark.js), so a face-on
// view is the mark itself. Every counted night gets an equal share of it: each piece is filled with
// evenly spread places, one per night, and an arrangement only decides which night takes which place.
// The pieces are the band's eras, cut where the lineup changed: top right 1995 to the Triscuits, bottom
// right the Triscuits to Sammy's last night, left Allen's first night on; the three nights with guest
// drummers between stand in the bottom channel. Coordinates: u right, v down (as the mark is drawn),
// z toward the reader, all in units of the ball's radius. No DOM here, so node can run it (make-constellation.mjs).
(function () {
  const R = 255;   // the mark's disc radius, in its own drawing's units (core/mark.js)
  // The channel's walls in units of the disc's radius, read off the mark's paths.
  const GEOM = Object.freeze({
    topL: (665 - 750) / R, topR: (722 - 750) / R,     // the top arm, between the left and top-right pieces
    rightT: (292 - 375) / R, rightB: (347 - 375) / R, // the right arm, between the two right pieces
    botL: 0, botR: (833 - 750) / R,                   // the bottom arm, between the bottom-right and left pieces
    hub: 85 / R,                                      // the round step where the arms meet
  });
  const LEFT = 0, TOP = 1, BOTTOM = 2, CHANNEL = -1;
  const DEG = Math.PI / 180, TAU = 2 * Math.PI;
  // Where each piece's sweep starts, clockwise from the top: just past the channel arm before it.
  const START = Object.freeze([170 * DEG, 340 * DEG, 71 * DEG]);
  const SEED = 0x5eed;
  const TRIES = 16;   // candidates weighed for each new place: more spreads them more evenly

  // Which piece of the mark (u, v) falls in, or CHANNEL for the channel and the hub.
  function pieceAt(u, v) {
    const G = GEOM;
    if (u <= G.topL && v <= 0) return LEFT;
    if (u < 0 && v > 0 && (v >= G.hub || u * u + v * v >= G.hub * G.hub)) return LEFT;
    if (u >= G.topR && v <= G.rightT) return TOP;
    if (u >= G.botR && v >= G.rightB) return BOTTOM;
    return CHANNEL;
  }

  // A small seeded generator, so every run (and node and every browser) spreads the same places.
  function random(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // n places spread evenly through one piece of the solid, as [u, v, z] triples: each new place is the
  // one of TRIES random candidates farthest from every place so far (Mitchell's best candidate). The
  // first k places are the same whatever n is, so a new night adds a place without moving the others.
  function places(piece, n, seed = SEED) {
    const rnd = random(seed + 7919 * (piece + 1)), out = new Float64Array(3 * n), c = [0, 0, 0];
    const draw = () => {
      for (;;) {
        const u = 2 * rnd() - 1, v = 2 * rnd() - 1, z = 2 * rnd() - 1;
        if (u * u + v * v + z * z <= 1 && pieceAt(u, v) === piece) { c[0] = u; c[1] = v; c[2] = z; return c; }
      }
    };
    for (let k = 0; k < n; k++) {
      let best = -1, bu = 0, bv = 0, bz = 0;
      for (let t = 0; t < (k ? TRIES : 1); t++) {
        const [u, v, z] = draw();
        let near = Infinity;
        for (let j = 0; j < k && near > best; j++) {
          const du = out[3 * j] - u, dv = out[3 * j + 1] - v, dz = out[3 * j + 2] - z, d = du * du + dv * dv + dz * dz;
          if (d < near) near = d;
        }
        if (near > best) { best = near; bu = u; bv = v; bz = z; }
      }
      out[3 * k] = bu; out[3 * k + 1] = bv; out[3 * k + 2] = bz;
    }
    return out;
  }

  // The cheapest way to give each of n rows its own column, for an n × n cost matrix (a flat array, row
  // by row): the Hungarian method with potentials, exact, O(n³). Returns col[row].
  function assign(cost, n) {
    const INF = Infinity, u = new Float64Array(n + 1), v = new Float64Array(n + 1), p = new Int32Array(n + 1), way = new Int32Array(n + 1);
    const minv = new Float64Array(n + 1), used = new Uint8Array(n + 1);
    for (let i = 1; i <= n; i++) {
      p[0] = i;
      let j0 = 0;
      minv.fill(INF); used.fill(0);
      do {
        used[j0] = 1;
        const i0 = p[j0], row = (i0 - 1) * n;
        let delta = INF, j1 = 0;
        for (let j = 1; j <= n; j++) {
          if (used[j]) continue;
          const cur = cost[row + j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (let j = 0; j <= n; j++) {
          if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);
      do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
    }
    const col = new Int32Array(n);
    for (let j = 1; j <= n; j++) col[p[j] - 1] = j - 1;
    return col;
  }

  // Clockwise from the top, as every disc on the site reads, measured from piece's own start.
  const sweep = (piece, u, v) => (((Math.atan2(u, -v) - START[piece]) % TAU) + TAU) % TAU;
  // How far toward the reader a place sits, as a share of the room the ball has there (-1 back, 1 front).
  const depthShare = (u, v, z) => z / Math.max(1e-6, Math.sqrt(Math.max(0, 1 - u * u - v * v)));
  // Each value's rank among its own, as 0..1; equal values share their mean rank.
  function ranks(values) {
    const n = values.length, idx = [...values.keys()].sort((a, b) => values[a] - values[b]), out = new Float64Array(n);
    for (let k = 0; k < n;) {
      let e = k;
      while (e + 1 < n && values[idx[e + 1]] === values[idx[k]]) e++;
      const r = n > 1 ? (k + e) / 2 / (n - 1) : 0.5;
      for (let m = k; m <= e; m++) out[idx[m]] = r;
      k = e + 1;
    }
    return out;
  }

  // Which piece a night stands in, by its date and the lineup's eras (core/lineup.js).
  function pieceOf(date, lineup) {
    const guests = lineup.eras[1], tri = lineup.stretches[0];
    if (date >= guests.first && date <= guests.last) return CHANNEL;
    if (date > guests.last) return LEFT;
    return date < tri.first ? TOP : BOTTOM;
  }

  // The nights with guest drummers stand in a row down the bottom arm, between the eras either side.
  function channelPlaces(n) {
    const G = GEOM, out = new Float64Array(3 * n), mid = (G.botL + G.botR) / 2;
    for (let k = 0; k < n; k++) {
      out[3 * k] = mid;
      out[3 * k + 1] = G.hub + (0.92 - G.hub) * (n > 1 ? 0.15 + (0.7 * k) / (n - 1) : 0.5);
    }
    return out;
  }

  // The clock. nights: [{ date, year, depth }] in date order, depth a number (higher toward the reader) or
  // null. Clockwise from the top is time: each year takes the next slice of its piece, as many places as
  // it has nights, so an angle counts nights, not days. Within a year's slice the hub-to-rim order is the
  // date order and depth is the depth fact read against the night's own year; the exact assignment then
  // gives each night the place nearest that, the radius weighed three times the depth.
  // Returns { pos: Float32Array(3 n), piece: Int8Array(n), spokes: [{ year, piece, a0, a1, n }] }, a0/a1
  // the slice's clockwise angles from the top, in radians.
  function clock(nights, lineup, sites = makeSites(nights, lineup)) {
    const n = nights.length, pos = new Float32Array(3 * n), piece = new Int8Array(n), spokes = [];
    const groups = [[], [], []], channel = [];
    nights.forEach((x, k) => { piece[k] = pieceOf(x.date, lineup); (piece[k] === CHANNEL ? channel : groups[piece[k]]).push(k); });
    const ch = channelPlaces(channel.length);
    channel.forEach((k, m) => pos.set(ch.subarray(3 * m, 3 * m + 3), 3 * k));
    groups.forEach((list, p) => {
      const S = sites[p], order = [...Array(list.length).keys()];
      const ang = order.map((m) => sweep(p, S[3 * m], S[3 * m + 1]));
      order.sort((a, b) => ang[a] - ang[b]);
      let at = 0;
      for (let k = 0; k < list.length;) {
        const year = nights[list[k]].year;
        let e = k;
        while (e < list.length && nights[list[e]].year === year) e++;
        const mine = list.slice(k, e), seats = order.slice(at, at + mine.length);
        spokes.push({ year, piece: p, n: mine.length, a0: ang[seats[0]] + START[p], a1: ang[seats[seats.length - 1]] + START[p] });
        seat(nights, mine, S, seats, pos);
        at += mine.length; k = e;
      }
    });
    return { pos, piece, spokes };
  }

  // One year's nights into its slice of places: date order hub to rim, the depth fact back to front.
  function seat(nights, mine, S, seats, pos) {
    const m = mine.length, when = ranks(mine.map((_, j) => j));
    const known = mine.map((k) => nights[k].depth).filter((d) => d != null);
    const fill = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
    const deep = ranks(mine.map((k) => (nights[k].depth == null ? fill : nights[k].depth)));
    const out = ranks(seats.map((s) => Math.hypot(S[3 * s], S[3 * s + 1])));
    const front = ranks(seats.map((s) => depthShare(S[3 * s], S[3 * s + 1], S[3 * s + 2])));
    const cost = new Float64Array(m * m);
    for (let a = 0; a < m; a++) {
      for (let b = 0; b < m; b++) {
        const dr = when[a] - out[b], dz = deep[a] - front[b];
        cost[a * m + b] = 9 * dr * dr + dz * dz;
      }
    }
    const col = assign(cost, m);
    mine.forEach((k, a) => { const s = seats[col[a]]; pos[3 * k] = S[3 * s]; pos[3 * k + 1] = S[3 * s + 1]; pos[3 * k + 2] = S[3 * s + 2]; });
  }

  // The places for every piece, as many as each piece has nights (or at least `atLeast[p]`).
  function makeSites(nights, lineup, atLeast = [0, 0, 0]) {
    const count = [0, 0, 0];
    for (const x of nights) { const p = pieceOf(x.date, lineup); if (p !== CHANNEL) count[p]++; }
    return count.map((c, p) => places(p, Math.max(c, atLeast[p] || 0)));
  }

  // A kept arrangement (constellation.json: per piece, the show keys in the order of its places) laid on
  // today's nights. A night the file does not name (a show added since it was made, or a different
  // archive) takes the free place nearest where the clock put it, so every night still has its own place.
  function kept(nights, keys, lineup, file, fallback) {
    const n = nights.length, pos = new Float32Array(3 * n), stored = (file && file.pieces) || [[], [], []];
    const sites = makeSites(nights, lineup, stored.map((p) => p.length));
    const at = new Map(keys.map((key, k) => [key, k])), placed = new Uint8Array(n);
    const free = sites.map((S) => new Uint8Array(S.length / 3).fill(1));
    stored.forEach((list, p) => list.forEach((key, s) => {
      const k = at.get(key);
      if (k === undefined || placed[k] || pieceOf(nights[k].date, lineup) !== p) return;
      pos.set(sites[p].subarray(3 * s, 3 * s + 3), 3 * k); placed[k] = 1; free[p][s] = 0;
    }));
    for (let k = 0; k < n; k++) {
      if (placed[k]) continue;
      const p = pieceOf(nights[k].date, lineup);
      if (p === CHANNEL) { pos.set(fallback.subarray(3 * k, 3 * k + 3), 3 * k); continue; }
      const S = sites[p];
      let best = -1, bd = Infinity;
      for (let s = 0; s < free[p].length; s++) {
        if (!free[p][s]) continue;
        const d = (S[3 * s] - fallback[3 * k]) ** 2 + (S[3 * s + 1] - fallback[3 * k + 1]) ** 2 + (S[3 * s + 2] - fallback[3 * k + 2]) ** 2;
        if (d < bd) { bd = d; best = s; }
      }
      pos.set(S.subarray(3 * best, 3 * best + 3), 3 * k); free[p][best] = 0;
    }
    return pos;
  }

  HUB.markSolid = Object.freeze({ GEOM, LEFT, TOP, BOTTOM, CHANNEL, START, pieceAt, pieceOf, places, assign, ranks,
    makeSites, clock, kept, sweep, random });
})();
