// Call the Jam's boards, a screen of their own: today's, this week's and all time, one at a time behind three tabs. It has
// no tile: the game's result leads here, and so do the Menu and a link to the all-time board (core/router.js), which
// lands on that tab. Every board is kept by the page's own server (server/game/jam-route.js) and asked for afresh each
// time it is turned to, so a score just added is in it. The two that add days up are name-that-jam-totals.js's. A score
// is put up from the game's result, never from here (name-that-jam-board.js).
(function () {
  const { el, fmt } = HUB;
  const TABS = Object.freeze([['today', 'Today'], ['week', 'This week'], ['all-time', 'All time']]);

  const scoreWords = (e) => [e.secs ? `${e.secs} s` : 'not named', e.night ? 'and the night' : null, HUB.fiveBoard.pointsWords(e.points)]
    .filter(Boolean).join(' · ');

  // The day's board: everyone who put that day's game on it, players on the same points sharing a place.
  function today(day) {
    const { askDay, mineOf, row, UNREACHABLE } = HUB.jamRows;
    let entries = null, asks = 0, gone = false;
    const heading = el('h2', { class: 'label sx-h', text: 'Today’s board' });
    const own = el('p', { class: 'nj-own', role: 'status' });
    const list = el('ol', { class: 'sx-board' });
    const box = el('div', { class: 'nj-today', hidden: true }, [heading, el('p', { class: 'nj-cadence muted', text: 'New game each day, and a fresh board with it.' }), own, list]);

    function show() {
      const me = mineOf(entries), n = entries.length;
      heading.textContent = n ? `Today’s board · ${fmt(n)} player${n === 1 ? '' : 's'}` : 'Today’s board';
      own.textContent = me ? `You’re ${HUB.fiveBoard.place(me.rank)} of ${fmt(n)}.` : n ? '' : 'Nobody’s on it yet.';
      own.hidden = !own.textContent;
      list.replaceChildren(...entries.map((e) => row(e, e === me, scoreWords(e))));
    }

    async function load() {
      const ask = ++asks, got = await askDay(day);
      if (gone || ask !== asks) return;
      if (got) { entries = got; show(); } else if (!entries) { own.textContent = UNREACHABLE; own.hidden = false; }
    }

    return Object.freeze({ el: box, load, loaded: () => !!entries, close() { gone = true; } });
  }

  const dayNow = () => HUB.jamGame.dayNumber(new Date());

  function poster(root, ctx, at) {
    const day = dayNow();
    const boards = { today: today(day), week: HUB.jamTotals.week(day), 'all-time': HUB.jamTotals.allTime() };
    const tabs = TABS.map(([which, text]) => el('button', { type: 'button', 'data-board': which, text }));
    const v = { day, boards, tabs, on: null };
    root.append(el('section', { class: 'nj-board', 'aria-label': 'Call the Jam’s boards' }, [
      el('div', { class: 'switch', role: 'group', 'aria-label': 'Which board' }, tabs), ...TABS.map(([which]) => boards[which].el),
      el('a', { class: 'link nj-togame', href: '#name-that-jam', text: '← Today’s jam', onclick: HUB.hub.go('name-that-jam') })]));
    bringUp(v, boards[at.step] ? at.step : 'today');
    return v;
  }

  function bringUp(v, which) {
    v.on = which;
    for (const b of v.tabs) b.setAttribute('aria-pressed', String(b.dataset.board === which));
    for (const [name, board] of Object.entries(v.boards)) board.el.hidden = name !== which;
    v.boards[which].load();
  }

  function turnTo(v, which) {
    if (dayNow() === v.day) bringUp(v, which);
    else HUB.hub.reopen(which);
  }

  function mount(v) {
    const seen = () => { if (!document.hidden && (dayNow() !== v.day || !v.boards[v.on].loaded())) turnTo(v, v.on); };
    for (const b of v.tabs) b.addEventListener('click', () => turnTo(v, b.dataset.board));
    document.addEventListener('visibilitychange', seen);
    return { destroy() { document.removeEventListener('visibilitychange', seen); for (const board of Object.values(v.boards)) board.close(); } };
  }

  const tries = [
    { label: 'What starts over on Monday?', run(v) {
      turnTo(v, 'week');
      const G = HUB.jamGame, last = G.weekOf(dayNow()).to;
      const sunday = new Date(G.dateOf(last)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
      return `The week’s board: this one ends on Sunday, ${sunday}, and everyone begins at 0 again on Monday, while all time keeps adding up.`;
    } },
    { label: 'Who can see my name?', run(v) {
      turnTo(v, 'today');
      return `Everyone who opens the boards sees the name you gave and your score out of ${HUB.jamGame.maxScore(dayNow())}, but never the songs you tried.`;
    } },
  ];

  HUB.register({ id: 'jam-boards', by: 'dommango', order: 6.6, group: 'games', title: 'Call the Jam boards', retired: () => true,
    does: 'See who leads Call the Jam today, this week and all time.', tries, poster, mount });
})();
