// Nights that confirm themselves (server/game/auto.js), on a stand-in source and one clock moved by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TICK, createAutoConfirm } from '../game/auto.js';
import { confirmNight, runOpen } from '../game/nights.js';
import { COLORADO, PORTLAND } from '../game/run.js';
import { createFileGameStore } from '../game/store-file.js';
import { fakeLogger } from './helpers.mjs';

const HOUR = 3600_000;
const [N1, N2, N3] = PORTLAND.nights;
const songs = (n, from = 'Song') => Array.from({ length: n }, (_, k) => `${from} ${k + 1}`);
const posted = (sets, encore = []) => ({ ok: true, sure: true, text: 'x', slug: 's', read: { sets, encore, segues: 1, unknown: [] } });
const NONE = { ok: false, reason: 'not-posted', detail: '' };

async function play(run) {
  const dir = await mkdtemp(join(tmpdir(), 'game-auto-')), clock = { at: 0 }, answers = {}, asked = [], logger = fakeLogger();
  const store = createFileGameStore({ dir, now: () => new Date(clock.at) });
  const source = { night: async (date) => { asked.push(date); return answers[date] || NONE; } };
  const make = () => createAutoConfirm({ store, source, logger, now: () => clock.at });
  let auto = make();
  // Move the clock to `hours` after night i's start, ticking on the way as the server does.
  const until = async (i, hours) => {
    const to = Date.parse(PORTLAND.starts[i]) + hours * HOUR;
    if (!clock.at) clock.at = Date.parse(PORTLAND.starts[0]) - HOUR;
    while (clock.at < to) { clock.at = Math.min(to, clock.at + TICK); await auto.tick(); }
  };
  const night = async (date) => (await store.nights(PORTLAND.id)).find((n) => n.night === date) || null;
  try { await run({ clock, answers, asked, logger, store, until, night, restart: () => { auto = make(); }, auto: () => auto }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('a finished setlist confirms itself once the show is long over and it has stopped changing', async () => {
  await play(async ({ answers, asked, until, night, logger }) => {
    answers[N1] = posted([songs(6)]);
    await until(0, 4);
    assert.deepEqual(asked, [], 'asked during the show');
    await until(0, 5.5);
    assert.equal(await night(N1), null, 'took a setlist with no encore at half past one');
    answers[N1] = posted([songs(6), songs(5, 'Two')], ['Bye']);
    await until(0, 6);
    assert.equal(await night(N1), null, 'took one that had just changed');
    await until(0, 6.5);
    const got = await night(N1);
    assert.deepEqual([got.auto, got.sets.length, got.encore], [true, 2, ['Bye']]);
    assert.ok(logger.lines.some((l) => l.message === 'night confirmed by itself'));
  });
});

test('one with no encore is taken the next morning, and a stub never', async () => {
  await play(async ({ answers, until, night }) => {
    answers[N1] = posted([songs(4)]);
    await until(0, 16);
    assert.equal(await night(N1), null);
    answers[N1] = posted([songs(9)]);
    await until(0, 17);
    assert.equal((await night(N1)).sets[0].length, 9);
  });
});

test('a correction at the source is followed for two days; a person’s confirm is never touched', async () => {
  await play(async ({ clock, answers, until, night, store }) => {
    answers[N1] = posted([songs(9)], ['Bye']);
    await until(0, 8);
    answers[N1] = posted([songs(9)], ['Bye', 'Bye Again']);
    await until(0, 11);
    assert.deepEqual((await night(N1)).encore, ['Bye', 'Bye Again']);
    answers[N1] = posted([['Oops']]);
    await until(0, 20);
    assert.equal((await night(N1)).encore.length, 2, 'a setlist wiped at the source was followed');
    await confirmNight(store, PORTLAND, { night: N1, text: '', sets: [['By Hand']], encore: [], segues: 0 }, clock.at);
    answers[N1] = posted([songs(12)], ['Bye']);
    await until(0, 30);
    assert.deepEqual((await night(N1)).sets, [['By Hand']]);
  });
});

test('Portland’s three nights confirm themselves and open Colorado, whose prices then stay put', async () => {
  await play(async ({ clock, answers, until, store }) => {
    for (const [i, date] of [N1, N2, N3].entries()) {
      answers[date] = posted([songs(9, `N${i}`)], ['Bye']);
      assert.equal(await runOpen(store, COLORADO, clock.at || Date.parse(PORTLAND.starts[0])), false);
      await until(i, i === 2 ? 7.5 : 6.5);
    }
    assert.equal(await runOpen(store, COLORADO, clock.at), true);
    answers[N3] = posted([songs(10, 'N2')], ['Bye']);
    await until(2, 10);
    const last = (await store.nights(PORTLAND.id))[2];
    assert.deepEqual([last.sets[0].length, last.counted.sets[0].length], [10, 9]);
  });
});

test('a half-entered last night never opens Colorado; the whole setlist does, and is what counts', async () => {
  await play(async ({ clock, answers, until, night, store }) => {
    answers[N1] = posted([songs(9, 'A')], ['Bye']);
    answers[N2] = posted([songs(9, 'B')], ['Bye']);
    answers[N3] = posted([songs(5, 'C')]);
    await until(2, 20);
    assert.equal(await night(N3), null);
    assert.equal(await runOpen(store, COLORADO, clock.at), false);
    answers[N3] = posted([songs(5, 'C'), songs(6, 'D')], ['Bye']);
    await until(2, 25);
    assert.equal((await night(N3)).counted.sets.length, 2);
    assert.equal(await runOpen(store, COLORADO, clock.at), true);
  });
});

test('a last night that is never finished is still taken, and counted, shortly before Colorado opens', async () => {
  await play(async ({ answers, until, night }) => {
    for (const date of [N1, N2]) answers[date] = posted([songs(9)], ['Bye']);
    answers[N3] = posted([songs(9, 'C')]);
    const opens = (Date.parse(COLORADO.opensAt) - Date.parse(PORTLAND.starts[2])) / HOUR;
    await until(2, opens - 3.2);
    assert.equal(await night(N3), null);
    await until(2, opens - 0.1);
    assert.equal((await night(N3)).counted.sets[0].length, 9);
  });
});

test('a restart only waits again; an unsure show is left; a night still missing after 18 hours is warned of once; asking slows after a day', async () => {
  await play(async ({ answers, asked, until, night, restart, logger }) => {
    answers[N1] = posted([songs(9)], ['Bye']);
    await until(0, 4.9);
    restart();
    await until(0, 5.4);
    assert.equal(await night(N1), null);
    await until(0, 6);
    assert.ok(await night(N1));
    answers[N2] = { ...posted([songs(9)], ['Bye']), sure: false };
    await until(1, 24);
    assert.equal(await night(N2), null);
    assert.equal(logger.lines.filter((l) => l.message === 'night still has no setlist').length, 1);
    asked.length = 0;
    await until(1, 34);
    assert.ok(asked.filter((d) => d === N2).length <= 11, `${asked.filter((d) => d === N2).length} asks in ten hours`);
  });
});

test('the check says whether the source still answers and agrees with the newest night', async () => {
  await play(async ({ clock, answers, store, logger, auto }) => {
    clock.at = Date.parse(PORTLAND.starts[0]);
    await auto().check();
    await confirmNight(store, PORTLAND, { night: N1, text: '', sets: [songs(9)], encore: ['Bye'], segues: 1 }, clock.at);
    await auto().check();
    answers[N1] = posted([songs(9)], ['Bye']);
    await auto().check();
    assert.deepEqual(logger.lines.map((l) => [l.level, l.message]), [['info', 'setlist source not checked: no night confirmed yet'], ['warn', 'setlist source check failed'], ['info', 'setlist source checked']]);
    assert.equal(logger.lines[2].fields.agrees, true);
  });
});

test('with no source or no store there is nothing to run', () => {
  assert.equal(createAutoConfirm({ store: null, source: {}, logger: fakeLogger() }), null);
  assert.equal(createAutoConfirm({ store: {}, source: null, logger: fakeLogger() }), null);
});
