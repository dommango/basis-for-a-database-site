// Unfinished's strip: every setlist on one line, with an arc from the night a song was left open
// to the night the band finished it. A taller arc means a longer wait.
(function () {
  const { svg, clamp } = HUB;
  const PAD = 10;
  const BASE = 34;        // room under the baseline for the year labels
  const MIN_SPAN = 7;     // the narrowest an arc may be drawn, so a one-night wait is still an arc
  const HIT = 12;         // the stroke width of the invisible path a pointer actually hits

  HUB.unfinishedStrip = function unfinishedStrip(host, ctx) {
    const P = ctx.palette, rows = ctx.derived.unfinished();
    const root = svg('svg', { class: 'unf-svg', role: 'img',
      'aria-label': `One arc per pair: ${rows.length} songs left open one night and finished on a later one, across every setlist in the archive` });
    host.append(root);
    let G = null;

    function layout(width) {
      const list = ctx.derived.setlists(), H = 180;
      const span = Math.max(1, list.length - 1), inner = Math.max(1, width - PAD * 2);
      const x = (pos) => PAD + (pos / span) * inner;
      const at = new Map(list.map((s, pos) => [s.i, pos]));
      const longest = Math.max(1, ...rows.map((r) => r.days));
      const top = H - BASE - 14;
      const height = (days) => 14 + (top - 14) * Math.sqrt(clamp(days, 0, longest) / longest);
      return { list, W: width, H, y: H - BASE, x, at, height };
    }

    // A pair reads as one arc: up from the night it was left, down onto the night it was finished.
    function path(row) {
      const x1 = G.x(G.at.get(row.from.i)), raw = G.x(G.at.get(row.to.i));
      const x2 = Math.max(raw, x1 + MIN_SPAN), h = G.height(row.days), y = G.y;
      const d = `M${x1.toFixed(1)} ${y} C${x1.toFixed(1)} ${(y - h).toFixed(1)} ${x2.toFixed(1)} ${(y - h).toFixed(1)} ${x2.toFixed(1)} ${y}`;
      return { d, x2 };
    }

    // Year marks under the baseline, every five years where there is room and every ten where
    // there is not. A label is held inside the strip so the first and last years stay readable.
    function years() {
      const out = [], seen = new Set(), every = G.W < 600 ? 10 : 5;
      G.list.forEach((s, pos) => {
        if (seen.has(s.year) || s.year % every) return;
        seen.add(s.year);
        const x = G.x(pos);
        out.push(svg('line', { x1: x, y1: G.y, x2: x, y2: G.y + 6, stroke: P.rule }),
          svg('text', { x: clamp(x, 18, G.W - 18), y: G.y + 20, class: 'lbl', 'text-anchor': 'middle', text: String(s.year) }));
      });
      return out;
    }

    function render(width) {
      G = layout(width);
      root.setAttribute('width', G.W);
      root.setAttribute('height', G.H);
      root.setAttribute('viewBox', `0 0 ${G.W} ${G.H}`);
      const arcs = svg('g', { class: 'unf-arcs' }), hits = svg('g', { class: 'unf-hits' }), dots = svg('g');
      rows.forEach((row, i) => {
        const { d, x2 } = path(row);
        arcs.append(svg('path', { class: 'unf-arc' + (row.sameRun ? ' run' : ''), 'data-i': i, d }));
        hits.append(svg('path', { class: 'unf-hit', 'data-i': i, d, 'stroke-width': HIT }));
        dots.append(svg('circle', { class: 'unf-dot', cx: x2, cy: G.y, r: 2 }));
      });
      root.replaceChildren(svg('line', { x1: PAD, y1: G.y, x2: G.W - PAD, y2: G.y, stroke: P.ground }),
        ...years(), arcs, dots, hits);
      return G;
    }

    // The arc the reader is on sits above the rest and keeps the amber at full strength.
    function select(i) {
      for (const p of root.querySelectorAll('.unf-arc')) p.classList.toggle('on', +p.dataset.i === i);
    }

    return { root, render, select, rowAt: (node) => (node && node.dataset.i != null ? +node.dataset.i : -1) };
  };
})();
