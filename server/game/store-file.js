// Sixer Cards in a local file: the development and test fallback when DATABASE_URL is
// unset, like the feedback file store beside it. Never used in production
// (server/index.js refuses it there).
//
// One append-only file of newline-delimited JSON, a `card` line per save. Reading folds
// them into the newest card per run and device key. Nothing is rewritten in place.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NameTakenError } from './store-errors.js';

const FILE = 'game-cards.ndjson';

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const publicCard = ({ keyHash: _hidden, run: _run, ...card }) => card;

function fold(lines) {
  const cards = new Map();
  for (const line of lines) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; } // a torn last line from a crash
    if (entry.event !== 'card') continue;
    const id = `${entry.card.run}\n${entry.card.keyHash}`;
    const before = cards.get(id);
    cards.set(id, before ? { ...entry.card, createdAt: before.createdAt } : entry.card);
  }
  return [...cards.values()];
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
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  const inRun = async (run) => (await all()).filter((c) => c.run === run);

  return Object.freeze({
    kind: 'file',
    path,

    save(run, fields) {
      return serial(async () => {
        const cards = await inRun(run);
        if (cards.some((c) => c.keyHash !== fields.keyHash && sameName(c.name, fields.name))) throw new NameTakenError(fields.name);
        const at = now().toISOString();
        const before = cards.find((c) => c.keyHash === fields.keyHash);
        const card = { ...fields, run, createdAt: before ? before.createdAt : at, updatedAt: at };
        await mkdir(dir, { recursive: true });
        await appendFile(path, `${JSON.stringify({ event: 'card', card })}\n`, 'utf8');
        return publicCard(card);
      });
    },

    async mine(run, keyHash) {
      await queue;
      const card = (await inRun(run)).find((c) => c.keyHash === keyHash);
      return card ? publicCard(card) : null;
    },

    // Oldest first: the order they came in.
    async list(run) {
      await queue;
      return (await inRun(run))
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
        .map(publicCard);
    },

    async count(run) {
      await queue;
      return (await inRun(run)).length;
    },
  });
}
