// Name That Jam's admin side in Postgres (tables in migrations/008-jam-admin.sql). Each change and its log line are
// one statement, so neither is ever there without the other, and a change that would change nothing logs nothing.
import { jamPlayerOf } from './player.js';
import { ACTIONS, ACTOR, LOG_LIMIT, NO_NOTE } from './jam-moderation.js';

export const HIDDEN = 'EXISTS (SELECT 1 FROM game_jam_hidden_names h WHERE h.key_hash = game_jams.key_hash) AS hidden';

const DAYS = `WITH played AS (
    SELECT day,
      count(*) FILTER (WHERE removed_at IS NULL)::int AS players,
      count(*) FILTER (WHERE removed_at IS NOT NULL)::int AS removed,
      count(*) FILTER (WHERE removed_at IS NULL AND secs > 0)::int AS named,
      min(secs) FILTER (WHERE removed_at IS NULL AND secs > 0) AS "bestSecs",
      (avg(secs) FILTER (WHERE removed_at IS NULL AND secs > 0))::float8 AS "meanSecs",
      count(*) FILTER (WHERE removed_at IS NULL AND night)::int AS nights,
      max(points) FILTER (WHERE removed_at IS NULL) AS "bestPoints",
      (avg(points) FILTER (WHERE removed_at IS NULL))::float8 AS "meanPoints"
    FROM game_jams GROUP BY day
  )
  SELECT day, COALESCE(players, 0) AS players, COALESCE(removed, 0) AS removed, COALESCE(named, 0) AS named,
    "bestSecs", "meanSecs", COALESCE(nights, 0) AS nights, "bestPoints", "meanPoints",
    COALESCE(flagged, false) AS flagged, COALESCE(note, '') AS note
  FROM played FULL JOIN game_jam_days USING (day) ORDER BY day DESC`;

const ROWS = `SELECT key_hash AS "keyHash", name, secs, points, night, created_at AS "createdAt", removed_at IS NOT NULL AS removed, ${HIDDEN}
  FROM game_jams WHERE day = $1 ORDER BY created_at, id`;

// $1 day, $2 key hash, $3 action, $4 actor. `changed` yields a row only when the change was made.
const logged = (changed) => `WITH changed AS (${changed})
  INSERT INTO game_jam_admin_log (day, key_hash, action, actor, name, detail)
  SELECT g.day, g.key_hash, $3::text, $4::text, g.name, jsonb_build_object('secs', g.secs, 'points', g.points, 'night', g.night)
  FROM game_jams g JOIN changed ON changed.key_hash = g.key_hash WHERE g.day = $1 AND g.key_hash = $2 RETURNING id`;
const SCORE_ROW = 'day = $1 AND key_hash = $2';
const CHANGES = Object.freeze({
  [ACTIONS.REMOVE_SCORE]: logged(`UPDATE game_jams SET removed_at = now() WHERE ${SCORE_ROW} AND removed_at IS NULL RETURNING key_hash`),
  [ACTIONS.RESTORE_SCORE]: logged(`UPDATE game_jams SET removed_at = NULL WHERE ${SCORE_ROW} AND removed_at IS NOT NULL RETURNING key_hash`),
  [ACTIONS.HIDE_NAME]: logged(`INSERT INTO game_jam_hidden_names (key_hash) VALUES ($2) ON CONFLICT DO NOTHING RETURNING key_hash`),
  [ACTIONS.SHOW_NAME]: logged(`DELETE FROM game_jam_hidden_names WHERE key_hash = $2 RETURNING key_hash`),
});

// A blank note on a day that has none is nothing to keep.
const NOTE = `WITH changed AS (
    INSERT INTO game_jam_days (day, flagged, note)
    SELECT $1::int, $2::boolean, $3::text WHERE $2::boolean OR $3::text <> '' OR EXISTS (SELECT 1 FROM game_jam_days WHERE day = $1::int)
    ON CONFLICT (day) DO UPDATE SET flagged = EXCLUDED.flagged, note = EXCLUDED.note, updated_at = now()
      WHERE (game_jam_days.flagged, game_jam_days.note) IS DISTINCT FROM (EXCLUDED.flagged, EXCLUDED.note)
    RETURNING day, flagged, note
  )
  INSERT INTO game_jam_admin_log (day, action, actor, detail)
  SELECT day, $4::text, $5::text, jsonb_build_object('flagged', flagged, 'note', note) FROM changed RETURNING id`;

// `query`: store-pg.js's own, (sql, params) -> rows, which migrates first.
export function pgJamModeration(query) {
  const rowsOf = (day) => query(ROWS, [day]);
  return {
    // Every day with a game or a note, the newest first: its numbers, flag and note.
    jamDays: () => query(DAYS),

    // One day: its flag and note, and every game in the order they came in, removed ones too, under the names given.
    async jamDay(day) {
      const [rows, [note]] = await Promise.all([rowsOf(day), query('SELECT flagged, note FROM game_jam_days WHERE day = $1', [day])]);
      return { ...NO_NOTE, ...note, rows: rows.map(({ keyHash, createdAt, ...row }) => ({ ...row, createdAt: new Date(createdAt).toISOString(), player: jamPlayerOf(day, keyHash) })) };
    },

    // One of PLAYER_ACTIONS on the row `player` (its public id that day) names: whether it changed anything, or null
    // when the day has no such row.
    async moderateJam({ day, player, action }) {
      const row = (await rowsOf(day)).find((r) => jamPlayerOf(day, r.keyHash) === player);
      if (!row) return null;
      return (await query(CHANGES[action], [day, row.keyHash, action, ACTOR])).length > 0;
    },

    async noteJamDay({ day, flagged, note }) {
      return (await query(NOTE, [day, flagged, note, ACTIONS.NOTE_DAY, ACTOR])).length > 0;
    },

    // The log, the newest first: one day's, or every day's.
    async jamLog(day = null) {
      const rows = await query(`SELECT at, actor, action, day, name, detail FROM game_jam_admin_log
        WHERE $1::int IS NULL OR day = $1::int ORDER BY id DESC LIMIT $2`, [day, LOG_LIMIT]);
      return rows.map((row) => ({ ...row, at: new Date(row.at).toISOString() }));
    },
  };
}
