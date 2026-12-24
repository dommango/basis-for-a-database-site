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
  ];

  HUB.register({ id: 'past-jams', by: 'dommango', order: 6.5, group: 'games', title: 'Past jams', retired: () => true,
    does: 'Play any past day of Call the Jam, just for fun.', how: 'Pick a day you missed. None of it counts.',
    tries, poster, mount });
})();
