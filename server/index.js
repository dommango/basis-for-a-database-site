// Boot: serve the built hub. One Railway service, one container. Reader feedback is
// written to the project's Railway Postgres (DATABASE_URL), whose schema is migrated here
// on every boot; a development server with no database keeps it in a local file instead.
// The private triage page at /admin/feedback opens with FEEDBACK_ADMIN_TOKEN.
import { config } from './config.js';
import { logger } from './logger.js';
import { readDist } from './static.js';
import { createApp } from './app.js';
import { createDb, migrate } from './db.js';
import { createPgFeedbackStore } from './feedback/store-pg.js';
import { createFileFeedbackStore } from './feedback/store-file.js';

// The page keeps serving whatever happens here: a database that cannot be reached or
// migrated at boot only fails each feedback call until a later call migrates it.
async function openFeedbackStore() {
  if (config.DATABASE_URL) {
    const db = createDb(config.DATABASE_URL);
    const store = createPgFeedbackStore(db, { prepare: () => migrate(db) });
    try {
      const applied = await store.ready();
      logger.info('feedback database ready', { migrations: applied.length });
    } catch (error) {
      logger.warn('feedback database unusable at boot; the migration is retried on the next feedback call', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return store;
  }
  if (config.NODE_ENV === 'production') {
    logger.warn('no DATABASE_URL: feedback is refused, the page still serves');
    return null;
  }
  logger.info('no DATABASE_URL: feedback is kept in a local file', { dir: config.FEEDBACK_DIR });
  return createFileFeedbackStore({ dir: config.FEEDBACK_DIR });
}

const { page, previewPage, landings, assets } = readDist(undefined, {
  siteUrl: config.SITE_URL,
  analytics: config.GOATCOUNTER_CODE,
  sentryKey: config.SENTRY_LOADER_KEY,
  release: config.RAILWAY_GIT_COMMIT_SHA,
  preview: config.PREVIEW_VIEWS === 'shown',
});
const store = await openFeedbackStore();
const app = createApp({
  config, logger, page, previewPage, landings, assets,
  feedback: { store, adminToken: config.FEEDBACK_ADMIN_TOKEN },
});

const server = app.listen(config.PORT, () => {
  logger.info('the long segue is up', {
    port: config.PORT,
    env: config.NODE_ENV,
    feedback: store ? store.kind : 'off',
    triage: Boolean(config.FEEDBACK_ADMIN_TOKEN),
  });
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info('shutting down', { signal });
    server.close();
  });
}
