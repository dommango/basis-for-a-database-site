// Segue Network helper: song names on the canvas. Each name is tried above, below, right and left of its song, then
// above and below but off to one side, and left out where it would print over another name or another song, so a
// name never has to be guessed at.
(function () {
  const SIDES = ['above', 'below', 'right', 'left', 'above-right', 'above-left', 'below-right', 'below-left'];
  const LONG = 22, SHORT = 14;   // letters kept of a long title, and of one that fits nowhere at that length
  const ALWAYS = 12;             // the most-played songs that get room for a name however crowded the web is
  const LEADER = 12, HALF = 8;   // px: the short line to a name beside its song, and half a name's height

  const cut = (name, n) => (name.length > n ? name.slice(0, n - 1).trimEnd() + '…' : name);
  const fontOf = (it, px) => `${it.bold ? `600 ${px + 2}` : px}px "IBM Plex Mono", monospace`;

  function widths(g, it, text, px) {
    g.font = fontOf(it, px);
    const name = g.measureText(text).width;
    if (it.count == null) return { name, chip: 0, all: name };
    g.font = `600 ${px}px "IBM Plex Mono", monospace`;
    const chip = g.measureText(String(it.count)).width + 10;
    return { name, chip, all: name + 5 + chip };
  }

  // Where a name w wide sits on one side of a song whose circle reaches it.reach from its middle. Above or below a
  // song near the edge it slides along to stay on a canvas W wide.
  function boxAt(it, side, w, W) {
    const { x, y, reach } = it;
    if (side === 'right') return { x: x + reach + LEADER, y: y - HALF, w, h: 2 * HALF };
    if (side === 'left') return { x: x - reach - LEADER - w, y: y - HALF, w, h: 2 * HALF };
    const mid = x + (side.endsWith('-right') ? 0.3 : side.endsWith('-left') ? -0.3 : 0) * w;
    return { x: HUB.clamp(mid - w / 2, 2, Math.max(2, W - 2 - w)), y: side.startsWith('above') ? y - reach - 3 - 2 * HALF : y + reach + 3, w, h: 2 * HALF };
  }

  const overlaps = (a, b) => a.x < b.x + b.w + 4 && b.x < a.x + a.w + 4 && a.y < b.y + b.h && b.y < a.y + a.h;
  function covers(box, c) {
    const dx = c.x - HUB.clamp(c.x, box.x, box.x + box.w), dy = c.y - HUB.clamp(c.y, box.y, box.y + box.h);
    return dx * dx + dy * dy < c.reach * c.reach;
  }

  // Every way one name can go: at full length on each side, then cut shorter.
  const triesOf = (it) => [...new Set([cut(it.name, LONG), cut(it.name, SHORT)])].flatMap((text) => (it.sides || SIDES).map((side) => ({ text, side })));
  const inside = (box, W, H) => box.x >= 2 && box.y >= 2 && box.x + box.w <= W - 2 && box.y + box.h <= H - 2;

  // items, first come first placed: { id, x, y, reach, name, count?, bold?, sides? }. Every item is also in the way
  // of the others' names. was is the last placing: a name keeps its side while that side stays clear.
  function place(g, items, { W, H, px }, was = new Map()) {
    const taken = [], out = new Map();
    for (const it of items) {
      const last = was.get(it.id), tries = triesOf(it);
      const order = last ? [last, ...tries] : tries;
      const free = order.find(({ text, side }) => {
        const box = boxAt(it, side, widths(g, it, text, px).all, W);
        return inside(box, W, H) && !taken.some((b) => overlaps(box, b)) && !items.some((o) => o !== it && covers(box, o));
      });
      if (!free) continue;
      taken.push(boxAt(it, free.side, widths(g, it, free.text, px).all, W));
      out.set(it.id, free);
    }
    return out;
  }

  // The nearest place to a song, on rings ever wider round it, that ok accepts.
  function nearest(it, W, ok) {
    const RING = 6;
    for (let far = RING; far < W; far += RING) {
      const n = Math.ceil((2 * Math.PI * far) / RING);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * Math.PI, at = { ...it, x: it.x + far * Math.cos(a), y: it.y + far * Math.sin(a) };
        if (ok(at)) return at;
      }
    }
    return null;
  }

  // The forces can come to rest with a song wedged where a most-played song's name has to go. This gives each of those
  // names its room, most-played first: on the side with the fewest songs in the way, which move to the nearest gap. A
  // song boxed in by the names before its own moves itself. Returns the songs that move, and each name's side.
  function clear(g, items, { W, H, px }) {
    const GAP = 8, TOP = 21, EDGE = 9;   // px between two songs, and from a song to the canvas's top and other edges
    const at = new Map(items.map((it) => [it.id, it])), taken = [], sides = new Map(), moved = new Map();
    const box = (it, { text, side }) => boxAt(it, side, widths(g, it, text, px).all, W);
    const roomFor = (c) => c.x >= c.reach + EDGE && c.x <= W - c.reach - EDGE && c.y >= c.reach + TOP && c.y <= H - c.reach - EDGE
      && !taken.some((b) => covers(b, c)) && ![...at.values()].some((o) => o.id !== c.id && Math.hypot(o.x - c.x, o.y - c.y) < o.reach + c.reach + GAP);
    const move = (to) => { at.set(to.id, to); moved.set(to.id, to); };
    const inWay = (b, id) => [...at.values()].filter((o) => o.id !== id && covers(b, o));
    const fits = (b) => inside(b, W, H) && !taken.some((t) => overlaps(b, t));
    for (const { id } of items.slice(0, ALWAYS)) {
      const it = at.get(id);
      const open = triesOf(it).map((way) => ({ way, b: box(it, way) })).filter(({ b }) => fits(b))
        .map((o) => ({ ...o, wedged: inWay(o.b, id) })).filter((o) => !o.wedged.some((w) => sides.has(w.id)));
      const best = open.reduce((a, b) => (a && a.wedged.length <= b.wedged.length ? a : b), null);
      if (best) {
        taken.push(best.b); sides.set(id, best.way);
        for (const w of best.wedged) { const to = nearest(w, W, roomFor); if (to) move(to); }
        continue;
      }
      const way = { text: cut(it.name, SHORT), side: 'above' };
      const to = nearest(it, W, (c) => { const b = box(c, way); return roomFor(c) && fits(b) && !inWay(b, id).length; });
      if (to) { move(to); taken.push(box(to, way)); sides.set(id, way); }
    }
    return { moved, sides };
  }

  // How far a song reaches with its name above it: half its width, up and down.
  function boxOf(g, it, px) {
    const w = widths(g, it, cut(it.name, px < 11 ? SHORT : LONG), px).all;
    return { hw: Math.max(it.reach, w / 2) + 3, up: it.reach + 2 * HALF + 5, down: it.reach + 2 };
  }

  // The songs that get room for a name, most-played first, until their boxes and the other songs'
  // circles fill this share of the canvas.
  function roomy(g, items, { W, H, px }, share) {
    const out = new Map();
    const circle = (it) => 4 * (it.reach + 4) ** 2;
    let left = W * H * share - items.reduce((sum, it) => sum + circle(it), 0);
    for (const it of items) {
      const b = boxOf(g, it, px);
      left -= 2 * b.hw * (b.up + b.down) - circle(it);
      if (left < 0 && out.size >= ALWAYS) break;
      out.set(it.id, b);
    }
    return out;
  }

  // A force that keeps every song off the room kept for the names. boxes is what roomy gave; a song without one is
  // its circle alone. A box near the side of a canvas W wide stays on it, as its name does.
  function roomForce(boxes, reachOf, W) {
    const STRENGTH = 0.6, PASSES = 3;
    let all = [];
    const mid = (a) => { const x = a.n.x + a.n.vx; return a.named ? HUB.clamp(x, a.hw, W - a.hw) : x; };
    const pass = () => {
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        if (!a.named && !b.named) continue;
        const dx = mid(b) - mid(a), dy = b.n.y + b.n.vy - a.n.y - a.n.vy;
        const ox = a.hw + b.hw - Math.abs(dx), oy = (dy > 0 ? a.down + b.up : a.up + b.down) - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        const share = b.hw * (b.up + b.down) / (a.hw * (a.up + a.down) + b.hw * (b.up + b.down));
        const key = ox < oy ? 'vx' : 'vy', push = STRENGTH * Math.min(ox, oy) * ((ox < oy ? dx : dy) < 0 ? -1 : 1);
        a.n[key] -= push * share; b.n[key] += push * (1 - share);
      }
    };
    const force = () => { for (let k = 0; k < PASSES; k++) pass(); };
    force.initialize = (nodes) => {
      all = nodes.map((n) => { const r = reachOf(n); return { n, named: boxes.has(n.id), ...(boxes.get(n.id) || { hw: r, up: r, down: r }) }; });
    };
    return force;
  }

  // One name with a dark edge, so no line cuts through it, and its count in a chip where it has one.
  function draw(g, P, it, { text, side }, { px, W }) {
    const w = widths(g, it, text, px), box = boxAt(it, side, w.all, W), mid = box.y + HALF;
    if (side === 'right' || side === 'left') {
      const from = side === 'right' ? it.x + it.reach : it.x - it.reach, dir = side === 'right' ? 1 : -1;
      g.strokeStyle = P.ground; g.lineWidth = 1;
      g.beginPath(); g.moveTo(from + dir * 2, it.y); g.lineTo(from + dir * (LEADER - 3), it.y); g.stroke();
    }
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.font = fontOf(it, px);
    g.strokeStyle = P.surface; g.lineWidth = 4; g.strokeText(text, box.x, mid);
    g.fillStyle = it.muted ? P.textMuted : P.text; g.fillText(text, box.x, mid);
    if (it.count != null) {
      const x = box.x + w.name + 5;
      g.fillStyle = P.segueFill;
      g.beginPath(); g.roundRect(x, box.y, w.chip, 2 * HALF, 3); g.fill();
      g.font = `600 ${px}px "IBM Plex Mono", monospace`; g.fillStyle = P.text; g.textAlign = 'center';
      g.fillText(String(it.count), x + w.chip / 2, mid + 0.5);
    }
    g.textBaseline = 'alphabetic';
  }

  HUB.songNames = Object.freeze({ place, clear, draw, roomy, roomForce });
})();
