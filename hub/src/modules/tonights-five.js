// Tonight's Five: five songs for one Ardmore night, from the songs the run hasn't played yet, one of
// them tagged for the night's opener and one for its encore. Night 1 is open from the start; every
// later night opens once the night before it has a confirmed setlist. A five changes freely until the
// server's clock reaches its start, every five for it is shown then, and it is scored once its own
// setlist is in (sixer-score.js). Songs are worth what they are on the Sixer Card.
(function () {
  const { el, fmt } = HUB;
  const SHARED = Object.freeze({ copied: 'Picture copied: paste it into a post.', saved: 'Picture saved.' });

  const blank = (night) => ({ night, picks: [], opener: '', encore: '' });
  const fields = (f) => [f.night, f.picks, f.opener, f.encore];
  const same = (a, b) => !!a && !!b && JSON.stringify(fields(a)) === JSON.stringify(fields(b));
  const own = (f) => ({ night: f.night, picks: [...f.picks], opener: f.opener || '', encore: f.encore || '' });
  const nightName = (i) => `Night ${i + 1}`;

  // The run's nights as a page with no game server knows them: no setlists, so nothing open.
  function offlineNights(RUN) {
    return RUN.nights.map((date, i) => ({ date, startsAt: RUN.starts[i], started: Date.now() >= Date.parse(RUN.starts[i]),
      setlist: null, five: i < HUB.sixer.FIVE_FROM ? 'none' : 'waiting', fives: 0 }));
  }

  // The night to show first: the one open now, else the latest one played, else the next one waiting.
  function firstNight(nights) {
    const { FIVE_FROM } = HUB.sixer;
    const open = nights.findIndex((n) => n.five === 'open');
    if (open >= 0) return open;
    for (let i = nights.length - 1; i >= FIVE_FROM; i--) if (nights[i].five === 'started') return i;
    return FIVE_FROM;
  }

  // A kept five keeps only songs the night still offers, and tags only songs it keeps.
  function usable(five, rows) {
    const offered = new Set(rows.map((r) => r.title));
    const picks = [...new Set(five.picks.filter((t) => offered.has(t)))].slice(0, HUB.sixer.FIVE);
    return { ...five, picks, opener: picks.includes(five.opener) ? five.opener : '', encore: picks.includes(five.encore) ? five.encore : '' };
  }

  function poster(root, ctx) {
    const S = HUB.sixer, prices = S.prices(ctx);
    if (prices.rows.length < S.PICKS) return HUB.tooThin(root, `The archive offers fewer than ${S.PICKS} songs to pick from, so there is no five to pick.`);
    const kept = HUB.sixerApi.readFiveDraft();
    const v = { ctx, prices, server: undefined, nights: offlineNights(S.RUN), fives: [], mine: new Map(), i: null, five: null,
      kept, name: kept ? kept.name : '', gone: false };
    v.lede = el('p', { class: 'lede sx-lede' });
    v.result = el('section', { class: 'sx-last', 'aria-label': 'The last night scored', hidden: true });
    v.lock = el('p', { class: 'sx-countdown', role: 'timer' });
    v.tabs = el('div', { class: 'switch sx-nights', role: 'group', 'aria-label': 'Nights' });
    v.note = el('p', { class: 'sx-count mono' });
    v.meanwhile = el('p', { class: 'sx-meanwhile', hidden: true }, ['While you wait: ',
      el('a', { class: 'link', href: '#name-that-jam', text: 'today’s Name That Jam →', onclick: HUB.hub.go('name-that-jam') })]);
    v.head = el('h2', { class: 'label sx-h' });
    v.picksEl = el('ol', { class: 'sx-picks sx-fives' });
    v.nameEl = el('input', { class: 'sx-input sx-name', type: 'text', maxlength: '24', autocomplete: 'nickname', spellcheck: 'false' });
    v.trap = el('input', { class: 'fb-trap', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    v.save = el('button', { type: 'button', class: 'btn sx-save', text: 'Save my five' });
    v.share = el('button', { type: 'button', class: 'btn sx-share', text: 'Share my five', hidden: true });
    v.status = el('p', { class: 'sx-status', role: 'status', 'aria-live': 'polite' });
    v.acts = el('div', { class: 'sx-acts' }, [v.save, v.share]);
    v.form = el('div', { class: 'sx-calls' }, [el('label', { class: 'sx-field' }, [el('span', { class: 'label', text: 'Your name on the board' }), v.nameEl]),
      v.trap, v.acts, v.status]);
    // Once a night has closed its entry is hidden, so Share and the status line move above its board.
    v.shareRow = el('div', { class: 'sx-calls' });
    v.pool = HUB.sixerPool.make({ heading: 'Songs not yet played this run, and their points', rows: prices.rows, window: prices.window,
      picked: () => (v.five ? v.five.picks : []), onPick: (t) => toggle(v, t) });
    v.entry = el('div', { class: 'sx-grid' }, [el('section', { class: 'sx-card', 'aria-label': 'Your five' }, [v.head, v.picksEl, v.form]), v.pool.el]);
    v.board = el('section', { class: 'sx-cards', 'aria-label': 'Every five for the night' });
    v.runBoard = el('section', { class: 'sx-cards', 'aria-label': 'The run so far' });
    // A night's board is hidden until its picks lock, then leads the page; on an open night the last result does.
    root.append(v.lede, v.lock, v.tabs, v.note, v.meanwhile, v.shareRow, v.board, v.result, v.runBoard, v.entry, el('p', { class: 'sx-rules muted', text:
      `How it scores: each of your ${S.FIVE} songs earns its Sixer Card points if it is played that night. Tag one as the opener for ${HUB.sixerScore.OPENER_BONUS} more if it opens the night, `
      + `and one for the encore for ${HUB.sixerScore.ENCORE_BONUS} more if it is played in the encore. A song played earlier in the run can't be picked. `
      + 'Free to play, for bragging rights and badges. Setlists come from discobiscuits.net.' }));
    choose(v, firstNight(v.nights));
    return v;
  }

  // Show night i: its pool, and the reader's five for it (kept, saved or blank) if it is open.
  function choose(v, i) {
    v.i = i;
    const night = v.nights[i], rows = HUB.sixerScore.pool(v.prices, v.nights, i);
    v.pool.setRows(rows);
    const saved = v.mine.get(night.date);
    const start = v.kept && v.kept.night === night.date ? v.kept : saved ? own(saved) : blank(night.date);
    v.five = usable(start, rows);
    v.nameEl.value = v.name;
    render(v);
  }

  function render(v) {
    const S = HUB.sixer, night = v.nights[v.i], open = night.five === 'open';
    v.lede.replaceChildren(el('b', { text: S.RUN.title }), `: five songs for one Ardmore night, every night of the run from Night ${S.FIVE_FROM + 1}. Each night locks at 8:00 pm Eastern, 7:00 on Night 1.`);
    renderLock(v);
    v.tabs.replaceChildren(...v.nights.slice(S.FIVE_FROM).map((n, k) => el('button', { type: 'button', 'data-i': String(k + S.FIVE_FROM),
      'aria-pressed': String(k + S.FIVE_FROM === v.i), text: `${nightName(k + S.FIVE_FROM)} · ${S.dayWords(k + S.FIVE_FROM)}` })));
    v.note.textContent = noteFor(v, night);
    v.meanwhile.hidden = !v.server || night.five !== 'waiting';
    v.entry.hidden = !open;
    const home = open ? v.form : v.shareRow;
    if (v.acts.parentNode !== home) home.append(v.acts, v.status);
    v.save.hidden = !open;
    if (open) renderEntry(v);
    else renderShare(v);
    HUB.fiveResult.render(v.result, v, {
      share: (status) => sharePicture(v, v.resultPicture, (text, state) => say({ status }, text, state)),
      board: () => showBoard(v, v.resultNight),
    });
    HUB.fiveBoard.night(v.board, v, night);
    HUB.fiveBoard.run(v.runBoard, v);
  }

  // Night i's tab, scrolled to its every five.
  function showBoard(v, i) {
    say(v, '', '');
    choose(v, i);
    v.board.scrollIntoView({ block: 'start' });
  }

  // A live-updating line next to the lede: how long until the shown night's picks lock, while it's
  // still open to pick for; nothing once it has started or isn't open yet.
  function renderLock(v) {
    const night = v.nights[v.i];
    const words = night.five === 'open' && HUB.sixer.countdownWords(night.startsAt);
    v.lock.hidden = !words;
    if (words) v.lock.textContent = `${nightName(v.i)} locks in ${words}.`;
  }

  // Every half minute the countdown moves on. Once the shown night's start has passed while it still
  // shows as open, the server is asked for its state, again each half minute until it says it has started.
  function tick(v) {
    const night = v.nights[v.i];
    renderLock(v);
    if (night.five !== 'open' || v.asking || Date.now() < Date.parse(night.startsAt)) return;
    v.asking = true;
    load(v).finally(() => { v.asking = false; });
  }

  // The count is held back until it says something worth reading: ten or more fives.
  function noteFor(v, night) {
    const S = HUB.sixer, i = v.i, show = night.fives >= 10, ins = `${fmt(night.fives)} five${night.fives === 1 ? '' : 's'}`;
    if (v.server === null) return 'This copy of the page can’t reach the game, so fives can only be picked on the site itself.';
    if (night.five === 'open') {
      return show ? `${nightName(i)}: ${ins} in so far. Picks lock at ${S.startWords(i)}.` : `${nightName(i)} is open for picks. Picks lock at ${S.startWords(i)}.`;
    }
    if (night.five === 'waiting' && i === S.FIVE_FROM) return `${nightName(i)} is open for picks until ${S.startWords(i)}.`;
    if (night.five === 'waiting') return `${nightName(i)} opens by noon ET on ${S.openingDay(i)}, as soon as ${nightName(i - 1)}’s setlist is in. It locks at ${S.shortStart(i)}.`;
    if (night.setlist) return show ? `${nightName(i)}’s setlist is in: ${ins} scored.` : `${nightName(i)}’s setlist is in.`;
    return show ? `${nightName(i)} has started: ${ins} locked in, scored once its setlist is in.` : `${nightName(i)} has started, scored once its setlist is in.`;
  }

  function renderEntry(v) {
    const S = HUB.sixer, f = v.five, n = f.picks.length, saved = v.mine.get(f.night);
    const kept = saved ? (same(f, own(saved)) ? 'saved' : 'changes not saved') : 'not saved yet';
    v.head.textContent = `Your five for ${nightName(v.i)} · ${n} of ${S.FIVE} songs · up to ${most(f, v.prices)} points · ${kept}`;
    const tag = (t, kind, label) => el('button', { type: 'button', class: 'sx-tag', 'data-title': t, 'data-tag': kind, 'aria-pressed': String(f[kind] === t), text: label });
    v.picksEl.replaceChildren(...f.picks.map((t) => el('li', { class: 'sx-slot' }, [
      el('span', { class: 'sx-pts num', text: String(v.prices.byTitle.get(t).points) }), el('span', { class: 'sx-t', text: t }),
      tag(t, 'opener', 'Opener'), tag(t, 'encore', 'Encore'),
      el('button', { type: 'button', class: 'sx-drop', 'data-title': t, 'aria-label': `Take ${t} off your five`, text: '×' })])),
    ...(n < S.FIVE ? [el('li', { class: 'sx-slot sx-left muted', text: `${S.FIVE - n} place${S.FIVE - n === 1 ? '' : 's'} left: pick songs from the list` })] : []));
    v.pool.render();
    renderShare(v);
  }

  // The most a five can score: every song played and both tags right.
  function most(f, prices) {
    const { OPENER_BONUS, ENCORE_BONUS } = HUB.sixerScore;
    return f.picks.reduce((a, t) => a + (prices.byTitle.get(t)?.points || 0), 0) + (f.opener ? OPENER_BONUS : 0) + (f.encore ? ENCORE_BONUS : 0);
  }

  // Share is offered for the reader's five as saved: on an open night once it is saved, on a played
  // night whenever they have one. The picture is drawn ahead so the press still counts as theirs.
  function renderShare(v) {
    const night = v.nights[v.i], saved = v.mine.get(night.date);
    const ok = !!saved && (night.five !== 'open' || same(v.five, own(saved)));
    v.share.hidden = !ok;
    if (!ok) return;
    const F = HUB.fiveShare.facts(saved, v.i, night.started, night.setlist, v.prices);
    const key = JSON.stringify(F);
    if (key === v.pictureOf) return;
    v.pictureOf = key;
    v.picture = HUB.fiveShare.picture(F);
    v.picture.catch(() => {});
  }

  // tell: (text, state), the status line beside the button pressed.
  async function sharePicture(v, picture, tell) {
    let blob;
    try { blob = await picture; } catch (e) { return tell('The picture could not be made in this browser.', 'error'); }
    const how = await HUB.fiveShare.share(blob);
    if (!v.gone && SHARED[how]) tell(SHARED[how], 'sent');
    return how;
  }

  function say(v, text, state) {
    v.status.textContent = text;
    v.status.dataset.state = state;
  }

  function changed(v, five) {
    v.five = five;
    v.kept = { ...five, name: v.name };
    HUB.sixerApi.writeFiveDraft(v.kept);
    renderEntry(v);
  }

  function toggle(v, title) {
    if (!v.five || v.nights[v.i].five !== 'open') return undefined;
    const f = v.five;
    if (f.picks.includes(title)) {
      return changed(v, { ...f, picks: f.picks.filter((t) => t !== title), opener: f.opener === title ? '' : f.opener, encore: f.encore === title ? '' : f.encore });
    }
    if (f.picks.length >= HUB.sixer.FIVE) return say(v, `Your five is full. Take a song off to make room.`, 'error');
    say(v, '', '');
    return changed(v, { ...f, picks: [...f.picks, title] });
  }

  // A song is the opener or the encore pick, never both; pressing a tag again takes it off.
  function tagged(v, title, kind) {
    const other = kind === 'opener' ? 'encore' : 'opener', f = v.five;
    const next = { ...f, [kind]: f[kind] === title ? '' : title };
    changed(v, next[other] === title && next[kind] === title ? { ...next, [other]: '' } : next);
  }

  function refusal(r) {
    if (r.status === 409) return 'Someone else already plays under that name. Pick another.';
    if (r.status === 429) return 'Too many saves from here just now. Try again in a few minutes.';
    if (r.status === 425) return 'This night isn’t open for picks yet.';
    if (r.status === 400 && r.error) return `Your five was not saved: ${r.error}.`;
    if (r.status === 0) return 'Your five was not saved: the game can’t be reached from this copy of the page.';
    return 'The game is not taking fives right now. Try again soon.';
  }

  async function submit(v) {
    const S = HUB.sixer, f = v.five, name = v.name.trim();
    if (f.picks.length < S.FIVE) return say(v, `Pick ${S.FIVE - f.picks.length} more song${S.FIVE - f.picks.length === 1 ? '' : 's'}.`, 'error');
    if (name.length < 2) return say(v, 'Give a name of 2 to 24 characters for the board.', 'error');
    v.save.disabled = true;
    say(v, 'Saving…', 'busy');
    const r = await HUB.sixerApi.five({ ...f, name }, v.trap.value);
    v.save.disabled = false;
    if (v.gone) return undefined;
    if (r.status === 423) {
      say(v, `Too late: ${nightName(v.i)} has started and its fives are locked.`, 'error');
      return load(v);
    }
    if (!r.ok) return say(v, refusal(r), 'error');
    v.mine = new Map(v.mine).set(f.night, { ...own(f), name });
    renderEntry(v);
    say(v, `Saved. You can change it until ${S.startWords(v.i)}.`, 'sent');
    return load(v);
  }

  // What the server says: each night's state, setlist and count of fives, every five of the nights
  // played, and this device's own fives and name; read on load and again after each save of the reader's own.
  async function load(v) {
    const [state, mine] = await Promise.all([HUB.sixerApi.state(), HUB.sixerApi.mine()]);
    if (v.gone) return;
    v.server = state.ok ? state.data : v.server || null;
    if (state.ok && Array.isArray(state.data.nights)) {
      v.nights = state.data.nights;
      v.fives = state.data.fives || [];
    }
    if (mine.ok) {
      const fives = (mine.json && mine.json.fives) || [];
      v.mine = new Map(fives.map((f) => [f.night, f]));
      const latest = fives[fives.length - 1];
      if (!v.name) v.name = latest ? latest.name : mine.data ? mine.data.name : (HUB.sixerApi.readDraft() || {}).name || '';
    }
    choose(v, v.loaded && v.server ? keepOrFirst(v) : firstNight(v.nights));
    v.loaded = true;
  }
  // After a reload of the state, stay on the night shown unless it has just opened a newer one.
  const keepOrFirst = (v) => (v.nights.some((n) => n.five === 'open') && v.nights[v.i].five !== 'open' ? firstNight(v.nights) : v.i);

  function mount(v) {
    if (v.thin) return { destroy() {} };
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    v.pool.wire(on);
    on(v.tabs, 'click', (e) => { const b = e.target.closest('button'); if (b) { say(v, '', ''); choose(v, Number(b.dataset.i)); } });
    on(v.picksEl, 'click', (e) => {
      const drop = e.target.closest('.sx-drop'), t = e.target.closest('.sx-tag');
      if (drop) toggle(v, drop.dataset.title);
      if (t) tagged(v, t.dataset.title, t.dataset.tag);
    });
    on(v.nameEl, 'input', () => { v.name = v.nameEl.value; if (v.five) changed(v, v.five); });
    on(v.save, 'click', () => submit(v));
    on(v.share, 'click', () => sharePicture(v, v.picture, (text, state) => say(v, text, state)));
    const lockTimer = setInterval(() => tick(v), 30000);
    load(v);
    return { destroy() { v.gone = true; clearInterval(lockTimer); off.forEach((f) => f()); } };
  }

  // Fill the empty places with the songs played most in the window that the run hasn't played yet.
  function likeliest(v) {
    const S = HUB.sixer, night = v.nights[v.i];
    if (night.five !== 'open') return `${nightName(v.i)} isn’t open for picks, so there is no five to fill.`;
    const room = S.FIVE - v.five.picks.length;
    if (!room) return `Your five is full, worth up to ${most(v.five, v.prices)} points. Take one off to make room.`;
    const add = v.pool.rows.filter((r) => !v.five.picks.includes(r.title)).sort((a, b) => b.rate - a.rate || a.title.localeCompare(b.title)).slice(0, room);
    changed(v, { ...v.five, picks: [...v.five.picks, ...add.map((r) => r.title)] });
    return `Added ${add.length} of the songs played most in the last ${v.prices.window} setlists that the run hasn’t played yet: up to ${most(v.five, v.prices)} points.`;
  }

  // The staples the run hasn't played yet: the 1-point songs a room expects any night now.
  function stillWaiting(v) {
    const rows = HUB.sixerScore.pool(v.prices, v.nights, v.nights.length).filter((r) => r.tier === 'staple');
    if (v.nights[v.i].five === 'open') v.pool.showTier('staple');
    if (!rows.length) return 'The run has played every staple.';
    const names = rows.slice(0, 3).map((r) => r.title);
    return `${fmt(rows.length)} staple${rows.length === 1 ? ' hasn’t' : 's haven’t'} been played this run yet, led by ${names.join(', ')}.`;
  }

  const tries = [
    { label: 'Fill it with the likeliest', run: likeliest },
    { label: 'Staples still waiting', run: stillWaiting },
  ];

  // The tile: five places, two filled in.
  function art() {
    const cells = Array.from({ length: 5 }, (_, i) => ['rect', { x: 22 + i * 16, y: 14, width: 12, height: 12,
      fill: i < 2 ? 'var(--return)' : 'none', stroke: i < 2 ? 'none' : 'var(--rule)', 'stroke-width': 0.9 }]);
    return HUB.tileArt(cells);
  }

  HUB.register({ id: 'tonights-five', by: 'dommango', order: 2.6, group: 'games', title: 'Tonight’s Five', badge: 'Every night of the run', badgeTone: 'accent',
    does: () => HUB.homeGames.words().five,
    how: 'Pick five songs for one Ardmore night. Each night locks at 8:00 pm Eastern, 7:00 on Night 1.',
    art, tries, poster, mount });
})();
