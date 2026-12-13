// Sixer Card: call the Ardmore run before Night 1. Twelve songs, each worth what the archive says it is
// (sixer-card-prices.js), plus the run's first and last song and a guess at its segues for the tie-break.
// The card is saved to the page's own server under a name and this device's key, changes freely until
// the server's clock reaches the run's published start, and every card is shown once it has. A saved
// card can be shared as a picture (sixer-card-share.js).
(function () {
  const { el, fmt } = HUB;
  const SHOWN = 40; // songs listed before "Show all"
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
  const field = (label, control) => el('label', { class: 'sx-field' }, [el('span', { class: 'label', text: label }), control]);

  function poster(root, ctx) {
    const S = HUB.sixer, prices = S.prices(ctx);
    if (prices.rows.length < S.PICKS) return HUB.tooThin(root, `The archive offers fewer than ${S.PICKS} songs to pick from, so there is no card to fill.`);
    const draft = usable(HUB.sixerApi.readDraft(), prices);
    const v = { ctx, prices, card: draft || blank(), drafted: !!draft, saved: null, server: undefined, cards: [],
      locked: Date.now() >= Date.parse(S.RUN.locksAt), tier: 'all', query: '', shown: SHOWN, gone: false };
    v.lede = el('p', { class: 'lede sx-lede' });
    v.count = el('p', { class: 'sx-count mono' });
    v.cardHead = el('h2', { class: 'label sx-h' });
    v.picksEl = el('ol', { class: 'sx-picks' });
    v.opener = songSelect(v, 'sx-opener', 'The run’s first song');
    v.closer = songSelect(v, 'sx-closer', 'The run’s last song');
    v.segues = el('input', { class: 'sx-input sx-segues', type: 'number', min: '0', max: '400', step: '1', inputmode: 'numeric' });
    v.name = el('input', { class: 'sx-input sx-name', type: 'text', maxlength: '24', autocomplete: 'nickname', spellcheck: 'false' });
    v.trap = el('input', { class: 'fb-trap', type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' });
    v.save = el('button', { type: 'button', class: 'btn sx-save', text: 'Save my card' });
    v.share = el('button', { type: 'button', class: 'btn sx-share', text: 'Share my card', hidden: true });
    v.status = el('p', { class: 'sx-status', role: 'status', 'aria-live': 'polite' });
    v.calls = el('div', { class: 'sx-calls' }, [
      field(`The run’s first song · ${S.CALL_POINTS} points`, v.opener),
      field(`The run’s last song · ${S.CALL_POINTS} points`, v.closer),
      field('Segues across the six nights · breaks a tie', v.segues),
      field('Your name on the board', v.name),
      v.trap, el('div', { class: 'sx-acts' }, [v.save, v.share]), v.status,
    ]);
    v.find = el('input', { class: 'sx-input sx-find', type: 'search', placeholder: 'Find a song', 'aria-label': 'Find a song' });
    v.tiers = el('div', { class: 'switch sx-tiers', role: 'group', 'aria-label': 'Songs by points' },
      [['all', 'All'], ...S.TIERS.map((t) => [t.id, `${t.points} · ${t.name}`])].map(([id, text]) => el('button', { type: 'button', 'data-tier': id, text })));
    v.listEl = el('ul', { class: 'sx-list' });
    v.more = el('button', { type: 'button', class: 'link sx-more' });
    v.pool = el('section', { class: 'sx-pool', 'aria-label': 'Songs and their points' }, [
      el('h2', { class: 'label sx-h', text: `Songs and their points · from the last ${prices.window} setlists before Night 1` }), v.find, v.tiers, v.listEl, v.more]);
    v.boardHead = el('h2', { class: 'label sx-h' });
    v.boardEl = el('ol', { class: 'sx-board' });
    v.board = el('section', { class: 'sx-cards', 'aria-label': 'Every card' }, [v.boardHead, v.boardEl]);
    root.append(v.lede, v.count, el('div', { class: 'sx-grid' }, [
      el('section', { class: 'sx-card', 'aria-label': 'Your card' }, [v.cardHead, v.picksEl, v.calls]), v.pool]), v.board,
    el('p', { class: 'sx-rules muted', text: `How it scores: each of your ${S.PICKS} songs earns its points if it is played on any of the six nights. `
      + `The first song of Night 1 and the last song of Night 6 are worth ${S.CALL_POINTS} points each. The closest guess at the run’s segues breaks a tie. `
      + 'Free to play, for bragging rights and badges. Setlists come from discobiscuits.net.' }));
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

  function render(v) {
    const S = HUB.sixer, { RUN, PICKS } = S, n = v.card.picks.length;
    v.lede.replaceChildren(el('b', { text: RUN.title }), `: six nights at ${RUN.venue}, 14 to 20 December. `,
      v.locked ? 'Cards are locked: the run has started.' : el('span', {}, ['Cards lock at ', el('b', { text: RUN.lockWords }), '.']));
    v.count.textContent = v.server === undefined ? '' : v.server === null ? 'This copy of the page can’t reach the game, so cards can only be saved on the site itself.'
      : `${fmt(v.cards.length || v.server.entries)} card${(v.cards.length || v.server.entries) === 1 ? '' : 's'} ${v.locked ? 'locked in' : 'in so far'}.`;
    const kept = v.saved ? (same(v.card, v.saved) ? 'saved' : 'changes not saved') : 'not saved yet';
    v.cardHead.textContent = `Your card · ${n} of ${PICKS} songs · up to ${S.ceiling(v.card, v.prices)} points · ${kept}`;
    const left = PICKS - n;
    v.picksEl.replaceChildren(...v.card.picks.map((t) => el('li', { class: 'sx-slot' }, [
      el('span', { class: 'sx-pts num', text: String(v.prices.byTitle.get(t).points) }), el('span', { class: 'sx-t', text: t }),
      v.locked ? null : el('button', { type: 'button', class: 'sx-drop', 'data-title': t, 'aria-label': `Take ${t} off your card`, text: '×' })])),
    ...(left && !v.locked ? [el('li', { class: 'sx-slot sx-left muted', text: `${left} place${left === 1 ? '' : 's'} left: pick songs from the list` })] : []));
    for (const c of [v.opener, v.closer, v.segues, v.name]) c.disabled = v.locked;
    v.save.hidden = v.locked;
    v.pool.hidden = v.locked;
    renderShare(v);
    renderList(v);
    renderBoard(v);
  }

  function matching(v) {
    const q = v.query.trim().toLowerCase();
    const rows = v.prices.rows.filter((r) => (v.tier === 'all' || r.tier === v.tier) && (!q || r.title.toLowerCase().includes(q)));
    // Bust-outs lead with the songs played most before they went away: the ones a room would call for.
    return v.tier === 'bustout' ? [...rows].sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title)) : rows;
  }

  function renderList(v) {
    const rows = matching(v), picked = new Set(v.card.picks);
    for (const b of v.tiers.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tier === v.tier));
    v.listEl.replaceChildren(...rows.slice(0, v.shown).map((r) => el('li', {}, el('button', { type: 'button', class: 'sx-song', 'data-title': r.title, 'aria-pressed': String(picked.has(r.title)) }, [
      el('span', { class: 'sx-pts num', text: String(r.points) }), el('span', { class: 'sx-t', text: r.title }),
      el('span', { class: 'sx-why mono muted', text: r.tier === 'bustout' ? `${fmt(r.gap)} out` : `${r.recent} of ${v.prices.window}` })]))));
    if (!rows.length) v.listEl.append(el('li', { class: 'muted sx-none', text: 'No song on offer matches.' }));
    v.more.hidden = rows.length <= v.shown;
    v.more.textContent = `Show all ${fmt(rows.length)} songs`;
  }

  function renderBoard(v) {
    v.board.hidden = !v.locked || !v.cards.length;
    v.boardHead.textContent = `Every card · ${fmt(v.cards.length)}`;
    v.boardEl.replaceChildren(...v.cards.map((c) => el('li', { class: 'sx-entry' }, [
      el('b', { text: c.name }), el('span', { class: 'sx-entry-picks', text: c.picks.join(' · ') }),
      el('span', { class: 'mono muted', text: `First: ${c.opener} · Last: ${c.closer} · Segues: ${c.segues}` })])));
  }

  // Share is offered for the card as saved, never for changes not yet saved. Its picture is drawn as soon
  // as the card is saved, so pressing Share opens the sheet while the press still counts as the reader's.
  function renderShare(v) {
    const ok = !!v.saved && same(v.card, v.saved) && !missing(v.saved);
    v.share.hidden = !ok;
    const key = ok ? JSON.stringify([fields(v.saved), v.locked]) : null;
    if (!ok || key === v.pictureOf) return;
    v.pictureOf = key;
    v.picture = HUB.sixerShare.picture(HUB.sixerShare.facts(v.saved, v.prices, v.locked));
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
    if (!card.opener) return 'Call the run’s first song.';
    if (!card.closer) return 'Call the run’s last song.';
    if (card.segues == null) return 'Guess the run’s segues: it breaks a tie.';
    if (card.name.trim().length < 2) return 'Give a name of 2 to 24 characters for the board.';
    return null;
  }

  function refusal(r) {
    if (r.status === 409) return 'Someone else already plays under that name. Pick another.';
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
    return say(v, `Saved. You can change it until ${HUB.sixer.RUN.lockWords}.`, 'sent');
  }

  // What the server says: whether the run has started, how many cards are in, this device's own card.
  function load(v) {
    HUB.sixerApi.state().then((r) => {
      if (v.gone) return;
      v.server = r.ok ? r.data : null;
      if (r.ok) { v.locked = r.data.locked; v.cards = r.data.cards || []; }
      if (v.locked) showSaved(v);
      render(v);
    });
    HUB.sixerApi.mine().then((r) => {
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
    on(v.listEl, 'click', (e) => { const b = e.target.closest('.sx-song'); if (b) toggle(v, b.dataset.title); });
    on(v.picksEl, 'click', (e) => { const b = e.target.closest('.sx-drop'); if (b) toggle(v, b.dataset.title); });
    on(v.opener, 'change', () => changed(v, { ...v.card, opener: v.opener.value }));
    on(v.closer, 'change', () => changed(v, { ...v.card, closer: v.closer.value }));
    on(v.segues, 'input', () => {
      const n = Number(v.segues.value);
      changed(v, { ...v.card, segues: v.segues.value !== '' && Number.isInteger(n) && n >= 0 && n <= 400 ? n : null });
    });
    on(v.name, 'input', () => changed(v, { ...v.card, name: v.name.value }));
    on(v.find, 'input', () => { v.query = v.find.value; v.shown = SHOWN; renderList(v); });
    on(v.tiers, 'click', (e) => { const b = e.target.closest('button'); if (b) { v.tier = b.dataset.tier; v.shown = SHOWN; renderList(v); } });
    on(v.more, 'click', () => { v.shown = Infinity; renderList(v); });
    on(v.save, 'click', () => submit(v));
    on(v.share, 'click', () => sharePicture(v));
    load(v);
    return { destroy() { v.gone = true; off.forEach((f) => f()); } };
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
    v.tier = 'bustout';
    v.query = v.find.value = '';
    v.shown = SHOWN;
    renderList(v);
    const rows = matching(v);
    if (!rows.length) return `No song is ${HUB.sixer.BUSTOUT_GAP} setlists or more since its last play, so there are no 12-point bust-outs.`;
    return `${fmt(rows.length)} songs are 12-point bust-outs. The most played of them: ${rows[0].title}, ${fmt(rows[0].plays)} times, now ${fmt(rows[0].gap)} setlists since its last play.`;
  }

  const tries = [
    { label: 'Fill it with the likeliest', run: likeliest },
    { label: 'The 12-point bust-outs', run: bustOuts },
  ];

  // The tile: the price list in miniature. Every song on offer is a dot, as far right as it is setlists since its last
  // play and as high as its points, from the 1-point staples up to the 12-point bust-outs past the hairline; the
  // twelve likeliest are lit, a card filled safe.
  const LANE = Object.freeze({ staple: [37, 'var(--ground-fill)'], regular: [29, 'var(--segue-fill)'], rare: [20, 'var(--segue)'], bustout: [9, 'var(--return)'] });
  function art(ctx) {
    const S = HUB.sixer, { rows } = S.prices(ctx);
    if (!rows.length) return HUB.tileArt([]);
    const most = Math.log(2 + Math.max(S.BUSTOUT_GAP, ...rows.map((r) => r.gap)));
    const x = (gap) => 6 + (108 * Math.log(1 + gap)) / most;
    const likeliest = new Set([...rows].sort((a, b) => b.rate - a.rate).slice(0, S.PICKS));
    const dot = (r, i) => ['circle', { cx: x(r.gap).toFixed(1), cy: LANE[r.tier][0] + ((i * 7) % 5) - 2, r: likeliest.has(r) ? 1.4 : 0.8,
      fill: likeliest.has(r) ? 'var(--now)' : LANE[r.tier][1] }];
    return HUB.tileArt([
      ['line', { x1: 4, y1: 42, x2: 116, y2: 42, stroke: 'var(--ground)', 'stroke-width': 0.6 }],
      ['line', { x1: x(S.BUSTOUT_GAP), y1: 4, x2: x(S.BUSTOUT_GAP), y2: 42, stroke: 'var(--rule)', 'stroke-width': 0.6, 'stroke-dasharray': '1.4 1.4' }],
      ...rows.map((r, i) => [r, i]).filter(([r]) => !likeliest.has(r)).map(([r, i]) => dot(r, i)),
      ...rows.map((r, i) => [r, i]).filter(([r]) => likeliest.has(r)).map(([r, i]) => dot(r, i)),
    ]);
  }

  HUB.register({ id: 'sixer-card', by: 'dommango', order: 2.5, group: 'shows', title: 'Sixer Card', does: 'Call the Ardmore run’s songs before Night 1.',
    how: 'Pick twelve songs for the six Ardmore nights, plus the run’s first and last song, before cards lock at 7:00 pm Eastern on 14 December.',
    art, tries, poster, mount });
})();
