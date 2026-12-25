// Join the source files into one page: dist/the-long-segue.html (plus dist/data.json from export.py).
// Usage: node build.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVersion, commitSha, versionHtml } from './build-version.mjs';
import { discoverViews } from './build-views.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const src = (p) => readFileSync(join(root, 'src', p), 'utf8');

const CSS = ['styles/tokens.css', 'styles/base.css', 'styles/deck.css', 'styles/player.css', 'styles/home.css', 'styles/modules.css', 'styles/set-one.css', 'styles/set-two.css', 'styles/top-songs-film.css', 'styles/in-the-band.css', 'styles/encore.css', 'styles/feedback.css', 'styles/sixer.css', 'styles/pwa.css'];
const JS = [
  'core/util.js', 'core/motion.js', 'core/store.js', 'core/registry.js', 'core/clock.js', 'core/tip.js', 'core/glossary.js', 'core/marks.js', 'core/drum-jam.js', 'core/data.js', 'core/paste-dates.js', 'core/attended.js',
  'core/records.js', 'core/lineup.js', 'core/eras.js', 'core/similar.js', 'core/set-stats.js', 'core/rarity.js', 'core/all-timers.js', 'core/guests.js', 'core/teases.js', 'core/fingerprints.js', 'core/derived.js', 'core/default-night.js', 'core/scramble.js', 'core/mark.js', 'core/night-badge.js', 'core/song-disc.js', 'core/fingerprint-card.js', 'core/tree-rings.js', 'core/router.js', 'core/changelog.js', 'core/dictionary.js', 'core/visits.js', 'vendor/goatcounter-count.js', 'core/player.js',
  'core/search.js', 'core/jump-menu.js', 'core/deck.js', 'core/player-bar.js', 'core/preview.js', 'core/feedback.js', 'core/share-picture.js', 'core/pwa.js',
  'core/upcoming.js', 'core/home-games.js', 'core/home-banner.js', 'core/home-night.js', 'core/home-strip-paint.js', 'core/home-strip.js', 'core/home.js',
  // Every view and its helpers, found in src/modules/ by build-views.mjs. Tile order comes from each view's own `order`.
  ...discoverViews(join(root, 'src')).scripts,
  'core/attract.js',
  'core/hub.js',
];

// The repo's GitHub issue templates are the one source for what the in-page
// "Report on GitHub" links prefill, so the two cannot drift apart.
const ISSUE_TEMPLATES = ['data-correction.md', 'bug.md'];
const PLACEHOLDER = '/*@ISSUE_TEMPLATES*/[]';
// The Follow the Tour basemap, built once by make-basemap.mjs and committed, is inlined here so
// the published page asks no map or tile host for anything.
const BASEMAP = '/*@BASEMAP*/null';
// The jam Follow the Tour runs on, measured once by analyse_jam.py and committed, is inlined
// here so the page ships its beat grid instead of asking anyone for it.
const JAM = '/*@JAM*/null';
// The hand-written CHANGELOG.md, in fans' words, inlined here so the "Release notes" page ships
// with the page instead of asking anyone for it.
const CHANGELOG = '/*@CHANGELOG*/[]';
// Every show's Eras of look-alikes, worked out once by make-constellation.mjs and committed, is inlined
// here so the page ships it rather than working out a layout that takes seconds.
const CONSTELLATION = '/*@CONSTELLATION*/null';

// constellation.json: per piece of the mark, the show keys in the order of that piece's places.
function constellation() {
  let kept;
  try {
    kept = JSON.parse(readFileSync(join(root, 'src', 'constellation.json'), 'utf8'));
  } catch (err) {
    throw new Error(`src/constellation.json could not be read: ${err.message}`);
  }
  if (!kept || !Array.isArray(kept.pieces) || kept.pieces.length !== 3 || !kept.pieces.every((p) => Array.isArray(p) && p.every((k) => typeof k === 'string'))) {
    throw new Error('src/constellation.json does not hold three pieces of show keys');
  }
  return JSON.stringify(kept);
}

function jamGrid() {
  const file = join(root, 'src', 'jam.json');
  let jam;
  try {
    jam = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`src/jam.json could not be read: ${err.message}`);
  }
  if (!jam || !Array.isArray(jam.beats) || jam.beats.length < 2) throw new Error('src/jam.json holds fewer than two beats');
  if (!(jam.secs > 0)) throw new Error('src/jam.json gives the jam no length in secs');
  return JSON.stringify(jam);
}

// CHANGELOG.md: dated sections, newest first, each a "## YYYY-MM-DD" heading followed by
// "- " items. Parsed into [{date, items}] for core/changelog.js to render.
function changelogEntries() {
  const file = join(root, '..', 'CHANGELOG.md');
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`CHANGELOG.md could not be read: ${err.message}`);
  }
  const blocks = text.split(/^## /m).slice(1);
  if (!blocks.length) throw new Error('CHANGELOG.md has no dated "## YYYY-MM-DD" sections');
  const entries = blocks.map((block) => {
    const m = /^(\d{4}-\d{2}-\d{2})\n([\s\S]*)$/.exec(block);
    if (!m) throw new Error(`CHANGELOG.md has a section that is not headed "## YYYY-MM-DD": ${block.split('\n', 1)[0]}`);
    const [, date, body] = m;
    if (Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
      throw new Error(`CHANGELOG.md has a section headed with a date that does not exist: ${date}`);
    }
    const items = body.trim().split('\n').map((line) => {
      const li = /^- (.+)$/.exec(line.trim());
      if (!li) throw new Error(`CHANGELOG.md's ${date} section has a line that is not a "- " item: ${line}`);
      return li[1];
    });
    if (!items.length) throw new Error(`CHANGELOG.md's ${date} section has no items`);
    return { date, items };
  });
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].date >= entries[i - 1].date) throw new Error(`CHANGELOG.md's dates are not strictly newest-first: ${entries[i - 1].date} then ${entries[i].date}`);
  }
  return entries;
}

function issueTemplate(file) {
  const text = readFileSync(join(root, '..', '.github', 'ISSUE_TEMPLATE', file), 'utf8');
  const parts = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!parts) throw new Error(`.github/ISSUE_TEMPLATE/${file} has no front matter`);
  const meta = Object.fromEntries(parts[1].split('\n')
    .map((line) => /^(\w+):\s*(.*)$/.exec(line))
    .filter(Boolean)
    .map(([, key, value]) => [key, value.replace(/^"(.*)"$/, '$1')]));
  const prompts = parts[2].replace(/<!--[\s\S]*?-->/g, '').trim();
  return { file, name: meta.name, about: meta.about, title: meta.title, prompts };
}

const css = CSS.map((f) => `/* ${f} */\n${src(f)}`).join('\n');
const joined = JS.map((f) => `// ---- ${f}\n${src(f)}`).join('\n');
if (!joined.includes(PLACEHOLDER)) throw new Error(`no ${PLACEHOLDER} placeholder in the scripts`);
if (!joined.includes(BASEMAP)) throw new Error(`no ${BASEMAP} placeholder in the scripts`);
if (!joined.includes(JAM)) throw new Error(`no ${JAM} placeholder in the scripts`);
if (!joined.includes(CHANGELOG)) throw new Error(`no ${CHANGELOG} placeholder in the scripts`);
if (!joined.includes(CONSTELLATION)) throw new Error(`no ${CONSTELLATION} placeholder in the scripts`);
const js = joined
  .replace(PLACEHOLDER, () => JSON.stringify(ISSUE_TEMPLATES.map(issueTemplate)))
  .replace(BASEMAP, () => src('basemap.json').trim())
  .replace(JAM, jamGrid)
  .replace(CHANGELOG, () => JSON.stringify(changelogEntries()))
  .replace(CONSTELLATION, constellation);
// Placeholders are replaced with a function so "$" sequences in the sources are kept literally.
const shell = src('shell.html');
if (!shell.includes('<!--@VERSION-->')) throw new Error('no <!--@VERSION--> placeholder in shell.html');
const version = buildVersion({ sha: commitSha(process.env, root) });
const page = shell.replace('<!--@VERSION-->', () => versionHtml(version)).replace('/*@CSS*/', () => css).replace('/*@JS*/', () => js);

const out = join(root, 'dist');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'the-long-segue.html'), page);
if (!existsSync(join(out, 'data.json'))) console.warn('dist/data.json is missing: run python3 -I export.py');
// The social preview images and the PNG icons, rendered once by og/render-og.mjs and committed; copied
// here unchanged so server/static.js's readDist serves them like any other asset.
for (const name of ['og.png', 'og-cracked.png', 'apple-touch-icon.png', 'favicon-32.png', 'icon-192.png', 'icon-512.png']) copyFileSync(join(root, 'og', name), join(out, name));
// The web app manifest and the service worker it and hub/src/core/pwa.js need: hand-written,
// committed files, copied unchanged like the icons above. Served only when the page itself
// links to them (hub/skeleton.mjs's pwaTag, pwa:true), same as every other asset here.
for (const name of ['manifest.webmanifest', 'sw.js']) copyFileSync(join(root, name), join(out, name));
console.log(`dist/the-long-segue.html ${version.label}, ${page.length.toLocaleString()} bytes from ${CSS.length} stylesheets and ${JS.length} scripts`);
