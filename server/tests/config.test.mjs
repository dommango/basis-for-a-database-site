import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig } from '../config.js';

test('an empty environment is a valid development one', () => {
  const config = readConfig({});
  assert.equal(config.NODE_ENV, 'development');
  assert.equal(config.PORT, 8080);
});

test('a bad port is refused at the boundary rather than defaulted away', () => {
  assert.throws(() => readConfig({ PORT: 'eight' }), /Invalid environment: PORT/);
  assert.throws(() => readConfig({ NODE_ENV: 'staging' }), /Invalid environment: NODE_ENV/);
});

test('SITE_URL is optional, and a trailing slash is trimmed so og:image never gets a double slash', () => {
  assert.equal(readConfig({}).SITE_URL, undefined);
  assert.equal(readConfig({ SITE_URL: 'https://example.org/' }).SITE_URL, 'https://example.org');
  assert.throws(() => readConfig({ SITE_URL: 'not-a-url' }), /Invalid environment: SITE_URL/);
  assert.throws(() => readConfig({ SITE_URL: 'localhost:8080' }), /Invalid environment: SITE_URL/);
  assert.throws(() => readConfig({ SITE_URL: 'ftp://example.org' }), /Invalid environment: SITE_URL/);
});

test('SITE_URL is reduced to its origin, since og.png is only served at the root', () => {
  assert.equal(readConfig({ SITE_URL: 'https://example.org/app/?q="x"' }).SITE_URL, 'https://example.org');
});

test('SENTRY_LOADER_KEY and RAILWAY_GIT_COMMIT_SHA are optional, and a key unsafe to embed in the page is refused', () => {
  const empty = readConfig({});
  assert.equal(empty.SENTRY_LOADER_KEY, undefined);
  assert.equal(empty.RAILWAY_GIT_COMMIT_SHA, undefined);
  const set = readConfig({ SENTRY_LOADER_KEY: 'abc123', RAILWAY_GIT_COMMIT_SHA: '6b4aef68a38a5a52e79c12105a0e1254ce23882b' });
  assert.equal(set.SENTRY_LOADER_KEY, 'abc123');
  assert.equal(set.RAILWAY_GIT_COMMIT_SHA, '6b4aef68a38a5a52e79c12105a0e1254ce23882b');
  assert.throws(() => readConfig({ SENTRY_LOADER_KEY: 'a"b' }), /Invalid environment: SENTRY_LOADER_KEY/);
});

test('an empty SENTRY_LOADER_KEY means no key, and a release that is not a hex SHA is dropped rather than stopping boot', () => {
  assert.equal(readConfig({ SENTRY_LOADER_KEY: '' }).SENTRY_LOADER_KEY, undefined);
  assert.equal(readConfig({ RAILWAY_GIT_COMMIT_SHA: '' }).RAILWAY_GIT_COMMIT_SHA, undefined);
  assert.equal(readConfig({ RAILWAY_GIT_COMMIT_SHA: '</script><script>alert(1)</script>' }).RAILWAY_GIT_COMMIT_SHA, undefined);
});

test('GOATCOUNTER_CODE is optional and restricted to lowercase letters, digits and hyphens', () => {
  assert.equal(readConfig({}).GOATCOUNTER_CODE, undefined);
  assert.equal(readConfig({ GOATCOUNTER_CODE: '' }).GOATCOUNTER_CODE, undefined);
  assert.equal(readConfig({ GOATCOUNTER_CODE: 'basis-for-a-database' }).GOATCOUNTER_CODE, 'basis-for-a-database');
  assert.throws(() => readConfig({ GOATCOUNTER_CODE: 'Has Caps' }), /Invalid environment: GOATCOUNTER_CODE/);
  assert.throws(() => readConfig({ GOATCOUNTER_CODE: 'has_underscore' }), /Invalid environment: GOATCOUNTER_CODE/);
});

test('PREVIEW_VIEWS defaults to hidden, so held-back views stay off a production page unless asked for', () => {
  assert.equal(readConfig({}).PREVIEW_VIEWS, 'hidden');
  assert.equal(readConfig({ PREVIEW_VIEWS: '' }).PREVIEW_VIEWS, 'hidden');
  assert.equal(readConfig({ PREVIEW_VIEWS: 'shown' }).PREVIEW_VIEWS, 'shown');
  assert.throws(() => readConfig({ PREVIEW_VIEWS: 'yes' }), /Invalid environment: PREVIEW_VIEWS/);
});

test('PREVIEW_KEY is optional, and a short key or one unsafe in a cookie is refused', () => {
  assert.equal(readConfig({}).PREVIEW_KEY, undefined);
  assert.equal(readConfig({ PREVIEW_KEY: '' }).PREVIEW_KEY, undefined);
  assert.equal(readConfig({ PREVIEW_KEY: 'preview-key_0123456789' }).PREVIEW_KEY, 'preview-key_0123456789');
  assert.throws(() => readConfig({ PREVIEW_KEY: 'short' }), /Invalid environment: PREVIEW_KEY/);
  assert.throws(() => readConfig({ PREVIEW_KEY: 'has;semicolon0123456' }), /Invalid environment: PREVIEW_KEY/);
});

test('DATABASE_URL and FEEDBACK_ADMIN_TOKEN are optional, empty means unset, and FEEDBACK_DIR has a default', () => {
  const bare = readConfig({});
  assert.equal(bare.DATABASE_URL, undefined);
  assert.equal(bare.FEEDBACK_ADMIN_TOKEN, undefined);
  assert.match(bare.FEEDBACK_DIR, /feedback-store$/);
  const blank = readConfig({ DATABASE_URL: '', FEEDBACK_ADMIN_TOKEN: '', FEEDBACK_DIR: '' });
  assert.equal(blank.DATABASE_URL, undefined);
  assert.equal(blank.FEEDBACK_ADMIN_TOKEN, undefined);
  assert.match(blank.FEEDBACK_DIR, /feedback-store$/);
  assert.equal(readConfig({ FEEDBACK_DIR: '/data/feedback' }).FEEDBACK_DIR, '/data/feedback');
});

test('a FEEDBACK_ADMIN_TOKEN too short to guess-proof, or with unsafe characters, is refused at boot', () => {
  const good = 'a'.repeat(24);
  assert.equal(readConfig({ FEEDBACK_ADMIN_TOKEN: good }).FEEDBACK_ADMIN_TOKEN, good);
  assert.throws(() => readConfig({ FEEDBACK_ADMIN_TOKEN: 'short' }), /Invalid environment: FEEDBACK_ADMIN_TOKEN/);
  assert.throws(() => readConfig({ FEEDBACK_ADMIN_TOKEN: `${good};x` }), /Invalid environment: FEEDBACK_ADMIN_TOKEN/);
});
