// Call the Jam's board for the day: everyone who put today's game on it, most points first, kept by the page's own
// server (server/game/jam-route.js). The first finished game goes up only when the reader gives a name and
// presses the button; with the box beside it left ticked, each later one goes up by itself under that name, once a day,
// until they untick it. A game that can't go up by itself (its name is taken, say) brings the form back. It is sent as the names they gave and the length each was given at, the night they picked and whether
// they asked for the year; the server checks them against the day's song and night and works out the points, and
// what comes back is what the board shows. This device keeps a key of its
// own for this game (long-segue:jam-key; the server keeps only a hash of it), and the name, public player id and day its
// last game went up under and whether the next goes up by itself (long-segue:jam-board): the id, good for that day's board only, is how it finds its own
// row, and the name is filled in again on later days. A switch turns the day's board to the all-time one
// (name-that-jam-alltime.js), which is asked for only then; the day's is the one shown first, except from a link to the all-time one.
(function () {
  const { el, fmt } = HUB;
  const URL_BASE = '/api/game/jam';
  const KEY = 'jam-key';
  const KEPT = 'jam-board';
  const UNREACHABLE = 'The board can’t be reached right now. Your own games and streak are still kept in this browser.';

  function deviceKey() {
    const kept = HUB.storage.get(KEY);
    if (kept) return kept;
    const key = HUB.sixerApi.makeKey();
    HUB.storage.set(KEY, key);
    return key;
  }

  function readBoard(kept) {
    let k = null;
    try { k = JSON.parse(kept || 'null'); } catch (e) { k = null; }
    const text = (x) => (typeof x === 'string' ? x : '');
    // auto: true or false as the reader last chose, null where they have never been asked.
    return Object.freeze({ name: text(k && k.name), player: text(k && k.player), day: k && Number.isInteger(k.day) ? k.day : null, auto: k && typeof k.auto === 'boolean' ? k.auto : null });
  }

  const readKept = () => readBoard(HUB.storage.get(KEPT));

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

  // One row of either board: `words` is what stands at its end.
  function row(e, you, words) {
    return el('li', { class: you ? 'sx-entry sx-you' : 'sx-entry', tabindex: you ? '-1' : null }, [el('div', { class: 'nj-row' }, [
      el('span', { class: 'num sx-rank', text: String(e.rank) }), el('b', { text: e.name }),
      you ? el('span', { class: 'sx-you-tag', text: 'you' }) : null,
      el('span', { class: 'num sx-score', text: words })])]);
  }

  // day: the puzzle's number; game(): the reader's game for it (name-that-jam-game.js). A game goes up only once
  // the whole day is over, which on a day that scores the night means the night is settled too.
  function jamBoard({ day, game }) {
    let kept = readKept(), entries, asks = 0, gone = false, sending = false, tried = false; // entries: undefined until the server answers, null where it can't be reached
    const ready = () => HUB.jamGame.over(game(), day);
    const heading = el('h2', { class: 'label sx-h', text: 'Today’s board' });
    const cadence = el('p', { class: 'nj-cadence muted', text: 'New game each day, and a fresh board with it.' });
    const own = el('p', { class: 'nj-own', hidden: true });
    const name = el('input', { class: 'sx-input sx-name', type: 'text', maxlength: '24', autocomplete: 'nickname', spellcheck: 'false', value: kept.name });
    const trap = el('input', { class: 'fb-trap', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    const add = el('button', { type: 'button', class: 'btn nj-add', text: 'Put me on the board' });
    const status = el('p', { class: 'sx-status', role: 'status' });
    const auto = el('input', { type: 'checkbox', checked: kept.auto === false ? null : '' });
    const each = el('label', { class: 'nj-auto', hidden: true }, [auto, el('span', { text: 'Put my score up each day from now on' })]);
    const form = el('div', { class: 'nj-join', hidden: true }, [el('label', { class: 'sx-field' }, [el('span', { class: 'label', text: 'Your name on the board' }), name]), trap,
      el('p', { class: 'sx-hint muted', text: 'Everyone sees this name and your score, on today’s board and added up on the all-time one, never the songs you tried. No account.' })]);
    const up = el('div', { class: 'nj-up' }, [form, each, add]);
    const list = el('ol', { class: 'sx-board' });
    const today = el('div', { class: 'nj-today' }, [heading, cadence, own, up, status, list]);
    const all = HUB.jamAllTime({ key: () => HUB.storage.get(KEY), row, unreachable: UNREACHABLE });
    const tabs = [['today', 'Today'], ['all', 'All time']].map(([which, text]) => el('button', { type: 'button', 'data-board': which, 'aria-pressed': String(which === 'today'), text }));
    const box = el('section', { class: 'sx-cards nj-board', 'aria-label': 'Call the Jam’s boards', hidden: true }, [
      el('div', { class: 'switch', role: 'group', 'aria-label': 'Which board' }, tabs), today, all.el]);

    const mine = () => (entries && kept.player && entries.find((e) => e.player === kept.player)) || null;

    function say(text, state = '') {
      status.textContent = text;
      status.dataset.state = state;
    }

    // Everything but the rows, so typing a name is never interrupted by a redraw.
    function render() {
      if (entries === undefined) return;
      box.hidden = false;
      const me = mine(), n = entries ? entries.length : 0;
      heading.textContent = n ? `Today’s board · ${fmt(n)} player${n === 1 ? '' : 's'}` : 'Today’s board';
      own.hidden = !!n && !me;
      own.textContent = me ? `You’re ${HUB.fiveBoard.place(me.rank)} of ${fmt(n)}.`
        : entries ? 'Nobody’s on it yet.' : UNREACHABLE;
      const asking = !!entries && ready() && !me && !byItself();
      form.hidden = add.hidden = !asking;
      each.hidden = !asking && kept.auto === null;
      if (!asking && kept.auto !== null) auto.checked = kept.auto;
    }

    // Whether today's game is to go up without being asked for: tried once a visit, and never again for a day it went up on.
    const byItself = () => kept.auto === true && !!kept.name && kept.day !== day && !tried;

    function keep(next) {
      kept = Object.freeze({ ...kept, ...next });
      HUB.storage.set(KEPT, JSON.stringify(kept));
    }

    // Turning it off counts at once. Turning it on beside the form waits for the press that puts the score up.
    function choose() {
      kept = readKept();
      if (kept.auto === null || (auto.checked && !form.hidden)) return;
      keep({ auto: auto.checked });
      render();
    }

    const focusMine = () => list.querySelector('.sx-you').focus({ preventScroll: true });

    function show(next) {
      entries = next && HUB.jamGame.board(next);
      const me = mine(), held = list.contains(document.activeElement);
      list.replaceChildren(...(entries || []).map((e) => row(e, e === me, scoreWords(e))));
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
      if (entries && ready() && !mine() && byItself()) send(kept.name, true);
    }

    function save() {
      const wanted = name.value.trim();
      if (!ready() || sending) return;
      if (wanted.length < 2) { say('Give a name of 2 to 24 characters for the board.', 'error'); name.focus(); return; }
      send(wanted, false);
    }

    // Put the finished game up under a name; `alone` when nobody pressed for it, and then the focus stays where it is.
    async function send(wanted, alone) {
      if (sending) return;
      const g = game();
      sending = add.disabled = true;
      say('Adding…', 'busy');
      const r = await HUB.sixerApi.request(URL_BASE, { key: deviceKey(), name: wanted, day, guesses: g.g, night: g.night, revealed: g.shown, website: trap.value });
      sending = add.disabled = false;
      if (alone) tried = true;
      const saved = r.ok && r.data;
      if (saved) {
        kept = readKept();
        keep({ name: saved.name, player: saved.player, day, auto: alone ? kept.auto : auto.checked });
      }
      if (gone) return;
      if (!saved) { say(refusal(r), 'error'); render(); return; }
      say(alone ? 'Your score is up.' : '');
      show([...(entries || []).filter((e) => e.player !== kept.player), saved]);
      if (!alone) focusMine();
      load();
      if (!all.el.hidden) all.load();
    }

    // The all-time board is asked for afresh each time it is turned to, so a score just added is in it.
    function turnTo(which) {
      for (const b of tabs) b.setAttribute('aria-pressed', String(b.dataset.board === which));
      today.hidden = which !== 'today';
      all.el.hidden = which !== 'all';
      if (which === 'all') all.load();
    }

    // A link to the all-time board (core/router.js) lands on it, whatever the day's board is still waiting for. It waits
    // for the page to have been opened, which starts it at the top.
    function landOnAll() {
      turnTo('all');
      box.hidden = false;
      requestAnimationFrame(() => {
        if (gone) return;
        box.scrollIntoView({ behavior: 'instant', block: 'start' });
        all.focus();
      });
    }

    function wire(on) {
      for (const b of tabs) on(b, 'click', () => turnTo(b.dataset.board));
      on(add, 'click', save);
      on(auto, 'change', choose);
      on(name, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      on(document, 'visibilitychange', () => {
        if (document.hidden) return;
        if (!entries) load();
        if (!all.el.hidden && !all.loaded()) all.load();
      });
    }

    return Object.freeze({ el: box, render, load, wire, landOnAll, close() { gone = true; all.close(); } });
  }

  HUB.jamBoard = jamBoard;
  // What this device keeps for the boards, for moving it to another (move-jam.js).
  HUB.jamDevice = Object.freeze({ KEY, KEPT, deviceKey, readBoard });
})();
