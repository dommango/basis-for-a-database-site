// The songs on offer and their points, as the Sixer Card and Tonight's Five list them: a search, a
// switch by points (tiers: { id, label, or points and name }), and the list itself, the first SHOWN songs and then "Show all". Pressing a song
// hands its title to onPick; picked() says which titles are on the reader's own entry.
(function () {
  const { el, fmt } = HUB;
  const SHOWN = 40;

  function make({ heading, rows, window, tiers = HUB.sixer.TIERS, picked, onPick }) {
    const p = { rows, window, tier: 'all', query: '', shown: SHOWN };
    p.find = el('input', { class: 'sx-input sx-find', type: 'search', placeholder: 'Find a song', 'aria-label': 'Find a song' });
    const switches = (list) => [['all', 'All'], ...list.map((t) => [t.id, t.label || `${t.points} · ${t.name}`])].map(([id, text]) => el('button', { type: 'button', 'data-tier': id, text }));
    p.tiers = el('div', { class: 'switch sx-tiers', role: 'group', 'aria-label': 'Songs by points' }, switches(tiers));
    p.listEl = el('ul', { class: 'sx-list' });
    p.more = el('button', { type: 'button', class: 'link sx-more' });
    p.heading = el('h2', { class: 'label sx-h', text: heading });
    p.el = el('section', { class: 'sx-pool', 'aria-label': 'Songs and their points' }, [p.heading, p.find, p.tiers, p.listEl, p.more]);

    // Bust-outs lead with the songs played most before they went away: the ones a room would call for.
    p.matching = () => {
      const q = p.query.trim().toLowerCase();
      const out = p.rows.filter((r) => (p.tier === 'all' || r.tier === p.tier) && (!q || r.title.toLowerCase().includes(q)));
      return p.tier === 'bustout' || p.tier === 'long' ? [...out].sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title)) : out;
    };

    p.render = () => {
      const out = p.matching(), on = new Set(picked());
      for (const b of p.tiers.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tier === p.tier));
      p.listEl.replaceChildren(...out.slice(0, p.shown).map((r) => el('li', {}, el('button', { type: 'button', class: 'sx-song', 'data-title': r.title, 'aria-pressed': String(on.has(r.title)) }, [
        el('span', { class: 'sx-pts num', text: String(r.points) }), el('span', { class: 'sx-t', text: r.title }),
        el('span', { class: 'sx-why mono muted', text: r.gap >= HUB.sixer.BUSTOUT_GAP ? `${fmt(r.gap)} out` : r.chance || `${r.recent} of ${p.window}` })]))));
      if (!out.length) p.listEl.append(el('li', { class: 'muted sx-none', text: 'No song on offer matches.' }));
      p.more.hidden = out.length <= p.shown;
      p.more.textContent = `Show all ${fmt(out.length)} songs`;
    };

    p.setRows = (next) => {
      p.rows = next;
      p.render();
    };

    // Another run's prices: its songs, its window and its own switch by points.
    p.setPrices = (prices) => {
      p.window = prices.window;
      p.tier = 'all';
      p.tiers.replaceChildren(...switches(prices.tiers));
    };

    // Show one tier from the top, the search cleared; returns the songs now listed.
    p.showTier = (tier) => {
      p.tier = tier;
      p.query = p.find.value = '';
      p.shown = SHOWN;
      p.render();
      return p.matching();
    };

    // on(node, event, handler): the view's own listener, removed when it is destroyed.
    p.wire = (on) => {
      on(p.listEl, 'click', (e) => { const b = e.target.closest('.sx-song'); if (b) onPick(b.dataset.title); });
      on(p.find, 'input', () => { p.query = p.find.value; p.shown = SHOWN; p.render(); });
      on(p.tiers, 'click', (e) => { const b = e.target.closest('button'); if (b) { p.tier = b.dataset.tier; p.shown = SHOWN; p.render(); } });
      on(p.more, 'click', () => { p.shown = Infinity; p.render(); });
    };
    return p;
  }

  HUB.sixerPool = Object.freeze({ make });
})();
