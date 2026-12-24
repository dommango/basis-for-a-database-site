// Call the Jam's boards of points added up by the page's own server (server/game/jam-route.js), the week's and the
// all-time one: the first 20 players and, below them, the reader's own row when it stands further down. The server
// knows the reader by the key this device keeps, sent only when the reader turns to one of these boards and only if it
// has one already; what comes back carries no id, so the reader's row is the one it names as theirs.
(function () {
  const { el, fmt } = HUB;
  const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
  const DAYS = Object.freeze(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
  const LOWEST = 25;   // how much of the full color a day's one point is drawn in, in percent; ten points are all of it

  // `url` and `more` are what is asked for (`more` goes in the body beside the key), `title` heads the board, `note` stands
  // under it, `busy` is said while the first answer is awaited, and `end` draws what stands at a row's end.
  function totals({ name, url, more = {}, title, note, busy, end }) {
    const { row, key, UNREACHABLE } = HUB.jamRows;
    let data = null, asks = 0, gone = false;
    const heading = el('h2', { class: 'label sx-h', text: title });
    const own = el('p', { class: 'nj-own', role: 'status' });
    const list = el('ol', { class: 'sx-board' });
    const box = el('div', { class: `nj-${name}`, hidden: true }, [heading, el('p', { class: 'nj-cadence muted', text: note }), own, list]);

    function say(text) {
      own.textContent = text;
      own.hidden = !text;
    }

    function show() {
      const { players, entries, mine } = data, below = mine && mine.rank > entries.length;
      heading.textContent = players ? `${title} · ${plural(players, 'player')}` : title;
      say(!players ? 'Nobody’s on it yet.' : mine ? `You’re ${HUB.fiveBoard.place(mine.rank)} of ${fmt(players)}.` : '');
      list.replaceChildren(...entries.map((e) => row(e, !!mine && e.rank === mine.rank, end(e))));
      if (!below) return;
      const last = row(mine, true, end(mine));
      last.classList.add('nj-apart');
      list.append(last);
    }

    async function load() {
      const ask = ++asks, kept = key();
      if (!data) say(busy);
      const r = await HUB.sixerApi.request(url, kept ? { ...more, key: kept } : more);
      if (gone || ask !== asks) return;
      if (r.ok && r.data && Array.isArray(r.data.entries)) {
        data = r.data;
        show();
      } else if (!data) say(UNREACHABLE);
    }

    return Object.freeze({ el: box, load, loaded: () => !!data, close() { gone = true; } });
  }

  // What the days before the night was scored were worth, said on a board that counts any of them.
  function worth() {
    const { POINTS, LADDER, MAX_SCORE, NIGHTS_FROM, dateOf } = HUB.jamGame;
    const from = new Date(dateOf(NIGHTS_FROM)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    return `Days before ${from} were worth up to ${POINTS[LADDER[0]]} points, later days up to ${MAX_SCORE}.`;
  }

  const allTime = () => totals({ name: 'all', url: `${HUB.jamRows.URL_BASE}/all`, title: 'All-time board', note: worth(), busy: 'Adding up every day…',
    end: (e) => `${HUB.fiveBoard.pointsWords(e.points)} · ${plural(e.days, 'day')}` });

  // A player's week as seven bars, Monday first: the more points, the brighter; a day not played is an empty outline.
  function bars(each, from, today) {
    const { MAX_SCORE } = HUB.jamGame;
    const said = each.map((p, i) => (p !== null ? `${DAYS[i]} ${p}` : from + i <= today ? `${DAYS[i]} not played` : null)).filter(Boolean);
    const shade = (p) => LOWEST + Math.round(((100 - LOWEST) * (p - 1)) / (MAX_SCORE - 1));
    return el('span', { class: 'nj-heat', role: 'img', 'aria-label': said.join(', ') }, each.map((p) => el('i', { class: p === null ? 'off' : null,
      style: p ? `background:color-mix(in srgb,var(--return) ${shade(p)}%,var(--surface))` : null })));
  }

  // The board of the week `day` is in.
  function week(day) {
    const G = HUB.jamGame, { from, to } = G.weekOf(day), most = G.MAX_SCORE * (to - from + 1);
    return totals({ name: 'wk', url: `${HUB.jamRows.URL_BASE}/week`, more: { day }, title: 'This week', busy: 'Adding up the week…',
      note: `Ends Sunday at midnight, and a fresh one starts on Monday.${from < G.NIGHTS_FROM ? ` ${worth()}` : ''}`,
      end: (e) => [bars(e.each, from, day), `${e.points} of ${most}`] });
  }

  HUB.jamTotals = Object.freeze({ allTime, week });
})();
