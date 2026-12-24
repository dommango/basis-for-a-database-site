// Call the Jam's all-time board: every day's points added up by the page's own server (server/game/jam-route.js),
// the first 20 players and, below them, the reader's own row when it stands further down. The server knows the
// reader by the key this device keeps, sent only when the reader turns to this board and only if it has
// one already; what comes back carries no id, so the reader's row is the one it names as theirs.
(function () {
  const { el, fmt } = HUB;
  const URL_ALL = '/api/game/jam/all';
  const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
  const words = (e) => `${HUB.fiveBoard.pointsWords(e.points)} · ${plural(e.days, 'day')}`;

  // key(): this device's key, or null before its first save; row and unreachable: the day's board's own.
  function jamAllTime({ key, row, unreachable }) {
    let data = null, asks = 0, gone = false;
    const { POINTS, LADDER, MAX_SCORE } = HUB.jamGame;
    const heading = el('h2', { class: 'label sx-h', tabindex: '-1', text: 'All-time board' });
    const rules = el('p', { class: 'nj-cadence muted', text: `Days before 26 December were worth up to ${POINTS[LADDER[0]]} points, later days up to ${MAX_SCORE}.` });
    const own = el('p', { class: 'nj-own', role: 'status' });
    const list = el('ol', { class: 'sx-board' });
    const box = el('div', { class: 'nj-all', hidden: true }, [heading, rules, own, list]);

    function say(text) {
      own.textContent = text;
      own.hidden = !text;
    }

    function show() {
      const { players, entries, mine } = data, below = mine && mine.rank > entries.length;
      heading.textContent = players ? `All-time board · ${plural(players, 'player')}` : 'All-time board';
      say(!players ? 'Nobody’s on it yet.' : mine ? `You’re ${HUB.fiveBoard.place(mine.rank)} of ${fmt(players)}.` : '');
      list.replaceChildren(...entries.map((e) => row(e, !!mine && e.rank === mine.rank, words(e))));
      if (!below) return;
      const last = row(mine, true, words(mine));
      last.classList.add('nj-apart');
      list.append(last);
    }

    async function load() {
      const ask = ++asks, kept = key();
      if (!data) say('Adding up every day…');
      const r = await HUB.sixerApi.request(URL_ALL, kept ? { key: kept } : {});
      if (gone || ask !== asks) return;
      if (r.ok && r.data && Array.isArray(r.data.entries)) {
        data = r.data;
        show();
      } else if (!data) say(unreachable);
    }

    return Object.freeze({ el: box, load, loaded: () => !!data, focus: () => heading.focus({ preventScroll: true }), close() { gone = true; } });
  }

  HUB.jamAllTime = jamAllTime;
})();
