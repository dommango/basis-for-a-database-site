// Covers by artist, a side panel for Song timelines shown while "covers" is the chosen kind:
// how many cover songs the hub credits to each artist, how often played in all, and the most
// recent of those songs' setlist appearances.
(function () {
  const { el, fmt } = HUB;
  const ROWS = 12;

  HUB.coversByArtistPanel = function coversByArtistPanel(ctx) {
    const heading = el('div', { class: 'label', text: 'Covers by artist' });
    const list = el('ol', { class: 'takes-list' });
    const root = el('div', { class: 'covers-by-artist', hidden: true }, [heading, list]);
    let rows = [];

    function render() {
      rows = ctx.derived.coversByArtist().slice(0, ROWS);
      list.replaceChildren(...rows.map((r, i) => el('li', {}, el('div', { class: 'takes-row' }, [
        el('span', { class: 'rk num', text: String(i + 1) }),
        el('span', { class: 'tt', text: r.artist }),
        el('span', { class: 'tv', text: `${fmt(r.songs)} song${r.songs === 1 ? '' : 's'}` }),
        el('span', { class: 'ts num', text: `${fmt(r.plays)} plays · last ${r.last.date}` }),
      ]))));
    }

    function show(visible) {
      root.hidden = !visible;
      if (visible) render();
    }

    return { root, show };
  };
})();
