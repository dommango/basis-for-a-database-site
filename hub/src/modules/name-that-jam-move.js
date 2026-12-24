// Moving Call the Jam to another device, kept apart from its page (move-jam.js) so it can be tested in node: what one
// browser holds as the code a link carries, that code read back, and two devices' games brought together.
//
// A `hold` is all this game keeps that is worth moving: { key, board, live, past }, the player key the boards know the
// reader by, the name and choices beside it (name-that-jam-rows.js), the games that count and the past jams played for
// fun. The code is that as JSON in base64url. It stands after MARK in the address, the part a browser never sends to a
// server; hub/skeleton.mjs takes it out of the address before anything else on the page runs.
//
// Where both devices have a day, the better score stands. Where neither is plainly better, and where each device has its
// own name on the boards, the reader is asked: `questions` lists what, and `merge` takes the answers.
(function () {
  const MARK = '#move-jam=';
  const KEY = /^[A-Za-z0-9_-]{32,128}$/;   // the server's own rule for a device key (server/game/route.js)
  const NAME_MAX = 24;
  const STORES = Object.freeze(['live', 'past']);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // A day's game without the fields that say nothing, which readRecord fills in again.
  const brief = (g) => Object.fromEntries(Object.entries(g).filter(([k, x]) => k === 'h' || k === 'g' || x));
  const briefly = (record) => Object.fromEntries(Object.entries(record.days).map(([day, g]) => [day, brief(g)]));

  function pack({ key, board, live, past }) {
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, key, board, live: briefly(live), past: briefly(past) }));
    return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  // The hold a code carries, everything in it checked as anything read from storage is; null where it is no such code, or
  // one cut short on the way.
  function unpack(code) {
    let raw;
    try {
      const bytes = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      raw = JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
      return null;
    }
    if (!raw || raw.v !== 1 || !KEY.test(raw.key)) return null;
    const record = (days) => HUB.jamGame.readRecord(JSON.stringify({ days }));
    const board = HUB.jamRows.readKept(JSON.stringify(raw.board || null));
    return Object.freeze({ key: raw.key, board: Object.freeze({ ...board, name: board.name.slice(0, NAME_MAX) }), live: record(raw.live), past: record(raw.past) });
  }

  // The code in what a reader pasted: a whole link, or the code alone.
  const codeIn = (text) => text.trim().split(MARK).pop();

  const games = (hold) => STORES.reduce((n, s) => n + Object.keys(hold[s].days).length, 0);
  // Whether a device has anything of its own a move could write over: a game, or a name that has been on a board.
  const isEmpty = (hold) => !games(hold) && !hold.board.name;

  // Whether game `a` is game `b` carried further.
  const carriesOn = (a, b) => a.h >= b.h && b.g.every((x, i) => same(x, a.g[i])) && (!b.r || a.r === b.r) && (!b.night || a.night === b.night) && (!b.skip || a.skip);

  // The better of two games of one day, or null where it isn't plain: the higher score of two finished ones, a finished
  // one over one still open that has scored no more, or the further on of one game kept twice.
  function better(a, b, day) {
    const G = HUB.jamGame;
    if (same(a, b)) return a;
    const [overA, overB] = [G.over(a, day), G.over(b, day)], lead = G.score(a, day) - G.score(b, day);
    if (overA && overB) return lead ? (lead > 0 ? a : b) : a.r === b.r && a.right === b.right ? a : null;
    if (carriesOn(a, b)) return a;
    if (carriesOn(b, a)) return b;
    if (overA && lead >= 0) return a;
    return overB && lead <= 0 ? b : null;
  }

  // Which device's player goes on, or null where both have been on a board under keys of their own. A key only one of
  // them has used stands; between two never used, the moved one.
  function playerSide(mine, theirs) {
    if (!mine.key || !mine.board.name) return 'theirs';
    if (mine.key === theirs.key) return theirs.board.name && (theirs.board.day || 0) > (mine.board.day || 0) ? 'theirs' : 'mine';
    return theirs.board.name ? null : 'mine';
  }

  const shared = (mine, theirs, store) => Object.keys(theirs[store].days).filter((day) => mine[store].days[day]);

  // What only the reader can settle: whose name to go on under, and each day neither game is plainly the better of.
  function questions(mine, theirs) {
    const days = STORES.flatMap((store) => shared(mine, theirs, store)
      .map((day) => ({ id: `${store}-${day}`, store, day: Number(day), mine: mine[store].days[day], theirs: theirs[store].days[day] }))
      .filter((q) => !better(q.mine, q.theirs, q.day)));
    return Object.freeze({ player: playerSide(mine, theirs) === null, days: Object.freeze(days) });
  }

  // Both devices' games as one hold: every day either has, the better of each both have. `picks` answers `questions`,
  // 'mine' or 'theirs': { player, days: { [id]: side } }.
  function merge(mine, theirs, picks = {}) {
    const sides = { mine, theirs }, from = sides[playerSide(mine, theirs) || picks.player];
    const record = (store) => {
      const both = shared(mine, theirs, store).map((day) =>
        [day, better(mine[store].days[day], theirs[store].days[day], Number(day)) || sides[picks.days[`${store}-${day}`]][store].days[day]]);
      return Object.freeze({ days: Object.freeze({ ...mine[store].days, ...theirs[store].days, ...Object.fromEntries(both) }) });
    };
    return Object.freeze({ key: from.key, board: from.board, live: record('live'), past: record('past') });
  }

  // Whether the moved games would change nothing here.
  function adds(mine, theirs) {
    const q = questions(mine, theirs);
    return q.player || q.days.length > 0 || !same(merge(mine, theirs), mine);
  }

  // How many of this device's games would be gone if the moved ones took their place.
  const lost = (mine, theirs) => STORES.reduce((n, store) => n + Object.entries(mine[store].days)
    .filter(([day, g]) => { const t = theirs[store].days[day]; return !t || better(g, t, Number(day)) !== t && !same(g, t); }).length, 0);

  // Whether this device would stop being the player it is on the boards if the moved hold took its place.
  const dropsPlayer = (mine, theirs) => !!mine.board.name && (mine.key !== theirs.key || mine.board.name !== theirs.board.name);

  HUB.jamMove = Object.freeze({ MARK, pack, unpack, codeIn, games, isEmpty, better, playerSide, questions, merge, adds, lost, dropsPlayer });
})();
