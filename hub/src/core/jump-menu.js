// The top bar's Menu: every view under the home screen's own headings, in one native dropdown, so a reader
// goes from any page straight to any view in two taps. The bar stays on screen, so no page has to be
// scrolled back up, and a view that puts its own heading away (Bisco Cracked's story) still has it.
(function () {
  const { el } = HUB;
  const BROWSES = /^(?:Arrow(?:Up|Down|Left|Right)|Home|End|Page(?:Up|Down)|[\p{L}\p{N}])$/u;
  const KNOWS_OPEN = CSS.supports('selector(:open)');

  // A closed dropdown takes an arrow key or a letter as a pick, which here would leave the page at the first
  // press. Those keys open the list instead, and only a choice made in it goes anywhere.
  function onKeydown(e) {
    const pick = e.currentTarget;
    if (!BROWSES.test(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!KNOWS_OPEN || !pick.showPicker || pick.matches(':open')) return;
    e.preventDefault();
    try { pick.showPicker(); } catch {}
  }

  // The offered views only: a "Coming soon" teaser is a tile, not a place to go.
  function shelves() {
    return HUB.registry.shelves()
      .map((s) => ({ name: s.name, views: s.views.filter((m) => !HUB.registry.teased(m)) }))
      .filter((s) => s.views.length);
  }

  function make() {
    const groups = shelves();
    const offered = new Set(groups.flatMap((s) => s.views.map((m) => m.id)));
    const pick = el('select', { 'aria-label': 'Menu: jump to a view', disabled: true, onkeydown: onKeydown,
      onchange: () => { if (pick.value) HUB.hub.open(pick.value, { focus: true }); } }, [
      el('option', { value: '', hidden: true, text: 'Pick a view…' }),
      ...groups.map((s) => el('optgroup', { label: s.name }, s.views.map((m) => el('option', { value: m.id, text: m.title })))),
    ]);
    const node = el('label', { class: 'deck-jump', hidden: true }, [el('span', { 'aria-hidden': 'true', text: 'Menu' }), pick]);
    return Object.freeze({
      node,
      // Once the archive is in, there is something to jump to.
      enable() { pick.disabled = false; },
      // The home screen is this same list as tiles, so the menu shows everywhere else, on the page the reader is on.
      setPage(where) {
        node.hidden = where.page === 'home';
        pick.value = offered.has(where.id) ? where.id : '';
      },
    });
  }

  HUB.jumpMenu = Object.freeze({ make });
})();
