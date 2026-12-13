// Caps how many distinct players (device-key hashes) one client address can have within a
// scope - the whole run for the Sixer Card, one night for Tonight's Five - since there are
// no accounts and nothing else stops one visitor from submitting many differently-named
// entries. In-memory, same lifetime as the process, like `rate-limit.js`'s sliding window:
// no new persisted data, no new PII.
const NOTHING_TO_RELEASE = () => {};

export function createIpPlayerCap({ max = 4 } = {}) {
  const seen = new Map(); // `${ip}\n${scope}` -> Set of key hashes holding a slot there

  const groupKey = (ip, scope) => `${ip}\n${scope}`;

  return Object.freeze({
    // Claims a slot for `keyHash` in the same tick as the check, so parallel requests can't
    // all pass it. Returns null when `keyHash` is a NEW player that would push the count
    // past `max`; otherwise a `release` to call if the save then fails, so only successful
    // saves keep their slot. An already-counted key (a resubmit or name change) is never
    // refused, and releasing it is a no-op.
    reserve(ip, scope, keyHash) {
      const key = groupKey(ip, scope);
      const players = seen.get(key) ?? new Set();
      if (players.has(keyHash)) return NOTHING_TO_RELEASE;
      if (players.size >= max) return null;
      seen.set(key, players.add(keyHash));
      return () => {
        players.delete(keyHash);
        if (!players.size && seen.get(key) === players) seen.delete(key);
      };
    },
  });
}
