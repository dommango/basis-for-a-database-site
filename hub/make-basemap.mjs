// Build src/basemap.json: the one map the Follow the Tour view draws, from the public-domain
// Natural Earth shapes that ship in the us-atlas and world-atlas packages.
//
// Usage: npm --prefix hub ci && node hub/make-basemap.mjs
//
// This is the only step that needs those packages, and it is run by hand and committed, the
// way fetch_relisten.py is: the build itself reads only the committed JSON, so `npm run build`
// stays offline and reproducible. The output keeps TopoJSON's shape — a quantized transform,
// delta-encoded arcs, and rings that index into them — because sharing a border between two
// shapes once is what keeps the file small enough to inline in the page. It carries no
// properties: the view needs outlines, not names.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
// Tolerances in degrees: the US outlines are read at a closer camera than the world ones — as
// close as one city and its neighbours, where a hundredth of a degree is a few pixels. `grid` is
// the steps across and down. The states get many more across than down because the Aleutians
// cross the date line, so their grid spans the whole world's longitude for one country's detail.
const LAYERS = [
  { key: 'states', pkg: 'us-atlas/states-10m.json', object: 'states', tolerance: 0.01, grid: [4e4, 1.6e4] },
  { key: 'countries', pkg: 'world-atlas/countries-110m.json', object: 'countries', tolerance: 0.12, grid: [2.5e3, 2.5e3] },
];

function absolute(topology) {
  const { scale, translate } = topology.transform;
  return topology.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => {
      x += dx; y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
}

// Douglas-Peucker on one arc. Endpoints are always kept, so arcs two shapes share stay identical
// and no gap opens along a border.
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      const d = len === 0 ? Math.hypot(px - ax, py - ay)
        : Math.abs(dy * (px - ax) - dx * (py - ay)) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return points.filter((_p, i) => keep[i]);
}

function quantize(arcs, grid) {
  const flat = arcs.flat();
  const bounds = flat.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)],
    [Infinity, Infinity, -Infinity, -Infinity]);
  const scale = [(bounds[2] - bounds[0]) / (grid[0] - 1) || 1, (bounds[3] - bounds[1]) / (grid[1] - 1) || 1];
  const out = [];
  for (const arc of arcs) {
    const grid1 = arc.map(([x, y]) => [Math.round((x - bounds[0]) / scale[0]), Math.round((y - bounds[1]) / scale[1])]);
    const thinned = grid1.filter((p, i) => i === 0 || p[0] !== grid1[i - 1][0] || p[1] !== grid1[i - 1][1]);
    const points = thinned.length > 1 ? thinned : [grid1[0], grid1[0]];
    let x = 0, y = 0;
    const flat = [];
    for (const [gx, gy] of points) { flat.push(gx - x, gy - y); x = gx; y = gy; }
    out.push(flat);
  }
  return { transform: { scale, translate: [bounds[0], bounds[1]] }, arcs: out };
}

function layer({ pkg, object, tolerance, grid }) {
  const topology = JSON.parse(readFileSync(join(root, 'node_modules', pkg), 'utf8'));
  const simplified = absolute(topology).map((arc) => simplify(arc, tolerance));
  const { transform, arcs } = quantize(simplified, grid);
  // Every shape becomes one flat list of rings: a Polygon already is one, a MultiPolygon is a
  // list of them. Nothing in the view cares which country a ring came from, only where it runs.
  const shapes = topology.objects[object].geometries
    .map((g) => (g.type === 'Polygon' ? g.arcs : g.type === 'MultiPolygon' ? g.arcs.flat() : []))
    .filter((rings) => rings.length);
  return { transform, arcs, shapes };
}

const basemap = { v: 1, source: 'Natural Earth via us-atlas states-10m and world-atlas countries-110m (public domain)' };
for (const spec of LAYERS) basemap[spec.key] = layer(spec);
const text = JSON.stringify(basemap);
writeFileSync(join(root, 'src', 'basemap.json'), text + '\n');
for (const spec of LAYERS) {
  const l = basemap[spec.key];
  console.log(`${spec.key.padEnd(10)} ${l.shapes.length} shapes, ${l.arcs.length} arcs, ${l.arcs.reduce((a, r) => a + r.length / 2, 0)} points, ${JSON.stringify(l).length.toLocaleString()} bytes`);
}
console.log(`src/basemap.json ${text.length.toLocaleString()} bytes`);
