// Call the Jam's two cards about the days around today's, read from the games kept in this browser; neither names a song
// or a night. jamWeek is for a returning reader before they play: their streak, the last seven days as dots, and how
// yesterday went. jamNext stands by the finished day's result: the streak, the same dots with today's in, the reader's
// totals, and the time left until the next jam.
(function () {
  const { el, fmt } = HUB;
  const TICK = 1000;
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

  // The last seven days, today last: a finished day in its colour, today ringed until its song is settled.
  function dots(record, today) {
    const week = HUB.jamGame.week(record, today), open = (d) => d.day === today && !d.r;
    const said = week.map((d) => `${named(d.day, { weekday: 'long' })} ${open(d) ? 'still to play' : wordFor(record, d)}`).join('; ');
    return el('div', { class: 'nj-dots', role: 'img', 'aria-label': said }, week.map((d) =>
      el('i', { class: open(d) ? 'today' : d.r, text: named(d.day, { weekday: 'narrow' }) })));
  }

  function jamWeek() {
    const box = el('section', { class: 'nj-week', 'aria-label': 'Your streak', hidden: true });

    // Only until the day's first listen, and only for someone who has finished a day before or started yesterday's.
    function render(record, today) {
      const G = HUB.jamGame, g = G.game(record, today), went = yesterday(record, today);
      box.hidden = !!g.h || !(went || G.playedBefore(record, today));
      if (box.hidden) return;
      box.replaceChildren(...[
        el('h2', { class: 'label', text: `Streak ${G.stats(record, today).streak} · last seven days` }),
        dots(record, today),
        went ? el('p', { class: 'muted', text: went }) : null].filter(Boolean));
    }

    return Object.freeze({ el: box, render });
  }

  // Midnight on the reader's own clock as the day after `day` begins, whatever their clocks do that night.
  function endOf(day) {
    const d = new Date(HUB.jamGame.dateOf(day + 1));
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
  }

  // When a day is over everywhere, and its answer can be told, on the reader's own clock: "1:00 AM", or "1:00 AM tomorrow".
  function outAt(day, now) {
    const at = new Date(HUB.jamGame.closesAt(day)), time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return at.toDateString() === now.toDateString() ? time : `${time} tomorrow`;
  }

  function clockOf(ms) {
    const secs = Math.ceil(ms / 1000), two = (n) => String(n).padStart(2, '0');
    return `${two(Math.floor(secs / 3600))}:${two(Math.floor(secs / 60) % 60)}:${two(secs % 60)}`;
  }

  function totals(st, scored) {
    return [`Played ${st.played}`, `named ${st.won}`, scored || st.nights ? `nights ${st.nights}` : null,
      `${fmt(st.points)} pts`, `best streak ${st.best}`].filter(Boolean).join(' · ');
  }

  function jamNext() {
    const box = el('section', { class: 'nj-next', 'aria-label': 'Your streak and the next jam' });
    const head = el('h2', { class: 'label', text: 'Next jam in' }), left = el('p', { class: 'num nj-count', role: 'timer' });
    const note = el('p', { class: 'muted', text: 'Midnight, your time.' });
    const play = el('button', { type: 'button', class: 'btn nj-fresh', text: 'Play it', hidden: true, onclick: () => location.reload() });
    let timer = 0;

    function tick(until) {
      const ms = until - Date.now();
      if (ms > 0) { left.textContent = clockOf(ms); return; }
      clearInterval(timer);
      head.textContent = 'Next jam';
      left.textContent = 'It’s up';
      note.hidden = true;
      play.hidden = false;
    }

    function show(record, day) {
      const G = HUB.jamGame, st = G.stats(record, day), until = endOf(day);
      box.replaceChildren(...[
        el('div', {}, [el('h2', { class: 'label', text: 'Streak' }), el('p', { class: 'num nj-streak', text: String(st.streak) }), dots(record, day)]),
        el('div', {}, [head, left, note, play]),
        el('p', { class: 'nj-stats mono muted', text: totals(st, G.rulesFor(day).nights) }),
        st.bestBadge ? el('p', { class: 'nj-shelf mono muted', text: `Best badge so far: ${st.bestBadge}` }) : null].filter(Boolean));
      timer = setInterval(() => tick(until), TICK);
      tick(until);
    }

    return Object.freeze({ el: box, show, close: () => clearInterval(timer) });
  }

  HUB.jamWeek = jamWeek;
  HUB.jamNext = jamNext;
  HUB.jamDayEnd = endOf;
  HUB.jamOutAt = outAt;
})();
