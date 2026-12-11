// Boot: serve the built hub. One Railway service, one container. Feedback is
// filed straight to GitHub Issues from the page, so this process has nothing to
// store and no credentials to hold.
import { config } from './config.js';
import { logger } from './logger.js';
import { readDist } from './static.js';
import { createApp } from './app.js';

const { page, previewPage, landings, assets } = readDist(undefined, {
  siteUrl: config.SITE_URL,
  analytics: config.GOATCOUNTER_CODE,
  sentryKey: config.SENTRY_LOADER_KEY,
  release: config.RAILWAY_GIT_COMMIT_SHA,
  preview: config.PREVIEW_VIEWS === 'shown',
});
const app = createApp({ config, logger, page, previewPage, landings, assets });

const server = app.listen(config.PORT, () => {
  logger.info('the long segue is up', { port: config.PORT, env: config.NODE_ENV });
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    logger.info('shutting down', { signal });
    server.close();
  });
}
