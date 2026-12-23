// Call the Jam: say how many seconds you need, hear that much of today's take, name the song and say which night it
// was taped on. The rules live in name-that-jam-game.js, the song finder in name-that-jam-names.js, the night finder
// in name-that-jam-nights.js, the sound in name-that-jam-sound.js, the wait for its tape in name-that-jam-fetch.js and
// name-that-jam-wait.js, and the shared boards in name-that-jam-board.js; this file is the page. Games are kept in this browser (long-segue:jam), so the streak is
// the reader's own; a score reaches the board only when they put it there. The day's clip is fetched from the tape hosts
// as this page opens, so it is ready by the first press of a length; nothing plays until that press, and the home
// screen's tile fetches nothing.
//
// The song and the night pull on their own: either can be given first, neither waits on the other, and the day is
// only over once the song is named or lost and the night is picked or waved off. The year of the night is there for
// the asking, free, from the first screen on.
(function () {
  const { el, fmt } = HUB;
  const STORE = 'jam';
  const OPTIONS = 6;
  const SAID_MS = 4000;
  // What the status line says of a press that never sounded.
  const SAYS = Object.freeze({
    failed: 'The tape would not load. It comes from archive.org, which can be slow to answer. Press a length to try again.',
    late: 'The tape still hasn’t come. This page is still waiting for it: press a length to keep listening for it, or come back in a few minutes.',
  });

  const night = (ctx, s) => HUB.jamNights.label(s, ctx.derived.showSuffix(s));

  function puzzle(ctx, day) {
    const G = HUB.jamGame, take = G.pick(G.archivePools(ctx.data), day);
    return take && Object.freeze({ day, take, title: ctx.data.songs[take.song].title });
  }

  function poster(root, ctx, at) {
    const G = HUB.jamGame, p = puzzle(ctx, G.dayNumber(new Date()));
    if (!p) return HUB.tooThin(root, 'No take on record is on tape and long enough to play, so there is no jam to name.');
    const songs = HUB.jamNames.index(ctx.data.songs.filter((s) => !/^unknown$/.test(s.title)).sort((a, b) => b.timesPlayed - a.timesPlayed));
    const v = { ctx, p, songs, only: null, step: at.step, record: G.readRecord(HUB.storage.get(STORE)), status: '' };
    v.title = el('p', { class: 'lede nj-title' });
    v.ladder = el('div', { class: 'nj-ladder', role: 'group', 'aria-label': 'How many seconds you need' },
      G.LADDER.map((secs) => el('button', { type: 'button', class: 'nj-len', 'data-secs': secs }, [
        el('span', { class: 'nj-secs num', text: `${secs} s` }), el('span', { class: 'nj-pts mono', text: `${G.POINTS[secs]} pt${G.POINTS[secs] === 1 ? '' : 's'}` })])));
    v.rule = el('p', { class: 'view-hint', text: 'Fewer seconds score more. A wrong name costs a longer listen.' });
    v.said = el('p', { class: 'nj-status mono muted', role: 'status' });
    v.wait = HUB.jamWait();
    v.clues = el('ul', { class: 'nj-clues', 'aria-label': 'Hints' });
    v.year = el('button', { type: 'button', class: 'link nj-year', text: 'Show me the year' });
    v.box = el('input', { type: 'text', class: 'nj-find', autocomplete: 'off', 'aria-label': 'Name the song', 'aria-describedby': 'nj-hint', placeholder: 'Name the song' });
    v.hint = el('p', { class: 'nj-hint muted', id: 'nj-hint', text: 'One name per length. Tap a song to lock it in.' });
    v.opts = el('div', { class: 'nj-opts', role: 'group', 'aria-label': 'Songs that match' });
    v.ask = el('div', { class: 'nj-ask' }, [v.box, v.hint, v.opts]);
    v.nights = nightList(v);
    v.tried = el('ol', { class: 'nj-tried', 'aria-label': 'Your names' });
    v.end = el('div', { class: 'nj-end', 'aria-live': 'polite' });
    v.board = HUB.jamBoard({ day: p.day, game: () => game(v) });
    root.append(v.title, v.ladder, v.rule, v.said, v.wait.el, v.clues, v.year, v.ask, v.nights.el, v.tried, v.end, v.board.el);
    render(v);
    return v;
  }

  // The night list for the day. Left out altogether on a day whose rules don't score a night.
  function nightList(v) {
    const G = HUB.jamGame, { ctx, p } = v;
    if (!G.rulesFor(p.day).nights) return Object.freeze({ el: el('div', { hidden: true }), render() {}, result: () => null, wire() {}, narrowTo() {} });
    return HUB.jamNights.finder({
      nights: G.nights(ctx.data),
      listed: () => G.listed(ctx.data, game(v), p.take.song),
      keyOf: (s) => ctx.data.showKey[s.i],
      suffixOf: (s) => ctx.derived.showSuffix(s),
      state: () => { const g = game(v); return { open: G.canPickNight(v.record, p.day), settled: !!g.r, over: done(v), picked: g.night, right: g.right, skip: g.skip }; },
      onPick: (key) => pickNight(v, key),
    });
  }

  const game = (v) => HUB.jamGame.game(v.record, v.p.day);
  const done = (v) => HUB.jamGame.over(game(v), v.p.day);

  // What the status line says while the day runs: the song's own state, or, once it is named or lost with the night
  // still open, that the night is all that is left.
  function saying(v, g, can) {
    const G = HUB.jamGame;
    if (done(v)) return '';
    if (g.r === 'won') return 'That’s the song. Say which night it was, or give none, to see how you did.';
    if (g.r) return 'Not that one, and that was the last name. Say which night it was, or give none, to see how you did.';
    if (!g.h) return 'Pick a length to hear the jam.';
    return can ? `Heard ${g.h} s. Name it for ${G.POINTS[g.h]} point${G.POINTS[g.h] === 1 ? '' : 's'}, or hear more.`
      : 'Not that one. Hear a longer stretch to name it again.';
  }

  function render(v) {
    const G = HUB.jamGame, g = game(v), can = G.canGuess(v.record, v.p.day);
    v.title.textContent = `Call the Jam #${v.p.day}`;
    for (const b of v.ladder.children) b.classList.toggle('heard', +b.dataset.secs <= g.h);
    v.said.textContent = v.status || saying(v, g, can);
    const clues = G.hints(g, v.p.day, v.p.take, v.p.title);
    v.clues.hidden = !clues.length;
    v.clues.replaceChildren(...clues.map((h) => el('li', { class: 'nj-clue', 'data-kind': h.kind },
      h.kind === 'year' ? ['From a night in ', el('b', { text: h.text }), '.'] : ['The song starts with ', el('b', { text: h.text }), '.'])));
    v.year.hidden = !G.canReveal(v.record, v.p.day);
    v.ask.hidden = !can;
    v.rule.hidden = done(v);
    if (can) options(v);
    v.tried.replaceChildren(...g.g.filter(([, t], i) => !(g.r === 'won' && i === g.g.length - 1))
      .map(([secs, t]) => el('li', { class: 'nj-miss' }, [el('span', { class: 'mono muted', text: `${secs} s` }), el('s', { text: t })])));
    v.nights.render();
    renderEnd(v, g);
    v.board.render();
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

  function renderEnd(v, g) {
    if (!done(v)) { v.end.replaceChildren(); return; }
    const G = HUB.jamGame, st = G.stats(v.record, v.p.day), show = v.p.take.show;
    const scored = G.rulesFor(v.p.day).nights, score = G.score(g, v.p.day);
    const counts = [`Played ${st.played}`, `named ${st.won}`, scored || st.nights ? `nights ${st.nights}` : null,
      `${fmt(st.points)} pts`, `streak ${st.streak}`, `best ${st.best}`].filter(Boolean).join(' · ');
    v.shareSaid = el('span', { class: 'nj-said', role: 'status' });
    v.end.replaceChildren(...[
      el('p', { class: 'nj-verdict' }, g.r === 'won'
        ? [`Named in ${g.g[g.g.length - 1][0]} s for ${G.points(g)} point${G.points(g) === 1 ? '' : 's'}: `, el('b', { text: v.p.title }), '.']
        : ['Not this time. It was ', el('b', { text: v.p.title }), '.']),
      v.nights.result(),
      scored ? el('p', { class: 'nj-badge' }, [el('span', { class: 'num nj-badge-score', text: `${score} of ${G.MAX_SCORE}` }),
        el('b', { class: 'nj-badge-name', text: G.badge(score) })]) : null,
      // The night the take came from. On a day that scores the night it is the answer, so it goes only where the
      // reader has not just been told it: a right pick already names it above.
      scored && g.right ? null : el('p', { class: 'nj-take mono', text: night(v.ctx, show) }),
      el('div', { class: 'nj-grid', role: 'img', 'aria-label': `Your squares: ${G.squares(g)}` }, [...G.squares(g)].map((c) => el('i', { class: 'nj-' + Object.keys(G.SQUARE).find((k) => G.SQUARE[k] === c) }))),
      el('p', { class: 'nj-stats mono muted', text: counts }),
      st.bestBadge ? el('p', { class: 'nj-shelf mono muted', text: `Best badge so far: ${st.bestBadge}` }) : null,
      el('div', { class: 'nj-go' }, [
        el('button', { type: 'button', class: 'btn nj-share', text: 'Share your squares' }),
        el('button', { type: 'button', class: 'link nj-open', text: 'Open the night' }), v.shareSaid]),
      el('p', { class: 'muted nj-next', text: 'A new jam comes up at midnight, your time.' }),
    ].filter(Boolean));
    v.shareText = G.shareText(v.p.day, g, new URL('#name-that-jam', location.href).href);
  }

  function save(v, record) {
    v.record = record;
    HUB.storage.set(STORE, JSON.stringify(record));
  }

  // A length pressed: inside the press the sound is unlocked, then the clip plays. A listen past the longest heard
  // raises it, once the tape has really started.
  // Once it has played, the song box is ready to type in, unless the reader is already typing or picking a night.
  async function listen(v, secs) {
    v.sound.open();
    const mine = v.listens = (v.listens || 0) + 1;
    v.status = `Finding the tape for ${secs} s…`;
    render(v);
    const out = await v.sound.play(secs, { started() {
      v.status = `Playing ${secs} s…`;
      save(v, HUB.jamGame.heard(v.record, v.p.day, secs));
      render(v);
    } });
    if (mine !== v.listens) return;
    v.status = SAYS[out] || '';
    render(v);
    if (out === 'late') arrives(v, mine);
    const at = document.activeElement, busy = at && (at.matches('input, textarea') || v.nights.el.contains(at));
    if (out === 'played' && !v.ask.hidden && !busy) v.box.focus();
  }

  // A press that stopped waiting leaves the tape on its way: say so when it comes, or that it won't, unless the reader has
  // pressed again since.
  async function arrives(v, mine) {
    const got = await v.sound.load();
    if (mine !== v.listens || !v.wait.el.isConnected) return;
    v.status = got ? 'The tape is in. Press a length to hear it.' : SAYS.failed;
    render(v);
  }

  function name(v, i) {
    const s = v.ctx.data.songs[i];
    save(v, HUB.jamGame.guess(v.record, v.p.day, s.title, i === v.p.take.song));
    v.box.value = '';
    render(v);
    if (done(v)) v.board.load();
  }

  // The night picked, as the archive's key for that show; '' is the reader asking for no night at all.
  function pickNight(v, key) {
    save(v, HUB.jamGame.pickNight(v.record, v.p.day, key, key === v.ctx.data.showKey[v.p.take.show.i]));
    render(v);
    if (done(v)) v.board.load();
  }

  // The year, asked for. It costs nothing, and it puts itself in the night finder's box, so the nights of that year
  // are what the reader is looking at; a box they have already typed in is left alone.
  function reveal(v) {
    save(v, HUB.jamGame.reveal(v.record, v.p.day));
    v.nights.narrowTo(v.p.take.show.date.slice(0, 4));
    render(v);
  }

  // A phone opens its share sheet; a desk gets the squares on the clipboard. If the browser refuses both, the text
  // is shown so it can be copied by hand.
  async function share(v) {
    const say = (text, keep) => {
      clearTimeout(v.saidTimer);
      v.shareSaid.textContent = text;
      if (!keep) v.saidTimer = setTimeout(() => { v.shareSaid.textContent = ''; }, SAID_MS);
    };
    if (navigator.share && !HUB.env.finePointer) {
      try { await navigator.share({ text: v.shareText }); return; } catch (err) { if (err.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(v.shareText);
      say('Squares copied.');
    } catch (err) {
      say(v.shareText, true);
    }
  }

  function mount(v) {
    const off = [], { show, k } = v.p.take;
    v.sound = HUB.jamSound(show, k, HUB.jamGame.startAt(show, k, v.p.day), { waiting: v.wait.set, asking: v.wait.asking });
    if (show.source) v.sound.load();   // a night with no recording on relisten has nothing to fetch ahead
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    on(v.ladder, 'click', (e) => { const b = e.target.closest('.nj-len'); if (b) listen(v, +b.dataset.secs); });
    on(v.box, 'input', () => options(v));
    on(v.box, 'keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (v.only !== null) name(v, v.only);
    });
    on(v.opts, 'click', (e) => { const b = e.target.closest('.nj-opt'); if (b) name(v, +b.dataset.i); });
    on(v.year, 'click', () => reveal(v));
    on(v.end, 'click', (e) => {
      if (e.target.closest('.nj-share')) share(v);
      else if (e.target.closest('.nj-open')) HUB.hub.openShow(v.p.take.show.i);
    });
    v.nights.wire(on);
    v.board.wire(on);
    v.board.load();
    if (v.step === 'all-time') v.board.landOnAll();
    return { destroy() { v.board.close(); clearTimeout(v.saidTimer); v.sound.close(); off.forEach((f) => f()); } };
  }

  // When a day's answer is out, on the reader's own clock: "1:00 AM", or "1:00 AM tomorrow".
  function outAt(day, now) {
    const at = new Date(HUB.jamGame.closesAt(day)), time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return at.toDateString() === now.toDateString() ? time : `${time} tomorrow`;
  }

  const tries = [
    { label: 'How today’s jam was picked', run(v) {
      const G = HUB.jamGame, era = HUB.lineup.eras[HUB.lineup.eras.length - 1], rules = G.rulesFor(v.p.day);
      const p = G.archivePools(v.ctx.data)[G.RULES.indexOf(rules)];
      const marlon = v.p.take.show.date >= era.first, every = rules.marlonEvery === 3 ? 'every third day' : `one day in ${rules.marlonEvery}`;
      return marlon ? `Today’s jam is one of ${fmt(p.marlon.length)} takes of ${G.MIN_SECS / 60} minutes or more from the Marlon Lewis era, which gets ${every}.`
        : `Today’s jam is one of ${fmt(p.loved.length)} all-timers on the band’s own jam chart, each ${G.MIN_SECS / 60} minutes or more of a song played ${rules.minPlays} times or more.`;
    } },
    { label: 'Yesterday’s jam', run(v) {
      const day = v.p.day - 1, now = new Date();
      if (!HUB.jamGame.closedEverywhere(day, now.getTime())) return `Call the Jam #${day} is still being played somewhere in the world. Its answer is out at ${outAt(day, now)}, your time.`;
      const y = puzzle(v.ctx, day);
      return `Call the Jam #${y.day} was ${y.title}, from ${night(v.ctx, y.take.show)}.`;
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

  HUB.register({ id: 'name-that-jam', by: 'dommango', order: 6, group: 'games', title: 'Call the Jam', badge: 'New game each day', badgeTone: 'accent',
    does: 'Name the song from seconds of tape, daily.',
    art, tries, poster, mount });
})();
