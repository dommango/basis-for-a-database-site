// Name That Jam's all-time board: each device's games from every day added up, by the stored key hash and
// under the name it used last. Most points lead; on equal points fewer days played, then whoever reached the
// total first (a later game worth nothing moves nobody's total). Each player has a place of their own.
// A row is a place, a name, the points and the days: no id, so nothing on it can be matched to a row on a day's
// board or to the same player's row another time.
// These are the file store's sums. The Postgres store asks for the same in SQL (store-pg.js, allTime), and
// server/tests/game-store.test.mjs holds both to one contract.
export const TOP = 20;

const byTime = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
const order = (a, b) => b.points - a.points || a.days - b.days || byTime({ createdAt: a.reached }, { createdAt: b.reached })
  || (a.keyHash < b.keyHash ? -1 : 1);

function totalOf([keyHash, games]) {
  const played = [...games].sort(byTime), scored = played.filter((g) => g.points > 0);
  return { keyHash, name: played.at(-1).name, points: played.reduce((sum, g) => sum + g.points, 0), days: played.length,
    reached: (scored.at(-1) || played[0]).createdAt };
}

const publicTotal = ({ rank, name, points, days }) => ({ rank, name, points, days });

// Ranked rows, each with its keyHash -> what a store answers: how many players there are, the first TOP of them,
// and the row of the device that asked, wherever it stands (null when it is not on the board or did not say).
export const boardOf = (rows, players, keyHash) => {
  const own = rows.find((r) => keyHash && r.keyHash === keyHash);
  return { players, entries: rows.filter((r) => r.rank <= TOP).map(publicTotal), mine: own ? publicTotal(own) : null };
};

// The games to count (store-file.js leaves out any an admin removed) -> the board.
export function addUp(jams, keyHash = null) {
  const byKey = new Map();
  for (const g of jams) byKey.set(g.keyHash, [...(byKey.get(g.keyHash) || []), g]);
  const rows = [...byKey].map(totalOf).sort(order).map((row, i) => ({ ...row, rank: i + 1 }));
  return boardOf(rows, rows.length, keyHash);
}
