// One store, immutable updates. Modules subscribe only to the keys they read.
(function () {
  let state = Object.freeze({ show: -1, song: null, year: null, playing: false, cursor: 0, named: -1 });
  const subs = new Set();

  function set(patch, source) {
    const changed = Object.keys(patch).filter((k) => state[k] !== patch[k]);
    if (!changed.length) return;
    state = Object.freeze({ ...state, ...patch });
    for (const s of [...subs]) {
      if (s.keys.some((k) => changed.includes(k))) s.fn(state, changed, source);
    }
  }
  function subscribe(keys, fn) {
    const s = { keys, fn };
    subs.add(s);
    return () => subs.delete(s);
  }
  HUB.store = Object.freeze({ get: () => state, set, subscribe });
})();
