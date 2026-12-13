// Caps how many distinct players (device-key hashes) one client address can have within a
// scope - the whole run for the Sixer Card, one night for Tonight's Five - since there are
// no accounts and nothing else stops one visitor from submitting many differently-named
// entries. In-memory, same lifetime as the process, like `rate-limit.js`'s sliding window:
// no new persisted data, no new PII.
export function createIpPlayerCap({ max = 4 } = {}) {
  const seen = new Map(); // `${ip}\n${scope}` -> Set of key hashes that have saved there

  const groupKey = (ip, scope) => `${ip}\n${scope}`;

  return Object.freeze({
    // True when `keyHash` is a NEW player for this address and scope that would push the
    // count past `max`. An already-counted key (a resubmit or name change) is never refused.
    wouldExceed(ip, scope, keyHash) {
      const players = seen.get(groupKey(ip, scope));
      if (!players || players.has(keyHash)) return false;
      return players.size >= max;
    },

    // Call only after the save actually succeeds - the cap counts successful saves, not
    // attempts.
    record(ip, scope, keyHash) {
      const key = groupKey(ip, scope);
      let players = seen.get(key);
      if (!players) seen.set(key, (players = new Set()));
      players.add(keyHash);
    },
  });
}
