// Every show in 3D: each counted night a light in the mark's solid (every-show-solid.js), drawn on the
// view's own 2D canvas with a hand-rolled projection, no 3D library. A night far off is its small
// fingerprint (every-show-glyph.js drawSmall: its fill, sized by its length) with a halo; one near enough
// to read is its whole fingerprint, from a sheet drawn once. Halos add up like light on a layer a third the
// size; nights out of focus soften, far ones fade. Under reduced motion nothing sways, arrives or morphs.
(function () {
  const { clamp, lerp } = HUB;
  const G = HUB.fingerprintGlyph, TAU = 2 * Math.PI;
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  const HOME = Object.freeze({ yaw: 0, pitch: 0, dist: 6, tx: 0, ty: 0, tz: 0 });
  const RW = 0.034;       // a night's radius in the solid's units (the ball's radius is 1)
  const FOCAL = 2.2;      // focal length, in units of the stage's shorter side
  const SQUASH = 0.85;    // the ball's depth, a little shallower than it is wide, so the face reads
  const TILE = 28;        // device px: the small fingerprint every night keeps on the sheet
  const BIG = 72;         // device px: the larger one a near night is given the first time it is needed
  const GLOW = 1 / 3;     // halos are drawn on a layer a third the size, then laid over the frame
  const MORPH = 1750, STAGGER = 250;   // ms: one night's move between arrangements, and the spread by date
  const INTRO = 3600;     // ms: the nights light in date order over this, as the camera swings round

  const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  const rgba = (hex, a) => `rgba(${rgb(hex).join(',')},${a})`;
  function sprite(size, stops) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), r = size / 2;
    c.width = c.height = size;
    const gr = g.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, col] of stops) gr.addColorStop(at, col);
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    return c;
  }
  const lights = new Map();
  // A night's halo, and the soft disc with a brighter edge it becomes out of focus, as through a lens.
  function light(colour) {
    if (!lights.has(colour)) {
      lights.set(colour, {
        halo: sprite(96, [[0, rgba(colour, 0.55)], [0.18, rgba(colour, 0.26)], [0.5, rgba(colour, 0.07)], [1, rgba(colour, 0)]]),
        bokeh: sprite(96, [[0, rgba(colour, 0.2)], [0.72, rgba(colour, 0.24)], [0.86, rgba(colour, 0.42)], [1, rgba(colour, 0)]]),
      });
    }
    return lights.get(colour);
  }

  // The mark's contours in the solid: each piece's outline on the front and back of the ball, and the rim.
  function outlines() {
    const M = HUB.markSolid.GEOM, rim = (t) => Math.sqrt(Math.max(0, 1 - t * t));
    const line = (pts, a, b, n = 24) => { for (let k = 0; k <= n; k++) pts.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]); };
    const arc = (pts, a0, a1, r, n) => { for (let k = 0; k <= n; k++) { const a = lerp(a0, a1, k / n); pts.push([r * Math.cos(a), r * Math.sin(a)]); } };
    const left = []; line(left, [M.topL, -rim(M.topL)], [M.topL, 0]); arc(left, Math.PI, Math.PI / 2, M.hub, 24); line(left, [0, M.hub], [0, 1]);
    const top = []; line(top, [M.topR, -rim(M.topR)], [M.topR, M.rightT]); line(top, [M.topR, M.rightT], [rim(M.rightT), M.rightT]);
    const bottom = []; line(bottom, [rim(M.rightB), M.rightB], [M.botR, M.rightB]); line(bottom, [M.botR, M.rightB], [M.botR, rim(M.botR)]);
    const lift = (p, s) => p.map(([u, v]) => [u, v, s * Math.sqrt(Math.max(0, 1 - u * u - v * v))]);
    const ring = []; arc(ring, 0, TAU, 1, 160);
    return { front: [left, top, bottom].map((p) => lift(p, 1)), back: [left, top, bottom].map((p) => lift(p, -1)), rim: ring.map(([u, v]) => [u, v, 0]) };
  }

  // prints: each night's fingerprint (core/fingerprints.js), in date order; P: the palette.
  function make(prints, P) {
    const N = prints.length, OUT = outlines();
    const sx = new Float32Array(N), sy = new Float32Array(N), sz = new Float32Array(N), sk = new Float32Array(N), al = new Float32Array(N);
    const order = Array.from({ length: N }, (_, i) => i);
    // held: the pointer is over the mark, so it stops swaying and a light stays where it was pointed at.
    const S = { cam: { ...HOME }, by: 'rating', W: 800, H: 600, px: 1, quiet: false, held: false, sway: 0, phase: 0, last: 0 };
    let to = null, from = null, morphAt = -1e9, introAt = -1e9, fly = null, lastInput = -1e9, cols = [], halos = [];
    let sheet = null, sheetDone = 0, big = new Map(), bigBudget = 0, tr = null, glow = null;

    function recolour() {
      cols = prints.map((f) => G.fillOf(f, P, S.by));
      halos = cols.map(light);
      sheet = null; sheetDone = 0; big = new Map();
    }
    function drawBacked(g, f, x, y, R) {
      g.fillStyle = rgba(P.surface, 0.9); g.beginPath(); g.arc(x, y, R * 1.04, 0, TAU); g.fill();
      G.draw(g, f, x, y, R, P, S.by);
    }
    // Small fingerprints onto the sheet, a few dozen a frame (all at once when frames are not running).
    function feed(all) {
      if (!sheet) {
        sheet = document.createElement('canvas');
        sheet.side = Math.ceil(Math.sqrt(N));
        sheet.width = sheet.height = sheet.side * TILE;
      }
      const g = sheet.getContext('2d'), end = all ? N : Math.min(N, sheetDone + 140);
      for (let i = sheetDone; i < end; i++) {
        const c = (i % sheet.side + 0.5) * TILE, r = (Math.floor(i / sheet.side) + 0.5) * TILE;
        g.globalAlpha = 1;
        drawBacked(g, prints[i], c, r, TILE / 2 - 1.5);
      }
      sheetDone = end;
    }
    function bigOf(i) {
      let c = big.get(i);
      if (c || bigBudget <= 0) return c;
      bigBudget--;
      c = document.createElement('canvas'); c.width = c.height = BIG;
      drawBacked(c.getContext('2d'), prints[i], BIG / 2, BIG / 2, BIG / 2 - 2.5);
      big.set(i, c);
      return c;
    }

    // Where night i sits at time t: between two arrangements while a morph runs, the earliest nights first.
    function at(i, t, o) {
      const m = S.quiet ? 1 : ease(clamp((t - morphAt - (i / N) * STAGGER) / MORPH, 0, 1));
      for (let c = 0; c < 3; c++) o[c] = m >= 1 || !from ? to[3 * i + c] : lerp(from[3 * i + c], to[3 * i + c], m);
      return o;
    }

    function camera(t) {
      if (fly) {
        const p = S.quiet ? 1 : clamp((t - fly.t0) / fly.ms, 0, 1), e = ease(p);
        for (const k of Object.keys(HOME)) S.cam[k] = lerp(fly.a[k], fly.b[k], e);
        if (p >= 1) fly = null;
      }
      const c = S.cam, idle = t - lastInput;
      // A slow sway while nobody is turning it, fading out after half a minute so the page can rest. It
      // eases in and out rather than jumping, and holds still where it is while the pointer is in the mark,
      // so a light stays where it was pointed at.
      const dt = clamp(t - (S.last || t), 0, 100);
      S.last = t;
      if (S.quiet) S.sway = 0;
      else if (!S.held) {
        S.phase += dt;
        S.sway = lerp(S.sway, smooth(1200, 3200, idle) * (1 - smooth(24000, 30000, idle)), 0.06);
      }
      const yaw = c.yaw + S.sway * 0.22 * Math.sin(S.phase / 5200), pitch = c.pitch + S.sway * 0.07 * Math.sin(S.phase / 7100);
      const cy = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      const F = FOCAL * Math.min(S.W, S.H) * (S.W < 560 ? 0.95 : 1), ox = S.W / 2, oy = S.H / 2;
      // Project solid coordinates (u right, v down, z toward the reader) to [x, y, depth, scale].
      tr = (u, v, z, out) => {
        const X = u - c.tx, Y = -v - c.ty, Z = z * SQUASH - c.tz;
        const x1 = X * cy + Z * syw, z1 = -X * syw + Z * cy, y2 = Y * cp - z1 * sp, z2 = Y * sp + z1 * cp, zc = c.dist - z2;
        if (zc < 0.04) { out[3] = 0; return out; }
        const k = F / zc;
        out[0] = ox + x1 * k; out[1] = oy - y2 * k; out[2] = zc; out[3] = k;
        return out;
      };
      return F;
    }

    function path(g, pts, o) {
      let pen = false;
      for (const p of pts) {
        tr(p[0], p[1], p[2], o);
        if (!o[3]) { pen = false; continue; }
        if (pen) g.lineTo(o[0], o[1]); else g.moveTo(o[0], o[1]);
        pen = true;
      }
    }

    // One frame on g (already scaled to CSS px). o: { alpha(i), lit: Set|null, hover, pick, like: [i],
    // links: [[i, j, bridge]] | null, labels: [{ u, v, text, colour, alpha }], glow, t }.
    function frame(g, t, o) {
      const F = camera(t), c = S.cam, q = [0, 0, 0, 0], p3 = [0, 0, 0];
      if (!sheet || sheetDone < N) feed(S.quiet || o.still);
      bigBudget = 36;
      const intro = S.quiet ? 1e9 : t - introAt;
      const near = smooth(2.2, 0.9, c.dist), focus = c.dist - lerp(0.62, 0, near);
      const wide = smooth(1.5, 5.5, c.dist), dofFree = lerp(0.06, 0.105, wide) * c.dist, dofSpan = lerp(0.2, 0.3, wide) * c.dist;
      const norm = 1807 / F;
      for (let i = 0; i < N; i++) {
        at(i, t, p3); tr(p3[0], p3[1], p3[2], q);
        sx[i] = q[0]; sy[i] = q[1]; sz[i] = q[2]; sk[i] = q[3];
        let a = sk[i] ? o.alpha(i) : 0;
        // Nights not yet arrived wait faintly in place, so the mark's shape reads from the first frame.
        if (intro < INTRO + 1600) a *= Math.max(0.2, clamp((intro - (i / N) * INTRO) / 500, 0, 1));
        al[i] = a;
      }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.clearRect(0, 0, S.W, S.H);
      g.lineWidth = 1; g.strokeStyle = P.text;
      g.globalAlpha = 0.05; g.beginPath(); for (const pts of OUT.back) path(g, pts, q); g.stroke();
      g.globalAlpha = 0.14; g.beginPath(); path(g, OUT.rim, q); g.stroke();
      links(g, o);
      if (o.glow) halosOn(g, o, focus, dofFree, dofSpan, intro);
      bodies(g, o, focus, dofFree, dofSpan, norm);
      g.globalAlpha = 0.2 * smooth(1.2, 3, c.dist); g.strokeStyle = P.text; g.lineWidth = 1;
      g.beginPath(); for (const pts of OUT.front) path(g, pts, q); g.stroke();
      labels(g, o.labels || [], q);
      looked(g, o, t);
      g.globalAlpha = 1;
    }

    // The look-alike joins under the lights: faint within a piece, amber where one crosses the channel.
    function links(g, o) {
      if (!o.links) return;
      const morphing = !S.quiet && performance.now() - morphAt < MORPH + STAGGER;
      for (const cross of [false, true]) {
        g.beginPath();
        for (const [i, j, bridge] of o.links) {
          if (bridge !== cross || al[i] < 0.5 || al[j] < 0.5) continue;
          g.moveTo(sx[i], sy[i]); g.lineTo(sx[j], sy[j]);
        }
        g.lineWidth = cross ? 1 : 0.8; g.strokeStyle = cross ? P.return : P.text;
        g.globalAlpha = (cross ? 0.2 : o.lit ? 0.05 : 0.12) * (morphing ? 0.35 : 1);
        g.stroke();
      }
    }

    function halosOn(g, o, focus, dofFree, dofSpan, intro) {
      if (!glow) glow = document.createElement('canvas');
      const w = Math.ceil(S.W * GLOW), h = Math.ceil(S.H * GLOW);
      if (glow.width !== w || glow.height !== h) { glow.width = w; glow.height = h; }
      const gg = glow.getContext('2d');
      gg.setTransform(GLOW, 0, 0, GLOW, 0, 0); gg.globalCompositeOperation = 'source-over'; gg.globalAlpha = 1;
      gg.clearRect(0, 0, S.W, S.H); gg.globalCompositeOperation = 'lighter';
      for (let i = 0; i < N; i++) {
        const a = al[i];
        if (a < 0.02) continue;
        const up = o.lit && o.lit.has(i), px = RW * sk[i], zc = sz[i];
        const blur = up ? 0 : clamp((Math.abs(zc - focus) - dofFree) / dofSpan, 0, 1);
        const fog = up ? 1 : lerp(1, 0.14, Math.pow(clamp((zc - (S.cam.dist - 1)) / 1.9, 0, 1), 0.75));
        const flash = intro < INTRO + 1600 ? 1 + 1.2 * (1 - clamp((intro - (i / N) * INTRO) / 420, 0, 1)) : 1;
        const want = px * (1.9 + 3.2 * blur) * flash, r = Math.min(want, 150);
        if (r < 0.4 || sx[i] < -r || sx[i] > S.W + r || sy[i] < -r || sy[i] > S.H + r) continue;
        gg.globalAlpha = clamp(a * fog * (0.92 - 0.66 * blur) * (r / want), 0, 1);
        gg.drawImage(blur > 0.55 ? halos[i].bokeh : halos[i].halo, sx[i] - r, sy[i] - r, 2 * r, 2 * r);
      }
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1;
      g.drawImage(glow, 0, 0, S.W, S.H);
      g.globalCompositeOperation = 'source-over';
    }

    // Far to near: the small fingerprint, or the whole one once it is big enough to read.
    function bodies(g, o, focus, dofFree, dofSpan, norm) {
      const lit = o.lit;
      order.sort(lit ? (p, q) => (lit.has(p) - lit.has(q)) || sz[q] - sz[p] : (p, q) => sz[q] - sz[p]);
      const litK = lit ? (lit.size <= 60 ? 1.7 : lit.size <= 250 ? 1.25 : 1) : 1;
      let live = 0;
      for (const i of order) {
        const a = al[i];
        if (a < 0.02) continue;
        const up = lit && lit.has(i), px = RW * sk[i] * (up ? litK : 1), x = sx[i], y = sy[i], zc = sz[i];
        if (x < -px || x > S.W + px || y < -px || y > S.H + px) continue;
        const blur = up ? 0 : clamp((Math.abs(zc - focus) - dofFree) / dofSpan, 0, 1);
        const fog = up ? 1 : lerp(1, 0.24, Math.pow(clamp((zc - (S.cam.dist - 1)) / 1.9, 0, 1), 0.75));
        const whole = (up && litK > 1.2 ? 1 : smooth(10.5, 11.7, px * norm)) * (1 - smooth(0.25, 0.8, blur)) * (i < sheetDone ? 1 : 0);
        if (whole < 0.98) {
          g.globalAlpha = a * fog * (1 - whole) * (1 - 0.6 * blur);
          G.drawSmall(g, prints[i], x, y, Math.max(1.1, px * 0.62) * (1 + 0.8 * blur), P, S.by);
        }
        if (whole > 0.06) {
          g.globalAlpha = a * whole * lerp(1, fog, 0.75);
          const dev = px * S.px;
          if (dev > BIG * 0.62 && live < 70) { drawBacked(g, prints[i], x, y, px * 0.94); live++; }
          else {
            const b = dev > TILE * 0.55 ? bigOf(i) : null, s = sheet.side;
            if (b) g.drawImage(b, x - px, y - px, 2 * px, 2 * px);
            else g.drawImage(sheet, (i % s) * TILE, Math.floor(i / s) * TILE, TILE, TILE, x - px, y - px, 2 * px, 2 * px);
          }
        }
      }
    }

    // Words on the solid's face (the years round the clock, the eras' names), fading as it turns away.
    function labels(g, list, q) {
      const c = S.cam, facing = smooth(1.0, 0.45, Math.abs(c.yaw) + Math.abs(c.pitch)) * smooth(2.6, 4.2, c.dist);
      if (facing < 0.02) return;
      g.textBaseline = 'middle';
      for (const l of list) {
        tr(l.u, l.v, 0, q);
        if (!q[3]) continue;
        g.textAlign = l.u < -0.3 ? 'right' : l.u > 0.3 ? 'left' : 'center';
        g.font = l.font || '500 11px "IBM Plex Mono", monospace'; g.fillStyle = l.colour; g.globalAlpha = l.alpha * facing;
        g.fillText(l.text, q[0], q[1]);
      }
    }

    // The night looked at: lines to the three it reads most like, a pulse along each; its own ring; the
    // night picked ringed; the one under the pointer drawn whole over its place.
    function looked(g, o, t) {
      const i = o.hover >= 0 ? o.hover : o.pick;
      if (i >= 0 && al[i] > 0.3 && sk[i]) {
        g.lineWidth = 1.4; g.strokeStyle = P.segue; g.fillStyle = P.segue;
        (o.like || []).forEach((j, k) => {
          if (al[j] < 0.02 || !sk[j]) return;
          g.globalAlpha = 0.75 - 0.15 * k;
          g.beginPath(); g.moveTo(sx[i], sy[i]); g.lineTo(sx[j], sy[j]); g.stroke();
          g.beginPath(); g.arc(sx[j], sy[j], Math.max(3, RW * sk[j] + 2.5), 0, TAU); g.stroke();
          if (S.quiet) return;
          const p = ((t / 1400) + k * 0.31) % 1;
          g.globalAlpha = 0.95; g.beginPath(); g.arc(lerp(sx[i], sx[j], p), lerp(sy[i], sy[j], p), 2.2, 0, TAU); g.fill();
        });
      }
      g.globalAlpha = 1;
      if (o.pick >= 0 && sk[o.pick] && al[o.pick] > 0.02) {
        g.strokeStyle = P.now; g.lineWidth = 2;
        g.beginPath(); g.arc(sx[o.pick], sy[o.pick], Math.max(4, RW * sk[o.pick]) + 4.5, 0, TAU); g.stroke();
      }
      const h = o.hover;
      if (h >= 0 && sk[h] && al[h] > 0.02) {
        const R = Math.max(o.lens || 18, RW * sk[h]);
        drawBacked(g, prints[h], sx[h], sy[h], R);
        g.strokeStyle = P.text; g.lineWidth = 1; g.beginPath(); g.arc(sx[h], sy[h], R + 2, 0, TAU); g.stroke();
      }
    }

    // The night under (x, y): the nearest to the reader of those whose disc covers it.
    function find(x, y) {
      let best = -1, bz = Infinity;
      for (let i = 0; i < N; i++) {
        if (al[i] < 0.04 || !sk[i]) continue;
        const r = Math.max(7, RW * sk[i] * 0.95), dx = sx[i] - x, dy = sy[i] - y;
        if (dx * dx + dy * dy < r * r && sz[i] < bz) { bz = sz[i]; best = i; }
      }
      return best;
    }

    // The camera's flight somewhere, or a jump there under reduced motion.
    function flyTo(target, ms) {
      if (S.quiet) { Object.assign(S.cam, target); fly = null; return; }
      fly = { a: { ...S.cam }, b: { ...S.cam, ...target }, t0: performance.now(), ms };
    }

    recolour();
    return {
      S, N, HOME,
      size(W, H, px) { S.W = W; S.H = H; S.px = px; },
      setBy(by) { if (by !== S.by) { S.by = by; recolour(); } },
      // A new arrangement: the nights move to it from wherever they are, unless it is the first.
      setPos(pos) {
        const t = performance.now();
        if (to && !S.quiet) {
          const cur = new Float32Array(3 * N), p3 = [0, 0, 0];
          for (let i = 0; i < N; i++) { at(i, t, p3); cur.set(p3, 3 * i); }
          from = cur; morphAt = t;
        }
        to = pos;
      },
      frame, find, flyTo,
      screenOf: (i) => (sk[i] ? [sx[i], sy[i], RW * sk[i]] : null),
      worldOf: (i) => [to[3 * i], to[3 * i + 1], to[3 * i + 2]],
      touch() { lastInput = performance.now(); },
      // The reader's own turn or zoom takes over from any flight under way, the arrival's included.
      turn(dy, dp) { fly = null; S.cam.yaw += dy; S.cam.pitch = clamp(S.cam.pitch + dp, -1.35, 1.35); lastInput = performance.now(); },
      zoom(k, min = 1.1) { fly = null; S.cam.dist = clamp(S.cam.dist * k, min, 9); lastInput = performance.now(); },
      home(ms = 1500) { flyTo({ ...HOME }, ms); },
      // The nights arrive in date order while the camera swings round to face the mark.
      intro() {
        if (S.quiet) return;
        introAt = lastInput = performance.now();
        Object.assign(S.cam, { yaw: -1.15, pitch: 0.3, dist: 7.2 });
        flyTo({ ...HOME }, 4600);
      },
      // Whether anything is still moving at t: a morph, the arrival, a flight, or the sway.
      busy(t) {
        if (S.quiet) return false;
        return t - morphAt < MORPH + STAGGER || t - introAt < INTRO + 1600 || !!fly || sheetDone < N
          || (!S.held && (t - lastInput < 30000 || S.sway > 0.002));
      },
    };
  }

  HUB.everyShowSky = Object.freeze({ make, HOME, RW });
})();
