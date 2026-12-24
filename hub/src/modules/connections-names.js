// Segue Network helper: song names on the canvas. Each name is tried above, below, right and left of its song
// and left out where it would print over another name or another song, so a name never has to be guessed at.
(function () {
  const SIDES = ['above', 'below', 'right', 'left'];
  const LONG = 22, SHORT = 14;   // letters kept of a long title, and of one that fits nowhere at that length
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
    return { x: HUB.clamp(x - w / 2, 2, Math.max(2, W - 2 - w)), y: side === 'above' ? y - reach - 3 - 2 * HALF : y + reach + 3, w, h: 2 * HALF };
  }

  const overlaps = (a, b) => a.x < b.x + b.w + 4 && b.x < a.x + a.w + 4 && a.y < b.y + b.h && b.y < a.y + a.h;
  function covers(box, c) {
    const dx = c.x - HUB.clamp(c.x, box.x, box.x + box.w), dy = c.y - HUB.clamp(c.y, box.y, box.y + box.h);
    return dx * dx + dy * dy < c.reach * c.reach;
  }

  // items, first come first placed: { id, x, y, reach, name, count?, bold?, sides? }. Every item is also in the way
  // of the others' names. was is the last placing: a name keeps its side while that side stays clear.
  function place(g, items, { W, H, px }, was = new Map()) {
    const taken = [], out = new Map();
    for (const it of items) {
      const last = was.get(it.id), sides = it.sides || SIDES;
      const texts = [...new Set([cut(it.name, LONG), cut(it.name, SHORT)])];
      const tries = texts.flatMap((text) => sides.map((side) => ({ text, side })));
      const order = last ? [last, ...tries] : tries;
      const free = order.find(({ text, side }) => {
        const box = boxAt(it, side, widths(g, it, text, px).all, W);
        return box.x >= 2 && box.y >= 2 && box.x + box.w <= W - 2 && box.y + box.h <= H - 2
          && !taken.some((b) => overlaps(box, b)) && !items.some((o) => o !== it && covers(box, o));
      });
      if (!free) continue;
      taken.push(boxAt(it, free.side, widths(g, it, free.text, px).all, W));
      out.set(it.id, free);
    }
    return out;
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

  HUB.songNames = Object.freeze({ place, draw });
})();
