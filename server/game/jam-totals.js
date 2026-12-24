// Call the Jam's boards of points added up: all time, and the week. Each device's games are summed by the stored
// key hash, under the name it used last of the games summed. Most points lead; on equal points fewer days played,
// then whoever reached the total first (a later game worth nothing moves nobody's total). Each player has a place of
// their own.
// A row is a place, a name, the points and the days: no id, so nothing on it is made to match a row on a day's
// board or the same player's row another time. The week's rows also carry `each`, the points of its seven days,
// Monday first, null for a day not played: that is what its board is for.
// These are the file store's sums. The Postgres store asks for the same in SQL (store-pg.js, SUMS), and
// server/tests/game-store.test.mjs holds both to one contract.
export const TOP = 20;

const byTime = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
const order = (a, b) => b.points - a.points || a.days - b.days || byTime({ createdAt: a.reached }, { createdAt: b.reached })
  || (a.keyHash < b.keyHash ? -1 : 1);

// A week's days in order, each `of(day)` or null. `week` is { from, to } (weekOf, name-that-jam-game.js).
export const eachDay = ({ from, to }, of) => Array.from({ length: to - from + 1 }, (_, i) => of(from + i) ?? null);

const totalOf = (week) => ([keyHash, games]) => {
  const played = [...games].sort(byTime), scored = played.filter((g) => g.points > 0);
  const total = { keyHash, name: played.at(-1).name, points: played.reduce((sum, g) => sum + g.points, 0), days: played.length,
    reached: (scored.at(-1) || played[0]).createdAt };
  return week ? { ...total, each: eachDay(week, (day) => played.find((g) => g.day === day)?.points) } : total;
};

const publicTotal = ({ rank, name, points, days, each }) => ({ rank, name, points, days, ...(each ? { each } : {}) });

// Ranked rows, each with its keyHash -> what a store answers: how many players there are, the first TOP of them,
// and the row of the device that asked, wherever it stands (null when it is not on the board or did not say).
export const boardOf = (rows, players, keyHash) => {
  const own = rows.find((r) => keyHash && r.keyHash === keyHash);
  return { players, entries: rows.filter((r) => r.rank <= TOP).map(publicTotal), mine: own ? publicTotal(own) : null };
};

// The games to count (store-file.js leaves out any an admin removed) -> the board: of one `week`, or of every day.
export function addUp(jams, keyHash = null, week = null) {
  const byKey = new Map();
  for (const g of jams) {
    if (!week || (g.day >= week.from && g.day <= week.to)) byKey.set(g.keyHash, [...(byKey.get(g.keyHash) || []), g]);
  }
  const rows = [...byKey].map(totalOf(week)).sort(order).map((row, i) => ({ ...row, rank: i + 1 }));
  return boardOf(rows, rows.length, keyHash);
}
