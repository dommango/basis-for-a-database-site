// Reader feedback in Postgres: the production store. Every value goes in as a
// parameter; only the fixed column list and filters are part of the SQL text.
import { LIST_LIMIT } from './kinds.js';

const COLUMNS = `id, type, text, name, email, context, page_url AS "pageUrl", user_agent AS "userAgent",
  status, created_at AS "createdAt"`;

const iso = (row) => ({ ...row, createdAt: new Date(row.createdAt).toISOString() });

// `prepare` (the schema migration) runs before the first query and again on later calls
// until it succeeds once; concurrent callers share one attempt.
export function createPgFeedbackStore(db, { prepare = async () => {} } = {}) {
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

    async add(fields) {
      await ready();
      const { rows } = await db.query(
        `INSERT INTO reader_feedback (type, text, name, email, context, page_url, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING ${COLUMNS}`,
        [fields.type, fields.text, fields.name ?? null, fields.email ?? null, fields.context ?? null, fields.pageUrl ?? null, fields.userAgent ?? null],
      );
      return iso(rows[0]);
    },

    // Newest first, optionally narrowed to one type and/or one status.
    async list({ type, status, limit = LIST_LIMIT } = {}) {
      await ready();
      const { rows } = await db.query(
        `SELECT ${COLUMNS} FROM reader_feedback
         WHERE ($1::text IS NULL OR type = $1) AND ($2::text IS NULL OR status = $2)
         ORDER BY created_at DESC, id
         LIMIT $3`,
        [type ?? null, status ?? null, limit],
      );
      return rows.map(iso);
    },

    // True when the row existed.
    async setStatus(id, status) {
      await ready();
      const { rowCount } = await db.query(
        'UPDATE reader_feedback SET status = $2, updated_at = now() WHERE id = $1',
        [id, status],
      );
      return rowCount > 0;
    },
  });
}
