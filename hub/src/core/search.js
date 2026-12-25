// Jump to a show, a song or a venue/city by name. The index is built once at boot from ctx.data
// and filtered in memory on every keystroke; no change to data.json, no network.
(function () {
  const { el } = HUB;
  const MAX = 6;

  // Case-, accent- and apostrophe-insensitive, so "Saint Andrew's Hall" and "Saint Andrew’s Hall" match
  // the same way, and a date like "1999-12" falls out of plain substring matching with no special case.
  function fold(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’‘`]/g, '').toLowerCase();
  }

  // One row per venue, one per city with more than one venue (a city with a single venue would
  // only duplicate that venue's own row). Nights with no setlist are left out, same as shows below.
  function buildPlaces(ctx) {
    const venues = new Map(), cities = new Map();
    for (const s of ctx.derived.setlists()) {
      const v = s.venue;
      if (!venues.has(v)) venues.set(v, []);
      venues.get(v).push(s);
      if (v.city) {
        const key = v.city + '|' + (v.state || '');
        if (!cities.has(key)) cities.set(key, { city: v.city, state: v.state, shows: [] });
        cities.get(key).shows.push(s);
      }
    }
    const out = [];
    for (const [venue, shows] of venues) {
      const label = [venue.name, venue.city].filter(Boolean).join(', ');
      out.push({ label, shows, haystack: fold([venue.name, venue.city, venue.state].filter(Boolean).join(' ')) });
    }
    for (const { city, state, shows } of cities.values()) {
      const inOneVenue = new Set(shows.map((s) => s.venue)).size === 1;
      if (inOneVenue) continue;
      const label = [city, state].filter(Boolean).join(', ');
      out.push({ label, shows, haystack: fold([city, state].filter(Boolean).join(' ')) });
    }
    return out;
  }

  function buildIndex(ctx) {
    const shows = ctx.derived.setlists().map((s) => {
      const suffix = ctx.derived.showSuffix(s);
      const label = `${s.date}${suffix ? ' (' + suffix + ')' : ''} · ${[s.venue.name, s.venue.city].filter(Boolean).join(', ')}`;
      const haystack = fold([s.date, s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(' '));
      return { kind: 'show', i: s.i, label, haystack };
    });
    // Drumz is no song, so it is not offered as one; the nights that list it are still found as shows.
    const songs = ctx.data.songs.filter((song) => HUB.segueWords.isSong(ctx, song.i)).map((song) => ({
      kind: 'song', i: song.i, label: `${song.title} · ${HUB.fmt(song.timesPlayed)} play${song.timesPlayed === 1 ? '' : 's'}`,
      haystack: fold(song.title),
    }));
    const places = buildPlaces(ctx).map((p) => ({ kind: 'place', shows: p.shows, label: `${p.label} · ${p.shows.length} show${p.shows.length === 1 ? '' : 's'}`, haystack: p.haystack }));
    return { shows, songs, places };
  }

  // Every query token must occur somewhere in the item's haystack, in any order; results that
  // start with the first token sort first, ties kept in the index's own (chronological or
  // play-count) order since Array#sort is stable.
  function matchGroup(list, tokens) {
    const starts = (h) => (h.startsWith(tokens[0]) ? 0 : 1);
    return list.filter((item) => tokens.every((t) => item.haystack.includes(t)))
      .sort((a, b) => starts(a.haystack) - starts(b.haystack))
      .slice(0, MAX);
  }

  // An exact song title (fold("Stone") === fold("stone")) answers the query outright, so its
  // group moves ahead of Shows - otherwise shows at a partially-matching venue (e.g. "Blarney
  // Stone") outrank the song itself, since haystacks for shows include the venue name.
  function query(index, text) {
    const tokens = fold(text).trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const full = tokens.join(' ');
    const groups = [['Shows', matchGroup(index.shows, tokens)], ['Songs', matchGroup(index.songs, tokens)], ['Venues & cities', matchGroup(index.places, tokens)]];
    if (groups[1][1].some((item) => item.haystack === full)) groups.unshift(groups.splice(1, 1)[0]);
    return groups.filter(([, items]) => items.length);
  }

  // A show opens the night it names; a song jumps to Timelines with its row lit (pinned even if
  // it is not among the songs on show); a venue or city lights its shows in Every show, the
  // smallest existing mechanism for it, and opens the first one with a setlist.
  function jump(item) {
    if (item.kind === 'show') HUB.hub.openShow(item.i);
    else if (item.kind === 'song') {
      HUB.store.set({ song: item.i }, 'search');
      HUB.hub.open('timelines', { focus: true });
    } else {
      HUB.hub.open('every-show', { focus: true });
      const v = HUB.hub.view('every-show');
      if (v) {
        HUB.everyShowApi.light(v, item.shows);
        HUB.everyShowApi.pick(v, item.shows[0].i, 'search');
        HUB.clock.wake();
      }
    }
    HUB.hub.clearTry();
  }

  function build(ctx) {
    const index = buildIndex(ctx);
    let items = [], active = -1;

    const input = el('input', { type: 'text', class: 'search-input', id: 'search-input', role: 'combobox', 'aria-expanded': 'false',
      'aria-controls': 'search-listbox', 'aria-autocomplete': 'list', 'aria-activedescendant': '', autocomplete: 'off',
      placeholder: 'Search shows, songs, venues… (press /)', 'aria-label': 'Search shows, songs, venues and cities' });
    const list = el('ul', { class: 'search-listbox', id: 'search-listbox', role: 'listbox', 'aria-label': 'Search results', hidden: true });
    const status = el('p', { class: 'sr-only', 'aria-live': 'polite' });
    const field = el('div', { class: 'search-field' }, [input, list, status]);
    const toggle = el('button', { type: 'button', class: 'search-toggle', 'aria-label': 'Search' }, HUB.icon('search', 18));
    const root = el('div', { class: 'search', role: 'search' }, [toggle, field]);

    function close() {
      items = []; active = -1;
      list.hidden = true;
      list.replaceChildren();
      status.textContent = '';
      input.setAttribute('aria-expanded', 'false');
      input.setAttribute('aria-activedescendant', '');
      root.classList.remove('open');
    }

    function highlight() {
      for (const [i, node] of list.querySelectorAll('[role="option"]').entries()) node.setAttribute('aria-selected', String(i === active));
      input.setAttribute('aria-activedescendant', active >= 0 ? 'search-opt-' + active : '');
      const node = list.querySelector('[aria-selected="true"]');
      if (node) node.scrollIntoView({ block: 'nearest' });
    }

    function render() {
      const hasQuery = fold(input.value).trim().length > 0;
      const groups = query(index, input.value);
      items = groups.flatMap(([, group]) => group);
      active = -1;
      if (hasQuery && !items.length) {
        list.replaceChildren(el('li', { class: 'search-empty', role: 'presentation', text: 'No shows, songs or places match' }));
      } else {
        list.replaceChildren(...groups.flatMap(([name, group]) => [
          el('li', { class: 'search-group-label', role: 'presentation', text: name }),
          ...group.map((item) => el('li', { class: 'search-option', role: 'option', id: 'search-opt-' + items.indexOf(item), 'aria-selected': 'false' },
            item.kind === 'show' ? [HUB.nightBadge.make(ctx, ctx.data.shows[item.i], HUB.nightBadge.SIZE.row), item.label]
              : item.kind === 'song' ? [HUB.songDisc.make(ctx, item.i, HUB.songDisc.SIZE.row), item.label] : item.label)),
        ]));
      }
      const open = hasQuery || !!items.length;
      list.hidden = !open;
      input.setAttribute('aria-expanded', String(open));
      status.textContent = !hasQuery ? '' : items.length ? `${items.length} result${items.length === 1 ? '' : 's'}` : 'No shows, songs or places match';
    }

    function go(item) {
      close();
      input.value = '';
      input.blur();
      jump(item);
    }

    input.addEventListener('input', render);
    input.addEventListener('focus', () => root.classList.add('open'));
    input.addEventListener('blur', () => setTimeout(close, 0));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); input.blur(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { active = (active + 1) % items.length; highlight(); } return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { active = (active - 1 + items.length) % items.length; highlight(); } return; }
      if (e.key === 'Enter') { e.preventDefault(); const item = items[active >= 0 ? active : 0]; if (item) go(item); return; }
    });
    list.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const li = e.target.closest('.search-option');
      if (li) go(items[+li.id.slice('search-opt-'.length)]);
    });
    toggle.addEventListener('click', () => { root.classList.add('open'); input.focus(); });

    // A global "/" shortcut, same as most search-first sites, but never while the reader is
    // already typing into another field.
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.defaultPrevented) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      root.classList.add('open');
      input.focus();
    });

    return root;
  }

  HUB.search = Object.freeze({ build, fold });
})();
