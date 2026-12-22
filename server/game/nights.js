// Each night of the run as the game sees it at a moment: when it starts, whether it has, its
// confirmed setlist, and where its Tonight's Five stands. Shared by the public state
// (route.js) and the admin page (admin.js).
import { FIVE_FROM, RUNS, nightStarted } from './run.js';

const runBefore = (run) => RUNS.find((r) => r.id === run.after) || null;

// The setlists of the run this one follows that count toward its prices: those in by the time it opens at
// the latest. One first confirmed after that changes no price fans have already picked at.
export async function priorNights(store, run) {
  const before = runBefore(run);
  if (!before) return [];
  return (await store.nights(before.id)).filter((n) => Date.parse(n.firstAt) <= Date.parse(run.opensAt));
}

// Has the run opened for picks: always, for one with no opening time.
export async function runOpen(store, run, at) {
  if (!run.opensAt || at >= Date.parse(run.opensAt)) return true;
  const before = runBefore(run);
  return !!before && (await priorNights(store, run)).length === before.nights.length;
}

// The run on now: the last one to have opened.
export async function currentRun(store, runs, at) {
  for (const run of [...runs].reverse()) if (await runOpen(store, run, at)) return run;
  return runs[0];
}

// Night i's Tonight's Five: none (before FIVE_FROM), waiting (for the night before's setlist),
// open, or started (locked, and every five shown). Night FIVE_FROM has no night before it to
// wait on, so it is open as soon as the run begins. In a run whose nights open together (openAll) every
// night not started is open once the run is, and waiting until then.
export function fiveState(run, i, confirmed, at, open = true) {
  if (i < FIVE_FROM) return 'none';
  if (nightStarted(run, i, at)) return 'started';
  if (run.openAll) return open ? 'open' : 'waiting';
  if (i === FIVE_FROM) return 'open';
  return confirmed.has(run.nights[i - 1]) ? 'open' : 'waiting';
}

export const songsOf = (night) => [...night.sets.flat(), ...night.encore];

export async function nightRows(store, run, at) {
  const [confirmed, counts, open] = await Promise.all([store.nights(run.id), store.fiveCounts(run.id), runOpen(store, run, at)]);
  const byNight = new Map(confirmed.map((n) => [n.night, n]));
  return run.nights.map((date, i) => ({ date, startsAt: run.starts[i], started: nightStarted(run, i, at),
    setlist: byNight.get(date) || null, five: fiveState(run, i, byNight, at, open), fives: counts[date] || 0 }));
}
