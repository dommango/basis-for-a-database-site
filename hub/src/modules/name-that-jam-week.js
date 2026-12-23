// Call the Jam's card for a returning reader, shown before they play: their streak, the last seven days as dots, and
// how yesterday went. Read from the games kept in this browser; it names no song and no night.
(function () {
  const { el } = HUB;
  const WORDS = Object.freeze({ won: 'named', lost: 'missed' });
  // Said of a day whose song is settled while its night is not.
  const openNight = (record, day) => {
    const G = HUB.jamGame, g = G.game(record, day);
    return g.r && !G.over(g, day) ? ', night left open' : '';
  };
  const wordFor = (record, d) => (d.r ? WORDS[d.r] + openNight(record, d.day) : d.started ? 'not finished' : 'not played');
  const named = (day, o) => new Date(HUB.jamGame.dateOf(day)).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });

  function yesterday(record, today) {
    const G = HUB.jamGame, day = today - 1, g = G.game(record, day);
    if (!g.r) return record.days[day] ? 'You didn’t finish yesterday’s.' : '';
    const song = g.r === 'won' ? `named in ${G.namedAt(g)} s` : 'not named';
    const score = G.rulesFor(day).nights && G.over(g, day) ? `, ${G.score(g, day)} of ${G.MAX_SCORE}` : '';
    return `Yesterday: ${song}${openNight(record, day)}${score}.`;
  }

  function jamWeek() {
    const box = el('section', { class: 'nj-week', 'aria-label': 'Your streak', hidden: true });

    // Only until the day's first listen, and only for someone who has finished a day before or started yesterday's.
    function render(record, today) {
      const G = HUB.jamGame, g = G.game(record, today), went = yesterday(record, today);
      box.hidden = !!g.h || !(went || G.playedBefore(record, today));
      if (box.hidden) return;
      const week = G.week(record, today);
      const said = week.map((d) => `${named(d.day, { weekday: 'long' })} ${d.day === today ? 'still to play' : wordFor(record, d)}`).join('; ');
      box.replaceChildren(...[
        el('h2', { class: 'label', text: `Streak ${G.stats(record, today).streak} · last seven days` }),
        el('div', { class: 'nj-dots', role: 'img', 'aria-label': said }, week.map((d) =>
          el('i', { class: d.day === today ? 'today' : d.r, text: named(d.day, { weekday: 'narrow' }) }))),
        went ? el('p', { class: 'muted', text: went }) : null].filter(Boolean));
    }

    return Object.freeze({ el: box, render });
  }

  HUB.jamWeek = jamWeek;
})();
