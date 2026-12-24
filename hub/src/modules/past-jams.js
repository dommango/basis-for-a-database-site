// Past jams: any day of Call the Jam that is over everywhere on Earth, played for fun. The calendar
// (past-jams-calendar.js) finds a day, and the game is Call the Jam's own page (jamPage, name-that-jam.js) in blue, by
// the rules that day had. Nothing here counts: a past game is kept under a key of its own and never sent anywhere, so
// the streak, the points, the badges and both boards can't see it. It has no tile: Call the Jam's page leads here, and
// so does the Menu.
(function () {
  const play = (day) => HUB.hub.reopen(`day-${day}`);

  // The steps: `day-5` plays jam #5, `from-5` is the calendar on the month of #5, and none the calendar on this month's.
  function poster(root, ctx, at) {
    const [, step, n] = /^(day|from)-(\d+)$/.exec(at.step || '') || [], day = Number(n);
    if (step === 'day' && day >= 1 && HUB.jamGame.closedEverywhere(day, Date.now())) return HUB.jamPage.build(root, ctx, { day, past: true });
    const cal = HUB.jamPast.calendar({ day: step ? day : null, onOpen: play });
    root.append(cal.el);
    return { cal };
  }

  function mount(v, ctx) {
    if (!v.cal) return HUB.jamPage.mount(v, ctx);
    const off = [];
    v.cal.wire((n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); });
    return { destroy() { off.forEach((f) => f()); } };
  }

  const tries = [
    { label: 'Deal me one', run() {
      const now = Date.now(), day = HUB.jamPast.deal(HUB.jamPast.games(), now);
      if (day === null) return `No past jam is left to play, up to #${HUB.jamGame.openDays(now).from - 1}. A new one opens each day.`;
      play(day);
      return `Dealt: jam #${day}, first played on ${new Date(HUB.jamGame.dateOf(day)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}.`;
    } },
    { label: 'What counts here?', run: () => 'Nothing. A past jam adds 0 to your streak, your points and your badges, and goes on neither board. It is kept apart, in this browser only.' },
    { label: 'When does a day open?', run() {
      const time = new Date(HUB.jamGame.closesAt(HUB.jamGame.dayNumber(new Date()))).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      return `Once it is over everywhere on Earth, so nobody’s jam is given away while they can still play it. That comes at ${time}, your time.`;
    } },
  ];

  // The picture: a month of days, the last of them today's.
  const art = () => HUB.tileArt(Array.from({ length: 21 }, (_, i) => ['rect', { x: 8 + (i % 7) * 15, y: 4 + Math.floor(i / 7) * 13, width: 12, height: 10,
    fill: i === 20 ? 'var(--now)' : i % 4 === 1 ? 'var(--segue)' : 'var(--rule)' }]));

  HUB.register({ id: 'past-jams', by: 'dommango', order: 6.5, group: 'games', title: 'Past jams', retired: () => true,
    does: 'Play any past day of Call the Jam, just for fun.', how: 'Pick a day you missed, or play one again. None of it counts.',
    art, tries, poster, mount });
})();
