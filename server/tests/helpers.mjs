// Test doubles.
export function fakeLogger() {
  const lines = [];
  const push = (level) => (message, fields) => lines.push({ level, message, fields });
  return { lines, info: push('info'), warn: push('warn'), error: push('error') };
}

export function testConfig(overrides = {}) {
  return { NODE_ENV: 'test', PORT: 0, ...overrides };
}


// One real server on an ephemeral port with the given feedback parts and a throwaway
// file store (unless a store is passed), so a test drives the routes the way a browser
// does, with no database and no network.
export async function withFeedbackApp(feedback, run) {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createApp } = await import('../app.js');
  const { createFileFeedbackStore } = await import('../feedback/store-file.js');
  const dir = await mkdtemp(join(tmpdir(), 'feedback-test-'));
  const logger = fakeLogger();
  const store = 'store' in feedback ? feedback.store : createFileFeedbackStore({ dir });
  const app = createApp({ config: testConfig(), logger, page: '<!doctype html><html></html>', assets: new Map(), feedback: { ...feedback, store } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ base, store, logger });
  } finally {
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
}

// One real server on an ephemeral port with the Sixer Card's routes, a throwaway file game
// store (unless a store is passed) and the given clock, so a test plays a card the way the
// page does, with no database and no network.
export async function withGameApp(game, run) {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createApp } = await import('../app.js');
  const { createFileGameStore } = await import('../game/store-file.js');
  const dir = await mkdtemp(join(tmpdir(), 'game-test-'));
  const logger = fakeLogger();
  const store = 'store' in game ? game.store : createFileGameStore({ dir });
  const app = createApp({ config: testConfig(), logger, page: '<!doctype html><html></html>', assets: new Map(), game: { ...game, store } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ base, store, logger, dir });
  } finally {
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  }
}
