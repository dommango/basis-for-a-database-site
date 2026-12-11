// Guests' strip: every setlist on one line, with a tick on each night someone sat in, as tall as
// the number of guests that night. The guest being read lights their own nights.
(function () {
  const { svg, clamp } = HUB;
  const PAD = 10;
  const BASE = 34;    // room under the baseline for the year labels
  const H = 150;
  const HIT = 9;      // the width of the invisible bar a pointer actually hits

  HUB.guestsStrip = function guestsStrip(host, ctx) {
    const P = ctx.palette, g = ctx.derived.guests();
    const most = Math.max(1, ...g.nights.map((s) => g.crowd(s)));
    const root = svg('svg', { class: 'gst-svg', role: 'img',
      'aria-label': `One tick per night someone sat in: ${g.nights.length} nights across every setlist in the archive, taller for more guests` });
    host.append(root);
    let G = null;

    function layout(width) {
      const list = ctx.derived.setlists(), span = Math.max(1, list.length - 1);
      const inner = Math.max(1, width - PAD * 2), y = H - BASE;
      const at = new Map(list.map((s, pos) => [s.i, pos]));
      // A night with no setlist sits where its date falls among the setlists around it.
      const pos = (s) => (at.has(s.i) ? at.get(s.i) : list.findIndex((t) => t.date >= s.date));
      const x = (s) => PAD + (clamp(pos(s), 0, span) / span) * inner;
      const h = (s) => 10 + (y - 22) * Math.sqrt(g.crowd(s) / most);
      return { list, W: width, y, x, h };
    }

    function years() {
      const out = [], seen = new Set(), every = G.W < 600 ? 10 : 5;
      G.list.forEach((s) => {
        if (seen.has(s.year) || s.year % every) return;
        seen.add(s.year);
        const x = G.x(s);
        out.push(svg('line', { x1: x, y1: G.y, x2: x, y2: G.y + 6, stroke: P.rule }),
          svg('text', { x: clamp(x, 18, G.W - 18), y: G.y + 20, class: 'lbl', 'text-anchor': 'middle', text: String(s.year) }));
      });
      return out;
    }

    function render(width) {
      G = layout(width);
      root.setAttribute('width', G.W);
      root.setAttribute('height', H);
      root.setAttribute('viewBox', `0 0 ${G.W} ${H}`);
      const ticks = svg('g'), hits = svg('g');
      g.nights.forEach((s) => {
        const x = G.x(s), h = G.h(s);
        ticks.append(svg('line', { class: 'gst-tick', 'data-show': s.i, x1: x.toFixed(1), x2: x.toFixed(1), y1: G.y, y2: (G.y - h).toFixed(1) }));
        hits.append(svg('rect', { class: 'gst-hit', 'data-show': s.i, x: (x - HIT / 2).toFixed(1), y: (G.y - h - 4).toFixed(1), width: HIT, height: (h + 4).toFixed(1) }));
      });
      root.replaceChildren(svg('line', { x1: PAD, y1: G.y, x2: G.W - PAD, y2: G.y, stroke: P.ground }), ...years(), ticks, hits);
    }

    // Light the nights of the guest being read; the rest stay quiet.
    function select(player) {
      const mine = new Set(player ? player.nights.map((n) => n.show.i) : []);
      for (const t of root.querySelectorAll('.gst-tick')) t.classList.toggle('on', mine.has(+t.dataset.show));
    }

    return { root, render, select, showAt: (node) => (node && node.dataset.show != null ? +node.dataset.show : -1) };
  };
})();
