// build-views.mjs finds every view in src/modules/ and loads each helper before the files that read it.
// Usage: node --test tests/build-views.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverViews } from '../build-views.mjs';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');

// A src/ holding only src/modules/ with these files ({ name: text }), discovered and cleaned up.
function discover(files) {
  const dir = mkdtempSync(join(tmpdir(), 'views-'));
  try {
    mkdirSync(join(dir, 'modules'));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'modules', name), text);
    return discoverViews(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const view = (id, extra = '') => `(function () {\n  ${extra}\n  HUB.register({ id: '${id}', title: 'T' });\n})();\n`;

test('every view in the repo is found, once, with its file', () => {
  const { views, scripts } = discoverViews(join(hub, 'src'));
  assert.ok(views.length >= 14, `only ${views.length} views`);
  assert.equal(new Set(views.map((v) => v.id)).size, views.length);
  assert.deepEqual(views.find((v) => v.id === 'top-songs'), { id: 'top-songs', file: 'modules/top-songs.js' });
  for (const v of views) assert.ok(scripts.includes(v.file), v.file);
});

test('a helper loads before every file that reads what it sets', () => {
  const { scripts } = discoverViews(join(hub, 'src'));
  const at = (f) => scripts.indexOf(`modules/${f}.js`);
  assert.ok(at('every-show-solid') < at('every-show-3d'));
  assert.ok(at('follow-the-tour-map') < at('follow-the-tour-camera'));
  assert.ok(at('biscuits-cracked-slice') < at('biscuits-cracked-mixer'));
  assert.ok(at('every-show-3d') < at('every-show'));
});

test('a new view file is picked up with no list to edit, and its helper loads first', () => {
  const { views, scripts } = discover({
    'zz-new.js': view('new-view', 'const H = HUB.aaHelper;'),
    'aa-other.js': view('other-view'),
    'zz-new-helper.js': '(function () { HUB.aaHelper = {}; })();',
  });
  assert.deepEqual(views.map((v) => v.id), ['other-view', 'new-view']);
  assert.deepEqual(scripts, ['modules/aa-other.js', 'modules/zz-new-helper.js', 'modules/zz-new.js']);
});

test('a helper read by unpacking HUB still loads first', () => {
  const { scripts } = discover({ 'a.js': view('a-view', 'const { bHelper } = HUB;'), 'b.js': '(function () { HUB.bHelper = 1; })();' });
  assert.deepEqual(scripts, ['modules/b.js', 'modules/a.js']);
});

test('discovery refuses what would break the page', () => {
  assert.throws(() => discover({ 'a.js': view('a') + view('b') }), /calls HUB.register 2 times/);
  assert.throws(() => discover({ 'a.js': view('Bad_Id') }), /without an id/);
  assert.throws(() => discover({ 'a.js': view('same'), 'b.js': view('same') }), /register the view id same/);
  assert.throws(() => discover({ 'a.js': 'HUB.x = 1;', 'b.js': 'HUB.x = 2;' + view('b') }), /HUB.x is set by both/);
  assert.throws(() => discover({ 'a.js': 'HUB.a = HUB.b;' + view('a'), 'b.js': 'HUB.b = HUB.a;' }), /each need another of them/);
  assert.throws(() => discover({ 'a.js': 'HUB.a = 1;' }), /no file in modules\/ calls HUB.register/);
});
