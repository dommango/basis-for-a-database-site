// The game in a local file: the development and test fallback when DATABASE_URL is unset,
// like the feedback file store beside it. Never used in production (server/index.js refuses
// it there).
//
// One append-only file of newline-delimited JSON: a `card` line per Sixer Card save, a `night`
// line per confirmed setlist, a `five` line per Tonight's Five save, a `jam` line per Call the
// Jam game put on its day's board, a `step` line, a day and a step and no more, per step of that game reached, a `mark` line per mark an admin made on a day to come (jam-marks.js), a `pick` line per clip start picked for one (jam-picks.js), and a `moderation` line per change an admin made to those boards
// (jam-moderation-file.js). Reading folds them into the newest of each (a card per run and
// device key, a night per run and date, a five per run, night and device key, a jam per day and
// device key). Nothing is rewritten in place.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NameTakenError } from './store-errors.js';
import { jamPlayerOf, playerOf } from './player.js';
import { addUp } from './jam-totals.js';
import { scoreId, shownName, stateOf } from './jam-moderation.js';
import { fileJamModeration } from './jam-moderation-file.js';

const FILE = 'game.ndjson';

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const byAge = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
const byNight = (a, b) => (a.night < b.night ? -1 : a.night > b.night ? 1 : 0);
const publicCard = ({ keyHash: _hidden, run: _run, ...card }) => card;
const ownFive = ({ keyHash: _hidden, run: _run, ...five }) => five;
const publicFive = (five) => ({ ...ownFive(five), player: playerOf(five.keyHash) });
const publicJam = ({ day, name, secs, points, night = false, keyHash }) => ({ name, secs, points, night, player: jamPlayerOf(day, keyHash) });
const publicNight = ({ run: _run, ...night }) => night;

const IDS = Object.freeze({
  card: (c) => `${c.run}\n${c.keyHash}`,
  night: (n) => `${n.run}\n${n.night}`,
  five: (f) => `${f.run}\n${f.night}\n${f.keyHash}`,
  jam: scoreId,
  mark: (m) => `${m.day}\n${m.take}\n${m.start ?? ''}`,
  pick: (p) => `${p.day}\n${p.take}`,
});

function fold(lines) {
  const kept = { card: new Map(), night: new Map(), five: new Map(), jam: new Map(), mark: new Map(), pick: new Map() }, moderations = [], steps = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; } // a torn last line from a crash
    if (entry.event === 'moderation') moderations.push(entry.moderation);
    if (entry.event === 'step') steps.push(entry.step);
    const id = IDS[entry.event];
    if (!id) continue;
    const item = entry[entry.event], key = id(item), before = kept[entry.event].get(key);
    if (entry.event === 'mark') kept.mark.delete(IDS.mark({ ...item, start: null })); // the same mark before it was given its start
    kept[entry.event].set(key, before?.createdAt ? { ...item, createdAt: before.createdAt } : item);
  }
  return { cards: [...kept.card.values()], nights: [...kept.night.values()], fives: [...kept.five.values()], jams: [...kept.jam.values()], marks: [...kept.mark.values()], picks: [...kept.pick.values()], moderations, steps };
}

export function createFileGameStore({ dir, now = () => new Date() }) {
  const path = join(dir, FILE);
  // Saves run one after another, so the name check and the append it guards never interleave.
  let queue = Promise.resolve();
  const serial = (fn) => {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  };

  async function all() {
    try {
      return fold((await readFile(path, 'utf8')).split('\n'));
    } catch (error) {
      if (error.code === 'ENOENT') return fold([]);
      throw error;
    }
  }
  const inRun = async (run, kind) => (await all())[kind].filter((x) => x.run === run);
  const settled = async (run, kind) => {
    await queue;
    return inRun(run, kind);
  };
  const append = async (event, item) => {
    await mkdir(dir, { recursive: true });
    await appendFile(path, `${JSON.stringify({ event, [event]: item })}\n`, 'utf8');
  };
  // Call the Jam's games as its boards show them: none that was removed, and no name that was hidden.
  const boardJams = async () => {
    await queue;
    const { jams, moderations } = await all(), { removed, hidden } = stateOf(moderations);
    return jams.filter((j) => !removed.has(scoreId(j))).map((j) => ({ ...j, name: shownName(j.name, hidden.has(j.keyHash)) }));
  };
  // Someone else (another device key) already plays under this name somewhere in the run.
  const taken = (state, run, fields) => [...state.cards, ...state.fives]
    .some((x) => x.run === run && x.keyHash !== fields.keyHash && sameName(x.name, fields.name));

  return Object.freeze({
    kind: 'file',
    path,

    save(run, fields) {
      return serial(async () => {
        const state = await all();
        if (taken(state, run, fields)) throw new NameTakenError(fields.name);
        const at = now().toISOString();
        const before = state.cards.find((c) => c.run === run && c.keyHash === fields.keyHash);
        const card = { ...fields, run, createdAt: before ? before.createdAt : at, updatedAt: at };
        await append('card', card);
        return publicCard(card);
      });
    },

    async mine(run, keyHash) {
      const card = (await settled(run, 'cards')).find((c) => c.keyHash === keyHash);
      return card ? publicCard(card) : null;
    },

    // Oldest first: the order they came in.
    async list(run) {
      return (await settled(run, 'cards')).sort(byAge).map(publicCard);
    },

    async count(run) {
      return (await settled(run, 'cards')).length;
    },

    // A night's confirmed setlist, entered again to correct it. `counted` replaces what is kept only when
    // given (nights.js, confirmNight). One the server confirms itself (`auto`) never replaces a person's: null.
    saveNight(run, fields) {
      return serial(async () => {
        const at = now().toISOString(), before = (await all()).nights.find((n) => n.run === run && n.night === fields.night);
        if (fields.auto && before && !before.auto) return null;
        const night = { ...fields, run, auto: !!fields.auto, counted: fields.counted || (before && before.counted) || null, confirmedAt: at };
        await append('night', night);
        return publicNight(night);
      });
    },

    async nights(run) {
      return (await settled(run, 'nights')).sort(byNight).map(publicNight);
    },

    saveFive(run, fields) {
      return serial(async () => {
        const state = await all();
        if (taken(state, run, fields)) throw new NameTakenError(fields.name);
        const at = now().toISOString();
        const before = state.fives.find((f) => f.run === run && f.night === fields.night && f.keyHash === fields.keyHash);
        const five = { ...fields, run, createdAt: before ? before.createdAt : at, updatedAt: at };
        await append('five', five);
        return ownFive(five);
      });
    },

    async myFives(run, keyHash) {
      return (await settled(run, 'fives')).filter((f) => f.keyHash === keyHash).sort(byNight).map(ownFive);
    },

    // By night, and within a night the order they came in.
    async fives(run) {
      return (await settled(run, 'fives')).sort((a, b) => byNight(a, b) || byAge(a, b)).map(publicFive);
    },

    async fiveCounts(run) {
      const counts = {};
      for (const f of await settled(run, 'fives')) counts[f.night] = (counts[f.night] || 0) + 1;
      return counts;
    },

    // A device's game for one day of Call the Jam. The first one saved stands: a later save gives it back unchanged,
    // under the name it was saved with, and one an admin removed stays removed.
    saveJam(fields) {
      return serial(async () => {
        const day = (await all()).jams.filter((j) => j.day === fields.day);
        const before = day.find((j) => j.keyHash === fields.keyHash);
        if (before) return publicJam(before);
        if (day.some((j) => sameName(j.name, fields.name))) throw new NameTakenError(fields.name);
        await append('jam', { ...fields, createdAt: now().toISOString() });
        return publicJam(fields);
      });
    },

    // A day's games in the order they came in: the file's own.
    async jams(day) {
      return (await boardJams()).filter((j) => j.day === day).map(publicJam);
    },

    // Every day's games added up by device (jam-totals.js), with the row of the device `keyHash` names, if any.
    async allTime(keyHash = null) {
      return addUp(await boardJams(), keyHash);
    },

    // The same over one week's days, { from, to }, each row with the points of each day.
    async weekTotals(week, keyHash = null) {
      return addUp(await boardJams(), keyHash, week);
    },

    // One more browser at a step of a day's game.
    countJamStep(day, step) {
      return serial(() => append('step', { day, step }));
    },

    // Every count kept, or one day's, as [{ day, step, reached }].
    async jamSteps(day = null) {
      await queue;
      const counts = new Map();
      for (const s of (await all()).steps) {
        if (day !== null && s.day !== day) continue;
        const id = `${s.day}\n${s.step}`;
        counts.set(id, { ...s, reached: (counts.get(id)?.reached || 0) + 1 });
      }
      return [...counts.values()].sort((a, b) => a.day - b.day || (a.step < b.step ? -1 : 1));
    },

    // An admin's mark on a day to come and the clip it had, a take and its start: the last one made stands.
    markJam({ day, take, start, verdict, note }) {
      return serial(() => append('mark', { day, take, start, verdict, note }));
    },

    // Gives a mark saved before starts were kept, whose `start` reads null, the one its clip had. Nothing else of it changes.
    startJamMark({ day, take, start }) {
      return serial(async () => {
        const old = (await all()).marks.find((m) => m.day === day && m.take === take && m.start === undefined);
        if (old) await append('mark', { ...old, start });
      });
    },

    // Where an admin wants a day to come's clip to start in the take it has, or that they want another jam: the last one made stands.
    pickJam({ day, take, start, otherJam }) {
      return serial(() => append('pick', { day, take, start, otherJam }));
    },

    // Every pick on the days `from` to `to`, on whatever take; one taken off has neither a start nor `otherJam`.
    async jamPicks(from, to) {
      await queue;
      return (await all()).picks.filter((p) => p.day >= from && p.day <= to).sort((a, b) => a.day - b.day);
    },

    // Every mark on the days `from` to `to`, on whatever clip.
    async jamMarks(from, to) {
      await queue;
      return (await all()).marks.filter((m) => m.day >= from && m.day <= to).map((m) => ({ ...m, start: m.start ?? null })).sort((a, b) => a.day - b.day);
    },

    ...fileJamModeration({ serial, all, append, now, settled: () => queue.then(all) }),
  });
}
