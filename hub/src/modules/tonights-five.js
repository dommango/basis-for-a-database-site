// Tonight's Five: five songs for one night of a run (five-runs.js), from the songs the run hasn't played
// yet, one of them tagged for the night's opener and one for its encore. On the runs after Ardmore every
// night is open from the start; at Ardmore each night opened once the night before it had a confirmed
// setlist. A five changes freely until the server's clock reaches its start, every five for it is shown
// then, and it is scored once its own setlist is in (sixer-score.js).
// The page opens on the run the server says is on now; the others, over or still to come, are a press away.
(function () {
  const { el, fmt } = HUB;
  const SHARED = Object.freeze({ copied: 'Picture copied: paste it into a post.', saved: 'Picture saved.' });

  const blank = (night) => ({ night, picks: [], opener: '', encore: '' });
  const fields = (f) => [f.night, f.picks, f.opener, f.encore];
  const same = (a, b) => !!a && !!b && JSON.stringify(fields(a)) === JSON.stringify(fields(b));
  const own = (f) => ({ night: f.night, picks: [...f.picks], opener: f.opener || '', encore: f.encore || '' });
  const nightName = (i) => `Night ${i + 1}`;
  const ON_MS = 5 * 3600_000;   // how long after its start a night with no setlist yet is still being played

  // The run's nights as a page with no game server knows them: no setlists, so nothing open.
  function offlineNights(RUN) {
    return RUN.nights.map((date, i) => ({ date, startsAt: RUN.starts[i], started: Date.now() >= Date.parse(RUN.starts[i]),
      setlist: null, five: i < HUB.sixer.FIVE_FROM ? 'none' : 'waiting', fives: 0 }));
  }

  // The night to show first: on a run whose nights open together the one being played, then the first one
  // open, else the latest one played, else the next one waiting.
  function firstNight(nights, run, now = Date.now()) {
    const { FIVE_FROM } = HUB.sixer;
    const on = run.openAll ? nights.findIndex((n) => n.five === 'started' && !n.setlist && now < Date.parse(n.startsAt) + ON_MS) : -1;
    if (on >= 0) return on;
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
    const S = HUB.sixer, run = HUB.fiveRuns.current(), prices = HUB.fiveRuns.prices(run, ctx);
    if (prices.rows.length < S.PICKS) return HUB.tooThin(root, `The archive offers fewer than ${S.PICKS} songs to pick from, so there is no five to pick.`);
    const kept = HUB.sixerApi.readFiveDraft();
    // run: the run shown; asked: the one the reader chose, or null for whichever is on now.
    const v = { ctx, run, asked: null, prices, server: undefined, nights: offlineNights(run), fives: [], mine: new Map(), i: null, five: null,
      kept: kept ? kept.nights : {}, name: kept ? kept.name : '', gone: false };
    v.lede = el('p', { class: 'lede sx-lede' });
    v.result = el('section', { class: 'sx-last', 'aria-label': 'The last night scored', hidden: true });
    v.runs = el('div', { class: 'switch sx-runs', role: 'group', 'aria-label': 'Runs' }, HUB.fiveRuns.list().map((x) => el('button', { type: 'button', 'data-run': x.id, text: x.short })).reverse());
    v.swap = el('p', { class: 'sx-swap', hidden: true });
    v.lock = el('p', { class: 'sx-countdown', role: 'timer' });
    v.tabs = el('div', { class: 'switch sx-nights', role: 'group', 'aria-label': 'Nights' });
    v.note = el('p', { class: 'sx-count mono' });
    v.meanwhile = el('p', { class: 'sx-meanwhile', hidden: true }, ['While you wait: ',
      el('a', { class: 'link', href: '#name-that-jam', text: 'today’s Call the Jam →', onclick: HUB.hub.go('name-that-jam') })]);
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
    v.pool = HUB.sixerPool.make({ heading: 'Songs not yet played this run, and their points', rows: prices.rows, window: prices.window, tiers: prices.tiers,
      picked: () => (v.five ? v.five.picks : []), onPick: (t) => toggle(v, t) });
    // On a phone the list runs for screens under the card, so the count and a Save follow the reader down it (sixer.css).
    v.barCount = el('p', { class: 'sx-bar-n' });
    v.barSaid = el('p', { class: 'sx-bar-said' });
    v.barSave = el('button', { type: 'button', class: 'btn sx-bar-save', text: 'Save my five' });
    v.pool.el.append(el('div', { class: 'sx-bar' }, [v.barSaid, v.barCount, v.barSave]));
    v.entry = el('div', { class: 'sx-grid' }, [el('section', { class: 'sx-card', 'aria-label': 'Your five' }, [v.head, v.picksEl, v.form]), v.pool.el]);
    v.board = el('section', { class: 'sx-cards', 'aria-label': 'Every five for the night' });
    v.runBoard = el('section', { class: 'sx-cards', 'aria-label': 'The run so far' });
    // A night's board is hidden until its picks lock, then leads the page; on an open night the last result does.
    v.rules = el('p', { class: 'sx-rules muted' });
    root.append(v.lede, v.runs, v.lock, v.tabs, v.note, v.swap, v.meanwhile, v.shareRow, v.board, v.result, v.entry, v.runBoard, v.rules);
    choose(v, firstNight(v.nights, run));
    return v;
  }

  function rulesFor(run) {
    const { FIVE } = HUB.sixer, { OPENER_BONUS, ENCORE_BONUS } = HUB.sixerScore, { least, most } = HUB.fiveRuns.POINTS;
    const worth = run.openAll ? `each of your five songs earns its points if it’s played that night. Points run from ${least} for a likely song to ${most} for a long shot. `
      : `each of your ${FIVE} songs earns its Sixer Card points if it is played that night. `;
    const swap = run.openAll ? 'If one you’ve already saved is played on an earlier night, swap it before the lock: left in, it scores only if it’s played again on your night. ' : '';
    return `How it scores: ${worth}Tag one as the opener for ${OPENER_BONUS} more if it opens the night, and one for the encore for ${ENCORE_BONUS} more if it is played in the encore. `
      + `A song played earlier in the run can't be picked. ${swap}Free to play, for bragging rights and badges. Setlists come from discobiscuits.net.`;
  }

  function ledeFor(run) {
    if (!run.openAll) return `: five songs for one Ardmore night, every night of the run from Night ${HUB.sixer.FIVE_FROM + 1}. Each night locks at 8:00 pm Eastern, 7:00 on Night 1.`;
    return `: five songs for each night ${run.place}. Pick any night ahead of time; each one locks at show time.`;
  }

  // The songs on a saved or drafted five that an earlier night has since played: left in a saved one, they
  // score only if they're played again on the five's own night, so say so.
  function played(five, rows) {
    const offered = new Set(rows.map((r) => r.title));
    return five.picks.filter((t) => !offered.has(t));
  }

  // Show night i: its pool, and the reader's five for it (kept, saved or blank) if it is open.
  function choose(v, i) {
    v.i = i;
    const night = v.nights[i], rows = HUB.sixerScore.pool(v.prices, v.nights, i);
    v.pool.setRows(rows);
    const saved = v.mine.get(night.date);
    const start = night.five === 'open' && v.kept[night.date] ? v.kept[night.date] : saved ? own(saved) : blank(night.date);
    v.five = usable(start, rows);
    const gone = night.five === 'open' ? played(start, rows) : [];
    v.swap.hidden = !gone.length;
    const [others, again] = gone.length === 1 ? ['another song', 'it scores only if it’s'] : ['other songs', 'they score only if they’re'];
    const left = saved && gone.every((t) => saved.picks.includes(t)) ? `, or ${again} played again that night` : '';
    v.swap.textContent = gone.length ? `Already played this run: ${gone.join(', ')}. Pick ${others} and save again${left}.` : '';
    v.nameEl.value = v.name;
    render(v);
  }

  function render(v) {
    const S = HUB.sixer, night = v.nights[v.i], open = night.five === 'open';
    v.lede.replaceChildren(el('b', { text: v.run.title }), ledeFor(v.run));
    v.rules.textContent = rulesFor(v.run);
    for (const b of v.runs.children) b.setAttribute('aria-pressed', String(b.dataset.run === v.run.id));
    renderLock(v);
    v.tabs.replaceChildren(...v.nights.slice(S.FIVE_FROM).map((n, k) => el('button', { type: 'button', 'data-i': String(k + S.FIVE_FROM),
      'aria-pressed': String(k + S.FIVE_FROM === v.i), text: `${nightName(k + S.FIVE_FROM)} · ${v.run.dayWords(k + S.FIVE_FROM)}` })));
    v.note.textContent = noteFor(v, night);
    v.meanwhile.hidden = !v.server || night.five !== 'waiting';
    v.entry.hidden = !open;
    const home = open ? v.form : v.shareRow;
    if (v.acts.parentNode !== home) home.append(v.acts, v.status);
    v.save.hidden = !open;
    if (open) renderEntry(v);
    else renderShare(v);
    HUB.fiveResult.render(v.result, v, {
      share: (status) => sharePicture(v, v.resultPicture, (text, state) => write(status, text, state)),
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

  // When a run that follows another opens: once that one is scored, by its opening time at the latest.
  function opening(run) {
    const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(run.opensAt));
    const before = run.after && HUB.fiveRuns.byId(run.after);
    return `by noon ET on ${day.replace(',', '')}${before ? `, or as soon as ${before.short}’s last setlist is in` : ''}`;
  }

  // The count is held back until it says something worth reading: ten or more fives.
  function noteFor(v, night) {
    const S = HUB.sixer, W = v.run, i = v.i, show = night.fives >= 10, ins = `${fmt(night.fives)} five${night.fives === 1 ? '' : 's'}`;
    if (v.server === undefined) return 'Checking where the run stands…';
    if (v.server === null && v.asked) return `The game can’t be reached right now. Press ${W.short} to try again.`;
    if (v.server === null) return 'This copy of the page can’t reach the game, so fives can only be picked on the site itself.';
    if (night.five === 'open') {
      const where = W.at.length > 1 ? ` ${W.where(i)}` : '';
      return show ? `${nightName(i)}${where}: ${ins} in so far. Picks lock at ${W.startWords(i)}.` : `${nightName(i)}${where} is open for picks. Picks lock at ${W.startWords(i)}.`;
    }
    if (night.five === 'waiting' && W.openAll) return `${nightName(i)} ${W.where(i)} opens for picks ${opening(W)}. It locks at ${W.startWords(i)}.`;
    if (night.five === 'waiting' && i === S.FIVE_FROM) return `${nightName(i)} is open for picks until ${W.startWords(i)}.`;
    if (night.five === 'waiting') return `${nightName(i)} opens by noon ET on ${W.openingDay(i)}, as soon as ${nightName(i - 1)}’s setlist is in. It locks at ${W.shortStart(i)}.`;
    if (night.setlist) return show ? `${nightName(i)}’s setlist is in: ${ins} scored.` : `${nightName(i)}’s setlist is in.`;
    return show ? `${nightName(i)} has started: ${ins} locked in, scored once its setlist is in.` : `${nightName(i)} has started, scored once its setlist is in.`;
  }

  function renderEntry(v) {
    const S = HUB.sixer, f = v.five, n = f.picks.length, saved = v.mine.get(f.night);
    const kept = saved ? (same(f, own(saved)) ? 'saved' : 'changes not saved') : 'not saved yet';
    v.head.textContent = `Your five for ${nightName(v.i)} · ${n} of ${S.FIVE} songs · up to ${most(f, v.prices)} points · ${kept}`;
    v.barCount.replaceChildren(el('b', { text: `${n} of ${S.FIVE} songs` }), ' ', el('span', { text: kept }));
    for (const b of [v.save, v.barSave]) b.classList.toggle('sx-ready', n === S.FIVE && kept !== 'saved');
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
    const F = HUB.fiveShare.facts(saved, v.i, night.started, night.setlist, v.prices, v.run.id);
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
    const how = await HUB.fiveShare.share(blob, v.run);
    if (!v.gone && SHARED[how]) tell(SHARED[how], 'sent');
    return how;
  }

  function write(line, text, state) {
    line.textContent = text;
    line.dataset.state = state;
  }

  function say(v, text, state) {
    for (const line of [v.status, v.barSaid]) write(line, text, state);
  }

  function changed(v, five) {
    v.five = five;
    v.kept = { ...v.kept, [five.night]: five };
    HUB.sixerApi.writeFiveDraft({ name: v.name, nights: v.kept });
    say(v, '', '');
    renderEntry(v);
  }

  function toggle(v, title) {
    if (!v.five || v.nights[v.i].five !== 'open') return undefined;
    const f = v.five;
    if (f.picks.includes(title)) return changed(v, { ...f, picks: f.picks.filter((t) => t !== title), opener: f.opener === title ? '' : f.opener, encore: f.encore === title ? '' : f.encore });
    if (f.picks.length >= HUB.sixer.FIVE) return say(v, `Your five is full. Take a song off to make room.`, 'error');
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

  // The name field is at the top of the page: a save pressed in the foot bar goes there when the name is what's wrong.
  function toName(v) {
    v.nameEl.focus({ preventScroll: true });
    v.nameEl.scrollIntoView({ block: 'center' });
  }

  async function submit(v, fromBar = false) {
    const S = HUB.sixer, f = v.five, name = v.name.trim(), i = v.i, run = v.run;
    if (f.picks.length < S.FIVE) return say(v, `Pick ${S.FIVE - f.picks.length} more song${S.FIVE - f.picks.length === 1 ? '' : 's'}.`, 'error');
    if (name.length < 2) {
      if (fromBar) toName(v);
      return say(v, 'Give a name of 2 to 24 characters for the board.', 'error');
    }
    v.save.disabled = v.barSave.disabled = true;
    say(v, 'Saving…', 'busy');
    const r = await HUB.sixerApi.five({ ...f, name }, v.trap.value);
    v.save.disabled = v.barSave.disabled = false;
    if (v.gone) return undefined;
    // The reader may have turned to another night or run since: then what is said names the one saved.
    const here = v.run.id === run.id;
    const tell = (text, state) => say(v, here && v.i === i ? text : `${run.short}, ${nightName(i)}: ${text}`, state);
    if (r.status === 423) {
      tell(`Too late: ${nightName(i)} has started and its fives are locked.`, 'error');
      return load(v);
    }
    if (!r.ok) {
      if (fromBar && here && v.i === i && r.status === 409) toName(v);
      return tell(refusal(r), 'error');
    }
    if (here) v.mine = new Map(v.mine).set(f.night, { ...own(f), name });
    renderEntry(v);
    tell(`Saved. You can change it until ${run.startWords(i)}.`, 'sent');
    return load(v);
  }

  // What the server says: each night's state, setlist and count of fives, every five of the nights
  // played, and this device's own fives and name; read on load and again after each save of the reader's own.
  async function load(v) {
    const asked = v.asked, [state, mine] = await Promise.all([HUB.sixerApi.state(asked), HUB.sixerApi.mine(asked)]);
    if (v.gone || v.asked !== asked) return;
    const run = state.ok && state.data.run && HUB.fiveRuns.byId(state.data.run.id);
    if (run) setRun(v, run, state.data.prior);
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
    choose(v, v.loaded && v.server ? keepOrFirst(v) : firstNight(v.nights, v.run));
    v.loaded = true;
  }

  // The page turns to a run: its words, and its prices worked out once from the setlists before it.
  function setRun(v, run, prior = []) {
    const key = JSON.stringify([run.id, prior]);
    if (key === v.runKey) return;
    v.runKey = key;
    if (run.id !== v.run.id) v.loaded = false;
    v.run = run;
    v.prices = HUB.fiveRuns.prices(run, v.ctx, prior);
    v.pool.setPrices(v.prices);
    v.pictureOf = null;
    v.resultOf = null;
  }

  // The reader turns to another run: nothing of the last one stays while the server is asked.
  function turn(v, id) {
    const run = HUB.fiveRuns.byId(id);
    if (run.id === v.run.id && v.server !== null) return;
    say(v, '', '');
    v.asked = id;
    v.server = undefined;
    v.nights = offlineNights(run);
    v.fives = [];
    v.mine = new Map();
    setRun(v, run);
    choose(v, 0);
    load(v);
  }
  // After a reload of the state, stay on the night shown unless it has just opened a newer one.
  const keepOrFirst = (v) => (v.nights.some((n) => n.five === 'open') && v.nights[v.i].five !== 'open' ? firstNight(v.nights, v.run) : v.i);

  function mount(v) {
    if (v.thin) return { destroy() {} };
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    v.pool.wire(on);
    on(v.runs, 'click', (e) => { const b = e.target.closest('button'); if (b) turn(v, b.dataset.run); });
    on(v.tabs, 'click', (e) => { const b = e.target.closest('button'); if (b) { say(v, '', ''); choose(v, Number(b.dataset.i)); } });
    on(v.picksEl, 'click', (e) => {
      const drop = e.target.closest('.sx-drop'), t = e.target.closest('.sx-tag');
      if (drop) toggle(v, drop.dataset.title);
      if (t) tagged(v, t.dataset.title, t.dataset.tag);
    });
    on(v.nameEl, 'input', () => { v.name = v.nameEl.value; if (v.five) changed(v, v.five); });
    on(v.save, 'click', () => submit(v));
    on(v.barSave, 'click', () => submit(v, true));
    on(v.share, 'click', () => sharePicture(v, v.picture, (text, state) => say(v, text, state)));
    const lockTimer = setInterval(() => tick(v), 30000);
    load(v);
    return { destroy() { v.gone = true; clearInterval(lockTimer); off.forEach((f) => f()); } };
  }

  // Fill the empty places with the likeliest songs the run hasn't played yet, leaving out any the reader has
  // already saved for another of its open nights.
  function likeliest(v) {
    const S = HUB.sixer, night = v.nights[v.i];
    if (night.five !== 'open') return `${nightName(v.i)} isn’t open for picks, so there is no five to fill.`;
    const room = S.FIVE - v.five.picks.length;
    if (!room) return `Your five is full, worth up to ${most(v.five, v.prices)} points. Take one off to make room.`;
    const elsewhere = new Set(v.run.openAll ? v.nights.filter((n) => n.five === 'open' && n !== night).flatMap((n) => (v.mine.get(n.date) || { picks: [] }).picks) : []);
    const add = v.pool.rows.filter((r) => !v.five.picks.includes(r.title) && !elsewhere.has(r.title)).sort((a, b) => b.rate - a.rate || a.title.localeCompare(b.title)).slice(0, room);
    changed(v, { ...v.five, picks: [...v.five.picks, ...add.map((r) => r.title)] });
    if (v.run.openAll) return `Added ${add.length === 1 ? 'the likeliest song' : `the ${add.length} likeliest songs`} the run hasn’t played yet: up to ${most(v.five, v.prices)} points.`;
    return `Added ${add.length} of the songs played most in the last ${v.prices.window} setlists that the run hasn’t played yet: up to ${most(v.five, v.prices)} points.`;
  }

  // The cheapest songs the run hasn't played yet: the ones a room expects any night now.
  function stillWaiting(v) {
    const [tier] = v.prices.tiers, rows = HUB.sixerScore.pool(v.prices, v.nights, v.nights.length).filter((r) => r.tier === tier.id);
    if (v.nights[v.i].five === 'open') v.pool.showTier(tier.id);
    if (!rows.length) return `The run has played every ${tier.one}.`;
    const names = rows.slice(0, 3).map((r) => r.title);
    return `${fmt(rows.length)} ${rows.length === 1 ? `${tier.one} hasn’t` : `${tier.name} haven’t`} been played this run yet, led by ${names.join(', ')}.`;
  }

  const tries = [
    { label: 'Fill it with the likeliest', run: likeliest },
    { label: 'Likely songs still waiting', run: stillWaiting },
  ];

  // The tile: five places, two filled in, low enough to leave the countdown (core/home-games.js) room above them.
  function art() {
    const cells = Array.from({ length: 5 }, (_, i) => ['rect', { x: 22 + i * 16, y: 30, width: 12, height: 12,
      fill: i < 2 ? 'var(--return)' : 'none', stroke: i < 2 ? 'none' : 'var(--rule)', 'stroke-width': 0.9 }]);
    return HUB.tileArt(cells);
  }

  HUB.register({ id: 'tonights-five', by: 'dommango', order: 2.6, group: 'games', title: 'Tonight’s Five', badge: () => HUB.homeGames.words().fiveBadge, badgeTone: 'accent',
    top: () => HUB.homeGames.countdownNode(),
    does: () => HUB.homeGames.words().five,
    how: 'Pick five songs for one night of the run. Each night locks at show time.',
    art, tries, poster, mount });
})();
