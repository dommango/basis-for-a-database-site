// What an admin can do to Name That Jam's boards (jam-admin.js), as both stores understand it. Nothing is ever
// deleted: a removed score is left off every board and total until it is restored, a hidden name is shown as
// HIDDEN_NAME with its games and points untouched, and each change is a line in a log that is only added to.
export const HIDDEN_NAME = 'Name hidden';
export const ACTOR = 'admin'; // the site has one admin token, so one admin
export const LOG_LIMIT = 50;

export const ACTIONS = Object.freeze({
  REMOVE_SCORE: 'remove-score',
  RESTORE_SCORE: 'restore-score',
  HIDE_NAME: 'hide-name',
  SHOW_NAME: 'show-name',
  NOTE_DAY: 'note-day',
});
export const PLAYER_ACTIONS = Object.freeze([ACTIONS.REMOVE_SCORE, ACTIONS.RESTORE_SCORE, ACTIONS.HIDE_NAME, ACTIONS.SHOW_NAME]);

export const NO_NOTE = Object.freeze({ flagged: false, note: '' });
export const shownName = (name, hidden) => (hidden ? HIDDEN_NAME : name);
export const scoreId = ({ day, keyHash }) => `${day}\n${keyHash}`;

// The file store's log, oldest first -> where things stand: removed scores, hidden players, each day's note.
export function stateOf(log) {
  const removed = new Set(), hidden = new Set(), notes = new Map();
  const apply = {
    [ACTIONS.REMOVE_SCORE]: (e) => removed.add(scoreId(e)),
    [ACTIONS.RESTORE_SCORE]: (e) => removed.delete(scoreId(e)),
    [ACTIONS.HIDE_NAME]: (e) => hidden.add(e.keyHash),
    [ACTIONS.SHOW_NAME]: (e) => hidden.delete(e.keyHash),
    [ACTIONS.NOTE_DAY]: (e) => notes.set(e.day, e.detail),
  };
  for (const entry of log) apply[entry.action]?.(entry);
  return { removed, hidden, notes };
}

// Whether an action would change anything for a player's row as it stands.
export const changes = (action, { removed, hidden }) => ({
  [ACTIONS.REMOVE_SCORE]: !removed,
  [ACTIONS.RESTORE_SCORE]: removed,
  [ACTIONS.HIDE_NAME]: !hidden,
  [ACTIONS.SHOW_NAME]: hidden,
}[action]);

const mean = (xs) => (xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : null);

// A day's numbers from its rows, a removed score counting only as removed. The lengths are of the games that named
// the song (`secs` is 0 where it was not); null stands for a number nobody has set. jam-moderation-pg.js asks for the same in SQL.
export function numbersOf(rows) {
  const on = rows.filter((r) => !r.removed), lengths = on.filter((r) => r.secs > 0).map((r) => r.secs), points = on.map((r) => r.points);
  return {
    players: on.length,
    removed: rows.length - on.length,
    named: lengths.length,
    bestSecs: lengths.length ? Math.min(...lengths) : null,
    meanSecs: mean(lengths),
    nights: on.filter((r) => r.night).length,
    bestPoints: points.length ? Math.max(...points) : null,
    meanPoints: mean(points),
  };
}
