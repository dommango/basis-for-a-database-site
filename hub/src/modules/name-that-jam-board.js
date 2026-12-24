// Call the Jam's way onto the day's board, part of its result: where the reader's score stands, or would, in one line;
// the name and the button that put it up; and the way to the boards themselves, a screen of their own (jam-boards.js).
// The first finished game goes up only when the reader gives a name and presses the button; with the box beside it left
// ticked, each later one goes up by itself under that name, once a day, until they untick it. The box alone also stands
// under the game before it is over, so it can be unticked in time. A game that can't go up by itself (its name is taken,
// say) brings the form back. It is sent as the names they gave and the length each was given at, the night they picked and
// whether they asked for the year; the server (server/game/jam-route.js) checks them against the day's song and night and
// works out the points. What this device keeps of it is name-that-jam-rows.js's.
(function () {
  const { el, fmt } = HUB;

  function refusal(r) {
    if (r.status === 409) return 'Someone else is on today’s board under that name. Pick another.';
    if (r.status === 429) return 'Too many tries from here just now. Try again in a few minutes.';
    if (r.status === 423) return 'This jam’s day is over, so its board has closed.';
    if (r.status === 422) return 'Not added: the site’s jam for today has changed since you played it.';
    if (r.status === 400 && r.error) return `Not added: ${r.error}.`;
    if (r.status === 0) return 'Not added: the board can’t be reached right now. Try again soon.';
    return 'The board is not taking scores right now. Try again soon.';
  }

  // day: the puzzle's number; game(): the reader's game for it (name-that-jam-game.js). A game goes up only once
  // the whole day is over, which on a day that scores the night means the night is settled too.
  function jamBoard({ day, game }) {
    const { URL_BASE, UNREACHABLE, makeKey, askDay, mineOf } = HUB.jamRows;
    let kept = HUB.jamRows.kept(), entries, asks = 0, gone = false, sending = false, tried = false; // entries: undefined until the server answers, null where it can't be reached
    const ready = () => HUB.jamGame.over(game(), day);
    const heading = el('h2', { class: 'label sx-h', text: 'Today’s board' });
    const stands = el('p', { class: 'nj-stands', tabindex: '-1' });
    const name = el('input', { class: 'sx-input sx-name', type: 'text', maxlength: '24', autocomplete: 'nickname', spellcheck: 'false', value: kept.name });
    const trap = el('input', { class: 'fb-trap', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    const add = el('button', { type: 'button', class: 'btn nj-add', text: 'Put me on the board' });
    const status = el('p', { class: 'sx-status', role: 'status' });
    const auto = el('input', { type: 'checkbox', checked: kept.auto === false ? null : '' });
    const each = el('label', { class: 'nj-auto', hidden: true }, [auto, el('span', { text: 'Put my score up each day from now on' })]);
    const form = el('div', { class: 'nj-join', hidden: true }, [el('label', { class: 'sx-field' }, [el('span', { class: 'label', text: 'Your name on the board' }), name]), trap,
      el('p', { class: 'sx-hint muted', text: 'Everyone sees this name and your score, on today’s board and added up on the week’s and the all-time one, never the songs you tried. No account.' })]);
    const boards = el('a', { class: 'link nj-boards', href: '#jam-boards', text: 'See the boards', onclick: HUB.hub.go('jam-boards') });
    const box = el('section', { class: 'nj-post', 'aria-label': 'Your place on today’s board', hidden: true }, [heading, stands, form, each, add, status, boards]);

    function say(text, state = '') {
      status.textContent = text;
      status.dataset.state = state;
    }

    // The one line: the reader's place, or the one their score would take.
    function standing(me) {
      if (!entries) return UNREACHABLE;
      if (me) return `You’re ${HUB.fiveBoard.place(me.rank)} of ${fmt(entries.length)}.`;
      if (!entries.length) return 'Nobody’s on it yet.';
      const score = HUB.jamGame.score(game(), day);
      return `${score} would stand ${HUB.fiveBoard.place(1 + entries.filter((e) => e.points > score).length)} of ${fmt(entries.length + 1)}.`;
    }

    function render() {
      const over = ready(), known = over && entries !== undefined, me = mineOf(entries);
      const asking = known && !!entries && !me && !byItself();
      box.hidden = !known && kept.auto === null;
      heading.hidden = stands.hidden = !known;
      boards.hidden = !over;
      if (known) stands.textContent = standing(me);
      form.hidden = add.hidden = !asking;
      each.hidden = !asking && kept.auto === null;
      if (!asking && kept.auto !== null) auto.checked = kept.auto;
    }

    // Whether today's game is to go up without being asked for: tried once a visit, and never again for a day it went up on.
    const byItself = () => kept.auto === true && !!kept.name && kept.day !== day && !tried;

    // Turning it off counts at once. Turning it on beside the form waits for the press that puts the score up.
    function choose() {
      kept = HUB.jamRows.kept();
      if (kept.auto === null || (auto.checked && !form.hidden)) return;
      kept = HUB.jamRows.keep({ auto: auto.checked });
      render();
    }

    // Asked for once the day is over: before that nothing of the board is on this page.
    async function load() {
      if (!ready()) return;
      const ask = ++asks, got = await askDay(day);
      if (gone || ask !== asks) return;
      kept = HUB.jamRows.kept();
      entries = got || entries || null;
      render();
      if (entries && !mineOf(entries) && byItself()) send(kept.name, true);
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
      const r = await HUB.sixerApi.request(URL_BASE, { key: makeKey(), name: wanted, day, guesses: g.g, night: g.night, revealed: g.shown, website: trap.value });
      sending = add.disabled = false;
      if (alone) tried = true;
      const saved = r.ok && r.data;
      if (saved) kept = HUB.jamRows.keep({ name: saved.name, player: saved.player, day, ...(alone ? {} : { auto: auto.checked }) });
      if (gone) return;
      if (!saved) { say(refusal(r), 'error'); render(); return; }
      say(alone ? 'Your score is up.' : '');
      entries = HUB.jamGame.board([...(entries || []).filter((e) => e.player !== saved.player), saved]);
      render();
      if (!alone) stands.focus({ preventScroll: true });
      load();
    }

    function wire(on) {
      on(add, 'click', save);
      on(auto, 'change', choose);
      on(name, 'keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      on(document, 'visibilitychange', () => { if (!document.hidden && !entries) load(); });
    }

    return Object.freeze({ el: box, render, load, wire, close() { gone = true; } });
  }

  HUB.jamBoard = jamBoard;
})();
