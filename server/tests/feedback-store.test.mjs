import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, migrate, migrationFiles } from '../db.js';
import { createFileFeedbackStore } from '../feedback/store-file.js';
import { createPgFeedbackStore } from '../feedback/store-pg.js';

async function withDir(run) {
  const dir = await mkdtemp(join(tmpdir(), 'feedback-store-'));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

// Exercises the store contract both stores share: add, list newest first with filters,
// and setStatus.
async function contract(store) {
  const a = await store.add({ type: 'idea', text: 'a' });
  await new Promise((r) => setTimeout(r, 5));
  const b = await store.add({ type: 'broken', text: 'b', name: 'Sam', email: 's@example.test', context: 'home', pageUrl: 'https://x.test/', userAgent: 'ua' });
  assert.equal(a.status, 'new');
  assert.match(a.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual((await store.list()).map((r) => r.text), ['b', 'a']);
  assert.deepEqual((await store.list({ type: 'idea' })).map((r) => r.text), ['a']);
  assert.deepEqual((await store.list({ limit: 1 })).map((r) => r.text), ['b']);
  assert.equal(await store.setStatus(a.id, 'spam'), true);
  assert.equal(await store.setStatus('00000000-0000-4000-8000-000000000000', 'seen'), false);
  assert.deepEqual((await store.list({ status: 'spam' })).map((r) => r.id), [a.id]);
  const [got] = await store.list({ type: 'broken' });
  assert.deepEqual(
    { name: got.name, email: got.email, context: got.context, pageUrl: got.pageUrl, userAgent: got.userAgent },
    { name: 'Sam', email: 's@example.test', context: 'home', pageUrl: 'https://x.test/', userAgent: 'ua' },
  );
  assert.ok(!Number.isNaN(Date.parse(got.createdAt)));
}

test('the file store keeps the store contract', async () => {
  await withDir((dir) => contract(createFileFeedbackStore({ dir })));
});

test('the file store skips a torn last line and survives a fresh instance', async () => {
  await withDir(async (dir) => {
    const store = createFileFeedbackStore({ dir });
    const row = await store.add({ type: 'hi', text: 'hello' });
    await store.setStatus(row.id, 'seen');
    await appendFile(join(dir, 'feedback.ndjson'), '{"event":"row","row":');
    const again = createFileFeedbackStore({ dir });
    assert.deepEqual((await again.list()).map((r) => [r.text, r.status]), [['hello', 'seen']]);
  });
});

test('the Postgres store sends every value as a parameter, never in the SQL text', async () => {
  const calls = [];
  const db = {
    async query(text, params) {
      calls.push({ text, params });
      if (/^INSERT/.test(text.trim())) return { rows: [{ id: 'id-1', type: params[0], text: params[1], status: 'new', createdAt: new Date(0) }] };
      if (/^UPDATE/.test(text.trim())) return { rowCount: 1 };
      return { rows: [] };
    },
  };
  const store = createPgFeedbackStore(db);
  const evil = "'); DROP TABLE reader_feedback; --";
  const row = await store.add({ type: 'idea', text: evil });
  assert.equal(row.createdAt, '1970-01-01T00:00:00.000Z');
  await store.list({ type: 'idea', status: 'new' });
  assert.equal(await store.setStatus('id-1', 'done'), true);
  assert.ok(calls.every((c) => !c.text.includes('DROP TABLE')));
  assert.deepEqual(calls[0].params, ['idea', evil, null, null, null, null, null]);
  assert.deepEqual(calls[1].params, ['idea', 'new', 200]);
  assert.deepEqual(calls[2].params, ['id-1', 'done']);
});

test('the Postgres store retries a failed boot migration on later calls and recovers without a restart', async () => {
  let up = false;
  let migrations = 0;
  const db = {
    async query(text) {
      if (text === 'MIGRATE') {
        migrations += 1;
        if (!up) throw new Error('connection refused');
        return {};
      }
      return { rows: [{ id: 'id-1', type: 'idea', text: 'x', status: 'new', createdAt: new Date(0) }], rowCount: 1 };
    },
  };
  const store = createPgFeedbackStore(db, { prepare: () => migrate(db, [{ name: '001-a.sql', sql: 'MIGRATE' }]) });
  await assert.rejects(store.ready(), /connection refused/);
  await assert.rejects(store.add({ type: 'idea', text: 'x' }), /connection refused/);
  assert.equal(migrations, 2);
  up = true;
  const [first, second] = await Promise.all([store.list(), store.add({ type: 'idea', text: 'x' })]);
  assert.equal(migrations, 3);
  assert.equal(first.length, 1);
  assert.equal(second.id, 'id-1');
  assert.equal(await store.setStatus('id-1', 'seen'), true);
  assert.equal(migrations, 3);
});

test('migrations apply in name order, and a failure names the file', async () => {
  const seen = [];
  const files = [{ name: '001-a.sql', sql: 'A' }, { name: '002-b.sql', sql: 'B' }];
  assert.deepEqual(await migrate({ query: async (sql) => { seen.push(sql); } }, files), ['001-a.sql', '002-b.sql']);
  assert.deepEqual(seen, ['A', 'B']);
  await assert.rejects(migrate({ query: async () => { throw new Error('boom'); } }, files), /migration 001-a\.sql failed: boom/);
  assert.ok(migrationFiles().some((f) => f.name === '001-reader-feedback.sql'));
});

// Against a real Postgres only when one is offered (TEST_DATABASE_URL): CI has none, so
// this is skipped there. Each run works in its own schema and drops it afterwards.
test('on a real Postgres the migration is idempotent, its constraints hold, and the store keeps its contract', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const schema = `feedback_test_${process.pid}`;
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const admin = createDb(process.env.TEST_DATABASE_URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  const db = createDb(url.toString());
  try {
    await migrate(db);
    await migrate(db);
    await contract(createPgFeedbackStore(db));
    await assert.rejects(db.query("INSERT INTO reader_feedback (type, text) VALUES ('complaint', 'x')"), /check constraint/);
    await assert.rejects(db.query("UPDATE reader_feedback SET status = 'deleted'"), /check constraint/);
  } finally {
    await db.close();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.close();
  }
});
