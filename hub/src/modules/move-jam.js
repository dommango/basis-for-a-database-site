// Move your games: the one screen that carries Call the Jam from one browser to another, with no account and
// nothing asked of any server. The old device gives its player key and games as a code (name-that-jam-move.js), alone or in
// a link, which the page never shows, only copies or hands to the share sheet; the new one opens the link, or has either
// pasted in. The skeleton's script (hub/skeleton.mjs) has taken the code out of the address before this file runs, and
// hands it over once. A browser may still list the opened link in its own saved history, which no page can change
// (Chrome does), so the reader is told, and the code pasted in never passes through an address at all.
//
// A device with no games of its own takes the moved ones as they come. One that has some is asked first: keep the best of
// both, take the link's in place of its own, or stay as it is. It has no tile: Call the Jam's page leads here, and so does
// the Menu.
(function () {
  const { el, fmt } = HUB;
  const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
  const WARNING = 'Anyone who has this can play as you.';
  let moved = null;   // the hold a link brought, until the reader has settled what to do with it

  const stores = () => ({ live: HUB.jamPage.STORE, past: HUB.jamPage.PAST_STORE });

  function readHold() {
    const { KEY, KEPT, readBoard } = HUB.jamDevice, { live, past } = stores();
    return Object.freeze({ key: HUB.storage.get(KEY), board: readBoard(HUB.storage.get(KEPT)), live: HUB.jamPage.readGames(live), past: HUB.jamPage.readGames(past) });
  }

  function writeHold(hold) {
    const { KEY, KEPT } = HUB.jamDevice, { live, past } = stores();
    HUB.storage.set(live, JSON.stringify(hold.live));
    HUB.storage.set(past, JSON.stringify(hold.past));
    HUB.storage.set(KEPT, JSON.stringify(hold.board));
    HUB.storage.set(KEY, hold.key);
  }

  // "11 games · 42 points · streak 4 · 2 past jams · on the board as Sam"
  function sums(hold) {
    const G = HUB.jamGame, st = G.stats(hold.live, G.dayNumber(new Date())), past = Object.keys(hold.past.days).length;
    return [plural(Object.keys(hold.live.days).length, 'game'), plural(st.points, 'point'), st.streak > 1 ? `streak ${st.streak}` : null,
      past ? plural(past, 'past jam') : null, hold.board.name ? `on the board as ${hold.board.name}` : null].filter(Boolean).join(' · ');
  }

  // How a day's game went, naming no song and no night.
  function went(g, day) {
    const G = HUB.jamGame, score = `${G.score(g, day)} of ${G.maxScore(day)}`;
    if (!G.over(g, day)) return `not finished, ${g.r ? `${score} so far` : `${g.h} s heard, ${plural(g.g.length, 'name')} tried`}`;
    return `${score}, song ${g.r === 'won' ? 'named' : 'missed'}${G.rulesFor(day).nights ? `, night ${g.right ? 'found' : 'missed'}` : ''}`;
  }

  const code = () => HUB.jamMove.pack({ ...readHold(), key: HUB.jamDevice.deviceKey() });
  const link = () => location.origin + location.pathname + HUB.jamMove.MARK + code();

  const head = (text) => el('h2', { class: 'label sx-h', tabindex: '-1', text });
  const button = (text, onclick, main = false) => el('button', { type: 'button', class: main ? 'btn nj-mvmain' : 'btn', text, onclick });
  const status = () => el('p', { class: 'nj-mvsaid', role: 'status' });

  // The old device's half: what would go, the link's shape with the code left out, and the ways to send it.
  function sending() {
    const hold = readHold(), said = status(), copy = el('pre', { class: 'nj-copy', hidden: true });
    if (HUB.jamMove.isEmpty(hold)) return el('section', { class: 'nj-mvpart' }, [head('From this device'), el('p', { class: 'muted', text: 'No games on this device yet.' })]);
    async function put(text, done) {
      try {
        await navigator.clipboard.writeText(text);
        said.textContent = done;
      } catch (e) {
        copy.textContent = text;
        copy.hidden = false;
        said.textContent = 'Copy it from the box.';
      }
    }
    const copyLink = () => put(link(), 'Link copied. Open it on your other device.');
    const copyCode = () => put(code(), 'Code copied. Paste it into this page on your other device.');
    // The reader closing the share sheet is not a failure; a sheet that won't open leaves the copy button.
    async function send() {
      try { await navigator.share({ url: link() }); } catch (e) { if (e.name !== 'AbortError') copyLink(); }
    }
    return el('section', { class: 'nj-mvpart' }, [head('From this device'), el('p', { text: sums(hold) }),
      el('p', { class: 'nj-mvlink mono', text: `${location.host}/${HUB.jamMove.MARK}••••••••` }),
      el('p', { class: 'nj-mvwarn', text: WARNING }),
      el('div', { class: 'nj-go' }, [button('Copy the link', copyLink, true), button('Copy the code', copyCode), navigator.share && !HUB.env.finePointer ? button('Send it', send) : null]), said, copy,
      el('p', { class: 'muted', text: 'Your other device’s browser may keep an opened link in its history. A pasted code leaves nothing there.' })]);
  }

  // The new device's half: a link or a code pasted in, which also serves a Home Screen copy no link opens.
  function pasting(v, note) {
    const box = el('input', { type: 'text', class: 'sx-input', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }), said = status();
    said.textContent = note;
    function take() {
      moved = HUB.jamMove.unpack(HUB.jamMove.codeIn(box.value));
      box.value = '';
      if (moved) receive(v); else { said.textContent = 'That isn’t a whole link or code. Copy it again on your other device.'; box.focus(); }
    }
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); take(); } });
    return el('section', { class: 'nj-mvpart' }, [head('To this device'),
      el('p', { class: 'muted', text: 'Open the link here, or paste the link or code. If you play from your Home Screen, paste it there.' }),
      el('label', { class: 'sx-field' }, [el('span', { class: 'label', text: 'Link or code from your other device' }), box]),
      el('div', { class: 'nj-go' }, [button('Bring my games', take)]), said]);
  }

  function draw(v, ...parts) {
    v.box.replaceChildren(...parts);
    if (v.box.isConnected) parts[0].querySelector('h2').focus({ preventScroll: true });
  }

  const start = (v, note = '') => draw(v, ...(note ? [pasting(v, note), sending()] : [sending(), pasting(v, '')]));

  function finish(v, title, hold) {
    moved = null;
    draw(v, el('section', { class: 'nj-mvpart' }, [head(title), el('p', { text: sums(hold) }),
      el('p', { class: 'muted', text: 'From here each device keeps its own games. Move them again to bring the two level.' }),
      el('div', { class: 'nj-go' }, [el('a', { class: 'btn nj-mvmain', href: '#name-that-jam', text: 'Play Call the Jam', onclick: HUB.hub.go('name-that-jam') })])]));
  }

  function take(v, hold) {
    writeHold(hold);
    finish(v, 'Your games are here', hold);
  }

  // What to do with the games a link brought.
  function receive(v) {
    const mine = readHold();
    if (HUB.jamMove.isEmpty(mine)) take(v, moved);
    else if (!HUB.jamMove.adds(mine, moved)) finish(v, 'This device already has them all', mine);
    else ask(v, mine);
  }

  // One question with a side for each device, neither picked for the reader.
  const question = (id, text, mine, theirs) => el('fieldset', { class: 'nj-mvask', 'data-ask': id }, [el('legend', { text }),
    ...[['mine', 'This device', mine], ['theirs', 'The link', theirs]].map(([side, whose, words]) =>
      el('label', { class: 'nj-auto' }, [el('input', { type: 'radio', name: `mv-${id}`, value: side }), el('span', {}, [el('b', { text: whose }), `: ${words}`])]))]);

  function ask(v, mine, note = '') {
    const M = HUB.jamMove, theirs = moved, q = M.questions(mine, theirs), gone = M.lost(mine, theirs), said = status();
    said.textContent = note;
    const asks = [q.player ? question('player', 'Which name do you play under from now on? Scores already up stay under the name they have.', mine.board.name, theirs.board.name) : null,
      ...q.days.map((d) => question(d.id, `${d.store === 'past' ? 'Past jam' : 'Jam'} #${d.day}: which game do you keep?`, went(d.mine, d.day), went(d.theirs, d.day)))].filter(Boolean);
    const picked = (id) => v.box.querySelector(`[data-ask="${id}"] input:checked`)?.value;
    // Another tab may have played on since this was drawn: then it is asked again of what is kept now.
    const settle = (hold) => {
      const now = readHold();
      if (JSON.stringify(now) !== JSON.stringify(mine)) ask(v, now, 'Your games here have changed, so look again.'); else take(v, hold());
    };
    function both() {
      const open = asks.find((n) => !picked(n.dataset.ask));
      if (open) { said.textContent = 'Pick one for each question first.'; open.querySelector('input').focus(); return; }
      settle(() => M.merge(mine, theirs, { player: picked('player'), days: Object.fromEntries(q.days.map((d) => [d.id, picked(d.id)])) }));
    }
    const instead = () => settle(() => theirs);
    draw(v, el('section', { class: 'nj-mvpart' }, [head('This device already has games'),
      el('dl', { class: 'nj-mvtwo' }, [el('dt', { text: 'This device' }), el('dd', { text: sums(mine) }), el('dt', { text: 'The link' }), el('dd', { text: sums(theirs) })]),
      el('div', { class: 'nj-mvway' }, [el('p', { text: 'Keep every day from both. Where both have a day, the better score stays.' }), ...asks, button('Keep the best of both', both, true), said]),
      el('div', { class: 'nj-mvway' }, [el('p', { text: `Use only the link’s games. ${gone ? `${plural(gone, 'game')} on this device ${gone === 1 ? 'is' : 'are'} lost for good.` : 'No game here is lost.'}${q.player ? ` You stop playing as ${mine.board.name} here.` : ''}` }), button('Replace this device’s games', instead)]),
      el('div', { class: 'nj-mvway' }, [el('p', { text: 'Change nothing here.' }), button('Leave this device as it is', () => { moved = null; start(v); })])]));
  }

  function poster(root) {
    const v = { box: el('div', { class: 'nj-move' }) }, opened = window.jamMoveCode ? window.jamMoveCode() : null;
    if (opened !== null) moved = HUB.jamMove.unpack(opened);
    if (moved) receive(v); else start(v, opened === null ? '' : 'That link isn’t whole. Copy it again on your other device.');
    root.append(v.box);
    return v;
  }

  HUB.register({ id: 'move-jam', by: 'dommango', order: 6.6, group: 'games', title: 'Move your games', retired: () => true,
    does: 'Take your Call the Jam games to another device.', how: 'Take your Call the Jam games, streak and board name to another device.',
    poster, mount: () => ({}) });
})();
