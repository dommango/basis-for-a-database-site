// Reader feedback in a local file: the development fallback when DATABASE_URL is unset,
// so a contributor can try the form and the triage page with no Postgres. Never used in
// production (server/index.js refuses it there).
//
// One append-only file of newline-delimited JSON. A note is a `row` line; a triage
// change is a `status` line carrying the row's id. Reading folds them back into one
// record per row. Nothing is rewritten in place.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { LIST_LIMIT } from './kinds.js';

const FILE = 'feedback.ndjson';

function fold(lines) {
  const rows = new Map();
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; } // a torn last line from a crash
    if (entry.event === 'row') rows.set(entry.row.id, entry.row);
    else if (entry.event === 'status' && rows.has(entry.id)) rows.set(entry.id, { ...rows.get(entry.id), status: entry.status });
  }
  return [...rows.values()];
}

export function createFileFeedbackStore({ dir, now = () => new Date() }) {
  const path = join(dir, FILE);
  // Appends run one after another, so two lines never interleave inside the file.
  let queue = Promise.resolve();
  const append = (entry) => {
    const next = queue
      .then(() => mkdir(dir, { recursive: true }))
      .then(() => appendFile(path, `${JSON.stringify(entry)}\n`, 'utf8'));
    queue = next.catch(() => {});
    return next;
  };

  async function all() {
    await queue;
    try {
      return fold((await readFile(path, 'utf8')).split('\n'));
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  return Object.freeze({
    kind: 'file',
    path,

    async add(fields) {
      const row = { ...fields, id: randomUUID(), status: 'new', createdAt: now().toISOString() };
      await append({ event: 'row', row });
      return row;
    },

    async list({ type, status, limit = LIST_LIMIT } = {}) {
      return (await all())
        .filter((r) => (!type || r.type === type) && (!status || r.status === status))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
        .slice(0, limit);
    },

    async setStatus(id, status) {
      if (!(await all()).some((r) => r.id === id)) return false;
      await append({ event: 'status', id, status });
      return true;
    },
  });
}
