// Postgres access and schema migration. The project's Railway Postgres (which has a
// volume) is where reader feedback lives in production.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

// pg waits forever by default, which a database that hangs rather than refuses turns
// into a submit that never replies. These bound every call so it fails fast instead.
const CONNECT_TIMEOUT_MS = 5_000;
const QUERY_TIMEOUT_MS = 10_000;

// A query interface narrow enough to fake in tests: { query(text, params), close() }.
export function createDb(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    max: 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
  });
  // An idle client that errors would otherwise take the process down.
  pool.on('error', () => {});
  return {
    query: (text, params) => pool.query(text, params),
    close: () => pool.end(),
  };
}

// Versioned SQL files, applied in name order.
export function migrationFiles(dir = MIGRATIONS) {
  return readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

// Every migration is idempotent and runs on every boot, so a deploy needs no separate
// release step. Returns the names applied.
export async function migrate(db, files = migrationFiles()) {
  for (const { name, sql } of files) {
    try {
      await db.query(sql);
    } catch (error) {
      throw new Error(`migration ${name} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return files.map((f) => f.name);
}

// One migration shared by every store on the same database, so two stores never run it at
// once (two concurrent CREATE TABLE IF NOT EXISTS can still collide in Postgres). The first
// caller runs it, concurrent callers share that attempt, and a failure lets the next call
// try again.
export function sharedMigration(db, files) {
  let running = null;
  return () => {
    running ??= migrate(db, files).catch((error) => {
      running = null;
      throw error;
    });
    return running;
  };
}
