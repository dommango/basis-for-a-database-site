// Name That Jam's board for the day: everyone who put today's game on it, most points first, kept by the page's own
// server (server/game/jam-route.js). A finished game goes up only when the reader gives a name and presses the
// button. It is sent as the names they gave and the length each was given at, the night they picked and whether
// they asked for the year; the server checks them against the day's song and night and works out the points, and
// what comes back is what the board shows. This device keeps a key of its
// own for this game (long-segue:jam-key; the server keeps only a hash of it), and the name and public player id its
// last game went up under (long-segue:jam-board): the id, good for that day's board only, is how it finds its own
// row, and the name is filled in again on later days.
(function () {
  const { el, fmt } = HUB;
  const URL_BASE = '/api/game/jam';
  const KEY = 'jam-key';
  const KEPT = 'jam-board';

  function deviceKey() {
    const kept = HUB.storage.get(KEY);
    if (kept) return kept;
    const key = HUB.sixerApi.makeKey();
    HUB.storage.set(KEY, key);
    return key;
  }

  function readKept() {
    let k = null;
    try { k = JSON.parse(HUB.storage.get(KEPT) || 'null'); } catch (e) { k = null; }
    const text = (x) => (typeof x === 'string' ? x : '');
    return Object.freeze({ name: text(k && k.name), player: text(k && k.player) });
  }

  const scoreWords = (e) => [e.secs ? `${e.secs} s` : 'not named', e.night ? 'and the night' : null, HUB.fiveBoard.pointsWords(e.points)]
    .filter(Boolean).join(' · ');

  function refusal(r) {
    if (r.status === 409) return 'Someone else is on today’s board under that name. Pick another.';
    if (r.status === 429) return 'Too many tries from here just now. Try again in a few minutes.';
    if (r.status === 423) return 'This jam’s day is over, so its board has closed.';
    if (r.status === 422) return 'Not added: the site’s jam for today has changed since you played it.';
    if (r.status === 400 && r.error) return `Not added: ${r.error}.`;
    if (r.status === 0) return 'Not added: the board can’t be reached right now. Try again soon.';
    return 'The board is not taking scores right now. Try again soon.';
  }

  function row(e, you) {
    return el('li', { class: you ? 'sx-entry sx-you' : 'sx-entry', tabindex: you ? '-1' : null }, [el('div', { class: 'nj-row' }, [
      el('span', { class: 'num sx-rank', text: String(e.rank) }), el('b', { text: e.name }),
      you ? el('span', { class: 'sx-you-tag', text: 'you' }) : null,
      el('span', { class: 'num sx-score', text: scoreWords(e) })])]);
  }

  // day: the puzzle's number; game(): the reader's game for it (name-that-jam-game.js). A game goes up only once
  // the whole day is over, which on a day that scores the night means the night is settled too.
  function jamBoard({ day, game }) {
    let kept = readKept(), entries, asks = 0, gone = false; // entries: undefined until the server answers, null where it can't be reached
    const ready = () => HUB.jamGame.over(game(), day);
    const heading = el('h2', { class: 'label sx-h' });
    const cadence = el('p', { class: 'nj-cadence muted', text: 'New game each day, and a fresh board with it.' });
    const own = el('p', { class: 'nj-own' });
    const name = el('input', { class: 'sx-input sx-name', type: 'text', maxlength: '24', autocomplete: 'nickname', spellcheck: 'false', value: kept.name });
    const trap = el('input', { class: 'fb-trap', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    const add = el('button', { type: 'button', class: 'btn nj-add', text: 'Put me on the board' });
    const status = el('p', { class: 'sx-status', role: 'status' });
    const form = el('div', { class: 'nj-join' }, [el('label', { class: 'sx-field' }, [el('span', { class: 'label', text: 'Your name on the board' }), name]), trap,
      el('p', { class: 'sx-hint muted', text: 'Everyone sees this name and your score, never the songs you tried. No account.' }), add]);
    const list = el('ol', { class: 'sx-board' });
    const box = el('section', { class: 'sx-cards nj-board', 'aria-label': 'Today’s board', hidden: true }, [heading, cadence, own, form, status, list]);

    const mine = () => (entries && kept.player && entries.find((e) => e.player === kept.player)) || null;

    function say(text, state = '') {
      status.textContent = text;
      status.dataset.state = state;
    }

    // Everything but the rows, so typing a name is never interrupted by a redraw.
    function render() {
      box.hidden = entries === undefined;
      if (entries === undefined) return;
      const me = mine(), n = entries ? entries.length : 0;
      heading.textContent = n ? `Today’s board · ${fmt(n)} player${n === 1 ? '' : 's'}` : 'Today’s board';
      own.hidden = !!n && !me;
      own.textContent = me ? `You’re ${HUB.fiveBoard.place(me.rank)} of ${fmt(n)}.`
        : entries ? 'Nobody’s on it yet.' : 'The board can’t be reached right now. Your own games and streak are still kept in this browser.';
      form.hidden = !entries || !ready() || !!me;
    }

    const focusMine = () => list.querySelector('.sx-you').focus({ preventScroll: true });

    function show(next) {
      entries = next && HUB.jamGame.board(next);
      const me = mine(), held = list.contains(document.activeElement);
      list.replaceChildren(...(entries || []).map((e) => row(e, e === me)));
      render();
      if (held && me) focusMine();
    }

    async function load() {
      const ask = ++asks;
      const r = await HUB.sixerApi.request(`${URL_BASE}?day=${day}`);
      if (gone || ask !== asks) return;
      if (r.ok && Array.isArray(r.data.entries)) {
        kept = readKept();
        show(r.data.entries);
      } else if (!entries) show(null);
    }

    async function save() {
      const wanted = name.value.trim(), g = game();
      if (!ready() || add.disabled) return;
      if (wanted.length < 2) { say('Give a name of 2 to 24 characters for the board.', 'error'); name.focus(); return; }
      add.disabled = true;
      say('Adding…', 'busy');
      const r = await HUB.sixerApi.request(URL_BASE, { key: deviceKey(), name: wanted, day, guesses: g.g, night: g.night, revealed: g.shown, website: trap.value });
      add.disabled = false;
      const saved = r.ok && r.data;
      if (saved) {
        kept = Object.freeze({ name: saved.name, player: saved.player });
        HUB.storage.set(KEPT, JSON.stringify(kept));
      }
      if (gone) return;
      if (!saved) { say(refusal(r), 'error'); return; }
      say('');
      show([...(entries || []).filter((e) => e.player !== kept.player), saved]);
      focusMine();
      load();
    }

    function wire(on) {
      on(add, 'click', save);
      on(name, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      on(document, 'visibilitychange', () => { if (!document.hidden && !entries) load(); });
    }

    return Object.freeze({ el: box, render, load, wire, close() { gone = true; } });
  }

  HUB.jamBoard = jamBoard;
})();
