import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig as readStrictly } from '../config.js';

// Reads the environment and collects the warnings an optional variable raises, so a test
// can see them without them landing in the test output.
function readWithWarnings(env) {
  const warnings = [];
  const config = readStrictly(env, (message, fields) => warnings.push({ message, ...fields }));
  return { config, warnings };
}

const readConfig = (env) => readWithWarnings(env).config;

// An optional variable that fails its own check is dropped with one warning, not a crash.
function assertDisabled(env, name, expected = undefined) {
  const { config, warnings } = readWithWarnings(env);
  assert.equal(config[name], expected);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].variable, name);
  assert.match(warnings[0].message, new RegExp(`invalid ${name}: .* is disabled`));
}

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
  assertDisabled({ SITE_URL: 'not-a-url' }, 'SITE_URL');
  assertDisabled({ SITE_URL: 'localhost:8080' }, 'SITE_URL');
  assertDisabled({ SITE_URL: 'ftp://example.org' }, 'SITE_URL');
});

test('SITE_URL is reduced to its origin, since og.png is only served at the root', () => {
  assert.equal(readConfig({ SITE_URL: 'https://example.org/app/?q="x"' }).SITE_URL, 'https://example.org');
});

test('SENTRY_LOADER_KEY and RAILWAY_GIT_COMMIT_SHA are optional, and a key unsafe to embed in the page is dropped', () => {
  const empty = readConfig({});
  assert.equal(empty.SENTRY_LOADER_KEY, undefined);
  assert.equal(empty.RAILWAY_GIT_COMMIT_SHA, undefined);
  const set = readConfig({ SENTRY_LOADER_KEY: 'abc123', RAILWAY_GIT_COMMIT_SHA: '6b4aef68a38a5a52e79c12105a0e1254ce23882b' });
  assert.equal(set.SENTRY_LOADER_KEY, 'abc123');
  assert.equal(set.RAILWAY_GIT_COMMIT_SHA, '6b4aef68a38a5a52e79c12105a0e1254ce23882b');
  assertDisabled({ SENTRY_LOADER_KEY: 'a"b' }, 'SENTRY_LOADER_KEY');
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
  assertDisabled({ GOATCOUNTER_CODE: 'Has Caps' }, 'GOATCOUNTER_CODE');
  assertDisabled({ GOATCOUNTER_CODE: 'has_underscore' }, 'GOATCOUNTER_CODE');
});

test('PREVIEW_VIEWS defaults to hidden, so held-back views stay off a production page unless asked for', () => {
  assert.equal(readConfig({}).PREVIEW_VIEWS, 'hidden');
  assert.equal(readConfig({ PREVIEW_VIEWS: '' }).PREVIEW_VIEWS, 'hidden');
  assert.equal(readConfig({ PREVIEW_VIEWS: 'shown' }).PREVIEW_VIEWS, 'shown');
  assertDisabled({ PREVIEW_VIEWS: 'yes' }, 'PREVIEW_VIEWS', 'hidden');
});

test('PREVIEW_KEY is optional, and a short key or one unsafe in a cookie is dropped', () => {
  assert.equal(readConfig({}).PREVIEW_KEY, undefined);
  assert.equal(readConfig({ PREVIEW_KEY: '' }).PREVIEW_KEY, undefined);
  assert.equal(readConfig({ PREVIEW_KEY: 'preview-key_0123456789' }).PREVIEW_KEY, 'preview-key_0123456789');
  assertDisabled({ PREVIEW_KEY: 'short' }, 'PREVIEW_KEY');
  assertDisabled({ PREVIEW_KEY: 'has;semicolon0123456' }, 'PREVIEW_KEY');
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

test('a FEEDBACK_ADMIN_TOKEN too short to guess-proof, or with unsafe characters, disables the triage page', () => {
  const good = 'a'.repeat(24);
  assert.equal(readConfig({ FEEDBACK_ADMIN_TOKEN: good }).FEEDBACK_ADMIN_TOKEN, good);
  assertDisabled({ FEEDBACK_ADMIN_TOKEN: 'short' }, 'FEEDBACK_ADMIN_TOKEN');
  assertDisabled({ FEEDBACK_ADMIN_TOKEN: `${good};x` }, 'FEEDBACK_ADMIN_TOKEN');
});

test('the warning for a bad optional variable names it and the problem, never its value', () => {
  const secret = 'not-long-enough';
  const { warnings } = readWithWarnings({ FEEDBACK_ADMIN_TOKEN: secret, PORT: '9000' });
  assert.deepEqual(warnings, [{
    message: 'invalid FEEDBACK_ADMIN_TOKEN: the feedback triage page is disabled',
    variable: 'FEEDBACK_ADMIN_TOKEN',
    problem: 'must be 24 to 256 letters, digits, - or _',
  }]);
  assert.ok(!JSON.stringify(warnings).includes(secret));
});

test('a bad optional variable does not soften a bad required one', () => {
  assert.throws(() => readConfig({ PORT: 'eight', FEEDBACK_ADMIN_TOKEN: 'short' }), /Invalid environment: PORT/);
});

test('JAM_SUNG is optional, read as JSON, and anything else in it turns the readings off without a word of it logged', () => {
  const take = '0123456789abcdef';
  assert.equal(readConfig({ JAM_SUNG: '' }).JAM_SUNG, undefined);
  assert.deepEqual(readConfig({ JAM_SUNG: `{"${take}":[[10,42.5]]}` }).JAM_SUNG, { [take]: [[10, 42.5]] });
  for (const bad of ['secret words', '{"secret":[[1,2]]}', `{"${take}":[["secret",2]]}`]) {
    assertDisabled({ JAM_SUNG: bad }, 'JAM_SUNG');
    assert.ok(!JSON.stringify(readWithWarnings({ JAM_SUNG: bad }).warnings).includes('secret'));
  }
});

test('DISCOBISCUITS_API_KEY is optional, never logged, and a key with spaces or too short turns pre-fill off', () => {
  assert.equal(readConfig({}).DISCOBISCUITS_API_KEY, undefined);
  assert.equal(readConfig({ DISCOBISCUITS_API_KEY: '' }).DISCOBISCUITS_API_KEY, undefined);
  const key = 'dbk_live.0123456789abcdefABCDEF';
  assert.equal(readConfig({ DISCOBISCUITS_API_KEY: key }).DISCOBISCUITS_API_KEY, key);
  assertDisabled({ DISCOBISCUITS_API_KEY: 'has a space in it 0123' }, 'DISCOBISCUITS_API_KEY');
  assertDisabled({ DISCOBISCUITS_API_KEY: 'short' }, 'DISCOBISCUITS_API_KEY');
  const { warnings } = readWithWarnings({ DISCOBISCUITS_API_KEY: 'has a space in it 0123' });
  assert.ok(!JSON.stringify(warnings).includes('has a space'), 'the warning carries the key');
});
