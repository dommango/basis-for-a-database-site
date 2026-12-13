import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, migrate, sharedMigration } from '../db.js';
import { createFileGameStore } from '../game/store-file.js';
import { createPgGameStore } from '../game/store-pg.js';

async function withDir(run) {
  const dir = await mkdtemp(join(tmpdir(), 'game-store-'));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

const hash = (c) => c.repeat(64);
const card = (over = {}) => ({ keyHash: hash('a'), name: 'Sam', picks: ['Helicopters', 'Crickets'], opener: 'Helicopters', closer: 'Crickets', segues: 40, ...over });
const tick = () => new Promise((r) => setTimeout(r, 5));

// The store contract both stores share: save (insert, change in place, name taken), mine,
// list oldest first and count, each per run.
async function contract(store) {
  const first = await store.save('run-1', card());
  assert.deepEqual([first.name, first.picks, first.segues], ['Sam', ['Helicopters', 'Crickets'], 40]);
  assert.equal('keyHash' in first, false);
  await tick();
  await store.save('run-1', card({ keyHash: hash('b'), name: 'Alex' }));
  await tick();
  const changed = await store.save('run-1', card({ segues: 12, picks: ['Shelby Rose'] }));
  assert.equal(changed.createdAt, first.createdAt);
  assert.ok(changed.updatedAt > first.updatedAt);
  await assert.rejects(store.save('run-1', card({ keyHash: hash('c'), name: 'sAm' })), (e) => e.code === 'name-taken');
  await store.save('run-2', card({ keyHash: hash('c'), name: 'Sam' }));
  assert.deepEqual((await store.list('run-1')).map((c) => [c.name, c.segues]), [['Sam', 12], ['Alex', 40]]);
  assert.equal(await store.count('run-1'), 2);
  assert.equal(await store.count('run-2'), 1);
  assert.deepEqual((await store.mine('run-1', hash('a'))).picks, ['Shelby Rose']);
  assert.equal(await store.mine('run-1', hash('c')), null);
  assert.ok(!Number.isNaN(Date.parse((await store.mine('run-2', hash('c'))).createdAt)));
}

test('the file store keeps the game store contract', async () => {
  await withDir((dir) => contract(createFileGameStore({ dir })));
});

test('the file store skips a torn last line and survives a fresh instance', async () => {
  await withDir(async (dir) => {
    await createFileGameStore({ dir }).save('run-1', card());
    await appendFile(join(dir, 'game-cards.ndjson'), '{"event":"card","card":');
    const again = createFileGameStore({ dir });
    assert.deepEqual((await again.list('run-1')).map((c) => c.name), ['Sam']);
  });
});

test('two saves at once with one name: exactly one gets it', async () => {
  await withDir(async (dir) => {
    const store = createFileGameStore({ dir });
    const results = await Promise.allSettled([store.save('r', card()), store.save('r', card({ keyHash: hash('b') }))]);
    assert.deepEqual(results.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(await store.count('r'), 1);
  });
});

test('the Postgres store sends every value as a parameter and maps a taken name', async () => {
  const calls = [];
  const db = {
    async query(text, params) {
      calls.push({ text, params });
      if (/^INSERT/.test(text.trim())) {
        if (params[2] === 'Taken') throw Object.assign(new Error('duplicate'), { code: '23505', constraint: 'idx_game_cards_run_name' });
        return { rows: [{ name: params[2], picks: JSON.parse(params[3]), opener: params[4], closer: params[5], segues: params[6], createdAt: new Date(0), updatedAt: new Date(0) }] };
      }
      if (/count\(\*\)/.test(text)) return { rows: [{ n: 3 }] };
      return { rows: [] };
    },
  };
  const store = createPgGameStore(db);
  const saved = await store.save('run-1', card({ name: "O'Brien'; --" }));
  assert.equal(saved.createdAt, new Date(0).toISOString());
  assert.equal(saved.name, "O'Brien'; --");
  await assert.rejects(store.save('run-1', card({ name: 'Taken' })), (e) => e.code === 'name-taken');
  assert.equal(await store.count('run-1'), 3);
  assert.equal(await store.mine('run-1', hash('a')), null);
  for (const { text } of calls) assert.ok(!text.includes("O'Brien") && !text.includes(hash('a')) && !text.includes('run-1'), text);
});

test('the Postgres store passes on any other database failure', async () => {
  const db = { async query() { throw Object.assign(new Error('other unique'), { code: '23505', constraint: 'game_cards_pkey' }); } };
  await assert.rejects(createPgGameStore(db).save('run-1', card()), /other unique/);
});

test('a shared migration runs once for every store at once, and is tried again after a failure', async () => {
  let runs = 0, fail = true;
  const db = { async query() { runs++; if (fail) throw new Error('down'); return { rows: [] }; } };
  const prepare = sharedMigration(db, [{ name: '001.sql', sql: 'select 1' }]);
  await assert.rejects(Promise.all([prepare(), prepare()]), /001\.sql failed: down/);
  assert.equal(runs, 1);
  fail = false;
  await Promise.all([prepare(), prepare(), prepare()]);
  assert.equal(runs, 2);
});

// Against a real Postgres only when one is offered (TEST_DATABASE_URL): CI has none, so
// this is skipped there. Each run works in its own schema and drops it afterwards.
test('on a real Postgres the game migration is idempotent, its constraints hold, and the store keeps its contract', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const schema = `game_test_${process.pid}`;
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const admin = createDb(process.env.TEST_DATABASE_URL);
  await admin.query(`CREATE SCHEMA ${schema}`);
  const db = createDb(url.toString());
  try {
    await migrate(db);
    await migrate(db);
    await contract(createPgGameStore(db));
    await assert.rejects(db.query("INSERT INTO game_cards (run, key_hash, name, picks, opener, closer, segues) VALUES ('r', 'nothex', 'n', '[]', 'a', 'b', 1)"), /check constraint/);
    await assert.rejects(db.query(`INSERT INTO game_cards (run, key_hash, name, picks, opener, closer, segues) VALUES ('r', '${'d'.repeat(64)}', 'n', '[]', 'a', 'b', -1)`), /check constraint/);
  } finally {
    await db.close();
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.close();
  }
});
