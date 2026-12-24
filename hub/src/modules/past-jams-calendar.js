// Past jams' calendar: a month to a screen, a cell for each day with its jam's number and, where the reader has played
// it, how that went. No cell names a song or a night. A day opens once it is over everywhere on Earth
// (jamGame.closedEverywhere); until then its cell is locked and says when it does. Today's cell opens the real game.
//
// It reads two sets of games and joins them nowhere but here: those played on their own day, which count
// (jamPage.STORE), and those played later for fun, which never do (jamPage.PAST_STORE). The view is past-jams.js and
// the game itself name-that-jam.js.
(function () {
  const { el } = HUB;
  const WEEK = Object.freeze(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
  const DAY_MS = 86400000;

  const games = () => Object.freeze({ live: HUB.jamPage.readGames(HUB.jamPage.STORE), fun: HUB.jamPage.readGames(HUB.jamPage.PAST_STORE) });

  // Whether the reader has played a day's jam through, on the day or here.
  const played = ({ live, fun }, day) => !!HUB.jamGame.game(live, day).r || HUB.jamGame.over(HUB.jamGame.game(fun, day), day);

  // A day over everywhere that the reader has never played, each as likely as the next, or null when there is none left.
  function deal(kept, at, random = Math.random) {
    const { from } = HUB.jamGame.openDays(at);
    const left = Array.from({ length: Math.max(0, from - 1) }, (_, i) => i + 1).filter((day) => !played(kept, day));
    return left.length ? left[Math.floor(random() * left.length)] : null;
  }

  // What a day's cell shows: `kind` 'today', 'locked' or 'open'; `live` how it went on its own day and `fun` how it
  // went here, each '' where it was not played; `begun` where it was started here and left.
  function cell(kept, day, today, at) {
    const G = HUB.jamGame, live = G.game(kept.live, day), fun = G.game(kept.fun, day), over = G.over(fun, day);
    return Object.freeze({ day, kind: day === today ? 'today' : G.closedEverywhere(day, at) ? 'open' : 'locked',
      live: live.r === 'won' ? `${G.namedAt(live)} s` : live.r ? 'missed it' : '', fun: over ? `fun ${G.score(fun, day)}` : '',
      begun: !over && !!kept.fun.days[day] });
  }

  // A month as one number, so the next is one more; and the one a day falls in.
  const monthOf = (day) => { const d = new Date(HUB.jamGame.dateOf(day)); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

  // A month's days as [{ date, day }], with the blanks before the first: `day` is null where there was no jam yet, or
  // none has come.
  function month(m, today) {
    const first = Date.UTC(Math.floor(m / 12), m % 12, 1), n = (Date.UTC(Math.floor(m / 12), m % 12 + 1, 1) - first) / DAY_MS;
    const one = (first - HUB.jamGame.dateOf(1)) / DAY_MS + 1;
    return Object.freeze({ blanks: new Date(first).getUTCDay(), title: new Date(first).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      days: Array.from({ length: n }, (_, i) => ({ date: i + 1, day: one + i >= 1 && one + i <= today ? one + i : null })) });
  }

  // When a locked day opens, short enough for its cell: "7 AM".
  const opensAt = (day) => new Date(HUB.jamGame.closesAt(day)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00', '');

  const lockedWords = (day, now) => `Jam #${day} is still being played somewhere in the world. It opens here at ${HUB.jamOutAt(day, now)}, your time.`;

  function button(c, date, now) {
    const on = new Date(HUB.jamGame.dateOf(c.day)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
    const said = [c.live && (c.live === 'missed it' ? 'missed on the day' : `named in ${c.live} on the day`), c.fun && `${c.fun.slice(4)} here, for fun`,
      c.begun && 'begun here, for fun', c.kind === 'locked' && `opens at ${HUB.jamOutAt(c.day, now)}`, c.kind === 'today' && 'today, the one that counts'].filter(Boolean);
    const tone = c.kind === 'today' ? 'today' : [c.kind === 'locked' && 'locked', c.live ? 'live' : c.fun ? 'fun' : c.begun && 'begun'].filter(Boolean).join(' ');
    return el('button', { type: 'button', class: `nj-day ${tone}`.trim(), 'data-day': c.day, 'aria-label': `Jam ${c.day}, ${on}: ${said.join(', ') || 'not played'}` }, [
      el('small', { text: String(date) }), el('b', { text: `#${c.day}` }),
      ...(c.kind === 'today' ? [el('i', { text: 'today' })] : [
        c.live && el('i', { class: 'live', text: c.live }), c.fun && el('i', { class: 'fun', text: c.fun }), c.begun && el('i', { class: 'fun', text: 'begun' }),
        c.kind === 'locked' && el('i', { text: `opens ${opensAt(c.day)}` })].filter(Boolean))]);
  }

  // The calendar, opened on the month of `day`, or on today's. onOpen(day) is called with a day that may be played.
  function calendar({ day = null, onOpen }) {
    const todayNow = () => HUB.jamGame.dayNumber(new Date()), first = monthOf(1);
    let at = monthOf(day || todayNow());
    const title = el('h2', { 'aria-live': 'polite' });
    const back = el('button', { type: 'button', class: 'btn', 'aria-label': 'The month before', text: '‹' });
    const on = el('button', { type: 'button', class: 'btn', 'aria-label': 'The month after', text: '›' });
    const grid = el('div', { class: 'nj-days' });
    const said = el('p', { class: 'nj-calsaid muted', role: 'status' });
    const key = [['live', 'played on its day'], ['fun', 'played here, for fun'], ['today', 'today, the one that counts']]
      .map(([c, text]) => el('li', {}, [el('i', { class: c, 'aria-hidden': 'true' }), text]));
    const box = el('section', { class: 'nj-cal', 'aria-label': 'Calendar of past jams' }, [HUB.jamPage.ribbon(), el('div', { class: 'nj-calhead' }, [back, title, on]), grid, said, el('ul', { class: 'nj-calkey' }, key)]);

    function draw() {
      const now = new Date(), today = todayNow(), m = month(at, today), kept = games();
      const held = grid.contains(document.activeElement) ? document.activeElement.dataset.day : null;
      title.textContent = m.title;
      back.disabled = at <= first;
      on.disabled = at >= monthOf(today);
      grid.replaceChildren(...WEEK.map((d) => el('span', { class: 'nj-dow', 'aria-hidden': 'true', text: d })), ...Array.from({ length: m.blanks }, () => el('span')),
        ...m.days.map((d) => (d.day ? button(cell(kept, d.day, today, now.getTime()), d.date, now) : el('span', { class: 'nj-day off', 'aria-hidden': 'true' }, [el('small', { text: String(d.date) })]))));
      if (held) grid.querySelector(`[data-day="${held}"]`)?.focus({ preventScroll: true });
    }

    function turn(by) {
      at += by;
      said.textContent = '';
      draw();
      const [pressed, other] = by < 0 ? [back, on] : [on, back];
      (pressed.disabled ? other : pressed).focus({ preventScroll: true });   // a disabled button can't keep the focus
    }

    function press(n) {
      const now = new Date();
      if (n === todayNow()) HUB.hub.open('name-that-jam', { focus: true });
      else if (HUB.jamGame.closedEverywhere(n, now.getTime())) onOpen(n);
      else said.textContent = lockedWords(n, now);
    }

    function wire(listen) {
      listen(back, 'click', () => turn(-1));
      listen(on, 'click', () => turn(1));
      listen(grid, 'click', (e) => { const b = e.target.closest('button[data-day]'); if (b) press(+b.dataset.day); });
      listen(document, 'visibilitychange', () => { if (!document.hidden) draw(); });   // a day may have opened since
    }

    draw();
    return Object.freeze({ el: box, wire });
  }

  HUB.jamPast = Object.freeze({ games, deal, cell, month, monthOf, calendar });
})();
