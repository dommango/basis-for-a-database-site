// Sixer Card: call the Ardmore run before Night 1. Twelve songs, each worth what the archive says it is
// (sixer-card-prices.js), plus the run's first and last song and a guess at its segues for the tie-break.
// The card is saved to the page's own server under a name and this device's key, changes freely until
// the server's clock reaches the run's start, and every card is shown once it has, scored
// from each night's confirmed setlist (sixer-score.js). A saved card can be shared as a picture
// (sixer-card-share.js). Once cards lock, the page points a fan who missed it to Tonight's Five.
(function () {
  const { el, fmt } = HUB;
  const SHARED = Object.freeze({ copied: 'Picture copied: paste it into a post.', saved: 'Picture saved.' });

  const blank = () => ({ picks: [], opener: '', closer: '', segues: null, name: '' });
  const fields = (c) => [c.picks, c.opener, c.closer, c.segues, c.name];
  const same = (a, b) => !!a && !!b && JSON.stringify(fields(a)) === JSON.stringify(fields(b));
  const ownCard = (c) => ({ picks: [...c.picks], opener: c.opener, closer: c.closer, segues: c.segues, name: c.name });

  // A kept card keeps only the songs this price list still offers.
  function usable(card, prices) {
    if (!card) return null;
    const offered = (t) => prices.byTitle.has(t);
    return { ...card, picks: [...new Set(card.picks.filter(offered))].slice(0, HUB.sixer.PICKS),
      opener: offered(card.opener) ? card.opener : '', closer: offered(card.closer) ? card.closer : '' };
  }

  function songSelect(v, cls, label) {
    const titles = [...v.prices.rows].sort((a, b) => a.title.localeCompare(b.title));
    return el('select', { class: 'pick ' + cls, 'aria-label': label }, [
      el('option', { value: '', text: 'Pick a song' }),
      ...titles.map((r) => el('option', { value: r.title, text: r.title })),
    ]);
  }
  // verdict: where a call's result goes once the night that settles it is in.
  const field = (label, control, hint, verdict) => el('label', { class: 'sx-field' }, [el('span', { class: 'label' }, [label, verdict]), control,
    ...(hint ? [el('span', { class: 'sx-hint muted', text: hint })] : [])]);

  function poster(root, ctx) {
    const S = HUB.sixer, prices = S.prices(ctx);
    if (prices.rows.length < S.PICKS) return HUB.tooThin(root, `The archive offers fewer than ${S.PICKS} songs to pick from, so there is no card to fill.`);
    const draft = usable(HUB.sixerApi.readDraft(), prices);
    const v = { ctx, prices, card: draft || blank(), drafted: !!draft, saved: null, server: undefined, cards: [], nights: [],
      locked: Date.now() >= Date.parse(S.RUN.locksAt), gone: false };
    v.lede = el('p', { class: 'lede sx-lede' });
    v.lock = el('p', { class: 'sx-countdown', role: 'timer' });
    v.count = el('p', { class: 'sx-count mono' });
    v.cardHead = el('h2', { class: 'label sx-h' });
    v.picksEl = el('ol', { class: 'sx-picks' });
    v.openerCall = el('span', { class: 'sx-call' });
    v.closerCall = el('span', { class: 'sx-call' });
    v.opener = songSelect(v, 'sx-opener', 'First song of Night 1');
    v.closer = songSelect(v, 'sx-closer', 'Last song of Night 6, encore included');
    v.segues = el('input', { class: 'sx-input sx-segues', type: 'number', min: '0', max: '400', step: '1', inputmode: 'numeric', placeholder: 'usually 35 to 60' });
    v.name = el('input', { class: 'sx-input sx-name', type: 'text', maxlength: '24', autocomplete: 'nickname', spellcheck: 'false' });
    v.trap = el('input', { class: 'fb-trap', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    v.save = el('button', { type: 'button', class: 'btn sx-save', text: 'Save my card' });
    v.share = el('button', { type: 'button', class: 'btn sx-share', text: 'Share my card', hidden: true });
    v.status = el('p', { class: 'sx-status', role: 'status', 'aria-live': 'polite' });
    v.calls = el('div', { class: 'sx-calls' }, [
      field(`First song of Night 1 · ${S.CALL_POINTS} points · any song`, v.opener, null, v.openerCall),
      field(`Last song of Night 6, encore included · ${S.CALL_POINTS} points · any song`, v.closer, null, v.closerCall),
      field('How many segues across the six nights? · breaks a tie', v.segues,
        'A segue is one song running straight into the next with no stop, the > in a setlist. Recent shows average 7 or 8 a night.'),
      field('Your name on the board', v.name),
      v.trap, el('div', { class: 'sx-acts' }, [v.save, v.share]), v.status,
    ]);
    v.pool = HUB.sixerPool.make({ heading: `Songs and their points · from the last ${prices.window} setlists before Night 1`, rows: prices.rows,
      window: prices.window, picked: () => v.card.picks, onPick: (t) => toggle(v, t) });
    v.late = el('p', { class: 'sx-late' });
    v.boardHead = el('h2', { class: 'label sx-h' });
    v.boardEl = el('ol', { class: 'sx-board' });
    v.jump = HUB.fiveBoard.jump('Jump to my card', 'sixer-card', v.boardEl);
    v.board = el('section', { class: 'sx-cards', 'aria-label': 'Every card' }, [v.boardHead, v.jump, v.boardEl]);
    // The board is hidden until cards lock, then leads the page.
    root.append(v.lede, v.lock, v.board, v.count, v.late, el('div', { class: 'sx-grid' }, [
      el('section', { class: 'sx-card', 'aria-label': 'Your card' }, [v.cardHead, v.picksEl, v.calls]), v.pool.el]),
    el('p', { class: 'sx-rules muted' }, [
      `How it scores: each of your ${S.PICKS} songs earns its points if it is played on any of the six nights. `
      + `The first song of Night 1 and the last song of Night 6 are worth ${S.CALL_POINTS} points each. The closest guess at the run’s segues breaks a tie. `
      + 'A song’s points come from the real archive — how often the band’s actually played it lately — and lock in for good once Night 1 starts. '
      + 'Free to play, for bragging rights and badges. Setlists come from discobiscuits.net. ',
      el('a', { class: 'link', href: '#sixer-card-rules', text: 'Full rules →', onclick: HUB.hub.go('sixer-card-rules') }),
    ]));
    fill(v);
    render(v);
    return v;
  }

  // The inputs show the card; done only when a whole card arrives, never while the reader types.
  function fill(v) {
    v.opener.value = v.card.opener;
    v.closer.value = v.card.closer;
    v.segues.value = v.card.segues == null ? '' : String(v.card.segues);
    v.name.value = v.card.name;
  }

  // The count is held back until it says something worth reading: ten or more entries.
  function countText(v) {
    if (v.server === undefined) return '';
    if (v.server === null) return 'This copy of the page can’t reach the game, so cards can only be saved on the site itself.';
    const n = v.cards.length || v.server.entries;
    if (n < 10) return '';
    return `${fmt(n)} card${n === 1 ? '' : 's'} ${v.locked ? 'locked in' : 'in so far'}.`;
  }

  // The board's rows, and the reader's own among them: the one under their saved card's name. Once a
  // night is confirmed each row has its score so far: most points first, the closest segue guess
  // breaking a tie.
  function standing(v) {
    const S = HUB.sixerScore, facts = S.runFacts(v.nights), scored = facts.confirmed > 0;
    const rows = scored ? S.cardBoard(v.cards, facts, v.prices) : v.cards.map((c) => ({ ...c, rank: null, score: null }));
    return { rows, scored, after: facts.lastConfirmed + 1, own: (v.saved && rows.find((c) => c.name === v.saved.name)) || null };
  }

  // What the reader's card could score, or once a night is confirmed, what it has.
  function headText(v, { rows, own, after }) {
    const S = HUB.sixer, B = HUB.fiveBoard, s = own && B.scoreOf(own);
    if (s) return `Your card · ${B.pointsWords(s.points)} after Night ${after} · ${B.place(own.rank)} of ${fmt(rows.length)} · ${B.playedWords(s.hits, s.of)}`;
    const kept = v.saved ? (same(v.card, v.saved) ? 'saved' : 'changes not saved') : 'not saved yet';
    return `Your card · ${v.card.picks.length} of ${S.PICKS} songs · up to ${S.ceiling(v.card, v.prices)} points · ${kept}`;
  }

  function renderCall(node, right) {
    node.textContent = right == null ? '' : right ? ' · ✓ called' : ' · missed';
    node.classList.toggle('sx-hit', !!right);
  }

  function render(v) {
    const S = HUB.sixer, { RUN, PICKS } = S, n = v.card.picks.length, now = standing(v), score = now.own && now.own.score;
    const hits = new Set(score ? score.hits : []);
    v.lede.replaceChildren(el('b', { text: RUN.title }), `: six nights at ${RUN.venue}, 14 to 20 December. `,
      v.locked ? 'Cards are locked: the run has started.' : el('span', {}, ['Cards lock at ', el('b', { text: RUN.lockWords }), '.']));
    renderLock(v);
    v.count.textContent = countText(v);
    v.cardHead.textContent = headText(v, now);
    v.jump.hidden = !v.locked || !now.own;
    renderCall(v.openerCall, score && score.opener);
    renderCall(v.closerCall, score && score.closer);
    const left = PICKS - n;
    v.picksEl.replaceChildren(...v.card.picks.map((t) => el('li', { class: hits.has(t) ? 'sx-slot sx-hit' : 'sx-slot' }, [
      el('span', { class: 'sx-pts num', text: String(v.prices.byTitle.get(t).points) }), hits.has(t) ? HUB.fiveBoard.tick() : null, el('span', { class: 'sx-t', text: t }),
      v.locked ? null : el('button', { type: 'button', class: 'sx-drop', 'data-title': t, 'aria-label': `Take ${t} off your card`, text: '×' })])),
    ...(left && !v.locked ? [el('li', { class: 'sx-slot sx-left muted', text: `${left} place${left === 1 ? '' : 's'} left: pick songs from the list` })] : []));
    for (const c of [v.opener, v.closer, v.segues, v.name]) c.disabled = v.locked;
    v.save.hidden = v.locked;
    v.pool.el.hidden = v.locked;
    renderShare(v);
    v.pool.render();
    renderLate(v);
    renderBoard(v, now);
  }

  // A live-updating line next to the lede: how long until cards lock, or nothing once they have.
  function renderLock(v) {
    const words = !v.locked && HUB.sixer.countdownWords(HUB.sixer.RUN.locksAt);
    v.lock.hidden = !words;
    if (words) v.lock.textContent = `Locks in ${words}.`;
  }

  // Every half minute the countdown moves on. Once it runs out on a page still open for cards, the
  // server is asked whether they have locked, again each half minute until it says they have.
  function tick(v) {
    renderLock(v);
    if (v.locked || v.asking || Date.now() < Date.parse(HUB.sixer.RUN.locksAt)) return;
    v.asking = true;
    loadState(v).finally(() => { v.asking = false; });
  }

  // Once cards lock, a fan who missed it is pointed to the games still open: Tonight's Five, and Name
  // That Jam once that is on the site.
  function renderLate(v) {
    v.late.hidden = !v.locked;
    if (!v.locked) return;
    const jam = HUB.registry.get('name-that-jam');
    v.late.replaceChildren('Missed the lock? Pick five songs for a night at a time in ', el('a', { href: '#tonights-five', text: 'Tonight’s Five' }),
      ...(jam ? [', or play ', el('a', { href: '#name-that-jam', text: jam.title }), ' any day'] : []), '.');
  }

  // Every card, the reader's own marked.
  function renderBoard(v, { rows, scored, after, own }) {
    const B = HUB.fiveBoard;
    v.board.hidden = !v.locked || !rows.length;
    v.boardHead.textContent = `Every card · ${fmt(rows.length)}${scored ? ` · scored after Night ${after}` : ''}`;
    const call = (right) => (right == null ? '' : right ? ' (called)' : '');
    B.redraw(v.boardEl, rows.map((c) => {
      const score = B.scoreOf(c);
      return B.row({ key: c.name, rank: c.rank, name: c.name, score, you: c === own }, [score ? B.line(B.playedWords(score.hits, score.of)) : null,
        B.picksLine(c.picks, c.score, {}),
        B.line(`First: ${c.opener}${call(c.score && c.score.opener)} · Last: ${c.closer}${call(c.score && c.score.closer)} · Segues: ${c.segues}`),
        B.badgeList(HUB.sixerScore.badges(c.score, c.picks, v.prices))]);
    }));
  }

  // Share is offered for the card as saved, never for changes not yet saved. Its picture is drawn as soon
  // as the card is saved, so pressing Share opens the sheet while the press still counts as the reader's.
  function renderShare(v) {
    const ok = !!v.saved && same(v.card, v.saved) && !missing(v.saved);
    v.share.hidden = !ok;
    if (!ok) return;
    const S = HUB.sixerScore, facts = S.runFacts(v.nights), scored = facts.confirmed > 0;
    const F = HUB.sixerShare.facts(v.saved, v.prices, v.locked, scored ? S.cardScore(v.saved, facts, v.prices) : null, facts.lastConfirmed + 1);
    const key = JSON.stringify(F);
    if (key === v.pictureOf) return;
    v.pictureOf = key;
    v.picture = HUB.sixerShare.picture(F);
    v.picture.catch(() => {});
  }

  async function sharePicture(v) {
    let blob;
    try { blob = await v.picture; } catch (e) { return say(v, 'The picture could not be made in this browser.', 'error'); }
    const how = await HUB.sixerShare.share(blob, v.locked);
    if (!v.gone && SHARED[how]) say(v, SHARED[how], 'sent');
    return how;
  }

  function say(v, text, state) {
    v.status.textContent = text;
    v.status.dataset.state = state;
  }

  function changed(v, card) {
    v.card = card;
    HUB.sixerApi.writeDraft(v.card);
    render(v);
  }

  function toggle(v, title) {
    if (v.locked) return;
    const { picks } = v.card;
    if (picks.includes(title)) return changed(v, { ...v.card, picks: picks.filter((t) => t !== title) });
    if (picks.length >= HUB.sixer.PICKS) return say(v, `Your card already holds ${HUB.sixer.PICKS} songs. Take one off to make room.`, 'error');
    say(v, '', '');
    return changed(v, { ...v.card, picks: [...picks, title] });
  }

  // The first thing a card still needs, in the order the form asks for it, or null when it is whole.
  function missing(card) {
    const { PICKS } = HUB.sixer;
    if (card.picks.length < PICKS) return `Pick ${PICKS - card.picks.length} more song${PICKS - card.picks.length === 1 ? '' : 's'}.`;
    if (!card.opener) return 'Call the first song of Night 1.';
    if (!card.closer) return 'Call the last song of Night 6.';
    if (card.segues == null) return 'Guess how many segues the six nights will have. It only breaks a tie, so a rough number is fine.';
    if (card.name.trim().length < 2) return 'Give a name of 2 to 24 characters for the board.';
    return null;
  }

  function refusal(r) {
    if (r.status === 409) return 'That name is taken. If it is your own card, open the site in the browser you saved it in: a card can only be changed there. If not, pick another name.';
    if (r.status === 429) return 'Too many saves from here just now. Try again in a few minutes.';
    if (r.status === 400 && r.error) return `The card was not saved: ${r.error}.`;
    if (r.status === 0) return 'The card was not saved: the game can’t be reached from this copy of the page.';
    return 'The game is not taking cards right now. Try again soon.';
  }

  async function submit(v) {
    const card = { ...v.card, name: v.card.name.trim() };
    const need = missing(card);
    if (need) return say(v, need, 'error');
    v.save.disabled = true;
    say(v, 'Saving…', 'busy');
    const r = await HUB.sixerApi.save(card, v.trap.value);
    v.save.disabled = false;
    if (v.gone) return undefined;
    if (r.status === 423) {
      v.locked = true;
      showSaved(v);
      render(v);
      return say(v, 'Too late: the run has started and cards are locked.', 'error');
    }
    if (!r.ok) return say(v, refusal(r), 'error');
    v.saved = r.data && r.data.picks ? ownCard(r.data) : ownCard(card);
    changed(v, ownCard(card));
    loadState(v);
    // Saving a card is the engagement the add-to-Home-Screen hint waits for (hub/src/core/pwa.js).
    HUB.pwa.engaged();
    return say(v, `Saved in this browser. Come back in this same browser to change it, until ${HUB.sixer.RUN.lockWords}.`, 'sent');
  }

  // What the server says: whether the run has started and how many cards are in, read on load and
  // again after each save of the reader's own.
  function loadState(v) {
    return HUB.sixerApi.state(HUB.sixer.RUN.id).then((r) => {
      if (v.gone) return;
      v.server = r.ok ? r.data : v.server || null;
      if (r.ok) { v.locked = r.data.locked; v.cards = r.data.cards || []; v.nights = r.data.nights || []; }
      if (v.locked) showSaved(v);
      render(v);
    });
  }

  // ...and this device's own card.
  function load(v) {
    loadState(v);
    HUB.sixerApi.mine(HUB.sixer.RUN.id).then((r) => {
      if (v.gone || !r.ok || !r.data) return;
      v.saved = ownCard(r.data);
      if (!v.drafted || v.locked) showSaved(v);
      render(v);
    });
  }

  // Once cards lock, the card on screen is the one the board holds, never a change left unsaved.
  function showSaved(v) {
    if (!v.saved) return;
    v.card = usable(v.saved, v.prices);
    fill(v);
  }

  function mount(v) {
    if (v.thin) return { destroy() {} };
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    v.pool.wire(on);
    on(v.picksEl, 'click', (e) => { const b = e.target.closest('.sx-drop'); if (b) toggle(v, b.dataset.title); });
    on(v.opener, 'change', () => changed(v, { ...v.card, opener: v.opener.value }));
    on(v.closer, 'change', () => changed(v, { ...v.card, closer: v.closer.value }));
    on(v.segues, 'input', () => {
      const n = Number(v.segues.value);
      changed(v, { ...v.card, segues: v.segues.value !== '' && Number.isInteger(n) && n >= 0 && n <= 400 ? n : null });
    });
    on(v.name, 'input', () => changed(v, { ...v.card, name: v.name.value }));
    on(v.save, 'click', () => submit(v));
    on(v.share, 'click', () => sharePicture(v));
    const lockTimer = setInterval(() => tick(v), 30000);
    load(v);
    return { destroy() { v.gone = true; clearInterval(lockTimer); off.forEach((f) => f()); } };
  }

  // Fill the empty places with the songs played most in the window, the safest card there is.
  function likeliest(v) {
    const { PICKS } = HUB.sixer;
    if (v.locked) return `Cards are locked, so the ${PICKS} songs on yours stay as they are.`;
    const room = PICKS - v.card.picks.length;
    if (!room) return `Your card already holds ${PICKS} songs, worth up to ${HUB.sixer.ceiling(v.card, v.prices)} points. Take one off to make room.`;
    const add = v.prices.rows.filter((r) => !v.card.picks.includes(r.title)).sort((a, b) => b.rate - a.rate || a.title.localeCompare(b.title)).slice(0, room);
    changed(v, { ...v.card, picks: [...v.card.picks, ...add.map((r) => r.title)] });
    return `Added ${add.length} of the songs played most in the last ${v.prices.window} setlists: your card is now worth up to ${HUB.sixer.ceiling(v.card, v.prices)} points.`;
  }

  function bustOuts(v) {
    const rows = v.pool.showTier('bustout');
    if (!rows.length) return `No song is ${HUB.sixer.BUSTOUT_GAP} setlists or more since its last play, so there are no 12-point bust-outs.`;
    return `${fmt(rows.length)} songs are 12-point bust-outs. The most played of them: ${rows[0].title}, ${fmt(rows[0].plays)} times, now ${fmt(rows[0].gap)} setlists since its last play.`;
  }

  const tries = [
    { label: 'Fill it with the likeliest', run: likeliest },
    { label: 'The 12-point bust-outs', run: bustOuts },
  ];

  // A tier's colour, shared with the price list elsewhere on the view.
  const LANE = Object.freeze({ staple: 'var(--ground-fill)', regular: 'var(--segue-fill)', rare: 'var(--segue)', bustout: 'var(--return)' });
  // The tile: a dealt hand of cards, fanned, the front one showing six pips. rows run from the cheapest
  // staples to the priciest bust-outs, so six evenly spread across it colour the pips from one end to
  // the other: a hand that reads the full spread of the archive's own prices, not just one tier.
  const CARD = (x, y, fill, stroke) => ['rect', { x, y, width: 40, height: 34, rx: 4, fill, stroke, 'stroke-width': 0.8 }];
  const PIPS = [[52, 18], [72, 18], [52, 27], [72, 27], [52, 36], [72, 36]];
  function art(ctx) {
    const S = HUB.sixer, { rows } = S.prices(ctx);
    if (!rows.length) return HUB.tileArt([]);
    const spread = PIPS.map((_, i) => rows[Math.round((i * (rows.length - 1)) / (PIPS.length - 1))]);
    return HUB.tileArt([
      CARD(58, 2, 'var(--surface-raised)', 'var(--rule)'),
      CARD(50, 6, 'var(--surface-raised)', 'var(--rule)'),
      CARD(42, 10, 'var(--surface-raised)', 'var(--ground)'),
      ...PIPS.map(([cx, cy], i) => ['circle', { cx, cy, r: 2.3, fill: LANE[spread[i].tier] }]),
    ]);
  }

  HUB.register({ id: 'sixer-card', by: 'dommango', order: 2.5, group: 'games', title: 'Sixer Card', badge: () => HUB.homeGames.words().cardBadge, badgeTone: 'accent',
    last: () => HUB.homeGames.cardStage() !== 'run', retired: () => HUB.homeGames.cardStage() === 'gone',
    does: () => HUB.homeGames.words().card,
    how: 'Pick twelve songs for the six Ardmore shows. Locks 7:00 pm Eastern, 14 December.',
    art, tries, poster, mount });
})();
