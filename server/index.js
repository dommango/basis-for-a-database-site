// Boot: serve the built hub. One Railway service, one container. Reader feedback and Sixer
// Cards are written to the project's Railway Postgres (DATABASE_URL), whose schema is migrated
// here on every boot; a development server with no database keeps each in a local file instead.
// The private triage page at /admin/feedback opens with FEEDBACK_ADMIN_TOKEN.
import { config } from './config.js';
import { logger } from './logger.js';
import { readDist } from './static.js';
import { createApp } from './app.js';
import { createDb, sharedMigration } from './db.js';
import { createPgFeedbackStore } from './feedback/store-pg.js';
import { createFileFeedbackStore } from './feedback/store-file.js';
import { createPgGameStore } from './game/store-pg.js';
import { createFileGameStore } from './game/store-file.js';
import { createJamSongs } from './game/jam.js';
import { TICK_MS as TAPE_TICK, createJamTape } from './game/jam-tape.js';
import { createSetlistSource } from './game/source.js';
import { TICK, createAutoConfirm } from './game/auto.js';

// The page keeps serving whatever happens here: a database that cannot be reached or
// migrated at boot only fails each feedback or game call until a later call migrates it.
async function openStores() {
  if (config.DATABASE_URL) {
    const db = createDb(config.DATABASE_URL);
    const prepare = sharedMigration(db);
    const feedback = createPgFeedbackStore(db, { prepare });
    const game = createPgGameStore(db, { prepare });
    try {
      const applied = await prepare();
      logger.info('database ready', { migrations: applied.length });
    } catch (error) {
      logger.warn('database unusable at boot; the migration is retried on the next feedback or game call', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return { feedback, game };
  }
  if (config.NODE_ENV === 'production') {
    logger.warn('no DATABASE_URL: feedback and game cards are refused, the page still serves');
    return { feedback: null, game: null };
  }
  logger.info('no DATABASE_URL: feedback and game cards are kept in local files', { dir: config.FEEDBACK_DIR });
  return { feedback: createFileFeedbackStore({ dir: config.FEEDBACK_DIR }), game: createFileGameStore({ dir: config.FEEDBACK_DIR }) };
}

// What the games need of the archive, read from the page's own data.json: its song titles, so a card can
// only name songs the page offers, and each day's song in Call the Jam, so a game is checked here. A build
// with no readable data.json leaves titles unchecked and Call the Jam's boards off; the page still serves.
function fromArchive(assets, read, without) {
  try {
    return read(JSON.parse(assets.get('/data.json').body.toString('utf8')));
  } catch (error) {
    logger.warn(`data.json could not be read: ${without}`, { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

const { page, previewPage, landings, assets } = readDist(undefined, {
  siteUrl: config.SITE_URL,
  analytics: config.GOATCOUNTER_CODE,
  sentryKey: config.SENTRY_LOADER_KEY,
  release: config.RAILWAY_GIT_COMMIT_SHA,
  preview: config.PREVIEW_VIEWS === 'shown',
  // Installability (hub/skeleton.mjs's pwaTag): no secret or per-environment value to
  // read from config, so always on rather than another zod-checked env var.
  pwa: true,
});
const stores = await openStores();
const songs = fromArchive(assets, (raw) => new Set(raw.songs.map((row) => row[0])), 'game card titles are not checked');
const takeOf = fromArchive(assets, createJamSongs, 'Call the Jam has no daily board');
const tape = takeOf ? createJamTape({ takeOf, logger }) : null;
const source = createSetlistSource({ key: config.DISCOBISCUITS_API_KEY });
const app = createApp({
  config, logger, page, previewPage, landings, assets,
  feedback: { store: stores.feedback, adminToken: config.FEEDBACK_ADMIN_TOKEN },
  game: { store: stores.game, adminToken: config.FEEDBACK_ADMIN_TOKEN,
    songs,
    jam: { takeOf, tapeAt: tape?.at, sung: config.JAM_SUNG },
    source },
});

const server = app.listen(config.PORT, () => {
  logger.info('the long segue is up', {
    port: config.PORT,
    env: config.NODE_ENV,
    feedback: stores.feedback ? stores.feedback.kind : 'off',
    game: stores.game ? stores.game.kind : 'off',
    triage: Boolean(config.FEEDBACK_ADMIN_TOKEN),
    setlistPrefill: Boolean(config.DISCOBISCUITS_API_KEY),
  });
});

// Each night's setlist confirms itself (game/auto.js); the source is checked at boot and once a day.
const auto = createAutoConfirm({ store: stores.game, source, songs, logger });
const timers = auto ? [setInterval(auto.tick, TICK), setInterval(auto.check, 24 * 3600_000)] : [];
if (auto) auto.check().then(auto.tick);
// Where archive.org keeps the open days' tapes (game/jam-tape.js), looked up now and kept fresh.
if (tape) { timers.push(setInterval(tape.tick, TAPE_TICK)); tape.tick(); }

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info('shutting down', { signal });
    timers.forEach(clearInterval);
    tape?.stop();
    server.close();
  });
}
