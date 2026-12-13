// Sixer Cards in Postgres: the production store. Every value goes in as a parameter;
// only the fixed column list is part of the SQL text.
import { NameTakenError } from './store-errors.js';

const COLUMNS = `name, picks, opener, closer, segues, created_at AS "createdAt", updated_at AS "updatedAt"`;
const NAME_INDEX = 'idx_game_cards_run_name';
const UNIQUE_VIOLATION = '23505';

const iso = (row) => ({ ...row, createdAt: new Date(row.createdAt).toISOString(), updatedAt: new Date(row.updatedAt).toISOString() });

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

  return Object.freeze({
    kind: 'postgres',
    ready,

    async save(run, fields) {
      await ready();
      try {
        const { rows } = await db.query(
          `INSERT INTO game_cards (run, key_hash, name, picks, opener, closer, segues)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)
           ON CONFLICT (run, key_hash) DO UPDATE SET name = EXCLUDED.name, picks = EXCLUDED.picks,
             opener = EXCLUDED.opener, closer = EXCLUDED.closer, segues = EXCLUDED.segues, updated_at = now()
           RETURNING ${COLUMNS}`,
          [run, fields.keyHash, fields.name, JSON.stringify(fields.picks), fields.opener, fields.closer, fields.segues],
        );
        return iso(rows[0]);
      } catch (error) {
        if (error?.code === UNIQUE_VIOLATION && error.constraint === NAME_INDEX) throw new NameTakenError(fields.name);
        throw error;
      }
    },

    async mine(run, keyHash) {
      await ready();
      const { rows } = await db.query(`SELECT ${COLUMNS} FROM game_cards WHERE run = $1 AND key_hash = $2`, [run, keyHash]);
      return rows.length ? iso(rows[0]) : null;
    },

    // Oldest first: the order they came in.
    async list(run) {
      await ready();
      const { rows } = await db.query(`SELECT ${COLUMNS} FROM game_cards WHERE run = $1 ORDER BY created_at, id`, [run]);
      return rows.map(iso);
    },

    async count(run) {
      await ready();
      const { rows } = await db.query('SELECT count(*)::int AS n FROM game_cards WHERE run = $1', [run]);
      return rows[0].n;
    },
  });
}
