// The registry is the only list of views. The home tiles, the top bar's Menu, the router and the hub all read it.
//
// A view registers itself with:
//   id      lowercase words joined by hyphens; also its address (#id)
//   title   the plain name on its tile and at the top of its page
//   by      who made it: a name or handle, or a list of them for a view made together; credited in
//           the About page's line of everyone who made a view, and at the foot of its page unless the
//           site's owner made it alone
//   does    one line for the tile: what you do there; a string, or (ctx) => string
//   badge   optional short tag on the tile, next to its name (e.g. a run it belongs to, or its cadence); a string, or () => string
//   badgeTone  optional 'accent' to draw the badge in the accent colour; otherwise it is muted
//   how     optional: one short sentence at the top of the page, for a page that needs a different line from
//           its tile; a string, or (ctx) => string. Left out, the page opens with `does`. An instruction
//           goes in a .view-hint beside the control or picture it is about
//   order   position among the tiles
//   last    optional () => boolean: while true, the view comes after every other on its shelf, whatever their orders
//   retired optional () => boolean: while true, the home screen has no tile for it; no "Next:" link leads to
//           it, but its address and its place in the Menu stay
//   top     optional () => Node laid over the top of the tile's picture (Tonight's Five's countdown)
//   key     true for the views the home screen features: larger tiles under Explore, right after the live games
//   group   for every other view, the heading its tile sits under: 'games', 'shows', 'songs' or 'segues' (HUB.GROUPS)
//   art     (ctx) => Node, the tile's picture; left out only by a view that never has a tile (`retired` always true)
//   tries   optional [{ label, run(view, ctx) }]; run moves the chart and may return a one-line answer.
//           The first three show and the rest wait behind "Show all", so lead with the three that best show off the view.
//           The row stands above what poster draws, or in the place of an element of class try-slot where poster draws one
//   poster  (root, ctx, at) => view, builds the page and draws it at rest; at.step names the step of the view an
//           address or HUB.hub.reopen asked for (null for its start)
//   mount   (view, ctx) => instance, wires the events; the instance may carry frame, update, resize, destroy
//   preview optional true for a view held back until it is ready: no tile, no place in the Menu and no "Next:" link to it,
//           unless the server marked the page as showing them (PREVIEW_VIEWS or PREVIEW_KEY
//           in server/config.js). Its address still opens it; this is a soft gate, not a secret.
//           Where it is shown, its tile sits on the Workshop shelf, not under its group, until it is ready.
//   teaser  optional true for a held-back view that still gets a tile where it is held back: an inert one under
//           its own group, art and title with "Coming soon" in place of `does`, that opens nothing. It is
//           never in the Menu or a "Next:" destination. Where the page shows held-back views it is the ordinary Workshop tile.
(function () {
  const views = [];
  const ID = /^[a-z]+(?:-[a-z]+)*$/;
  HUB.previewing = document.querySelector('meta[name="preview-views"]')?.content === 'shown';
  const shown = (m) => !m.preview || HUB.previewing;
  // A teaser is held back and still tiled: the tile is there, the view is not offered through it.
  const teased = (m) => m.teaser === true && !shown(m);

  // `by` as a list of names, each trimmed; a view with no one to credit is refused.
  function credit(def) {
    const names = (Array.isArray(def.by) ? def.by : [def.by]).map((n) => (typeof n === 'string' ? n.trim() : ''));
    if (!names.length || names.some((n) => !n)) throw new Error('View ' + def.id + ' needs `by`: who made it');
    return Object.freeze(names);
  }

  HUB.register = function register(def) {
    if (!ID.test(def.id)) throw new Error('View id must be lowercase words joined by hyphens: ' + def.id);
    if (views.some((m) => m.id === def.id)) throw new Error('Duplicate view id: ' + def.id);
    views.push(Object.freeze({ how: def.does, tries: [], loop: false, order: 0, key: false, group: null, preview: false, teaser: false, last: () => false, retired: () => false, ...def, by: credit(def) }));
  };

  // The headings the home screen sorts its tiles under, in order. The live games lead; the key views come next, under Explore.
  HUB.GROUPS = Object.freeze([['games', 'Live games'], ['key', 'Explore'], ['shows', 'Shows'], ['songs', 'Songs'], ['segues', 'Segues and records']]);
  // The shelf after them, for the held-back views on a page that shows them: views still being tried out.
  HUB.WORKSHOP = Object.freeze(['workshop', 'Workshop']);

  const ordered = () => [...views].sort((a, b) => a.last() - b.last() || a.order - b.order);
  const heading = (m) => (m.preview && !teased(m) ? HUB.WORKSHOP[0] : m.key ? 'key' : m.group);

  HUB.registry = {
    // The views a reader is offered: every one, less those held back on this page.
    list() { return ordered().filter(shown); },
    // Whether this view's tile is the inert "Coming soon" one on this page.
    teased,
    get(id) { return views.find((m) => m.id === id) || null; },
    // The home screen's shelves, in order, each with the views tiled in tile order (the offered ones, and the teasers
    // held back on this page); empty ones left out.
    shelves() {
      const list = ordered().filter((m) => shown(m) || teased(m));
      return Object.freeze([...HUB.GROUPS, HUB.WORKSHOP]
        .map(([id, name]) => Object.freeze({ id, name, views: Object.freeze(list.filter((m) => heading(m) === id)) }))
        .filter((s) => s.views.length));
    },
    // Everyone credited for a view, held-back ones included, each once, in alphabetical order.
    contributors() {
      const names = [...new Set(views.flatMap((m) => m.by))];
      return Object.freeze(names.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
    },
    // The offered view after this one in tile order (shelf by shelf), wrapping round, so every page offers a next
    // place to go; a teaser is a tile, not a place, and is passed over, as is a view whose tile has retired. A held-back view opened by its address on a
    // page without the Workshop gets the next offered view by `order`.
    after(id) {
      const tiles = this.shelves().flatMap((s) => s.views).filter((m) => !teased(m)), t = tiles.findIndex((m) => m.id === id);
      if (t >= 0) return [...tiles.slice(t + 1), ...tiles.slice(0, t)].find((m) => !m.retired()) || null;
      const all = ordered(), i = all.findIndex((m) => m.id === id);
      if (i < 0) return null;
      for (let k = 1; k < all.length; k++) {
        const m = all[(i + k) % all.length];
        if (shown(m) && !m.retired()) return m;
      }
      return null;
    },
  };
})();
