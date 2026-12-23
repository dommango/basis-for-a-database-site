// Where archive.org keeps the tape of each Call the Jam day being played: the server and folder of its item, looked up
// here and kept in memory, so a player's page need not wait on archive.org's own answer (up to 9.8 s on 2026-12-23).
// No audio passes through here, only those two strings, and the page checks them (name-that-jam-server.js).
//
// Only the days open somewhere on Earth (openDays) are ever looked up, kept or told: tick() drops a day once it closes and
// asks for nothing about one that has not opened, and at() checks the clock again before it answers. An item can move, so
// each is looked up afresh every REFRESH_MS, and one not confirmed for KEEP_MS is no longer told. A player's request never
// sets off a lookup. What went wrong is logged by its day's number and which host it was, never the item.
import { z } from 'zod';
import { jamGame } from './jam.js';

const RELISTEN = 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/';
const METADATA = 'https://archive.org/metadata/';
export const TICK_MS = 30_000;            // how often to call tick()
export const REFRESH_MS = 10 * 60_000;
export const RETRY_MS = 60_000;           // after a lookup that failed
export const KEEP_MS = 30 * 60_000;
const TIMEOUT_MS = 45_000;                // archive.org can take over ten seconds

const recordings = z.object({ sources: z.array(z.object({ id: z.unknown(),
  sets: z.array(z.object({ tracks: z.array(z.object({ mp3_url: z.string().nullish() })) })).default([]) })) });
const location = z.object({
  server: z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.archive\.org$/),
  dir: z.string().regex(/^\/[A-Za-z0-9._/-]+$/),
});

class Miss extends Error {}

// { tick(), at(day), stop() } over `takeOf`, a day -> its take, whose `tape` is the { date, source } of its recording (jam.js).
export function createJamTape({ takeOf, logger, fetch = globalThis.fetch, now = () => Date.now() }) {
  const days = new Map();   // day -> { item, found: { server, dir } or null, foundAt, dueAt, busy, failed }

  const stopping = new AbortController();

  async function ask(host, url, schema) {
    const ctl = new AbortController(), end = () => ctl.abort(), timer = setTimeout(end, TIMEOUT_MS);
    stopping.signal.addEventListener('abort', end);
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' }, signal: ctl.signal });
      if (res.ok) return schema.parse(await res.json());
    } catch { /* said below, without the address or what came back */ } finally {
      clearTimeout(timer);
      stopping.signal.removeEventListener('abort', end);
    }
    throw new Miss(`no usable answer from ${host}`);
  }

  // The archive.org item of a day's recording, from relisten as the page reads it.
  async function itemOf({ date, source }) {
    const { sources } = await ask('api.relisten.net', RELISTEN + date, recordings);
    const tracks = (sources.find((s) => s.id === source)?.sets || []).flatMap((set) => set.tracks);
    const item = tracks.map((t) => /^https:\/\/archive\.org\/download\/([A-Za-z0-9._-]+)\//.exec(t.mp3_url || '')?.[1]).find(Boolean);
    if (!item) throw new Miss('no recording on archive.org');
    return item;
  }

  async function lookUp(day, was) {
    const save = (next) => { if (days.has(day)) days.set(day, { ...days.get(day), ...next }); };
    try {
      const item = was.item || await itemOf(takeOf(day).tape);
      save({ item });
      const { server, dir } = await ask('archive.org', METADATA + item, location);
      save({ found: Object.freeze({ server, dir }), foundAt: now(), dueAt: now() + REFRESH_MS, busy: false, failed: false });
    } catch (error) {
      if (!was.failed && !stopping.signal.aborted) logger.warn('the day’s tape could not be located', { day, why: error instanceof Miss ? error.message : 'unexpected error' });
      save({ dueAt: now() + RETRY_MS, busy: false, failed: true });
    }
  }

  const isOpen = (day) => { const { from, to } = jamGame.openDays(now()); return day >= from && day <= to; };

  // Look up every open day that is due, and let go of the closed ones. Resolves once those lookups are over.
  async function tick() {
    for (const day of days.keys()) if (!isOpen(day)) days.delete(day);
    const { from, to } = jamGame.openDays(now());
    const due = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((day) => {
      const kept = days.get(day);
      return (!kept || (!kept.busy && now() >= kept.dueAt)) && takeOf(day)?.tape;
    });
    await Promise.all(due.map((day) => {
      const was = days.get(day) || { item: null, found: null, foundAt: 0, dueAt: 0, failed: false };
      days.set(day, { ...was, busy: true });
      return lookUp(day, was);
    }));
  }

  // An open day's { server, dir }, or null: the same for a day that is not open as for one with nothing to tell.
  function at(day) {
    const kept = isOpen(day) ? days.get(day) : null;
    return kept?.found && now() - kept.foundAt < KEEP_MS ? kept.found : null;
  }

  // Give up every lookup still out, for a server shutting down.
  function stop() {
    stopping.abort();
  }

  return Object.freeze({ tick, at, stop });
}
