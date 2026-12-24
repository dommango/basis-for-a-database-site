// Call the Jam: hear a second of today's take, then name the song or hear more of it; then say which night it was taped
// on; then see how the day went. Three steps on the one page, each taking the last one's place. The rules live in
// name-that-jam-game.js, the strip and the play button in name-that-jam-deck.js, the streak cards in
// name-that-jam-week.js, the song finder in name-that-jam-names.js, the night step in name-that-jam-nights.js, the
// result in name-that-jam-result.js, the sound in name-that-jam-sound.js, the wait for its tape in
// name-that-jam-fetch.js and name-that-jam-wait.js, the way onto the day's board in name-that-jam-board.js (the boards are a screen of
// their own, jam-boards.js), and the count of how
// far games get in name-that-jam-steps.js; this file is the page. Games are kept in this browser (long-segue:jam), so
// the streak is the reader's own; a score reaches the board only once they have put one there, and by itself after that
// unless they turn that off. The home screen's tile is worded in name-that-jam-tile.js. The day's clip is fetched from
// the tape hosts as this page opens, so it is ready by the first press; nothing plays until that press, and the home
// screen's tile fetches nothing.
//
// The same page plays a past jam for fun (`past`, opened from past-jams.js): all blue, under a ribbon that says so, kept
// under a key of its own (PAST_STORE) that nothing here reads for the streak, and with no streak card, no board, no
// step counted and no word to the site's own server.
//
// The night is asked for once the song is named or lost, on days whose rules score it, and the day is over once it is
// called or waved off. A night on record before its song (the rules allow it) ends the day with the song. The year of
// the night is there for the asking, free, from the first screen on.
(function () {
  const { el, fmt } = HUB;
  const STORE = 'jam';
  const PAST_STORE = 'jam-past';
  const OPTIONS = 6;
  // What the status line says of a press that never sounded.
  const SAYS = Object.freeze({
    failed: 'The tape would not load. It comes from archive.org, which can be slow to answer. To try again, press play.',
    late: 'The tape still hasn’t come. This page is still waiting for it: press play to keep listening for it, or come back in a few minutes.',
    came: 'The tape is in: press play to hear it.',
  });

  const night = (ctx, s) => HUB.jamNights.label(s, ctx.derived.showSuffix(s));

  function puzzle(ctx, day) {
    const G = HUB.jamGame, take = G.pick(G.archivePools(ctx.data), day);
    return take && Object.freeze({ day, take, title: ctx.data.songs[take.song].title });
  }

  // What every page of past jams says of itself.
  const ribbon = () => el('p', { class: 'nj-ribbon', text: 'Just for fun · nothing here counts' });

  const readGames = (store) => HUB.jamGame.readRecord(HUB.storage.get(store));

  const poster = (root, ctx) => build(root, ctx, { day: HUB.jamGame.dayNumber(new Date()) });

  // The page for one day: today's, or a `past` one.
  function build(root, ctx, { day, past = false }) {
    const G = HUB.jamGame, p = puzzle(ctx, day), store = past ? PAST_STORE : STORE;
    if (!p) return HUB.tooThin(root, 'No take on record is on tape and long enough to play, so there is no jam to name.');
    const songs = HUB.jamNames.index(ctx.data.songs.filter((s) => !/^unknown$/.test(s.title)).sort((a, b) => b.timesPlayed - a.timesPlayed));
    const v = { ctx, p, songs, only: null, now: null, listens: 0, past, store, record: readGames(store), status: '' };
    const on = new Date(G.dateOf(p.day)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: past ? 'numeric' : undefined, timeZone: 'UTC' });
    v.title = el('p', { class: 'label nj-title', text: `${past ? 'Past jam' : 'Today'} · #${p.day} · ${on}` });
    v.wait = HUB.jamWait();
    v.deck = HUB.jamDeck({ wait: v.wait.el });
    v.week = past ? null : HUB.jamWeek();
    v.clues = el('ul', { class: 'nj-clues', 'aria-label': 'Hints' });
    v.year = el('button', { type: 'button', class: 'link nj-year', text: 'Show me the year' });
    v.box = el('input', { type: 'text', class: 'nj-find', autocomplete: 'off', 'aria-label': 'Name the song', 'aria-describedby': 'nj-hint' });
    v.more = el('button', { type: 'button', class: 'btn nj-more' });
    v.hint = el('p', { class: 'nj-hint muted', id: 'nj-hint', text: 'One name per length. Tap a song to lock it in.' });
    v.opts = el('div', { class: 'nj-opts', role: 'group', 'aria-label': 'Songs that match' });
    v.ask = el('div', { class: 'nj-ask' }, [el('div', { class: 'nj-choice' }, [v.box, v.more]), v.hint, v.opts]);
    v.tried = el('ol', { class: 'nj-tried', 'aria-label': 'Your names' });
    v.banner = el('div', { class: 'nj-banner', tabindex: '-1' });
    v.nights = nightStep(v);
    v.result = result(v);
    v.board = past ? null : HUB.jamBoard({ day: p.day, game: () => game(v) });
    root.classList.toggle('nj-past', past);
    root.append(...[past ? ribbon() : null, el('div', { class: 'nj-song' }, [v.title, v.banner, v.deck.strip, v.tried, v.deck.el, v.clues, v.year, v.ask]),
      past ? null : v.week.el, v.nights.el, v.result.el, past ? null : v.board.el,
      past ? el('button', { type: 'button', class: 'link nj-allpast', text: '← All past jams', onclick: () => HUB.hub.reopen(`from-${p.day}`) }) : null,
      el('div', { class: 'try-slot' }),
      ...(past ? [] : [el('a', { class: 'link nj-topast', href: '#past-jams', text: 'Play a past jam, just for fun', onclick: HUB.hub.go('past-jams') }),
        el('a', { class: 'link nj-topast', href: '#move-jam', text: 'Move to another device', onclick: HUB.hub.go('move-jam') })])].filter(Boolean));
    render(v);
    return v;
  }

  // The nights of the day's song, oldest first.
  const songNights = ({ ctx, p }) => HUB.jamGame.nights(ctx.data, p.take.song);
  // The day's hints, as { [kind]: text }.
  const hintsOf = (v) => Object.fromEntries(HUB.jamGame.hints(game(v), v.p.day, v.p.take, v.p.title).map((h) => [h.kind, h.text]));

  function nightStep(v) {
    const { ctx } = v;
    return HUB.jamNights.finder({
      nights: songNights(v),
      keyOf: (s) => ctx.data.showKey[s.i],
      suffixOf: (s) => ctx.derived.showSuffix(s),
      state: () => ({ open: !!game(v).r && !done(v), known: hintsOf(v).year || '' }),
      onPick: (key) => pickNight(v, key),
      onReveal: () => reveal(v),
    });
  }

  function result(v) {
    const { ctx, p, past } = v;
    return HUB.jamResult({ day: p.day, past, title: p.title, answer: p.take.show, nights: songNights(v), tours: HUB.toursOf(ctx.derived.countable()),
      showOf: (key) => ctx.data.shows[ctx.data.showKey.indexOf(key)] || null, suffixOf: (s) => ctx.derived.showSuffix(s),
      url: new URL(past ? '#past-jams' : '#name-that-jam', location.href).href.replace(/^https?:\/\//, '') });
  }

  const game = (v) => HUB.jamGame.game(v.record, v.p.day);
  const done = (v) => HUB.jamGame.over(game(v), v.p.day);

  // Count the steps this game has now reached. Each is told once a day however often it is asked for, a past jam's never.
  function reached(v, ...steps) {
    if (v.past) return;
    const g = game(v), left = g.r && !done(v) ? ['night'] : [];
    for (const step of [...steps, ...left, ...(done(v) ? ['finished'] : [])]) HUB.jamSteps.count(v.p.day, step);
  }

  // What the status line says while the song is still to be named.
  function saying(v, g, can) {
    if (g.r) return '';
    if (!g.h) return 'One second of tape. Name the song.';
    return can ? `Heard ${g.h} s.` : `Not that one. The next name needs ${HUB.jamGame.next(g)} s.`;
  }

  // The length the play button plays: the longest heard again while it can still be named, else the next one up.
  const lengthNow = (v) => (HUB.jamGame.canGuess(v.record, v.p.day) ? game(v).h : HUB.jamGame.next(game(v)));

  // The strip, the play button and the status line: all that changes with the sound while the game stands still.
  function renderDeck(v) {
    const g = game(v), can = HUB.jamGame.canGuess(v.record, v.p.day);
    v.deck.render({ g, now: v.now, secs: lengthNow(v), again: can, over: done(v), says: v.status || saying(v, g, can) });
    v.result.sounding(!!v.now && !!v.now.whole);
  }

  // The whole page, for a change to the game itself.
  function render(v) {
    const G = HUB.jamGame, g = game(v), can = G.canGuess(v.record, v.p.day);
    renderDeck(v);
    v.week?.render(v.record, v.p.day);
    const { year, letter } = hintsOf(v);
    v.clues.hidden = !!g.r || !(year || letter);
    v.clues.replaceChildren(...[year && ['year', 'From a night in ', year], letter && ['letter', 'The song starts with ', letter]].filter(Boolean)
      .map(([kind, words, text]) => el('li', { class: 'nj-clue', 'data-kind': kind }, [words, el('b', { text }), '.'])));
    v.year.hidden = !!g.r || !G.canReveal(v.record, v.p.day);
    v.ask.hidden = !can;
    if (can) choices(v, g);
    v.tried.hidden = !!g.r || !g.g.length;
    v.tried.replaceChildren(...g.g.map(([secs, t]) => el('li', { class: 'nj-miss' }, [el('span', { class: 'mono muted', text: `${secs} s` }), el('s', { text: t })])));
    banner(v, g);
    v.nights.render();
    if (done(v)) v.result.show(v.record, v.deck.el, v.board?.el);
    v.board?.render();
  }

  // The two ways on after a clip: name the song for what it is worth now, or hear the next length for less.
  function choices(v, g) {
    const G = HUB.jamGame, pts = G.POINTS[g.h], next = G.next(g);
    v.box.placeholder = `Name the song for ${pts} point${pts === 1 ? '' : 's'}`;
    v.more.hidden = !next;
    if (next) v.more.textContent = `Hear ${next} s instead, for ${G.POINTS[next]}`;
    options(v);
  }

  // The songs the typed text matches, first OPTIONS of them listed. With more than one, the first says how to name it:
  // Enter (a phone's Go) names a song only when it is the only match, so a slip never spends the length's one name.
  function options(v) {
    const found = HUB.jamNames.find(v.songs, v.box.value, new Set(game(v).g.map(([, t]) => t)));
    v.only = found.length === 1 ? found[0].s.i : null;
    v.opts.replaceChildren(...found.slice(0, OPTIONS).map((x, k) => el('button', { type: 'button', class: 'nj-opt', 'data-i': x.s.i }, [
      el('span', { text: x.s.title }), k === 0 && found.length > 1 ? el('span', { class: 'nj-tap mono muted', text: 'Tap to name it' }) : null])));
    if (v.box.value.trim() && !found.length) v.opts.append(el('p', { class: 'muted', text: 'No song by that name.' }));
  }

  // The song, once it is named or lost and while its night is still being looked for.
  function banner(v, g) {
    const G = HUB.jamGame;
    v.banner.hidden = !g.r || done(v);
    if (v.banner.hidden) return;
    v.banner.classList.toggle('lost', g.r === 'lost');
    v.banner.replaceChildren(el('p', {}, [el('span', { class: 'label', text: g.r === 'won' ? `Named in ${G.namedAt(g)} s` : 'Not this time. It was' }), ' ', el('b', { text: v.p.title })]),
      el('span', { class: 'num nj-banner-pts', text: `+${G.points(g)}` }));
  }

  // A step has taken the last one's place: put the reader at its top, wherever they had scrolled to.
  function land(n) {
    n.focus({ preventScroll: true });
    if (n.getBoundingClientRect().top < parseFloat(getComputedStyle(n).scrollMarginTop)) n.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  // Only this day's game is written over what is kept, so a tab open on another day loses nothing.
  function save(v, record) {
    const { day } = v.p;
    if (record === v.record) return;
    v.record = record;
    HUB.storage.set(v.store, JSON.stringify({ days: { ...readGames(v.store).days, [day]: record.days[day] } }));
  }

  // What the sound is doing now ({ phase, secs, on, whole }, name-that-jam-deck.js), or null. The ring fills on the hub's own
  // clock; where that runs no frames (reduced motion) it stands full for as long as the clip plays.
  function setNow(v, now) {
    v.now = now && Object.freeze(now);
    const playing = !!now && now.phase === 'play';
    v.deck.fill(playing && (HUB.env.reducedMotion || !HUB.clock.quality()) ? 1 : 0);
    if (playing) HUB.clock.wake();
  }

  // Play or a length pressed: inside the press the sound is unlocked, then the clip plays. A listen past the longest heard
  // raises it, once the tape has really started.
  // Once it has played, the song box is ready to type in, unless the reader is already typing.
  async function listen(v, secs) {
    v.sound.open();
    const mine = ++v.listens;
    v.status = `Finding the tape for ${secs} s…`;
    setNow(v, { phase: 'cue', secs });
    renderDeck(v);
    const out = await v.sound.play(secs, { started() {
      if (mine !== v.listens) return;
      v.status = `Playing ${secs} s…`;
      setNow(v, { phase: 'play', secs });
      const record = HUB.jamGame.heard(v.record, v.p.day, secs);
      if (record === v.record) { renderDeck(v); return; }
      save(v, record);
      render(v);
      reached(v, 'heard');
    } });
    if (mine !== v.listens) return;
    ended(v, mine, out);
    const at = document.activeElement, busy = at && at.matches('input, textarea');
    if (out === 'played' && !v.ask.hidden && !busy) v.box.focus();
  }

  // The sound is over, however it ended.
  function ended(v, mine, out) {
    setNow(v, null);
    v.status = SAYS[out] || '';
    renderDeck(v);
    if (out === 'late') arrives(v, mine);
  }

  // The song is named or lost: the tape plays on from where the clip began, inside the press that settled it; or, with
  // `whole`, the whole jam from its first second, inside the press that asked for it.
  async function playOn(v, whole = false) {
    v.sound.open();
    const mine = ++v.listens;
    v.status = '';
    setNow(v, { phase: 'cue', on: true, whole });
    renderDeck(v);
    const o = { started() { setNow(v, { phase: 'on', on: true, whole }); renderDeck(v); } };
    const out = await (whole ? v.sound.playWhole(o) : v.sound.playOn(o));
    if (mine === v.listens) ended(v, mine, out);
  }

  function stopTape(v) {
    v.listens++;
    v.sound.stop();
    setNow(v, null);
    renderDeck(v);
    if (done(v)) v.result.focusWhole(); else v.deck.focusReplay();
  }

  // A press that stopped waiting leaves the tape on its way: say so when it comes, or that it won't, unless the reader has
  // pressed again since.
  async function arrives(v, mine) {
    const got = await v.sound.load();
    if (mine !== v.listens || !v.wait.el.isConnected) return;
    v.status = SAYS[got ? 'came' : 'failed'];
    renderDeck(v);
  }

  function name(v, i) {
    const s = v.ctx.data.songs[i];
    save(v, HUB.jamGame.guess(v.record, v.p.day, s.title, i === v.p.take.song));
    v.box.value = '';
    if (!v.now) v.status = '';
    render(v);
    if (game(v).r) { playOn(v); land(done(v) ? v.result.card : v.banner); } else { v.deck.shake(); v.deck.focusPlay(); }
    reached(v, 'named');
    if (done(v)) v.board?.load();
  }

  // The night called, as the archive's key for that show; '' is the reader asking for no night at all.
  function pickNight(v, key) {
    save(v, HUB.jamGame.pickNight(v.record, v.p.day, key, key === v.ctx.data.showKey[v.p.take.show.i]));
    render(v);
    land(v.result.card);
    reached(v, 'night', ...(key ? ['night-picked'] : []));
    if (done(v)) v.board?.load();
  }

  // The year, asked for. It costs nothing, and the night step then opens on that year's nights.
  function reveal(v) {
    save(v, HUB.jamGame.reveal(v.record, v.p.day));
    render(v);
  }

  // The site's own server only knows the tapes of the days still open, so a past jam's is not asked for there.
  function mount(v) {
    const off = [], { show, k } = v.p.take;
    v.sound = HUB.jamSound(show, k, HUB.jamGame.startAt(show, k, v.p.day), { day: v.past ? undefined : v.p.day, waiting: v.wait.set, asking: v.wait.asking });
    if (show.source) v.sound.load();   // a night with no recording on relisten has nothing to fetch ahead
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    v.deck.wire(on, { onPlay: () => listen(v, lengthNow(v)), onLength: (secs) => listen(v, secs), onReplay: () => playOn(v), onStop: () => stopTape(v) });
    on(v.more, 'click', () => listen(v, HUB.jamGame.next(game(v))));
    on(v.box, 'input', () => options(v));
    on(v.box, 'keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (v.only !== null) name(v, v.only);
    });
    on(v.opts, 'click', (e) => { const b = e.target.closest('.nj-opt'); if (b) name(v, +b.dataset.i); });
    on(v.year, 'click', () => reveal(v));
    v.result.wire(on, { onWhole: () => (v.now && v.now.whole ? stopTape(v) : playOn(v, true)), onOpen: () => HUB.hub.openShow(v.p.take.show.i) });
    v.nights.wire(on);
    if (v.board) {
      v.board.wire(on);
      v.board.load();
      HUB.jamSteps.count(v.p.day, 'opened');
    }
    // The ring and the strip's part, filled by how much of the clip has sounded.
    function frame() {
      if (!v.now || v.now.phase !== 'play') return false;
      v.deck.fill(v.sound.progress());
      return true;
    }

    return { frame, still: () => setNow(v, v.now), destroy() { v.board?.close(); v.result.close(); v.sound.close(); off.forEach((f) => f()); } };
  }

  const tries = [
    { label: 'How today’s jam was picked', run(v) {
      const G = HUB.jamGame, era = HUB.lineup.eras[HUB.lineup.eras.length - 1], rules = G.rulesFor(v.p.day);
      const p = G.archivePools(v.ctx.data)[G.RULES.indexOf(rules)];
      if (rules.listed && p.loved.length) return `Today’s jam is one of ${fmt(p.loved.length)} versions fans name as favorites, each ${G.MIN_SECS / 60} minutes or more, and none comes round again until all have been played.`;
      const marlon = v.p.take.show.date >= era.first, every = rules.marlonEvery === 3 ? 'every third day' : `one day in ${rules.marlonEvery}`;
      return marlon ? `Today’s jam is one of ${fmt(p.marlon.length)} takes of ${G.MIN_SECS / 60} minutes or more from the Marlon Lewis era, which gets ${every}.`
        : `Today’s jam is one of ${fmt(p.loved.length)} all-timers on the band’s own jam chart, each ${G.MIN_SECS / 60} minutes or more of a song played ${rules.minPlays} times or more.`;
    } },
    { label: 'Yesterday’s jam', run(v) {
      const day = v.p.day - 1, now = new Date();
      if (!HUB.jamGame.closedEverywhere(day, now.getTime())) return `Call the Jam #${day} is still being played somewhere in the world. Its answer is out at ${HUB.jamOutAt(day, now)}, your time.`;
      const y = puzzle(v.ctx, day);
      return `Call the Jam #${y.day} was ${y.title}, from ${night(v.ctx, y.take.show)}.`;
    } },
    { label: 'How the points work', run(v) {
      const G = HUB.jamGame, [first, ...later] = G.LADDER.map((s) => G.POINTS[s]);
      const song = `Naming it at ${G.LADDER[0]} s scores ${first}, then ${later.slice(0, -1).join(', ')} and ${later[later.length - 1]}, and a wrong name needs a longer listen`;
      return G.rulesFor(v.p.day).nights ? `${song}; the night adds ${G.NIGHT_POINTS}, and the song and night together ${G.COMBO_POINTS} more, for ${G.MAX_SCORE}.` : `${song}.`;
    } },
  ];

  // The tile: today's take as a line to scale, with the stretch the clip plays lit where it starts; under it that
  // stretch drawn wide, and the five lengths on it to the same scale, the shortest (worth most) warmest on the rating ramp.
  function art(ctx) {
    const G = HUB.jamGame, p = puzzle(ctx, G.dayNumber(new Date()));
    if (!p) return HUB.tileArt([]);
    const t = p.take.show.tracks[p.take.k], secs = t.tapeSecs || t.secs, top = 8, x0 = 30, x1 = 114;
    const max = G.LADDER[G.LADDER.length - 1], from = 6 + (108 * G.startAt(p.take.show, p.take.k, p.day)) / secs, to = from + Math.max(1, (108 * max) / secs);
    const at = (s) => x0 + ((x1 - x0) * s) / max;
    return HUB.tileArt([
      ['line', { x1: 6, y1: top, x2: 114, y2: top, stroke: 'var(--ground)', 'stroke-width': 0.6 }],
      ['line', { x1: from, y1: top + 1.5, x2: x0, y2: 17, stroke: 'var(--rule)', 'stroke-width': 0.6 }],
      ['line', { x1: to, y1: top + 1.5, x2: x1, y2: 17, stroke: 'var(--rule)', 'stroke-width': 0.6 }],
      ['line', { x1: from, y1: top, x2: to, y2: top, stroke: 'var(--return)', 'stroke-width': 2 }],
      ['circle', { cx: from, cy: top, r: 1.8, fill: 'var(--return)' }],
      ['line', { x1: x0, y1: 19, x2: x1, y2: 19, stroke: 'var(--ground)', 'stroke-width': 0.6 }],
      ...G.LADDER.map((s, i) => ['rect', { x: x0, y: 22 + i * 4.6, width: at(s) - x0, height: 2.6, fill: HUB.tileRamp(1 - i / G.LADDER.length) }]),
    ]);
  }

  HUB.jamPage = Object.freeze({ STORE, PAST_STORE, ribbon, readGames, build, mount });

  HUB.register({ id: 'name-that-jam', by: 'dommango', order: 6, group: 'games', title: 'Call the Jam', badge: () => HUB.jamTile.now().badge, badgeTone: 'accent',
    does: () => HUB.jamTile.now().does, how: HUB.jamTile.DOES,
    art, tries, poster, mount });
})();
