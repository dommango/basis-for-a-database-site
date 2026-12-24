// What Call the Jam's result (name-that-jam-board.js) and its boards' own screen (jam-boards.js) share: this device's
// key for the game (long-segue:jam-key; the server keeps only a hash of it), what is kept of the reader's place on the
// boards (long-segue:jam-board: the name, public player id and day their last game went up under, and whether the next
// goes up by itself), a day's board as the page's own server gives it, and how a row is drawn.
(function () {
  const { el } = HUB;
  const URL_BASE = '/api/game/jam';
  const KEY = 'jam-key';
  const KEPT = 'jam-board';
  const UNREACHABLE = 'The board can’t be reached right now. Your own games and streak are still kept in this browser.';

  // The key, or null before this device's first save; `makeKey` makes one if there is none.
  const key = () => HUB.storage.get(KEY);
  function makeKey() {
    if (!key()) HUB.storage.set(KEY, HUB.sixerApi.makeKey());
    return key();
  }

  // Take on the key of a player moved here from another device (move-jam.js).
  const setKey = (moved) => HUB.storage.set(KEY, moved);

  // What is kept of the reader's place, from its stored text.
  function readKept(stored) {
    let k = null;
    try { k = JSON.parse(stored || 'null'); } catch (e) { k = null; }
    const text = (x) => (typeof x === 'string' ? x : '');
    // auto: true or false as the reader last chose, null where they have never been asked.
    return Object.freeze({ name: text(k && k.name), player: text(k && k.player), day: k && Number.isInteger(k.day) ? k.day : null, auto: k && typeof k.auto === 'boolean' ? k.auto : null });
  }

  const kept = () => readKept(HUB.storage.get(KEPT));

  function keep(next) {
    const all = Object.freeze({ ...kept(), ...next });
    HUB.storage.set(KEPT, JSON.stringify(all));
    return all;
  }

  // A day's board, ranked, or null where it can't be reached.
  async function askDay(day) {
    const r = await HUB.sixerApi.request(`${URL_BASE}?day=${day}`);
    return r.ok && Array.isArray(r.data.entries) ? HUB.jamGame.board(r.data.entries) : null;
  }

  // The reader's own row of a day's board: their player id is good for that day's only.
  const mineOf = (entries) => { const { player } = kept(); return (entries && player && entries.find((e) => e.player === player)) || null; };

  // One row of any board: `end` is what stands at its end, words or nodes.
  function row(e, you, end) {
    return el('li', { class: you ? 'sx-entry sx-you' : 'sx-entry' }, [el('div', { class: 'nj-row' }, [
      el('span', { class: 'num sx-rank', text: String(e.rank) }), el('b', { text: e.name }),
      you ? el('span', { class: 'sx-you-tag', text: 'you' }) : null,
      el('span', { class: 'num sx-score' }, end)])]);
  }

  HUB.jamRows = Object.freeze({ URL_BASE, UNREACHABLE, key, makeKey, setKey, readKept, kept, keep, askDay, mineOf, row });
})();
