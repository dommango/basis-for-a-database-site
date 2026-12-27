// The game in Postgres: the production store. Every value goes in as a parameter; only the
// fixed column lists are part of the SQL text.
import { NameTakenError } from './store-errors.js';
import { jamPlayerOf, playerOf } from './player.js';
import { TOP, boardOf, eachDay } from './jam-totals.js';
import { shownName } from './jam-moderation.js';
import { HIDDEN, pgJamModeration } from './jam-moderation-pg.js';

const CARD = `name, picks, opener, closer, segues, created_at AS "createdAt", updated_at AS "updatedAt"`;
const NIGHT = `night, text, sets, encore, segues, counted, auto, confirmed_at AS "confirmedAt"`;
const FIVE = `night, name, picks, opener, encore, created_at AS "createdAt", updated_at AS "updatedAt"`;
const NAME_INDEXES = new Set(['idx_game_cards_run_name', 'idx_game_fives_run_night_name']);
const JAM = 'name, secs, points, night, key_hash AS "keyHash"';
// Call the Jam's boards of points added up, as jam-totals.js sets them out: the first $1 players, and the device $2
// names. The week's takes only the days $3 to $4, and gives the points of each as { [day]: points }.
const SUMS = ({ each, days }) => `WITH totals AS (
    SELECT key_hash, sum(points)::int AS points, count(*)::int AS days, ${each} AS each,
      (array_agg(name ORDER BY created_at DESC, id DESC))[1] AS name,
      COALESCE(max(created_at) FILTER (WHERE points > 0), min(created_at)) AS reached
    FROM game_jams WHERE removed_at IS NULL${days} GROUP BY key_hash
  ), ranked AS (
    SELECT row_number() OVER (ORDER BY points DESC, days, reached, key_hash)::int AS rank,
      count(*) OVER ()::int AS players, name, points, days, each, key_hash
    FROM totals
  )
  SELECT rank, players, name, points, days, each, key_hash AS "keyHash",
    EXISTS (SELECT 1 FROM game_jam_hidden_names h WHERE h.key_hash = ranked.key_hash) AS hidden FROM ranked
  WHERE rank <= $1 OR key_hash = $2::text ORDER BY rank`;
const ALL_TIME = SUMS({ each: 'NULL', days: '' });
const WEEK = SUMS({ each: 'json_object_agg(day, points)', days: ' AND day BETWEEN $3 AND $4' });
const UNIQUE_VIOLATION = '23505';

const at = (v) => new Date(v).toISOString();
const iso = (row) => ({ ...row, createdAt: at(row.createdAt), updatedAt: at(row.updatedAt) });
const night = (row) => ({ ...row, confirmedAt: at(row.confirmedAt) });
const publicFive = ({ keyHash, ...row }) => ({ ...iso(row), player: playerOf(keyHash) });
const publicJam = (day, { keyHash, ...row }) => ({ ...row, player: jamPlayerOf(day, keyHash) });
const boardName = ({ hidden, ...row }) => ({ ...row, name: shownName(row.name, hidden) });

// A name already held by another device key anywhere in the run, cards included. The unique
// indexes catch two saves racing for one name on one night or one card.
// `name` and `key` are the statement's own parameter numbers, never values.
const clash = (name, key) => `SELECT 1 FROM game_cards WHERE run = $1 AND lower(name) = lower(${name}) AND key_hash <> ${key}
  UNION ALL SELECT 1 FROM game_fives WHERE run = $1 AND lower(name) = lower(${name}) AND key_hash <> ${key}`;

async function named(fields, query) {
  try {
    const { rows } = await query();
    if (!rows.length) throw new NameTakenError(fields.name);
    return rows[0];
  } catch (error) {
    if (error?.code === UNIQUE_VIOLATION && NAME_INDEXES.has(error.constraint)) throw new NameTakenError(fields.name);
    throw error;
  }
}

// `prepare` (the schema migration) runs before the first query and again on later calls
// until it succeeds once; concurrent callers share one attempt.
export function createPgGameStore(db, { prepare = async () => {} } = {}) {
  let preparing = null;
  const ready = () => {
    preparing ??= prepare().catch((error) => {
      preparing = null;
      throw error;
    });
    return preparing;
  };
  const query = async (sql, params) => {
    await ready();
    return (await db.query(sql, params)).rows;
  };

  return Object.freeze({
    kind: 'postgres',
    ready,

    async save(run, fields) {
      await ready();
      return iso(await named(fields, () => db.query(
        `WITH clash AS (${clash('$3', '$2')})
         INSERT INTO game_cards (run, key_hash, name, picks, opener, closer, segues)
         SELECT $1, $2, $3, $4::jsonb, $5, $6, $7 WHERE NOT EXISTS (SELECT 1 FROM clash)
         ON CONFLICT (run, key_hash) DO UPDATE SET name = EXCLUDED.name, picks = EXCLUDED.picks,
           opener = EXCLUDED.opener, closer = EXCLUDED.closer, segues = EXCLUDED.segues, updated_at = now()
         RETURNING ${CARD}`,
        [run, fields.keyHash, fields.name, JSON.stringify(fields.picks), fields.opener, fields.closer, fields.segues],
      )));
    },

    async mine(run, keyHash) {
      const rows = await query(`SELECT ${CARD} FROM game_cards WHERE run = $1 AND key_hash = $2`, [run, keyHash]);
      return rows.length ? iso(rows[0]) : null;
    },

    // Oldest first: the order they came in.
    async list(run) {
      return (await query(`SELECT ${CARD} FROM game_cards WHERE run = $1 ORDER BY created_at, id`, [run])).map(iso);
    },

    async count(run) {
      return (await query('SELECT count(*)::int AS n FROM game_cards WHERE run = $1', [run]))[0].n;
    },

    // A night's confirmed setlist, entered again to correct it. `counted` replaces what is kept only when
    // given (nights.js, confirmNight). One the server confirms itself (`auto`) never replaces a person's: null.
    async saveNight(run, fields) {
      const rows = await query(
        `INSERT INTO game_nights (run, night, text, sets, encore, segues, counted, auto) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7::jsonb, $8)
         ON CONFLICT (run, night) DO UPDATE SET text = EXCLUDED.text, sets = EXCLUDED.sets, encore = EXCLUDED.encore,
           segues = EXCLUDED.segues, confirmed_at = now(), counted = COALESCE(EXCLUDED.counted, game_nights.counted), auto = EXCLUDED.auto
         WHERE game_nights.auto OR NOT EXCLUDED.auto
         RETURNING ${NIGHT}`,
        [run, fields.night, fields.text, JSON.stringify(fields.sets), JSON.stringify(fields.encore), fields.segues, fields.counted ? JSON.stringify(fields.counted) : null, !!fields.auto],
      );
      return rows[0] ? night(rows[0]) : null;
    },

    async nights(run) {
      return (await query(`SELECT ${NIGHT} FROM game_nights WHERE run = $1 ORDER BY night`, [run])).map(night);
    },

    async saveFive(run, fields) {
      await ready();
      return iso(await named(fields, () => db.query(
        `WITH clash AS (${clash('$4', '$3')})
         INSERT INTO game_fives (run, night, key_hash, name, picks, opener, encore)
         SELECT $1, $2, $3, $4, $5::jsonb, $6, $7 WHERE NOT EXISTS (SELECT 1 FROM clash)
         ON CONFLICT (run, night, key_hash) DO UPDATE SET name = EXCLUDED.name, picks = EXCLUDED.picks,
           opener = EXCLUDED.opener, encore = EXCLUDED.encore, updated_at = now()
         RETURNING ${FIVE}`,
        [run, fields.night, fields.keyHash, fields.name, JSON.stringify(fields.picks), fields.opener, fields.encore],
      )));
    },

    async myFives(run, keyHash) {
      return (await query(`SELECT ${FIVE} FROM game_fives WHERE run = $1 AND key_hash = $2 ORDER BY night`, [run, keyHash])).map(iso);
    },

    // By night, and within a night the order they came in.
    async fives(run) {
      const rows = await query(`SELECT ${FIVE}, key_hash AS "keyHash" FROM game_fives WHERE run = $1 ORDER BY night, created_at, id`, [run]);
      return rows.map(publicFive);
    },

    async fiveCounts(run) {
      const rows = await query('SELECT night, count(*)::int AS n FROM game_fives WHERE run = $1 GROUP BY night', [run]);
      return Object.fromEntries(rows.map((r) => [r.night, r.n]));
    },

    // A device's game for one day of Call the Jam. The first one saved stands: a later save gives it back
    // unchanged, under the name it was saved with, and one an admin removed stays removed. Nothing saved and
    // nothing of this device's there means the name is another device's.
    // `revealed` is kept but never read back, so no board shows who asked for the year.
    async saveJam(fields) {
      const { day, keyHash, name, secs, points, night = false, revealed = false } = fields;
      const saved = await query(`INSERT INTO game_jams (day, key_hash, name, secs, points, night, revealed) VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT DO NOTHING RETURNING ${JAM}`, [day, keyHash, name, secs, points, night, revealed]);
      const [row] = saved.length ? saved : await query(`SELECT ${JAM} FROM game_jams WHERE day = $1 AND key_hash = $2`, [day, keyHash]);
      if (!row) throw new NameTakenError(name);
      return publicJam(day, row);
    },

    // A day's games in the order they came in, less any removed, a hidden name shown as one.
    async jams(day) {
      return (await query(`SELECT ${JAM}, ${HIDDEN} FROM game_jams WHERE day = $1 AND removed_at IS NULL ORDER BY created_at, id`, [day]))
        .map((row) => publicJam(day, boardName(row)));
    },

    // Every day's games added up by device, with the row of the device `keyHash` names, if any.
    async allTime(keyHash = null) {
      const rows = (await query(ALL_TIME, [TOP, keyHash])).map(boardName);
      return boardOf(rows, rows.length ? rows[0].players : 0, keyHash);
    },

    // The same over one week's days, { from, to }, each row with the points of each day.
    async weekTotals(week, keyHash = null) {
      const rows = (await query(WEEK, [TOP, keyHash, week.from, week.to]))
        .map((row) => ({ ...boardName(row), each: eachDay(week, (day) => row.each[day]) }));
      return boardOf(rows, rows.length ? rows[0].players : 0, keyHash);
    },

    // One more browser at a step of a day's game: a number goes up, and nothing else is kept.
    async countJamStep(day, step) {
      await query(`INSERT INTO game_jam_steps (day, step, reached) VALUES ($1, $2, 1)
        ON CONFLICT (day, step) DO UPDATE SET reached = game_jam_steps.reached + 1`, [day, step]);
    },

    // Every count kept, or one day's, as [{ day, step, reached }].
    jamSteps: (day = null) => query('SELECT day, step, reached FROM game_jam_steps WHERE $1::int IS NULL OR day = $1::int ORDER BY day, step', [day]),

    // An admin's mark on a day to come and the clip it had, a take and its start: the last one made stands.
    async markJam({ day, take, start, verdict, note }) {
      await query(`INSERT INTO game_jam_marks (day, take, start_secs, verdict, note) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (day, take, start_secs) DO UPDATE SET verdict = EXCLUDED.verdict, note = EXCLUDED.note, marked_at = now()`, [day, take, start, verdict, note]);
    },

    // Gives a mark saved before starts were kept, whose `start` reads null, the one its clip had. Nothing else of it changes.
    async startJamMark({ day, take, start }) {
      await query('UPDATE game_jam_marks SET start_secs = $3 WHERE day = $1 AND take = $2 AND start_secs IS NULL', [day, take, start]);
    },

    // Where an admin wants a day to come's clip to start in the take it has, or that they want another jam: the last one made stands.
    async pickJam({ day, take, start, otherJam }) {
      await query(`INSERT INTO game_jam_picks (day, take, start_secs, other_jam) VALUES ($1, $2, $3, $4)
        ON CONFLICT (day, take) DO UPDATE SET start_secs = EXCLUDED.start_secs, other_jam = EXCLUDED.other_jam, picked_at = now()`, [day, take, start, otherJam]);
    },

    // Every pick on the days `from` to `to`, on whatever take; one taken off has neither a start nor `otherJam`.
    jamPicks: (from, to) => query('SELECT day, take, start_secs AS start, other_jam AS "otherJam" FROM game_jam_picks WHERE day BETWEEN $1 AND $2 ORDER BY day, picked_at', [from, to]),

    // Every mark on the days `from` to `to`, on whatever clip.
    jamMarks: (from, to) => query('SELECT day, take, start_secs AS start, verdict, note FROM game_jam_marks WHERE day BETWEEN $1 AND $2 ORDER BY day, marked_at', [from, to]),

    ...pgJamModeration(query),
  });
}
