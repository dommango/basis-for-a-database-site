// The game in a local file: the development and test fallback when DATABASE_URL is unset,
// like the feedback file store beside it. Never used in production (server/index.js refuses
// it there).
//
// One append-only file of newline-delimited JSON: a `card` line per Sixer Card save, a `night`
// line per confirmed setlist and a `five` line per Tonight's Five save. Reading folds them into
// the newest of each (a card per run and device key, a night per run and date, a five per run,
// night and device key). Nothing is rewritten in place.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NameTakenError } from './store-errors.js';
import { playerOf } from './player.js';

const FILE = 'game.ndjson';

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const byAge = (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);
const byNight = (a, b) => (a.night < b.night ? -1 : a.night > b.night ? 1 : 0);
const publicCard = ({ keyHash: _hidden, run: _run, ...card }) => card;
const ownFive = ({ keyHash: _hidden, run: _run, ...five }) => five;
const publicFive = (five) => ({ ...ownFive(five), player: playerOf(five.keyHash) });
const publicNight = ({ run: _run, ...night }) => night;

const IDS = Object.freeze({
  card: (c) => `${c.run}\n${c.keyHash}`,
  night: (n) => `${n.run}\n${n.night}`,
  five: (f) => `${f.run}\n${f.night}\n${f.keyHash}`,
});

function fold(lines) {
  const kept = { card: new Map(), night: new Map(), five: new Map() };
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; } // a torn last line from a crash
    const id = IDS[entry.event];
    if (!id) continue;
    const item = entry[entry.event], key = id(item), before = kept[entry.event].get(key);
    kept[entry.event].set(key, before?.createdAt ? { ...item, createdAt: before.createdAt } : item);
  }
  return { cards: [...kept.card.values()], nights: [...kept.night.values()], fives: [...kept.five.values()] };
}

export function createFileGameStore({ dir, now = () => new Date() }) {
  const path = join(dir, FILE);
  // Saves run one after another, so the name check and the append it guards never interleave.
  let queue = Promise.resolve();
  const serial = (fn) => {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  };

  async function all() {
    try {
      return fold((await readFile(path, 'utf8')).split('\n'));
    } catch (error) {
      if (error.code === 'ENOENT') return fold([]);
      throw error;
    }
  }
  const inRun = async (run, kind) => (await all())[kind].filter((x) => x.run === run);
  const settled = async (run, kind) => {
    await queue;
    return inRun(run, kind);
  };
  const append = async (event, item) => {
    await mkdir(dir, { recursive: true });
    await appendFile(path, `${JSON.stringify({ event, [event]: item })}\n`, 'utf8');
  };
  // Someone else (another device key) already plays under this name somewhere in the run.
  const taken = (state, run, fields) => [...state.cards, ...state.fives]
    .some((x) => x.run === run && x.keyHash !== fields.keyHash && sameName(x.name, fields.name));

  return Object.freeze({
    kind: 'file',
    path,

    save(run, fields) {
      return serial(async () => {
        const state = await all();
        if (taken(state, run, fields)) throw new NameTakenError(fields.name);
        const at = now().toISOString();
        const before = state.cards.find((c) => c.run === run && c.keyHash === fields.keyHash);
        const card = { ...fields, run, createdAt: before ? before.createdAt : at, updatedAt: at };
        await append('card', card);
        return publicCard(card);
      });
    },

    async mine(run, keyHash) {
      const card = (await settled(run, 'cards')).find((c) => c.keyHash === keyHash);
      return card ? publicCard(card) : null;
    },

    // Oldest first: the order they came in.
    async list(run) {
      return (await settled(run, 'cards')).sort(byAge).map(publicCard);
    },

    async count(run) {
      return (await settled(run, 'cards')).length;
    },

    // A night's confirmed setlist, entered again to correct it.
    saveNight(run, fields) {
      return serial(async () => {
        const night = { ...fields, run, confirmedAt: now().toISOString() };
        await append('night', night);
        return publicNight(night);
      });
    },

    async nights(run) {
      return (await settled(run, 'nights')).sort(byNight).map(publicNight);
    },

    saveFive(run, fields) {
      return serial(async () => {
        const state = await all();
        if (taken(state, run, fields)) throw new NameTakenError(fields.name);
        const at = now().toISOString();
        const before = state.fives.find((f) => f.run === run && f.night === fields.night && f.keyHash === fields.keyHash);
        const five = { ...fields, run, createdAt: before ? before.createdAt : at, updatedAt: at };
        await append('five', five);
        return ownFive(five);
      });
    },

    async myFives(run, keyHash) {
      return (await settled(run, 'fives')).filter((f) => f.keyHash === keyHash).sort(byNight).map(ownFive);
    },

    // By night, and within a night the order they came in.
    async fives(run) {
      return (await settled(run, 'fives')).sort((a, b) => byNight(a, b) || byAge(a, b)).map(publicFive);
    },

    async fiveCounts(run) {
      const counts = {};
      for (const f of await settled(run, 'fives')) counts[f.night] = (counts[f.night] || 0) + 1;
      return counts;
    },
  });
}
