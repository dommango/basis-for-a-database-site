// Scores for the Sixer Card and Tonight's Five, from the nights confirmed so far at /admin/game
// and the Sixer Card's prices (sixer-card-prices.js). Pure functions of what the game server sends:
// every page works the same scores out of the same setlists, and nothing is scored before a night
// is confirmed.
//  - A Sixer Card: each of its songs played on any night earns its points; the first song of Night 1
//    and the last of Night 6 (encore included) earn CALL_POINTS each. The closest guess at the
//    run's segues breaks a tie.
//  - Tonight's Five: each of the five played that night earns its points; the song tagged as the
//    opener earns OPENER_BONUS more if it opened the night, and the one tagged for the encore
//    ENCORE_BONUS more if it was played in the encore. On a run whose nights open together, one
//    played on a later night instead earns half its points, rounded up. Its five are picked from the songs not yet
//    played on a confirmed night before it.
(function () {
  const OPENER_BONUS = 5;
  const ENCORE_BONUS = 3;

  const songsOf = (s) => [...s.sets.flat(), ...s.encore];
  const firstOf = (s) => s.sets[0][0];
  const lastOf = (s) => (s.encore.length ? s.encore[s.encore.length - 1] : s.sets[s.sets.length - 1].at(-1));
  const pointsOf = (titles, prices) => titles.reduce((a, t) => a + (prices.byTitle.get(t)?.points || 0), 0);

  // What the run has given so far. nights: the server's nights ({ date, setlist | null, ... }).
  function runFacts(nights) {
    const confirmed = nights.filter((n) => n.setlist);
    const first = nights[0]?.setlist, last = nights[nights.length - 1]?.setlist;
    return Object.freeze({
      played: new Set(confirmed.flatMap((n) => songsOf(n.setlist))),
      first: first ? firstOf(first) : null,
      last: last ? lastOf(last) : null,
      segues: confirmed.reduce((a, n) => a + n.setlist.segues, 0),
      confirmed: confirmed.length,
      lastConfirmed: confirmed.length ? nights.indexOf(confirmed[confirmed.length - 1]) : -1,
    });
  }

  // opener and closer: true or false once the night that settles them is confirmed, null before.
  function cardScore(card, facts, prices) {
    const hits = card.picks.filter((t) => facts.played.has(t));
    const opener = facts.first == null ? null : facts.first === card.opener;
    const closer = facts.last == null ? null : facts.last === card.closer;
    const { CALL_POINTS } = HUB.sixer;
    return { points: pointsOf(hits, prices) + (opener ? CALL_POINTS : 0) + (closer ? CALL_POINTS : 0), hits, opener, closer,
      off: Math.abs(card.segues - facts.segues) };
  }

  // The songs played on the confirmed nights after night i.
  const laterThan = (nights, i) => new Set(nights.slice(i + 1).filter((n) => n.setlist).flatMap((n) => songsOf(n.setlist)));
  const half = (points) => Math.ceil(points / 2);

  // later: the songs played later in the run (laterThan), on a run that gives half points for them; `late`
  // is then the picks that earned them.
  function fiveScore(five, setlist, prices, later = null) {
    if (!setlist) return null;
    const played = new Set(songsOf(setlist)), hits = five.picks.filter((t) => played.has(t));
    const opener = five.opener ? firstOf(setlist) === five.opener : null;
    const encore = five.encore ? setlist.encore.includes(five.encore) : null;
    const late = later ? five.picks.filter((t) => !played.has(t) && later.has(t)) : [];
    const points = pointsOf(hits, prices) + (opener ? OPENER_BONUS : 0) + (encore ? ENCORE_BONUS : 0) + late.reduce((a, t) => a + half(pointsOf([t], prices)), 0);
    return { points, hits, opener, encore, ...(later ? { late } : {}) };
  }

  // Rows in order with a rank each; rows that tie on `same` share it (1, 2, 2, 4).
  function ranked(rows, order, same) {
    const sorted = [...rows].sort(order);
    return sorted.map((row, i) => {
      let at = i;
      while (at > 0 && same(sorted[at - 1], row)) at -= 1;
      return { ...row, rank: at + 1 };
    });
  }
  const byName = (a, b) => a.name.localeCompare(b.name);

  // Every card with its score: most points first, then the closest segue guess.
  function cardBoard(cards, facts, prices) {
    const rows = cards.map((card) => ({ ...card, score: cardScore(card, facts, prices) }));
    return ranked(rows, (a, b) => b.score.points - a.score.points || a.score.off - b.score.off || byName(a, b),
      (a, b) => a.score.points === b.score.points && a.score.off === b.score.off);
  }

  // One night's fives with their scores, most points first; unscored (no setlist yet) in the order they came.
  function nightBoard(fives, setlist, prices, later = null) {
    const rows = fives.map((five) => ({ ...five, score: fiveScore(five, setlist, prices, later) }));
    if (!setlist) return rows.map((r) => ({ ...r, rank: null }));
    return ranked(rows, (a, b) => b.score.points - a.score.points || byName(a, b), (a, b) => a.score.points === b.score.points);
  }

  // halves: whether the run gives half points for a song played later.
  // Each player's scored nights added up: { player, name (their latest), points, nights, best, hits }.
  function fiveRunBoard(fives, nights, prices, halves = false) {
    const setlists = new Map(nights.filter((n) => n.setlist).map((n) => [n.date, n.setlist]));
    const later = new Map(halves ? nights.map((n, i) => [n.date, laterThan(nights, i)]) : []);
    const players = new Map();
    for (const five of fives) {
      const s = fiveScore(five, setlists.get(five.night), prices, later.get(five.night) || null);
      if (!s) continue;
      const p = players.get(five.player) || { player: five.player, name: five.name, points: 0, nights: 0, best: 0, hits: 0 };
      players.set(five.player, { ...p, name: five.name, points: p.points + s.points, nights: p.nights + 1, best: Math.max(p.best, s.points), hits: p.hits + s.hits.length });
    }
    return ranked([...players.values()], (a, b) => b.points - a.points || b.best - a.best || byName(a, b),
      (a, b) => a.points === b.points && a.best === b.best);
  }

  // Bragging rights, from a score: the calls that came in, a bust-out or a song at the top price played, every pick played.
  function badges(score, picks, prices) {
    if (!score) return [];
    const out = [];
    if (score.opener) out.push('Called the opener');
    if (score.closer) out.push('Called the closer');
    if (score.encore) out.push('Called the encore');
    if (score.hits.some((t) => prices.byTitle.get(t)?.tier === 'bustout' || prices.byTitle.get(t)?.gap >= HUB.sixer.BUSTOUT_GAP)) out.push('Caught a bust-out');
    else if (score.hits.some((t) => prices.byTitle.get(t)?.points === HUB.fiveRuns.POINTS.most)) out.push(`Hit a ${HUB.fiveRuns.POINTS.most}-point song`);
    if (picks.length && score.hits.length === picks.length) out.push(`${picks.length} for ${picks.length}`);
    return out;
  }

  // Night i's songs to pick from: those on offer that no confirmed night before it has played.
  function pool(prices, nights, i) {
    const before = new Set(nights.slice(0, i).filter((n) => n.setlist).flatMap((n) => songsOf(n.setlist)));
    return prices.rows.filter((r) => !before.has(r.title));
  }

  HUB.sixerScore = Object.freeze({ OPENER_BONUS, ENCORE_BONUS, songsOf, firstOf, lastOf, laterThan, half, runFacts, cardScore, fiveScore,
    cardBoard, nightBoard, fiveRunBoard, badges, pool });
})();
