// The run on now (modules/five-runs.js) on the home screen, told from one reading of where the run stands: Tonight's
// Five's tile with its countdown, the Sixer Card's tile, and on a phone one line under the title that leads to the
// Live games shelf. The clock says which night has started; the page's own server (server/game/nights.js) says which
// setlists are in, which night is open and how many have entered. It is asked on the way in and again on each
// return, to this screen or to its tab, never on a timer, so before it answers, or on a copy with no game
// server, the words claim only what the clock can tell.
(function () {
  const { el } = HUB;
  const UNDERWAY_MS = 5 * 3600_000; // how long after its start a night with no setlist yet is still being played
  const TICK_MS = 30000;
  const ENOUGH = 10;                // an entry count says something from here on
  const RESULTS_DAYS = 2;           // the Sixer Card's tile stays up as "Results" through this many days after the run's last night
  const NOON = 12;                  // the run's own time: the morning after is over, and the line turns to tonight

  const dateIn = (timeZone, at) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const hourIn = (timeZone, at) => Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at));
  const lockTime = (run, i) => `${new Intl.DateTimeFormat('en-US', { timeZone: run.zone, hour: 'numeric' }).format(new Date(run.starts[i])).toLowerCase().replace(/\s/u, ' ')} ${run.zoneShort}`;
  const COUNTS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
  const nightsWords = (run) => `${COUNTS[run.nights.length]} nights`;
  // The run the server answered about, else the one on by the clock.
  const runOf = (game, now) => (game && game.run && HUB.fiveRuns.byId(game.run.id)) || HUB.fiveRuns.current(now);
  const cards = (run) => run.id === HUB.sixer.RUN.id;
  const nightName = (i) => `Night ${i + 1}`;
  const cardRun = () => HUB.fiveRuns.byId(HUB.sixer.RUN.id);

  // The Sixer Card's tile, by the clock alone: 'run' until the run's last night is over, then 'results' through
  // RESULTS_DAYS more days in the run's own time zone (Eastern, for Ardmore), then 'gone' from the home screen.
  function cardStage(now = Date.now()) {
    const run = cardRun(), end = run.nights.length - 1;
    if (now < Date.parse(run.starts[end]) + UNDERWAY_MS) return 'run';
    const lastDay = new Date(Date.parse(`${run.nights[end]}T12:00:00Z`) + RESULTS_DAYS * 24 * 3600_000).toISOString().slice(0, 10);
    return dateIn(run.zone, now) <= lastDay ? 'results' : 'gone';
  }
  const cardBadge = (now = Date.now()) => (cardStage(now) === 'run' ? `${cardRun().short} run` : 'Results');

  // Where the run stands at a moment. game: the server's last answer, or null. i is the night `kind` is about:
  //   on       i is being played
  //   open     i is the next night, open for picks
  //   waiting  i is the next night, shut until the night before's setlist is in
  //   unknown  i is the next night, and the server hasn't said whether it is open
  //   pending  the run is over with a setlist still to come
  //   final    the run is over and every night is scored
  function standing(game, now = Date.now()) {
    const RUN = runOf(game, now), nights = game && Array.isArray(game.nights) ? game.nights : null;
    const row = (i) => (nights && nights[i]) || {};
    const started = (i) => now >= Date.parse(RUN.starts[i]) || row(i).five === 'started';
    const scored = RUN.nights.map((_, i) => !!row(i).setlist);
    const next = RUN.nights.findIndex((_, i) => !started(i)), last = next < 0 ? RUN.nights.length - 1 : next - 1;
    const base = { run: RUN, last, scored, lastScored: scored.lastIndexOf(true) };
    if (last >= 0 && !scored[last] && now < Date.parse(RUN.starts[last]) + UNDERWAY_MS) return { ...base, kind: 'on', i: last };
    if (next < 0) return { ...base, kind: scored.every(Boolean) ? 'final' : 'pending', i: last };
    // With every night open together, one still shut means the run has yet to open.
    if ((next === 0 && !RUN.openAll) || row(next).five === 'open') return { ...base, kind: 'open', i: next };
    return { ...base, kind: nights ? 'waiting' : 'unknown', i: next };
  }

  // The entries worth telling, or 0. A count read before a lock is not the count that locked.
  const enough = (n) => (n >= ENOUGH ? n : 0);
  const cardCount = (game, locked) => (game && game.locked === locked ? enough(game.cards.length || game.entries) : 0);
  const fivesLocked = (game, i) => (game && game.nights[i].started ? enough(game.nights[i].fives) : 0);

  // On top of Tonight's Five's tile: the next night's lock counted down (a night locks at its start, open yet or not),
  // or the night being played: a small label over a value. Null once the run is over.
  function countdown(s, now) {
    if (s.kind === 'on') return { label: 'On now', value: nightName(s.i) };
    if (s.kind === 'pending' || s.kind === 'final') return null;
    return { label: `${nightName(s.i)} locks in`, value: HUB.sixer.countdownWords(s.run.starts[s.i], now) };
  }

  function cardTile(s, game, now) {
    if (cardStage(now) !== 'run' || !cards(s.run)) return `Results: every card from all ${nightsWords(cardRun())}.`;
    if (s.last < 0) {
      const n = cardCount(game, false);
      return n ? `${HUB.fmt(n)} cards in so far. Call twelve songs by ${lockTime(s.run, 0)}.` : `Call twelve songs for the six nights. Locks ${lockTime(s.run, 0)}.`;
    }
    if (s.kind === 'final') return 'Final board: all six nights scored.';
    if (s.kind !== 'on' && s.lastScored >= 0) return `Scores after ${nightName(s.lastScored)}. See where your card stands.`;
    const n = cardCount(game, true);
    return `${n ? `${HUB.fmt(n)} cards locked in` : 'Cards are locked'}. Scores land after each night.`;
  }

  // failed: the server was asked and has never answered on this page, so what only it knows can't be told.
  function fiveTile(s, game, now, failed) {
    if (failed && !game && s.kind !== 'on') return 'The game can’t be reached right now. Try again soon.';
    if (s.kind === 'on') {
      const n = fivesLocked(game, s.i);
      return `${n ? `${HUB.fmt(n)} fives locked in` : 'Fives are locked'}. Scores land once the setlist’s in.`;
    }
    if (s.kind === 'open' && s.i > 0 && !s.scored[s.i - 1]) return `${nightName(s.i)} is open. ${nightName(s.i - 1)}’s scores land with its setlist.`;
    if (s.kind === 'open') {
      const day = s.run.nights[s.i] === dateIn(s.run.zone, now) ? '' : `${s.run.dayWords(s.i)} `;
      return `${nightName(s.i)} is open. Call five before ${day}${lockTime(s.run, s.i)}.`;
    }
    if (s.kind === 'waiting' && s.run.openAll) return `${s.run.short}: picks for all ${nightsWords(s.run)} open soon.`;
    if (s.kind === 'waiting') return `${nightName(s.i)} opens once ${nightName(s.i - 1)}’s setlist is in.`;
    if (s.kind === 'unknown') return `Call five songs for each ${s.run.short} night, before it starts.`;
    return s.kind === 'final' ? `Final: ${nightsWords(s.run)} of fives, scored.` : 'The run is over. Final scores land with the last setlist.';
  }

  // The phone's line under the title: from the day of Night 1 until the last night is over. The morning after a show
  // it leads with the scores, and so does a day off; from noon on a show day, with that night's five.
  function tonight(s, game, now) {
    const { nights, zone } = s.run, today = dateIn(zone, now);
    if (s.last < 0 && today !== nights[0]) return null;
    if (s.kind === 'on') {
      const n = fivesLocked(game, s.i);
      return `${nightName(s.i)} is on: ${n ? `${HUB.fmt(n)} fives` : 'fives are'} locked${n ? ' in' : ''} →`;
    }
    if (s.kind === 'open') {
      const morningAfter = s.i > 0 && nights[s.i - 1] === dateIn(zone, now - 24 * 3600_000) && hourIn(zone, now) < NOON;
      // Where every night is open, the last one may not have its setlist yet.
      const last = s.i > 0 && !s.scored[s.i - 1] ? `${nightName(s.i - 1)} is played: scores land once the setlist’s in →` : `${nightName(s.i - 1)} is scored: see how you did →`;
      return nights[s.i] === today && !morningAfter ? `Tonight ${s.run.where(s.i)}: call your five before ${lockTime(s.run, s.i)} →` : last;
    }
    if (s.kind === 'waiting' && s.i === 0) return null;
    if (s.kind === 'waiting') return `${nightName(s.i - 1)} is played: scores land once the setlist’s in →`;
    return s.kind === 'unknown' ? `${nightsWords(s.run).replace(/^./, (c) => c.toUpperCase())} ${s.run.at.length > 1 ? `in ${s.run.short}` : s.run.where(0)}: play along →` : null;
  }

  // Every line for one moment; null where there is nothing to say.
  function words(game = null, now = Date.now(), failed = false) {
    const s = standing(game, now);
    return Object.freeze({ kind: s.kind, countdown: countdown(s, now), card: cardTile(s, game, now), cardBadge: cardBadge(now),
      five: fiveTile(s, game, now, failed), fiveBadge: s.run.title, tonight: tonight(s, game, now) });
  }

  let game = null, failed = false, home = null, timer = null, pressed = false;

  function put(node, text) {
    if (!node) return;
    node.hidden = !text;
    if (text && node.textContent !== text) node.textContent = text;
  }
  function update() {
    if (!home) return;
    const w = words(game, Date.now(), failed), part = (id, cls) => home.querySelector(`a.tile[data-id="${id}"] ${cls}`);
    putCountdown(part('tonights-five', '.tile-count'), w.countdown);
    put(part('tonights-five', '.tile-badge'), w.fiveBadge);
    put(part('tonights-five', '.tile-does'), w.five);
    put(part('sixer-card', '.tile-badge'), w.cardBadge);
    put(part('sixer-card', '.tile-does'), w.card);
    placeCard(home.querySelector('a.tile[data-id="sixer-card"]'));
    put(home.querySelector('.home-tonight'), w.tonight);
  }
  // On a page left open as the run ends the Sixer Card's tile goes to the back of its shelf, and later off it.
  function placeCard(tile) {
    const stage = cardStage(), li = tile && tile.closest('li');
    if (!li || stage === 'run') return;
    if (stage === 'gone') li.remove();
    else if (li.nextElementSibling) li.parentNode.append(li);
  }

  // The shelf takes the focus too, so the keyboard and a screen reader land where the eye does.
  function toShelf() {
    if (!home) { pressed = true; return; }
    if (HUB.hub.where().page !== 'home') HUB.hub.open('home');
    const heading = home.querySelector('#group-games');
    heading.closest('.tile-group').scrollIntoView({ behavior: HUB.env.reducedMotion ? 'auto' : 'smooth', block: 'start' });
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }

  // In the page from its first paint, so nothing below it moves when the archive or the server answers.
  function line() {
    const text = words().tonight;
    return el('button', { type: 'button', class: 'home-tonight mono', hidden: !text, text: text || '', onclick: toShelf });
  }
  function putCountdown(node, c) {
    if (!node) return;
    node.hidden = !c;
    put(node.querySelector('.tile-count-label'), c && c.label);
    put(node.querySelector('.tile-count-value'), c && c.value);
  }
  // Laid over the top of Tonight's Five's tile.
  function countdownNode() {
    const node = el('span', { class: 'tile-count' }, [el('span', { class: 'tile-count-label mono' }), ' ', el('span', { class: 'tile-count-value' })]);
    putCountdown(node, words(game).countdown);
    return node;
  }

  // The home screen is built: a press made while it loaded goes to its shelf once the first page is open.
  function fill(root) {
    home = root;
    if (pressed) requestAnimationFrame(toShelf);
  }

  // A failed ask, or one overtaken by a later answer, leaves the last good answer standing.
  async function ask() {
    const r = await HUB.sixerApi.state();
    failed = !r.ok || !Array.isArray(r.data.nights);
    if (failed) return update();
    if (game && r.data.now < game.now) return;
    game = r.data;
    update();
  }
  function refresh() {
    update();
    ask();
  }
  function onVisibility() {
    if (!document.hidden) refresh();
  }
  // Kept current only while the home screen is on: asked for as it comes on and as its tab is returned to, and
  // re-worded by the clock in between.
  function shown(on) {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    if (!on) return;
    timer = setInterval(update, TICK_MS);
    document.addEventListener('visibilitychange', onVisibility);
    refresh();
  }

  HUB.homeGames = Object.freeze({ standing, words, cardStage, line, countdownNode, fill, shown });
})();
