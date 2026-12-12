// The home screen's first picture: one real night, drawn the way Inside one show draws it, with
// every part a door. A night played on today's date leads; failing that, the top-rated night.
// Deal another night draws a different one, and the strip above (core/home-strip.js) can hand it any
// night. Under the drawing the same night prints as a plain setlist line whose songs are links, so the
// keyboard and a screen reader get every door too. Four more doors answer for the night's year.
(function () {
  const { el, fmt } = HUB;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DEAL_MIN = 8; // the fewest songs a dealt night carries, so the drawing has something to show
  const STAGE_MIN = 640; // narrower than this, the arc layout turns vertical; the home keeps it across and scrolls

  const today = (now = new Date()) => ({
    mmdd: String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0'),
    day: `${now.getDate()} ${MONTHS[now.getMonth()]}`,
  });
  const where = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');
  const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;

  // Today's night if one has a setlist (picked as Every show's On this day picks it), else the top-rated night.
  function firstNight(ctx, mmdd) {
    const open = ctx.derived.onThisDay(mmdd).open;
    if (open) return { show: open, today: true };
    const top = ctx.derived.setlists().filter((s) => s.countable && s.votes >= 20).reduce((a, b) => (b.avg > a.avg ? b : a));
    return { show: top, today: false };
  }

  function deal(ctx, current) {
    const pool = ctx.derived.setlists().filter((s) => s.countable && s.tracks.length >= DEAL_MIN && s.i !== current.i);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // Each year's answers for the year doors, and a night's place in its year.
  function yearFacts(ctx) {
    const rows = new Map(), share = new Map(ctx.derived.yearly().map((r) => [r.y, r.share]));
    for (const s of ctx.derived.countable()) {
      const r = rows.get(s.year) || { nights: [], states: new Set() };
      r.nights.push(s.i);
      // States and provinces as Follow the Tour's States lens counts them, so the door and the lens it opens agree.
      if (HUB.dotLayouts.TILES[HUB.dotLayouts.placeKey(s)]) r.states.add(HUB.dotLayouts.placeKey(s));
      rows.set(s.year, r);
    }
    const top = new Map();
    for (const [song, byYear] of ctx.derived.songYearly()) {
      for (const [y, n] of byYear) if (!top.has(y) || n > top.get(y).n) top.set(y, { song, n });
    }
    return {
      of: (y) => { const r = rows.get(y), t = top.get(y); return { nights: r.nights.length, states: r.states.size, top: t ? t.song : null, topN: t ? t.n : 0, share: share.get(y) }; },
      place: (s) => { const r = rows.get(s.year); return `${s.year} · night ${fmt(r.nights.indexOf(s.i) + 1)} of ${fmt(r.nights.length)}`; },
    };
  }

  // How many different songs each song has segued into, from every setlist.
  function partners(ctx) {
    const m = new Map();
    for (const p of ctx.derived.pairs().list) m.set(p.a, (m.get(p.a) || 0) + 1);
    return m;
  }

  // The song the night is known by on its Song connections door: the one it came back to, else
  // the one with the most places to go next.
  function keySong(show, ctx, links) {
    const back = ctx.derived.returns(show)[0];
    if (back) return show.tracks[back[0]].song;
    return show.tracks.map((t) => t.song).reduce((a, b) => ((links.get(b) || 0) > (links.get(a) || 0) ? b : a));
  }

  function facts(show, ctx) {
    const n = show.tracks.length;
    if (!n) return [show.votes ? `${show.avg.toFixed(2)} from ${plural(show.votes, 'vote')}` : null, 'No setlist in the archive'].filter(Boolean).join(' · ');
    let segues = 0;
    for (let k = 0; k < n - 1; k++) if (ctx.derived.segueAt(show, k)) segues++;
    const rating = show.votes ? `${show.avg.toFixed(2)} from ${plural(show.votes, 'vote')}` : null;
    return [rating, plural(n, 'song'), plural(segues, 'segue'), plural(ctx.derived.returns(show).length, 'reprise')].filter(Boolean).join(' · ');
  }

  // The setlist line, in the form Inside one show prints: "Set I: A > B, C". Each song is a link to Song connections.
  function setlistLine(show, ctx, openSong) {
    const out = [];
    show.tracks.forEach((t, k) => {
      const next = show.tracks[k + 1];
      if (k === 0 || show.tracks[k - 1].set !== t.set) out.push(el('span', { class: 'night-set', text: (k ? ' · ' : '') + ctx.data.setNames[t.set] + ': ' }));
      out.push(el('a', { class: 'link', href: '#connections', 'data-k': k, text: ctx.data.songs[t.song].title, onclick: openSong(t.song) }));
      if (next && next.set === t.set) out.push(t.segue ? ' > ' : ', ');
    });
    return out;
  }

  // The arc layout leaves room above the line for the tallest return any night could have; the
  // home crops its drawing down to this night's own arcs and bust-out tags, set names just above.
  function crop(draw) {
    const G = draw.G, root = draw.root;
    const tops = [G.base - 40, ...G.arcs.map(([a, b]) => G.base - G.arcH(a, b)),
      ...[...root.querySelectorAll('.bust rect')].map((r) => +r.getAttribute('y'))];
    const y0 = Math.max(0, Math.min(...tops) - 34);
    root.querySelectorAll('text.lbl').forEach((t) => t.setAttribute('y', y0 + 18));
    root.setAttribute('viewBox', `0 ${y0} ${G.W} ${G.H - y0}`);
    root.setAttribute('height', G.H - y0);
  }

  function keyDoor(def, ctx, line, onclick) {
    return el('a', { class: 'key-door', href: '#' + def.id, 'data-id': def.id, onclick }, [
      el('span', { class: 'key-pic' }, def.art(ctx)),
      el('span', { class: 'key-text' }, [el('span', { class: 'label key-name', text: def.title }), el('span', { class: 'key-line' }, line)]),
    ]);
  }

  // A click handler that leaves a modified or middle click to the browser, like a tile's.
  const plain = (fn) => (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    fn();
  };

  function build(host, ctx, opts = {}) {
    const links = partners(ctx), years = yearFacts(ctx);
    const parts = {
      kicker: el('p', { class: 'label night-kicker' }),
      date: el('a', { class: 'night-date', id: 'night-date' }),
      where: el('p', { class: 'night-where' }),
      facts: el('p', { class: 'night-facts mono' }),
      keys: el('div', { class: 'night-keys' }),
      stage: el('div', { class: 'night-stage scroll-x' }),
      setlist: el('p', { class: 'night-setlist mono' }),
      said: el('p', { class: 'sr-only', 'aria-live': 'polite' }),
    };
    const draw = HUB.arcDraw(parts.stage, ctx);
    let show = null, width = 0;

    const openSong = (song) => plain(() => { HUB.store.set({ song }, 'home'); HUB.hub.open('connections', { focus: true }); });
    const play = el('button', { type: 'button', class: 'pill night-play' }, [HUB.icon('play', 14, true), 'Play this night']);
    const again = el('button', { type: 'button', class: 'btn night-deal', text: 'Deal another night' });
    play.addEventListener('click', () => {
      HUB.store.set({ show: show.i, cursor: 0, named: -1, playing: true }, 'home');
      HUB.hub.open('one-show', { focus: true });
    });
    parts.date.addEventListener('click', plain(() => HUB.hub.openShow(show.i)));
    again.addEventListener('click', () => {
      put(deal(ctx, show), 'Dealt from the archive', true);
      parts.said.textContent = `Dealt ${show.date}, ${where(show)}.`;
      if (opts.onDeal) opts.onDeal(show);
    });
    // A song in the drawing is a door to Song connections; pointing at one rings it.
    parts.stage.addEventListener('click', (e) => {
      const k = e.target.closest('[data-k]');
      if (k) openSong(show.tracks[+k.dataset.k].song)(e);
    });
    parts.stage.addEventListener('pointerover', (e) => {
      const k = e.target.closest('[data-k]');
      draw.setCursor(k ? +k.dataset.k : -1);
    });
    parts.stage.addEventListener('pointerleave', () => draw.setCursor(-1));

    function paint(animate) {
      width = parts.stage.clientWidth;
      if (!show.tracks.length) { parts.stage.replaceChildren(); return; }
      if (!parts.stage.contains(draw.root)) parts.stage.replaceChildren(draw.root);
      draw.render(show, Math.max(STAGE_MIN, width), { animate: animate && !HUB.env.reducedMotion });
      crop(draw);
    }

    function put(s, kicker, animate) {
      show = s;
      parts.kicker.textContent = kicker;
      parts.date.textContent = s.date;
      parts.date.href = '#one-show-' + ctx.data.showKey[s.i];
      parts.where.textContent = where(s);
      parts.facts.textContent = facts(s, ctx);
      const song = s.tracks.length ? keySong(s, ctx, links) : null;
      const tour = HUB.registry.get('follow-the-tour'), web = HUB.registry.get('connections');
      parts.keys.replaceChildren(
        keyDoor(tour, ctx, [`${s.year}, show by show`], plain(() => { HUB.store.set({ year: s.year }, 'home'); HUB.hub.open('follow-the-tour', { focus: true }); })),
        song == null ? keyDoor(web, ctx, ['No setlist that night'], plain(() => HUB.hub.open('connections', { focus: true })))
          : keyDoor(web, ctx, [el('b', { text: ctx.data.songs[song].title }), ` has segued into ${plural(links.get(song) || 0, 'song')}`], openSong(song)),
      );
      if (opts.years) opts.years.replaceChildren(...yearDoors(s, ctx, years));
      play.hidden = !s.tracks.length;
      parts.stage.classList.toggle('waiting', !!opts.wait && !landed);
      paint(animate && landed);
      parts.setlist.replaceChildren(...setlistLine(s, ctx, openSong));
    }

    let landed = !opts.wait;
    host.replaceChildren(
      el('div', { class: 'night-head' }, [
        el('div', { class: 'night-id' }, [parts.kicker, el('h2', { class: 'night-h' }, parts.date), parts.where, parts.facts]),
        parts.keys,
        el('div', { class: 'night-acts' }, [play, again]),
      ]),
      parts.stage,
      parts.setlist,
      parts.said,
    );
    put(opts.first.show, opts.first.kicker, true);
    return {
      resize: () => { if (parts.stage.clientWidth && parts.stage.clientWidth !== width) paint(false); },
      // The strip's disc came to rest on a night: draw it at once, named by its place in its year.
      put: (s) => put(s, years.place(s), false),
      // The entrance is over: the first night draws in.
      land(animate) { if (landed) return; landed = true; put(show, parts.kicker.textContent, animate); },
    };
  }

  // The doors that answer for the night's year: its nights, its states and provinces, its most-played
  // song and how much of it segued. Each opens its view on that year.
  function yearDoors(s, ctx, years) {
    const y = years.of(s.year);
    const door = (id, label, line) => {
      const a = el('a', { class: 'year-door', href: '#' + id, 'data-id': id }, [el('span', { class: 'label', text: label }), el('span', {}, line)]);
      a.addEventListener('click', plain(() => {
        HUB.store.set({ show: s.i }, 'home');
        HUB.hub.open(id, { focus: true });
        const inst = HUB.hub.instance(id);
        if (inst && inst.showYear) inst.showYear(s.year);
      }));
      return a;
    };
    return [
      door('every-show', 'Every show', [el('b', { text: fmt(y.nights) }), ` night${y.nights === 1 ? '' : 's'} in ${s.year}`]),
      door('follow-the-tour', 'Toured', [el('b', { text: fmt(y.states) }), ` state${y.states === 1 ? '' : 's'} and provinces`]),
      door('top-songs', 'Most played', y.top == null ? ['No setlists that year'] : [el('b', { text: ctx.data.songs[y.top].title }), `, ${plural(y.topN, 'night')}`]),
      door('segues-by-year', 'Segued', y.share == null ? ['Too few songs on record'] : [el('b', { text: HUB.pct(y.share) }), ` of songs in ${s.year}`]),
    ];
  }

  // The three doors under the totals: tonight's date in other years, the newest night, and search.
  function doors(ctx) {
    const day = today(), shows = ctx.derived.onThisDay(day.mmdd).shows;
    const newest = ctx.derived.setlists().filter((s) => s.countable).at(-1);
    const years = shows.map((s) => s.year);
    const dayLine = !shows.length ? 'Never played on this date'
      : shows.length === 1 ? `${years[0]}` : `${shows.length} nights, ${years[0]} to ${years[years.length - 1]}`;
    const onDay = el('a', { class: 'door', href: '#every-show', 'data-door': 'on-this-day' }, [el('span', { class: 'label', text: `On ${day.day}` }), el('span', { text: dayLine })]);
    onDay.addEventListener('click', plain(() => {
      HUB.hub.open('every-show', { focus: true });
      const tryBtn = [...document.querySelectorAll('#every-show [data-try]')].find((b) => b.textContent === 'On this day');
      if (tryBtn) tryBtn.click();
    }));
    const last = el('a', { class: 'door', href: '#one-show-' + ctx.data.showKey[newest.i], 'data-door': 'newest' },
      [el('span', { class: 'label', text: 'Newest night' }), el('span', { text: [newest.date, newest.venue.city].filter(Boolean).join(', ') })]);
    last.addEventListener('click', plain(() => HUB.hub.openShow(newest.i)));
    const find = el('button', { type: 'button', class: 'door', 'data-door': 'search' },
      [el('span', { class: 'label', text: 'Find your show' }), el('span', { text: 'A date, a room or a city' })]);
    find.addEventListener('click', () => {
      const input = document.getElementById('search-input');
      if (!input) return;
      input.closest('.search').classList.add('open');
      input.focus();
    });
    return [onDay, last, find];
  }

  // The night the home opens on, and the line over it.
  function opening(ctx) {
    const day = today(), first = firstNight(ctx, day.mmdd);
    return { show: first.show, kicker: first.today ? `On this day · ${day.day}` : 'Top-rated night' };
  }

  HUB.homeNight = Object.freeze({ build, doors, opening, firstNight, keySong, partners });
})();
