// The map Follow the Tour draws: public-domain Natural Earth outlines, baked into the page.
//
// src/basemap.json is inlined here at build time (see build.mjs and make-basemap.mjs), so the
// page asks no tile server and no map host for anything — the whole world ships with the page.
// The file keeps TopoJSON's shape: a quantized transform, delta-encoded arcs, and shapes that
// index into them, which is what makes a world small enough to inline. Decoding it is twenty
// lines, so the page carries no mapping library either.
//
// The projection is Mercator, cut off short of the poles: it is the one projection that still
// looks like the place when the camera drops from the whole world onto one state, which is the
// whole trick this view runs on.
(function () {
  const BASEMAP = /*@BASEMAP*/null;
  const RAD = Math.PI / 180;
  const LIMIT = 84;           // degrees of latitude Mercator is cut off at, to keep y finite
  const WIDTH = 1200;         // the projected map's width in user units; the camera works in these
  const FRAME = [-180, -58, 180, 80]; // the slice of the world the map covers: lon/lat min, lon/lat max
  const US_MIDDLE = [-98.6, 39.8];    // a point well inside the contiguous United States (Kansas)

  const mercX = (lon) => lon * RAD;
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + HUB.clamp(lat, -LIMIT, LIMIT) * RAD / 2));

  const x0 = mercX(FRAME[0]), x1 = mercX(FRAME[2]);
  const y0 = mercY(FRAME[1]), y1 = mercY(FRAME[3]);
  const K = WIDTH / (x1 - x0);
  const HEIGHT = Math.round((y1 - y0) * K);

  function project(lon, lat) {
    return [(mercX(lon) - x0) * K, (y1 - mercY(lat)) * K];
  }

  // The longitude and latitude of a projected point: the home tile redraws states in plain degrees.
  function lonLat(x, y) {
    return [(x / K + x0) / RAD, (2 * Math.atan(Math.exp(y1 - y / K)) - Math.PI / 2) / RAD];
  }

  // One arc, delta-decoded off its layer's grid and projected, as a flat [x, y, x, y, …].
  function arcPoints(flat, transform) {
    const { scale, translate } = transform;
    const out = new Float64Array(flat.length);
    let gx = 0, gy = 0;
    for (let i = 0; i < flat.length; i += 2) {
      gx += flat[i];
      gy += flat[i + 1];
      const [x, y] = project(gx * scale[0] + translate[0], gy * scale[1] + translate[1]);
      out[i] = x;
      out[i + 1] = y;
    }
    return out;
  }

  // Two decimals: the camera goes close enough to one city that a tenth of a unit shows as a step.
  const round = (n) => Math.round(n * 100) / 100;

  // A ring is a list of arc indices; a negative index means that arc walked backwards, and every
  // arc after the first repeats the previous arc's last point, so its first point is dropped.
  function ringPoints(ring, arcs) {
    const pts = [];
    for (const n of ring) {
      const arc = arcs[n < 0 ? ~n : n], count = arc.length / 2;
      for (let i = pts.length ? 1 : 0; i < count; i++) {
        const at = (n < 0 ? count - 1 - i : i) * 2;
        pts.push([round(arc[at]), round(arc[at + 1])]);
      }
    }
    return pts;
  }

  // A step wider than half the map is a ring crossing the date line (Chukotka, Fiji, Antarctica):
  // drawn straight it would run across the whole world, so the outline lifts the pen there.
  const wraps = (a, b) => Math.abs(a[0] - b[0]) > WIDTH / 2;

  function ringPath(pts) {
    if (!pts.length) return '';
    const cut = pts.findIndex((p, i) => i > 0 && wraps(pts[i - 1], p));
    if (cut < 0) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('') + 'Z';
    // Start the walk just past a crossing, so each side of the date line is one unbroken piece;
    // the pieces are left open, since closing one would draw the very line being avoided.
    const loop = pts.slice(0, -1), at = cut % loop.length;
    const walk = [...loop.slice(at), ...loop.slice(0, at), loop[at]];
    return walk.map(([x, y], i) => `${i && !wraps(walk[i - 1], walk[i]) ? 'L' : 'M'}${x} ${y}`).join('');
  }

  let layers = null;
  // Every shape as its rings of projected points, decoded once, on the first visit to the view:
  // a few thousand points is cheap, but not free, and a reader who never opens this view should
  // not pay for it. The rings are kept, because the view lights one state or country at a time
  // and asks which shape a town is in.
  function decoded() {
    if (!layers) {
      const rings = (layer) => {
        const arcs = layer.arcs.map((flat) => arcPoints(flat, layer.transform));
        return layer.shapes.map((shape) => shape.map((ring) => ringPoints(ring, arcs)));
      };
      layers = Object.freeze({ countries: rings(BASEMAP.countries), states: rings(BASEMAP.states) });
    }
    return layers;
  }

  // One shape's outline, as a path.
  const shapePath = (layer, n) => decoded()[layer][n].map(ringPath).join('');

  let paths = null;
  // The two layers as one path each. The world layer leaves out the United States: its states
  // are drawn from far finer outlines, and the coarse country under them would show as a second,
  // wrong coast once the camera is close.
  function outlines() {
    if (!paths) {
      const usa = shapeAt('countries', ...project(...US_MIDDLE));
      const all = (layer, skip) => decoded()[layer].map((_shape, n) => (n === skip ? '' : shapePath(layer, n))).join('');
      paths = Object.freeze({ countries: all('countries', usa), states: all('states', -1) });
    }
    return paths;
  }

  // Even-odd ray casting across every ring of a shape, so a hole (Lesotho) counts as outside.
  function holds(shape, x, y) {
    let inside = false;
    for (const ring of shape) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[j];
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
    }
    return inside;
  }

  // Which shape of a layer a projected point is in, or -1 for open water.
  const shapeAt = (layer, x, y) => decoded()[layer].findIndex((shape) => holds(shape, x, y));

  // One shape's rings of projected points, for a picture that draws it in its own frame.
  const shapeRings = (layer, n) => decoded()[layer][n];

  HUB.tourMapBase = Object.freeze({ W: WIDTH, H: HEIGHT, FRAME, project, lonLat, outlines, shapePath, shapeRings, shapeAt, source: BASEMAP.source });
})();
