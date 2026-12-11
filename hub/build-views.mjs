// The views, found by reading src/modules/ rather than kept in a list by hand.
//
// Every .js file in src/modules/ is joined into the page. A file that calls HUB.register is a
// view; any other file is a helper that sets HUB.<name> for a view (or another helper) to use.
// A file is placed after every file that sets a HUB.<name> it reads, so a helper always loads
// before the files that use it; otherwise files keep alphabetical order.
//
// build.mjs joins `scripts` into the page; tests/acceptance.mjs reads `views` so that every
// view found here is opened, drawn and has its Try buttons pressed, with no list kept in the tests.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const MODULES = 'modules';
const ID = /^[a-z]+(?:-[a-z]+)*$/;
const REGISTER = /HUB\.register\(/g;
const REGISTER_ID = /HUB\.register\(\s*\{[\s\S]*?\bid:\s*'([^']*)'/;
const SETS = /HUB\.(\w+)\s*=(?!=)/g;
const READS = /HUB\.(\w+)/g;
const UNPACKS = /\{([^{}]*)\}\s*=\s*HUB\b(?!\.)/g;

function viewId(file, text) {
  const calls = text.match(REGISTER)?.length || 0;
  if (calls === 0) return null;
  if (calls > 1) throw new Error(`${MODULES}/${file} calls HUB.register ${calls} times: one view per file`);
  const m = REGISTER_ID.exec(text);
  if (!m || !ID.test(m[1])) throw new Error(`${MODULES}/${file} registers a view without an id of lowercase words joined by hyphens`);
  return m[1];
}

function reads(text) {
  const named = [...text.matchAll(READS)].map((m) => m[1]);
  const unpacked = [...text.matchAll(UNPACKS)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/[\s:=]/)[0]).filter(Boolean));
  return new Set([...named, ...unpacked]);
}

function readModules(dir) {
  return readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((file) => {
    const text = readFileSync(join(dir, file), 'utf8');
    return { file, id: viewId(file, text), sets: [...new Set([...text.matchAll(SETS)].map((m) => m[1]))], reads: reads(text) };
  });
}

// Which file sets each HUB.<name>; two files setting the same name would overwrite one another.
function setters(mods) {
  const by = new Map();
  for (const m of mods) {
    for (const name of m.sets) {
      if (by.has(name)) throw new Error(`HUB.${name} is set by both ${MODULES}/${by.get(name)} and ${MODULES}/${m.file}`);
      by.set(name, m.file);
    }
  }
  return by;
}

// Kahn's sort: each round takes the alphabetically first file whose every needed file is placed.
function loadOrder(mods) {
  const by = setters(mods);
  const needs = new Map(mods.map((m) => [m.file, new Set([...m.reads].map((n) => by.get(n)).filter((f) => f && f !== m.file))]));
  let placed = [], left = mods.map((m) => m.file);
  while (left.length) {
    const next = left.find((f) => [...needs.get(f)].every((d) => placed.includes(d)));
    if (!next) throw new Error(`these files in ${MODULES}/ each need another of them loaded first: ${left.join(', ')}`);
    placed = [...placed, next];
    left = left.filter((f) => f !== next);
  }
  return placed;
}

export function discoverViews(srcDir) {
  const mods = readModules(join(srcDir, MODULES));
  const views = mods.filter((m) => m.id).map((m) => Object.freeze({ id: m.id, file: `${MODULES}/${m.file}` }));
  const dup = views.find((v, i) => views.findIndex((w) => w.id === v.id) !== i);
  if (dup) throw new Error(`two files in ${MODULES}/ register the view id ${dup.id}`);
  if (!views.length) throw new Error(`no file in ${MODULES}/ calls HUB.register`);
  return Object.freeze({ views: Object.freeze(views), scripts: Object.freeze(loadOrder(mods).map((f) => `${MODULES}/${f}`)) });
}
