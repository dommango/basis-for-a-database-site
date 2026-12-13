// Each night of the run as the game sees it at a moment: when it starts, whether it has, its
// confirmed setlist, and where its Tonight's Five stands. Shared by the public state
// (route.js) and the admin page (admin.js).
import { FIVE_FROM, nightStarted } from './run.js';

// Night i's Tonight's Five: none (before FIVE_FROM), waiting (for the night before's setlist),
// open, or started (locked, and every five shown). Night FIVE_FROM has no night before it to
// wait on, so it is open as soon as the run begins.
export function fiveState(run, i, confirmed, at) {
  if (i < FIVE_FROM) return 'none';
  if (nightStarted(run, i, at)) return 'started';
  if (i === FIVE_FROM) return 'open';
  return confirmed.has(run.nights[i - 1]) ? 'open' : 'waiting';
}

export const songsOf = (night) => [...night.sets.flat(), ...night.encore];

export async function nightRows(store, run, at) {
  const [confirmed, counts] = await Promise.all([store.nights(run.id), store.fiveCounts(run.id)]);
  const byNight = new Map(confirmed.map((n) => [n.night, n]));
  return run.nights.map((date, i) => ({ date, startsAt: run.starts[i], started: nightStarted(run, i, at),
    setlist: byNight.get(date) || null, five: fiveState(run, i, byNight, at), fives: counts[date] || 0 }));
}
