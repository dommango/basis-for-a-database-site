// Name That Jam's admin side in the file store: every change is a `moderation` line, and where things stand is
// those lines read back in order (jam-moderation.js, stateOf). The Postgres store's twin is jam-moderation-pg.js.
import { jamPlayerOf } from './player.js';
import { ACTIONS, ACTOR, LOG_LIMIT, NO_NOTE, changes, numbersOf, scoreId, stateOf } from './jam-moderation.js';

// `serial`, `all`, `settled` and `append` are store-file.js's own: one write at a time, the folded file, the same
// once every write is in, and a new line.
export function fileJamModeration({ serial, all, settled, append, now }) {
  const marked = ({ jams, moderations }) => {
    const { removed, hidden } = stateOf(moderations);
    return jams.map((j) => ({ ...j, removed: removed.has(scoreId(j)), hidden: hidden.has(j.keyHash) }));
  };
  const log = (entry) => append('moderation', { at: now().toISOString(), actor: ACTOR, ...entry });
  const noteOf = (state, day) => stateOf(state.moderations).notes.get(day) || NO_NOTE;

  return {
    async jamDays() {
      const state = await settled(), rows = marked(state), { notes } = stateOf(state.moderations);
      const days = [...new Set([...rows.map((r) => r.day), ...notes.keys()])].sort((a, b) => b - a);
      return days.map((day) => ({ day, ...numbersOf(rows.filter((r) => r.day === day)), ...(notes.get(day) || NO_NOTE) }));
    },

    async jamDay(day) {
      const state = await settled();
      const rows = marked(state).filter((r) => r.day === day).map(({ name, secs, points, night = false, removed, hidden, createdAt, keyHash }) =>
        ({ name, secs, points, night, removed, hidden, createdAt, player: jamPlayerOf(day, keyHash) }));
      return { ...noteOf(state, day), rows };
    },

    moderateJam({ day, player, action }) {
      return serial(async () => {
        const row = marked(await all()).find((r) => r.day === day && jamPlayerOf(day, r.keyHash) === player);
        if (!row) return null;
        if (!changes(action, row)) return false;
        const { keyHash, name, secs, points, night = false } = row;
        await log({ action, day, keyHash, name, detail: { secs, points, night } });
        return true;
      });
    },

    noteJamDay({ day, flagged, note }) {
      return serial(async () => {
        const before = noteOf(await all(), day);
        if (before.flagged === flagged && before.note === note) return false;
        await log({ action: ACTIONS.NOTE_DAY, day, name: null, detail: { flagged, note } });
        return true;
      });
    },

    async jamLog(day = null) {
      const { moderations } = await settled();
      return moderations.filter((e) => day === null || e.day === day).reverse().slice(0, LOG_LIMIT).map(({ keyHash: _hidden, ...entry }) => entry);
    },
  };
}
