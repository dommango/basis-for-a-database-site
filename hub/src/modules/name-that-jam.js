// Name That Jam: say how many seconds you need, hear that much of today's take, and name the song. The rules live in
// name-that-jam-game.js, the song finder in name-that-jam-names.js, the sound in name-that-jam-sound.js and the day's
// shared board in name-that-jam-board.js;
// this file is the page. Games are kept in this browser (long-segue:jam), so the streak is the reader's own; a score
// reaches the board only when they put it there. Nothing is fetched from the tape hosts until a length is pressed.
(function () {
  const { el, fmt } = HUB;
  const STORE = 'jam';
  const OPTIONS = 6;
  const SAID_MS = 4000;

  const night = (s) => `${s.date} · ${[s.venue.name, s.venue.city].filter(Boolean).join(', ')}`;

  function puzzle(ctx, day) {
    const G = HUB.jamGame, take = G.pick(G.archivePools(ctx.data), day);
    return take && Object.freeze({ day, take, title: ctx.data.songs[take.song].title });
  }

  function poster(root, ctx) {
    const G = HUB.jamGame, p = puzzle(ctx, G.dayNumber(new Date()));
    if (!p) return HUB.tooThin(root, 'No take on record is on tape and long enough to play, so there is no jam to name.');
    const songs = HUB.jamNames.index(ctx.data.songs.filter((s) => !/^unknown$/.test(s.title)).sort((a, b) => b.timesPlayed - a.timesPlayed));
    const v = { ctx, p, songs, only: null, record: G.readRecord(HUB.storage.get(STORE)), status: '' };
    v.title = el('p', { class: 'lede nj-title' });
    v.ladder = el('div', { class: 'nj-ladder', role: 'group', 'aria-label': 'How many seconds you need' },
      G.LADDER.map((secs) => el('button', { type: 'button', class: 'nj-len', 'data-secs': secs }, [
        el('span', { class: 'nj-secs num', text: `${secs} s` }), el('span', { class: 'nj-pts mono', text: `${G.POINTS[secs]} pt${G.POINTS[secs] === 1 ? '' : 's'}` })])));
    v.rule = el('p', { class: 'view-hint', text: 'Fewer seconds score more. A wrong name costs a longer listen.' });
    v.said = el('p', { class: 'nj-status mono muted', role: 'status' });
    v.clues = el('ul', { class: 'nj-clues', 'aria-label': 'Hints' });
    v.box = el('input', { type: 'text', class: 'nj-find', autocomplete: 'off', 'aria-label': 'Name the song', 'aria-describedby': 'nj-hint', placeholder: 'Name the song' });
    v.hint = el('p', { class: 'nj-hint muted', id: 'nj-hint', text: 'One name per length. Tap a song to lock it in.' });
    v.opts = el('div', { class: 'nj-opts', role: 'group', 'aria-label': 'Songs that match' });
    v.ask = el('div', { class: 'nj-ask' }, [v.box, v.hint, v.opts]);
    v.tried = el('ol', { class: 'nj-tried', 'aria-label': 'Your names' });
    v.end = el('div', { class: 'nj-end', 'aria-live': 'polite' });
    v.board = HUB.jamBoard({ day: p.day, game: () => game(v) });
    root.append(v.title, v.ladder, v.rule, v.said, v.clues, v.ask, v.tried, v.end, v.board.el);
    render(v);
    return v;
  }

  const game = (v) => HUB.jamGame.game(v.record, v.p.day);

  function render(v) {
    const G = HUB.jamGame, g = game(v), done = !!g.r, can = G.canGuess(v.record, v.p.day);
    v.title.textContent = `Name That Jam #${v.p.day}`;
    for (const b of v.ladder.children) b.classList.toggle('heard', +b.dataset.secs <= g.h);
    v.said.textContent = v.status || (done ? '' : !g.h ? 'Pick a length to hear the jam.' : can ? `Heard ${g.h} s. Name it for ${G.POINTS[g.h]} point${G.POINTS[g.h] === 1 ? '' : 's'}, or hear more.`
      : 'Not that one. Hear a longer stretch to name it again.');
    const clues = G.hints(g, v.p.day, v.p.take, v.p.title);
    v.clues.hidden = !clues.length;
    v.clues.replaceChildren(...clues.map((h) => el('li', { class: 'nj-clue', 'data-kind': h.kind },
      h.kind === 'year' ? ['From a night in ', el('b', { text: h.text }), '.'] : ['The song starts with ', el('b', { text: h.text }), '.'])));
    v.ask.hidden = !can;
    v.rule.hidden = done;
    if (can) options(v);
    v.tried.replaceChildren(...g.g.filter(([, t], i) => !(g.r === 'won' && i === g.g.length - 1))
      .map(([secs, t]) => el('li', { class: 'nj-miss' }, [el('span', { class: 'mono muted', text: `${secs} s` }), el('s', { text: t })])));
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
    if (!g.r) { v.end.replaceChildren(); return; }
    const G = HUB.jamGame, st = G.stats(v.record, v.p.day), show = v.p.take.show;
    v.shareSaid = el('span', { class: 'nj-said', role: 'status' });
    v.end.replaceChildren(
      el('p', { class: 'nj-verdict' }, g.r === 'won'
        ? [`Named in ${g.g[g.g.length - 1][0]} s for ${G.points(g)} point${G.points(g) === 1 ? '' : 's'}: `, el('b', { text: v.p.title }), '.']
        : ['Not this time. It was ', el('b', { text: v.p.title }), '.']),
      el('p', { class: 'nj-take mono', text: night(show) }),
      el('div', { class: 'nj-grid', role: 'img', 'aria-label': `Your squares: ${G.squares(g)}` }, [...G.squares(g)].map((c) => el('i', { class: 'nj-' + Object.keys(G.SQUARE).find((k) => G.SQUARE[k] === c) }))),
      el('p', { class: 'nj-stats mono muted', text: `Played ${st.played} · named ${st.won} · ${fmt(st.points)} pts · streak ${st.streak} · best ${st.best}` }),
      el('div', { class: 'nj-go' }, [
        el('button', { type: 'button', class: 'btn nj-share', text: 'Share your squares' }),
        el('button', { type: 'button', class: 'link nj-open', text: 'Open the night' }), v.shareSaid]),
      el('p', { class: 'muted nj-next', text: 'A new jam comes up at midnight, your time.' }));
    v.shareText = G.shareText(v.p.day, g, new URL('#name-that-jam', location.href).href);
  }

  function save(v, record) {
    v.record = record;
    HUB.storage.set(STORE, JSON.stringify(record));
  }

  // A length pressed: inside the press the sound is unlocked, then the clip plays. A listen past the longest heard
  // raises it, once the tape has really started.
  async function listen(v, secs) {
    if (!v.sound) v.sound = HUB.jamSound(v.p.take.show, v.p.take.k, HUB.jamGame.startAt(v.p.take.show, v.p.take.k, v.p.day));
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
    v.status = out === 'failed' ? 'The tape would not come from relisten.net. Press a length to try again.' : '';
    render(v);
    if (out === 'played' && !v.ask.hidden) v.box.focus();
  }

  function name(v, i) {
    const s = v.ctx.data.songs[i];
    save(v, HUB.jamGame.guess(v.record, v.p.day, s.title, i === v.p.take.song));
    v.box.value = '';
    render(v);
    if (game(v).r) v.board.load();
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
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    on(v.ladder, 'click', (e) => { const b = e.target.closest('.nj-len'); if (b) listen(v, +b.dataset.secs); });
    on(v.box, 'input', () => options(v));
    on(v.box, 'keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (v.only !== null) name(v, v.only);
    });
    on(v.opts, 'click', (e) => { const b = e.target.closest('.nj-opt'); if (b) name(v, +b.dataset.i); });
    on(v.end, 'click', (e) => {
      if (e.target.closest('.nj-share')) share(v);
      else if (e.target.closest('.nj-open')) HUB.hub.openShow(v.p.take.show.i);
    });
    v.board.wire(on);
    v.board.load();
    return { destroy() { v.board.close(); clearTimeout(v.saidTimer); if (v.sound) v.sound.close(); off.forEach((f) => f()); } };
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
      const y = puzzle(v.ctx, v.p.day - 1);
      return `Name That Jam #${y.day} was ${y.title}, from ${night(y.take.show)}.`;
    } },
  ];

  // The tile: today's take as a line to scale, with the stretch the clip plays lit where it starts; under it that
  // stretch drawn wide, and the five lengths on it to the same scale, the shortest (worth most) warmest on the rating ramp.
  function art(ctx) {
    const G = HUB.jamGame, p = puzzle(ctx, G.dayNumber(new Date()));
    if (!p) return HUB.tileArt([]);
    const t = p.take.show.tracks[p.take.k], secs = t.tapeSecs || t.secs, top = 8, x0 = 30, x1 = 114;
    const max = G.LADDER[G.LADDER.length - 1], from = 6 + 108 * G.rulesFor(p.day).start, to = from + Math.max(1, (108 * max) / secs);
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

  HUB.register({ id: 'name-that-jam', by: 'dommango', order: 6, group: 'games', title: 'Name That Jam', badge: 'New game each day', badgeTone: 'accent',
    does: 'Name the song from seconds of tape, daily.',
    art, tries, poster, mount });
})();
