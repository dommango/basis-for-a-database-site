// The picture Follow the Tour draws: the map, and everything the tour has left on it so far.
//
// The map remembers. Every town played keeps a dot that grows with each show there, a state or
// country stays lit from the first night in it, and this year's road is drawn over both. So the
// picture is one function of where the tour has reached — `paint(g, g0)` is the map after stop
// `g` of the line, in the year that began at stop `g0` — and playing, stepping and jumping a
// year are all the same call.
//
// Dots and lines are sized in screen pixels (non-scaling strokes), so the camera can drop from
// the whole world onto one city without a dot growing into a disc. A town is a path of almost no
// length with a round cap, which is a dot whose size is its stroke width.
(function () {
  const { svg } = HUB;
  const BASE = HUB.tourMapBase;
  const BOW = 0.12;          // how far a hop bows off the straight line, as a share of its length
  const TRAIL = 5;           // hops behind the head that stay bright
  const PINGS = 4;           // rings in flight at once
  const PING_MS = 900;
  const FLASH_MS = 1600;
  const INSET_FAR = 0.7;     // the locator bows out once the camera shows this much of its width: the map itself is the locator then

  const at = (n) => n.toFixed(2);
  const dot = (x, y) => `M${at(x)} ${at(y)}l.01 0`;
  // A town's dot in pixels: three for one show, growing with the square root so Philadelphia
  // and New York read as the biggest without covering their neighbours.
  const size = (shows) => Math.min(22, 2.6 + 1.5 * Math.sqrt(shows));

  // The control point of the curve from a to b: every hop bows the same way, toward the top of
  // the map, so a run of them reads as flights and not as a tangle.
  function bow(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const up = dx >= 0 ? 1 : -1;
    return [(a.x + b.x) / 2 + dy * BOW * up, (a.y + b.y) / 2 - dx * BOW * up];
  }

  // One hop as a curve, drawn `p` of the way along: the path piece, and where it ends.
  function hop(a, b, p = 1) {
    const [cx, cy] = bow(a, b);
    if (p >= 1) return { d: `Q${at(cx)} ${at(cy)} ${at(b.x)} ${at(b.y)}`, end: [b.x, b.y] };
    // The first part of the curve, by de Casteljau: the head rides the curve, not its chord.
    const ax = HUB.lerp(a.x, cx, p), ay = HUB.lerp(a.y, cy, p);
    const end = [HUB.lerp(ax, HUB.lerp(cx, b.x, p), p), HUB.lerp(ay, HUB.lerp(cy, b.y, p), p)];
    return { d: `Q${at(ax)} ${at(ay)} ${at(end[0])} ${at(end[1])}`, end };
  }

  // The road through these stops, the last hop drawn `last` of the way, and where it ends.
  function through(stops, last = 1) {
    if (!stops.length) return { d: '', end: null };
    let d = `M${at(stops[0].x)} ${at(stops[0].y)}`, end = [stops[0].x, stops[0].y];
    for (let k = 1; k < stops.length; k++) {
      const piece = hop(stops[k - 1], stops[k], k === stops.length - 1 ? last : 1);
      d += piece.d;
      end = piece.end;
    }
    return { d, end };
  }

  // The contiguous United States, edge to edge, for the locator in the corner.
  const LOCATOR = (() => {
    const [ax, ay] = BASE.project(-126, 50), [bx, by] = BASE.project(-65, 24);
    return [ax, ay, bx - ax, by - ay];
  })();

  HUB.tourStage = function tourStage(story) {
    const { towns, flat } = story;
    const outlines = BASE.outlines();
    const lits = svg('g', { class: 'ftt-lits' });
    const geo = svg('g', { id: 'ftt-geo' }, [svg('path', { class: 'ftt-world', d: outlines.countries }),
      svg('path', { class: 'ftt-states', d: outlines.states }), lits]);
    // The world once more, one map to the west, so a tour that crosses the Pacific has an Asia to land on.
    const west = svg('use', { href: '#ftt-geo', x: -BASE.W });
    const dots = towns.map((t) => svg('path', { class: 'ftt-town', 'data-n': t.n, d: dot(t.x, t.y) }));
    const townLayer = svg('g', { id: 'ftt-towns' }, dots);
    const route = svg('path', { class: 'ftt-route', fill: 'none' });
    const trail = svg('path', { class: 'ftt-trail', fill: 'none' });
    const pings = Array.from({ length: PINGS }, () => svg('circle', { class: 'ftt-ping', r: 1 }));
    const halo = svg('circle', { class: 'ftt-halo', r: 0.005, cx: -999, cy: -999 });
    const head = svg('circle', { class: 'ftt-head', r: 0.005, cx: -999, cy: -999 });
    const root = svg('svg', { class: 'ftt-svg', viewBox: HUB.tourCamera.HOME.join(' '), role: 'img', 'aria-label': 'Map of the shows' },
      [west, geo, route, townLayer, trail, ...pings, halo, head]);
    const box = svg('rect', { class: 'ftt-inset-box' });
    const spot = svg('path', { class: 'ftt-inset-head', d: '' });
    const inset = svg('svg', { class: 'ftt-inset', viewBox: LOCATOR.join(' '), 'aria-hidden': 'true' },
      [svg('use', { href: '#ftt-geo' }), svg('use', { href: '#ftt-towns' }), box, spot]);

    const shapeEls = new Map();
    let drawn = { count: new Uint16Array(towns.length), now: new Uint8Array(towns.length), lit: new Set() };
    let nextPing = 0;

    function shapeEl(key) {
      if (!shapeEls.has(key)) {
        const [layer, n] = key.split(':');
        const node = svg('path', { class: 'ftt-lit', d: BASE.shapePath(layer, +n) });
        lits.append(node);
        shapeEls.set(key, node);
      }
      return shapeEls.get(key);
    }

    // What the tour has left on the map after stop `g`: shows per town, the towns of this year
    // (from stop `g0` on), and the outlines lit.
    function tallyTo(g, g0) {
      const count = new Uint16Array(towns.length), now = new Uint8Array(towns.length), lit = new Set();
      for (let k = 0; k <= g && k < flat.length; k++) {
        const stop = flat[k];
        if (!stop) continue;
        count[stop.town]++;
        if (k >= g0) now[stop.town] = 1;
        if (towns[stop.town].shape) lit.add(towns[stop.town].shape);
      }
      return { count, now, lit };
    }

    // Draw the map as it stands after stop `g`. Only what changed is touched. Returns the
    // outlines this call lit for the first time, so a running tour can flash them.
    function paint(g, g0) {
      const next = tallyTo(g, g0);
      for (let n = 0; n < towns.length; n++) {
        if (next.count[n] === drawn.count[n] && next.now[n] === drawn.now[n]) continue;
        dots[n].classList.toggle('on', next.count[n] > 0);
        dots[n].classList.toggle('now', next.now[n] === 1);
        dots[n].style.setProperty('--d', size(next.count[n]).toFixed(1));
      }
      const fresh = [];
      for (const key of next.lit) if (!drawn.lit.has(key)) { shapeEl(key).classList.add('on'); fresh.push(key); }
      for (const key of drawn.lit) if (!next.lit.has(key)) shapeEl(key).classList.remove('on');
      const year = [];
      for (let k = Math.max(0, g0); k <= g; k++) if (flat[k]) year.push(flat[k]);
      route.setAttribute('d', through(year).d);
      drawn = next;
      return fresh;
    }

    // Put the head on stop `g`, `p` of the way to the next one, with the last few hops bright
    // behind it. Stop -1 takes the head off the map.
    function travel(g, p = 0) {
      const stops = [];
      for (let k = Math.max(0, g - TRAIL); k <= g; k++) if (flat[k]) stops.push(flat[k]);
      const onward = p > 0 && g >= 0 && flat[g] ? flat.slice(g + 1, g + 2).filter(Boolean) : [];
      const line = g < 0 || !flat[g] ? { d: '', end: null } : through([...stops, ...onward], onward.length ? p : 1);
      trail.setAttribute('d', line.d);
      const [x, y] = line.end || [-999, -999];
      for (const node of [head, halo]) { node.setAttribute('cx', at(x)); node.setAttribute('cy', at(y)); }
      spot.setAttribute('d', line.end ? dot(x, y) : '');
    }

    // A ring opening out from a stop as the tour lands on it. `width` is the camera's, so the
    // ring is the same size on screen at any zoom.
    function ping(stop, width) {
      const node = pings[nextPing];
      nextPing = (nextPing + 1) % PINGS;
      node.setAttribute('cx', at(stop.x));
      node.setAttribute('cy', at(stop.y));
      node.setAttribute('r', (width / 55).toFixed(3));
      node.animate([{ transform: 'scale(.12)', opacity: 0.95 }, { transform: 'scale(1)', opacity: 0 }],
        { duration: PING_MS, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }

    // A state or country lights hard on its first night, then settles to its resting tint.
    function flash(keys) {
      for (const key of keys) {
        shapeEl(key).animate([{ fillOpacity: 0.62 }, { fillOpacity: 0.16 }], { duration: FLASH_MS, easing: 'ease-out' });
      }
    }

    // The head's glow swells on every beat of the jam and falls away before the next.
    function beat(phase) {
      halo.style.strokeWidth = (20 + 26 * (1 - phase) ** 3).toFixed(1) + 'px';
    }

    function view(cam) {
      root.setAttribute('viewBox', cam.map((n) => n.toFixed(3)).join(' '));
      inset.classList.toggle('far', cam[2] > LOCATOR[2] * INSET_FAR);
      ['x', 'y', 'width', 'height'].forEach((name, k) => box.setAttribute(name, cam[k].toFixed(2)));
    }

    view(HUB.tourCamera.HOME);
    return Object.freeze({
      root, inset, head, route, paint, travel, ping, flash, beat, view,
      // The town a dot stands for, and how many shows the map has drawn there so far.
      townOf(node) {
        const n = node ? +node.dataset.n : -1;
        return n >= 0 ? { town: towns[n], shows: drawn.count[n] } : null;
      },
      lit: () => drawn.lit.size,
    });
  };
})();
