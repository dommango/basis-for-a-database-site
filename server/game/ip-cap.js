// Caps how many distinct players (device-key hashes) one client address can have within a
// scope - the whole run for the Sixer Card, one night for Tonight's Five, one day for Name
// That Jam - since there are no accounts and nothing else stops one visitor from submitting
// many differently-named entries. In-memory, same lifetime as the process, like `rate-limit.js`'s sliding window:
// no new persisted data, no new PII.
export function createIpPlayerCap({ max = 4 } = {}) {
  // `${ip}\n${scope}` -> Map of key hash -> { pending, committed } for each key holding a slot
  const seen = new Map();

  const groupKey = (ip, scope) => `${ip}\n${scope}`;

  return Object.freeze({
    // Claims a slot for `keyHash` in the same tick as the check, so parallel requests can't
    // all pass it. False when `keyHash` is a NEW player that would push the count past
    // `max`; an already-holding key (a resubmit or name change) is never refused. Every
    // true is followed by exactly one `commit` (the save worked) or `release` (it failed).
    reserve(ip, scope, keyHash) {
      const key = groupKey(ip, scope);
      const players = seen.get(key) ?? new Map();
      const held = players.get(keyHash);
      if (held) {
        players.set(keyHash, { ...held, pending: held.pending + 1 });
        return true;
      }
      if (players.size >= max) return false;
      seen.set(key, players.set(keyHash, { pending: 1, committed: false }));
      return true;
    },

    // A save for `keyHash` succeeded: it keeps its slot for good.
    commit(ip, scope, keyHash) {
      const players = seen.get(groupKey(ip, scope));
      const held = players.get(keyHash);
      players.set(keyHash, { pending: held.pending - 1, committed: true });
    },

    // A save for `keyHash` failed: it gives the slot back once no other request for it is in
    // flight, unless a save for it has already succeeded.
    release(ip, scope, keyHash) {
      const key = groupKey(ip, scope);
      const players = seen.get(key);
      const held = players.get(keyHash);
      const pending = held.pending - 1;
      if (pending || held.committed) {
        players.set(keyHash, { ...held, pending });
        return;
      }
      players.delete(keyHash);
      if (!players.size) seen.delete(key);
    },
  });
}
