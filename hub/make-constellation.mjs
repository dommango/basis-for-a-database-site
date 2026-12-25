// Every show's second 3D arrangement, Eras of look-alikes, worked out once and committed as
// src/constellation.json, which build.mjs inlines into the page. Each night stays in its era's piece of
// the mark (modules/every-show-solid.js); inside the piece, nights whose setlists read alike (the page's
// own measure, core/similar.js) sit near each other. A small UMAP lays each piece's nights out in 3D by
// their closest look-alikes, then the exact assignment packs that layout into the piece's own evenly
// spread places, so every night keeps equal room and the mark fills evenly.
// Seeded throughout: the same archive always gives the same file. Run after `npm run build` (it reads
// dist/data.json), and again whenever the archive gains or loses shows; a night the file does not name
// still gets a place in the page, the free one nearest its place on the clock.
// Usage: node make-constellation.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const OUT = join(root, 'src', 'constellation.json');
const K = 8;              // look-alikes each night is tied to in the layout
const EPOCHS = 600;
const NEGATIVE = 5;       // pushes away from random nights for each pull toward a look-alike
const A = 1.896, B = 0.8006;   // UMAP's curve for a minimum distance of 0.1

// The page's own sources, run in node the way the built page runs them: each hangs its factory off HUB.
async function load() {
  const HUB = {};
  const run = (file, extra = {}) => {
    // eslint-disable-next-line no-new-func -- the only input is this repo's own committed source
    new Function('HUB', ...Object.keys(extra), readFileSync(join(root, 'src', file), 'utf8'))(HUB, ...Object.values(extra));
  };
  let raw;
  try {
    raw = JSON.parse(readFileSync(join(root, 'dist', 'data.json'), 'utf8'));
  } catch (err) {
    throw new Error(`dist/data.json could not be read (run npm run build first): ${err.message}`);
  }
  run('core/marks.js');
  run('core/drum-jam.js');
  run('core/data.js', { fetch: async () => ({ ok: true, json: async () => raw }) });
  for (const f of ['records.js', 'lineup.js', 'eras.js', 'similar.js', 'set-stats.js', 'rarity.js',
    'all-timers.js', 'guests.js', 'teases.js', 'fingerprints.js', 'derived.js']) run('core/' + f);
  run('modules/every-show-solid.js');
  const D = await HUB.data.load('data.json');
  return { HUB, D, derived: HUB.makeDerived(D) };
}

// Each night's K closest look-alikes inside its own piece, as [j, closeness] with j its index in `list`.
function neighbours(list, derived) {
  const at = new Map(list.map((s, k) => [s.i, k]));
  return list.map((s) => derived.closest(s, 120).filter((r) => at.has(r.show.i)).slice(0, K).map((r) => [at.get(r.show.i), r.score]));
}

// UMAP's fuzzy graph: each night's ties weighed by how much closer they are than its nearest, then made
// mutual (a + b - ab). Returns edges [i, j, w].
function graph(near) {
  const w = new Map();
  near.forEach((row, i) => {
    if (!row.length) return;
    const d = row.map(([, s]) => 1 - s), rho = Math.min(...d), target = Math.log2(row.length);
    let lo = 1e-6, hi = 10;
    for (let it = 0; it < 64; it++) {
      const mid = (lo + hi) / 2, sum = d.reduce((a, x) => a + Math.exp(-Math.max(0, x - rho) / mid), 0);
      if (sum > target) hi = mid; else lo = mid;
    }
    row.forEach(([j], k) => {
      const key = i < j ? i * 1e5 + j : j * 1e5 + i, x = Math.exp(-Math.max(0, d[k] - rho) / lo), was = w.get(key) || 0;
      w.set(key, was + x - was * x);
    });
  });
  return [...w].map(([key, x]) => [Math.floor(key / 1e5), key % 1e5, x]);
}

// A seeded UMAP layout in 3D: pull tied nights together, push random ones apart.
function umap(n, edges, rnd) {
  const Y = Float64Array.from({ length: 3 * n }, () => 20 * rnd() - 10);
  const top = Math.max(...edges.map((e) => e[2])), every = edges.map((e) => top / e[2]), next = every.slice();
  const clip = (x) => Math.max(-4, Math.min(4, x));
  for (let ep = 0; ep < EPOCHS; ep++) {
    const alpha = 1 - ep / EPOCHS;
    edges.forEach(([i, j], e) => {
      if (next[e] > ep + 1) return;
      next[e] += every[e];
      let d2 = 0;
      for (let c = 0; c < 3; c++) d2 += (Y[3 * i + c] - Y[3 * j + c]) ** 2;
      const pull = d2 > 0 ? (-2 * A * B * d2 ** (B - 1)) / (1 + A * d2 ** B) : 0;
      for (let c = 0; c < 3; c++) {
        const g = clip(pull * (Y[3 * i + c] - Y[3 * j + c])) * alpha;
        Y[3 * i + c] += g; Y[3 * j + c] -= g;
      }
      for (let m = 0; m < NEGATIVE; m++) {
        const k = Math.floor(rnd() * n);
        if (k === i) continue;
        let q = 0;
        for (let c = 0; c < 3; c++) q += (Y[3 * i + c] - Y[3 * k + c]) ** 2;
        const push = (2 * B) / ((0.001 + q) * (1 + A * q ** B));
        for (let c = 0; c < 3; c++) Y[3 * i + c] += clip(push * (Y[3 * i + c] - Y[3 * k + c])) * alpha;
      }
    });
  }
  return Y;
}

// Mean and principal axes (unit vectors, with the spread along each) of n points in 3D.
function axes(P, n) {
  const m = [0, 1, 2].map((c) => { let s = 0; for (let k = 0; k < n; k++) s += P[3 * k + c]; return s / n; });
  const C = [0, 1, 2].map((a) => [0, 1, 2].map((b) => { let s = 0; for (let k = 0; k < n; k++) s += (P[3 * k + a] - m[a]) * (P[3 * k + b] - m[b]); return s / n; }));
  const out = [];
  let M = C.map((r) => r.slice());
  for (let a = 0; a < 3; a++) {
    let x = [1, 0.5, 0.25];
    for (let it = 0; it < 200; it++) {
      const y = M.map((r) => r[0] * x[0] + r[1] * x[1] + r[2] * x[2]), len = Math.hypot(...y) || 1;
      x = y.map((t) => t / len);
    }
    const lam = M.reduce((s, r, i) => s + x[i] * (r[0] * x[0] + r[1] * x[1] + r[2] * x[2]), 0);
    out.push({ dir: x, sd: Math.sqrt(Math.max(lam, 1e-12)) });
    M = M.map((r, i) => r.map((t, j) => t - lam * x[i] * x[j]));
  }
  return { mean: m, axes: out };
}

// Lay the layout Y onto the places S: principal axis onto principal axis, spread matched, each of the
// eight ways the axes can face tried, and the one whose exact assignment moves nights least kept.
function pack(Y, S, n, solid) {
  const a = axes(Y, n), b = axes(S, n);
  let best = null;
  for (let flip = 0; flip < 8; flip++) {
    const T = new Float64Array(3 * n);
    for (let k = 0; k < n; k++) {
      for (let c = 0; c < 3; c++) {
        let x = b.mean[c];
        for (let ax = 0; ax < 3; ax++) {
          const e = a.axes[ax], along = (Y[3 * k] - a.mean[0]) * e.dir[0] + (Y[3 * k + 1] - a.mean[1]) * e.dir[1] + (Y[3 * k + 2] - a.mean[2]) * e.dir[2];
          x += ((flip >> ax) & 1 ? -1 : 1) * (along / e.sd) * b.axes[ax].sd * b.axes[ax].dir[c];
        }
        T[3 * k + c] = x;
      }
    }
    const cost = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      cost[i * n + j] = (T[3 * i] - S[3 * j]) ** 2 + (T[3 * i + 1] - S[3 * j + 1]) ** 2 + (T[3 * i + 2] - S[3 * j + 2]) ** 2;
    }
    const col = solid.assign(cost, n), total = col.reduce((s, j, i) => s + cost[i * n + j], 0);
    if (!best || total < best.total) best = { col, total };
  }
  return best.col;
}

// Of each night's ten closest look-alikes, the share that are among its 30 nearest places: how much
// likeness the arrangement keeps (random placement keeps about 1.5%).
function kept(nights, pos, derived) {
  const at = new Map(nights.map((s, k) => [s.i, k]));
  let got = 0, of = 0;
  nights.forEach((s, k) => {
    const like = derived.closest(s, 10).filter((r) => at.has(r.show.i));
    if (!like.length) return;
    const d = nights.map((_, j) => (pos[3 * k] - pos[3 * j]) ** 2 + (pos[3 * k + 1] - pos[3 * j + 1]) ** 2 + (pos[3 * k + 2] - pos[3 * j + 2]) ** 2);
    const near = new Set([...d.keys()].sort((x, y) => d[x] - d[y]).slice(1, 31));
    got += like.filter((r) => near.has(at.get(r.show.i))).length; of += like.length;
  });
  return got / of;
}

const { HUB, D, derived } = await load();
const solid = HUB.markSolid, lineup = HUB.lineup, rnd = solid.random(20261210);
const nights = derived.countable();
const pieces = [[], [], []];
nights.forEach((s) => { const p = solid.pieceOf(s.date, lineup); if (p !== solid.CHANNEL) pieces[p].push(s); });
const sites = solid.makeSites(nights.map((s) => ({ date: s.date })), lineup);
const out = pieces.map((list, p) => {
  const t = performance.now(), n = list.length, near = neighbours(list, derived), Y = umap(n, graph(near), rnd);
  // A night with no setlist to compare stands beside the nearest night in time that has one.
  list.forEach((s, k) => {
    if (near[k].length) return;
    let j = -1;
    for (let d = 1; d < n && j < 0; d++) for (const c of [k - d, k + d]) if (j < 0 && c >= 0 && c < n && near[c].length) j = c;
    for (let c = 0; c < 3; c++) Y[3 * k + c] = Y[3 * j + c] + 0.3 * (rnd() - 0.5);
  });
  const col = pack(Y, sites[p], n, solid), keys = new Array(n);
  list.forEach((s, k) => { keys[col[k]] = D.showKey[s.i]; });
  console.log(`piece ${p}: ${n} nights in ${((performance.now() - t) / 1000).toFixed(1)} s`);
  return keys;
});
const file = { made: D.built, pieces: out };
writeFileSync(OUT, JSON.stringify(file) + '\n');

const keys = nights.map((s) => D.showKey[s.i]), places = nights.map((s) => ({ date: s.date, year: s.year, depth: null }));
const clock = solid.clock(places, lineup).pos, eras = solid.kept(places, keys, lineup, file, clock);
console.log(`look-alikes kept: eras ${(100 * kept(nights, eras, derived)).toFixed(1)}%, clock ${(100 * kept(nights, clock, derived)).toFixed(1)}%`);
console.log(`wrote ${OUT}`);
