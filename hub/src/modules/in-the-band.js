// It's Good to Have You in the Band: every song played with Marlon Lewis on drums. The name is a
// title, not what the view shows, so the line under it says that. What is counted is in in-the-band-facts.js.
// Four numbers, the chart (in-the-band-chart.js), the first times (in-the-band-firsts.js), then the songs still to
// come (in-the-band-still.js). Play lights the first times one song at a time, on the playback of top-songs-play.js.
(function () {
  const { el, fmt } = HUB;
  const LINE = 'Every song played with Marlon Lewis on drums, show by show.';
  const PLAY = 'Play every first time';
  const SPEEDS = Object.freeze([1, 3]);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = (date) => `${+date.slice(8)} ${MONTHS[+date.slice(5, 7) - 1]} ${date.slice(0, 4)}`;
  const songs = (n) => `${fmt(n)} different song${n === 1 ? '' : 's'}`;
  const isPhone = () => innerWidth <= 560;
  const REST = Object.freeze({ picked: null, at: null, allen: false, whole: false });

  function numbers({ shows, all, debuts, busts }) {
    const rows = [[shows.length, `shows since ${day(shows[0].date)}, Hulaween`], [all.length, 'different songs played with Marlon'],
      [debuts, 'of them the band had never played before'], [busts, 'bust-outs: back after 100 shows or more away']];
    return el('dl', { class: 'band-stats' }, rows.map(([n, what]) => el('div', {}, [el('dt', { text: what }), el('dd', { text: fmt(n) })])));
  }
  function legend() {
    const key = (cls, words) => el('span', {}, [el('i', { class: 'band-key ' + cls }), words]);
    return el('div', { class: 'band-legend' }, [key('first', 'first time with Marlon'), key('bust', 'bust-out'), key('debut', 'the band’s first time ever'),
      key('line', 'different songs so far'), key('dash', 'Allen’s first shows')]);
  }

  function poster(root, ctx) {
    const facts = HUB.bandFacts(ctx.data, ctx.derived);
    if (!facts) return HUB.tooThin(root, 'This archive has no show with Marlon Lewis on drums yet.');
    // look: what the chart and the lists stand on. picked: a show; at: a step of playback; allen: his line; whole: every first time listed.
    const v = { ctx, facts, look: REST, chart: null };
    v.play = el('button', { type: 'button', class: 'pill' });
    v.scrub = el('input', { type: 'range', min: 1, max: facts.shows.length, step: 1, 'aria-label': 'Jump to a show' });
    v.speed = el('select', { class: 'pick', 'aria-label': 'Playing speed' });
    v.after = el('p', { class: 'rot-after' });
    v.now = el('div', { class: 'band-now' });
    v.stage = el('div', { class: 'band-stage' });
    v.panel = el('div', { class: 'band-panel' });
    const { ahead, ranked } = HUB.bandChance, next = ahead(HUB.fiveRuns.list(), ctx.derived.setlists().at(-1).date);
    v.still = HUB.bandStill(ranked(facts, next.nights), next.words, isPhone);
    v.player = HUB.songsPlayer({ length: facts.steps.length, all: SPEEDS, usual: SPEEDS[0],
      show(at) { if (at !== v.look.at) look(v, { at }); },
      changed() { drawPlay(v); } });
    v.board = el('div', { class: 'band-board' }, [
      el('div', { class: 'band-controls' }, [v.play, v.scrub]), v.speed, v.after, legend(), v.stage,
      el('p', { class: 'view-hint', text: 'Each square is a song’s first time with Marlon. Pick a show to see its songs.' }), v.now, v.panel]);
    root.append(numbers(facts), v.board, v.still.root);
    fillSpeeds(v);
    draw(v);
    return v;
  }

  function fillSpeeds(v) {
    const long = (secs) => (secs < 100 ? `${Math.round(secs / 5) * 5} sec` : `${Math.round(secs / 60)} min`);
    v.speed.replaceChildren(...v.player.speeds().map((s) => el('option', { value: s, text: `${s} song${s === 1 ? '' : 's'} a second · ${long(v.player.lasts(s))} in all` })));
    v.speed.value = String(v.player.speed());
  }

  function look(v, next) {
    v.look = Object.freeze({ ...REST, ...next });
    draw(v);
  }
  const ended = ({ facts }, at) => at === facts.steps.length - 1;
  function drawPlay(v) {
    const on = v.player.playing(), { at } = v.look;
    v.play.replaceChildren(HUB.icon(on ? 'pause' : 'play', 14, true), on ? 'Pause' : at === null || ended(v, at) ? PLAY : 'Play on');
  }
  function drawChart(v) {
    const { picked, at, allen } = v.look;
    v.chart = HUB.bandChart(v.facts, v.stage.clientWidth || 900, { picked, allen, step: at === null ? null : v.facts.steps[at] });
    v.stage.replaceChildren(v.chart.root);
  }
  function draw(v) {
    const { ctx, facts, look: { picked, at, allen, whole } } = v, F = HUB.bandFirsts, playing = at !== null;
    const n = playing ? facts.steps[at].n : picked ?? facts.shows.length - 1, show = facts.shows[n];
    v.board.classList.toggle('live', playing);
    v.board.classList.toggle('with-allen', allen);
    v.scrub.value = n + 1;
    v.scrub.setAttribute('aria-valuetext', `Show ${n + 1}, ${show.date}`);
    v.after.replaceChildren(`After show ${fmt(n + 1)} of ${fmt(facts.shows.length)} · `, el('span', { class: 'rot-date', text: show.date }), ` · ${F.place(show)}`);
    v.now.replaceChildren(...(playing ? F.now(ctx, facts, at) : []));
    const panel = playing ? F.before(ctx, facts, at) : picked === null ? F.resting(ctx, facts, whole, isPhone() ? 5 : 7) : F.night(ctx, facts, picked);
    v.panel.replaceChildren(...panel.filter(Boolean));
    drawPlay(v);
    drawChart(v);
  }

  // Stop any playback, forget a Try, and stand somewhere else.
  function stand(v, next) {
    v.player.stop();
    v.still.mark(null);
    look(v, next);
  }
  function togglePlay(v) {
    const { facts, look: { at, picked } } = v;
    if (v.player.playing()) { v.player.stop(); return; }
    v.still.mark(null);
    const from = at ?? (picked === null ? 0 : facts.steps.findIndex((s) => s.n === picked));
    v.player.play(ended(v, from) ? 0 : from);
    // Bring the controls to the top, so they, the song and the chart are all in sight.
    v.board.scrollIntoView({ block: 'start', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const move = (next) => { HUB.hub.clearTry(); stand(v, next); };
    drawChart(v);
    on(v.play, 'click', () => { HUB.hub.clearTry(); togglePlay(v); });
    on(v.scrub, 'input', () => move({ picked: +v.scrub.value - 1 }));
    on(v.speed, 'change', () => v.player.setSpeed(+v.speed.value));
    on(v.stage, 'click', (e) => move({ picked: v.chart.showAt(e.clientX) }));
    on(v.panel, 'click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'open') HUB.hub.openShow(v.facts.shows[v.look.picked].i);
      else if (act === 'back') move({});
      else if (act === 'whole') move({ whole: !v.look.whole });
      if (act && act !== 'open') v.panel.querySelector('[data-act]')?.focus({ preventScroll: true });
    });
    return {
      loop: true,
      frame: (t) => v.player.frame(t),
      still() { v.player.still(); fillSpeeds(v); },
      update(st, changed) { if (changed.includes('motion')) { v.player.stop(); fillSpeeds(v); } },
      resize() { draw(v); v.still.draw(); },
      destroy() { off.forEach((f) => f()); v.player.stop(); },
    };
  }

  const title = (ctx, song) => ctx.data.songs[song].title;
  const most = (rows, by, name) => rows.reduce((a, b) => (by(b) - by(a) || name(a).localeCompare(name(b))) > 0 ? b : a);
  const tries = [
    { label: 'The longest wait he ended', run(v, ctx) {
      const busts = v.facts.all.filter((r) => r.kind === 'bust');
      if (!busts.length) return 'None yet: no bust-out with Marlon on drums.';
      const r = most(busts, (x) => x.away, (x) => title(ctx, x.song));
      stand(v, { picked: r.n });
      return `${title(ctx, r.song)}, on ${r.show.date}: the first time since ${r.last.date}, after ${fmt(r.away)} shows without it.`;
    } },
    { label: 'The most-played song still to come', run(v) {
      if (!v.facts.waiting.length) return 'None: every song has been played with Marlon.';
      const r = most(v.facts.waiting, (x) => x.plays, (x) => x.title);
      stand(v, {});
      v.still.mark(r.song);
      return `${r.title}: played ${fmt(r.plays)} times, last on ${r.last}. It is lit in the list under Still to come.`;
    } },
    { label: 'Allen at the same point', run(v) {
      const { shows, all, allen } = v.facts, n = Math.min(shows.length, allen.shows.length), level = allen.sofar.findIndex((c) => c >= all.length);
      if (!n) return 'This archive has no show with Allen Aucoin on drums.';
      stand(v, { allen: true });
      return `After ${fmt(n)} shows with Allen the band had played ${songs(allen.sofar[n - 1])}.${level < 0 ? '' : ` It reached ${fmt(all.length)} at his show ${fmt(level + 1)}, on ${allen.shows[level].date}.`}`;
    } },
    { label: 'His most-played song', run(v, ctx) {
      const [song, plays] = most([...v.facts.plays], (x) => x[1], (x) => title(ctx, x[0])), r = v.facts.all.find((x) => x.song === song);
      stand(v, { picked: r.n });
      return `${title(ctx, song)}, at ${fmt(plays)} of ${fmt(v.facts.shows.length)} shows. The first was ${r.show.date}.`;
    } },
    { label: 'The biggest night since the first tour', run(v) {
      const { firsts, shows, starts } = v.facts, from = starts.indexOf(true, 1);
      if (from < 0) return 'The first tour is still going.';
      const n = firsts.reduce((best, rows, i) => (i >= from && rows.length > firsts[best].length ? i : best), from);
      stand(v, { picked: n });
      return `${shows[n].date} at ${HUB.bandFirsts.place(shows[n])}, with ${firsts[n].length} first times.`;
    } },
  ];

  // The tile: the line climbing over a few nights' squares, a fixed drawing.
  function art() {
    const nights = [[6, 'first', 3], [14, 'first', 3], [22, 'first', 2], [30, 'debut', 2], [38, 'first', 1], [54, 'first', 1], [70, 'bust', 2], [94, 'first', 1], [108, 'first', 1]];
    const fill = { first: 'var(--segue)', bust: 'var(--return)', debut: 'var(--now)' };
    return HUB.tileArt([['path', { d: 'M6 24H12V19H20V15H30V12H44V9H62V7H84V5H114', fill: 'none', stroke: 'var(--now)', 'stroke-width': 2 }],
      ...nights.flatMap(([x, kind, many]) => Array.from({ length: many }, (_, k) => ['rect', { x, y: 40 - k * 5, width: 6, height: 4, fill: fill[kind] }]))]);
  }

  HUB.register({ id: 'in-the-band', by: 'dommango', order: 11, group: 'songs', title: 'It’s Good to Have You in the Band', does: LINE,
    art, tries, loop: true, poster, mount });
})();
