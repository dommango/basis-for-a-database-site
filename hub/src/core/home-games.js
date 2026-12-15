// The Ardmore run on the home screen, told from one reading of where the run stands: the line next to the Live
// games heading, the Sixer Card's and Tonight's Five's tiles, and on a phone one line under the title that leads to
// that shelf. The clock says which night has started; the page's own server (server/game/nights.js) says which
// setlists are in, which night is open and how many have entered. It is asked on the way in and again on each
// return, to this screen or to its tab, never on a timer, so before it answers, or on a copy with no game
// server, the words claim only what the clock can tell.
(function () {
  const { el } = HUB;
  const UNDERWAY_MS = 5 * 3600_000; // how long after its start a night with no setlist yet is still being played
  const TICK_MS = 30000;
  const ENOUGH = 10;                // an entry count says something from here on
  const NOON = 12;                  // Eastern: the morning after is over, and the line turns to tonight
  const EASTERN = { timeZone: 'America/New_York' };

  const easternDate = (at) => new Intl.DateTimeFormat('en-CA', { ...EASTERN, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const easternHour = (at) => Number(new Intl.DateTimeFormat('en-GB', { ...EASTERN, hour: '2-digit', hourCycle: 'h23' }).format(at));
  const lockTime = (i) => `${new Intl.DateTimeFormat('en-US', { ...EASTERN, hour: 'numeric' }).format(new Date(HUB.sixer.RUN.starts[i])).toLowerCase().replace(/\s/u, ' ')} ET`;
  const nightName = (i) => `Night ${i + 1}`;

  // Where the run stands at a moment. game: the server's last answer, or null. i is the night `kind` is about:
  //   on       i is being played
  //   open     i is the next night, open for picks
  //   waiting  i is the next night, shut until the night before's setlist is in
  //   unknown  i is the next night, and the server hasn't said whether it is open
  //   pending  the run is over with a setlist still to come
  //   final    the run is over and every night is scored
  function standing(game, now = Date.now()) {
    const { RUN } = HUB.sixer, nights = game && Array.isArray(game.nights) ? game.nights : null;
    const row = (i) => (nights && nights[i]) || {};
    const started = (i) => now >= Date.parse(RUN.starts[i]) || row(i).five === 'started';
    const scored = RUN.nights.map((_, i) => !!row(i).setlist);
    const next = RUN.nights.findIndex((_, i) => !started(i)), last = next < 0 ? RUN.nights.length - 1 : next - 1;
    const base = { last, lastScored: scored.lastIndexOf(true) };
    if (last >= 0 && !scored[last] && now < Date.parse(RUN.starts[last]) + UNDERWAY_MS) return { ...base, kind: 'on', i: last };
    if (next < 0) return { ...base, kind: scored.every(Boolean) ? 'final' : 'pending', i: last };
    if (next === 0 || row(next).five === 'open') return { ...base, kind: 'open', i: next };
    return { ...base, kind: nights ? 'waiting' : 'unknown', i: next };
  }

  // The entries worth telling, or 0. A count read before a lock is not the count that locked.
  const enough = (n) => (n >= ENOUGH ? n : 0);
  const cardCount = (game, locked) => (game && game.locked === locked ? enough(game.cards.length || game.entries) : 0);
  const fivesLocked = (game, i) => (game && game.nights[i].started ? enough(game.nights[i].fives) : 0);

  function countdown(s, now) {
    const S = HUB.sixer, left = () => S.countdownWords(S.RUN.starts[s.i], now);
    if (s.kind === 'on') return `${nightName(s.i)} is on. Scores land once the setlist’s in.`;
    if (s.kind === 'open') return s.i === 0 ? `Cards and Night 1’s five lock in ${left()}.` : `${nightName(s.i)}’s five locks in ${left()}.`;
    if (s.kind === 'waiting') return `${nightName(s.i)} at ${S.shortStart(s.i)}. Picks open once ${nightName(s.i - 1)}’s setlist is in.`;
    if (s.kind === 'unknown') return `${nightName(s.i)} at ${S.shortStart(s.i)}.`;
    return null;
  }

  function cardTile(s, game) {
    if (s.last < 0) {
      const n = cardCount(game, false);
      return n ? `${HUB.fmt(n)} cards in so far. Call twelve songs by ${lockTime(0)}.` : `Call twelve songs for the six nights. Locks ${lockTime(0)}.`;
    }
    if (s.kind === 'final') return 'Final board: all six nights scored.';
    if (s.kind !== 'on' && s.lastScored >= 0) return `Scores after ${nightName(s.lastScored)}. See where your card stands.`;
    const n = cardCount(game, true);
    return `${n ? `${HUB.fmt(n)} cards locked in` : 'Cards are locked'}. Scores land after each night.`;
  }

  function fiveTile(s, game, now) {
    if (s.kind === 'on') {
      const n = fivesLocked(game, s.i);
      return `${nightName(s.i)} is on. ${n ? `${HUB.fmt(n)} fives locked in` : 'Fives are locked'}.`;
    }
    if (s.kind === 'open') {
      const day = HUB.sixer.RUN.nights[s.i] === easternDate(now) ? '' : `${HUB.sixer.dayWords(s.i)} `;
      return `${nightName(s.i)} is open. Call five before ${day}${lockTime(s.i)}.`;
    }
    if (s.kind === 'waiting') return `${nightName(s.i)} opens once ${nightName(s.i - 1)}’s setlist is in.`;
    if (s.kind === 'unknown') return 'Call five songs for each Ardmore night, before it starts.';
    return s.kind === 'final' ? 'Final: six nights of fives, scored.' : 'The run is over. Final scores land with the last setlist.';
  }

  // The phone's line under the title: from the day of Night 1 until the last night is over. The morning after a show
  // it leads with the scores, and so does a day off; from noon on a show day, with that night's five.
  function tonight(s, game, now) {
    const { nights } = HUB.sixer.RUN, today = easternDate(now);
    if (s.last < 0 && today !== nights[0]) return null;
    if (s.kind === 'on') {
      const n = fivesLocked(game, s.i);
      return `${nightName(s.i)} is on: ${n ? `${HUB.fmt(n)} fives` : 'fives are'} locked${n ? ' in' : ''} →`;
    }
    if (s.kind === 'open') {
      const morningAfter = s.i > 0 && nights[s.i - 1] === easternDate(now - 24 * 3600_000) && easternHour(now) < NOON;
      return nights[s.i] === today && !morningAfter ? `Tonight at Ardmore: call your five before ${lockTime(s.i)} →` : `${nightName(s.i - 1)} is scored: see how you did →`;
    }
    if (s.kind === 'waiting') return `${nightName(s.i - 1)} is played: scores land once the setlist’s in →`;
    return s.kind === 'unknown' ? 'Six nights at Ardmore: play along →' : null;
  }

  // Every line for one moment; null where there is nothing to say.
  function words(game = null, now = Date.now()) {
    const s = standing(game, now);
    return Object.freeze({ kind: s.kind, countdown: countdown(s, now), card: cardTile(s, game), five: fiveTile(s, game, now), tonight: tonight(s, game, now) });
  }

  let game = null, home = null, countdownEl = null, timer = null, pressed = false;

  function put(node, text) {
    if (!node) return;
    node.hidden = !text;
    if (text && node.textContent !== text) node.textContent = text;
  }
  function update() {
    if (!home) return;
    const w = words(game);
    put(countdownEl, w.countdown);
    put(home.querySelector('a.tile[data-id="sixer-card"] .tile-does'), w.card);
    put(home.querySelector('a.tile[data-id="tonights-five"] .tile-does'), w.five);
    put(home.querySelector('.home-tonight'), w.tonight);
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
  function countdownLine() {
    const text = words(game).countdown;
    countdownEl = text ? el('p', { class: 'games-countdown mono', text }) : null;
    return countdownEl;
  }

  // The home screen is built: a press made while it loaded goes to its shelf once the first page is open.
  function fill(root) {
    home = root;
    if (pressed) requestAnimationFrame(toShelf);
  }

  // A failed ask, or one overtaken by a later answer, leaves the last good answer standing.
  async function ask() {
    const r = await HUB.sixerApi.state();
    if (!r.ok || !Array.isArray(r.data.nights) || (game && r.data.now < game.now)) return;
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

  HUB.homeGames = Object.freeze({ standing, words, line, countdownLine, fill, shown });
})();
