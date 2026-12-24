// The leaderboard in Top songs over the years: the ten most-played songs after a show, as numbered rows with a bar
// each. The rows stay in rank order in the page, so they read aloud in order too.
// It has to be readable while it plays, so:
//  - The board is always that of one show: plays, bars, places and arrows change together. A new order waits until
//    the last one has finished moving, so at the faster speeds the board may trail the show line by a moment.
//  - No row crosses another. Rows that keep their order among themselves slide together; any other row fades out
//    where it was before the slide and fades in at its new place after it.
(function () {
  const { el, fmt } = HUB;
  const JUMP_MS = 600, MOVE_MS = 280, REST_MS = 420, ARROW_MS = 1000;
  const OUT = 0.3, IN = 0.7;   // when in a move the fading out ends and the fading in starts
  const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;

  function makeRow(song, title) {
    const rank = el('span', { class: 'lb-rank num' }), move = el('span', { class: 'lb-move num' }), count = el('span', { class: 'lb-n num' });
    const bar = el('span', { class: 'lb-bar' });
    const button = el('button', { type: 'button', class: 'lb-row', 'data-song': song },
      [rank, el('span', { class: 'lb-name', text: title }), move, count, el('span', { class: 'lb-track' }, bar)]);
    return { li: el('li', {}, button), song, title, button, rank, move, count, bar, n: 0, said: '', arrow: 0 };
  }

  // The most songs of `now` that were in the same order in `was`: the ones that can slide without crossing.
  function keepOrder(now, was) {
    const best = now.map(() => []);
    now.forEach((song, i) => {
      const at = was.indexOf(song);
      if (at < 0) return;
      for (let j = 0; j < i; j++) if (best[j].length > best[i].length && was.indexOf(best[j].at(-1)) < at) best[i] = best[j];
      best[i] = [...best[i], song];
    });
    return new Set(best.reduce((a, b) => (b.length > a.length ? b : a), []));
  }

  function setArrow(row, move) {
    row.move.textContent = move ? `${move > 0 ? '▲' : '▼'}${Math.abs(move)}` : '';
    row.move.dataset.kind = move > 0 ? 'up' : 'down';
    row.said = move ? `, ${move > 0 ? 'up' : 'down'} ${plural(Math.abs(move), 'place')}` : '';
  }
  const say = (row) => row.button.setAttribute('aria-label', `${row.rank.textContent}. ${row.title}, ${plural(row.n, 'play')}${row.said}`);

  // A place and its arrow. While playing an arrow stays up for ARROW_MS; at rest it stays.
  function place(row, rank, move, playing) {
    row.rank.textContent = rank;
    if (move || !row.arrow) {
      clearTimeout(row.arrow);
      setArrow(row, move);
      row.arrow = move && playing ? setTimeout(() => { row.arrow = 0; setArrow(row, 0); say(row); }, ARROW_MS) : 0;
    }
    say(row);
  }

  // Move the rows from the order they had to the one now in the page, over ms. old, rows: Map song => row, in order.
  function travel(list, old, rows, ms) {
    const was = [...old.keys()], now = [...rows.keys()], slides = keepOrder(now, was);
    const height = rows.get(now[0]).li.offsetHeight, by = (places) => `translateY(${places * height}px)`;
    now.forEach((song, i) => {
      const at = was.indexOf(song), from = at < 0 ? 'none' : by(at - i), { li } = rows.get(song);
      if (slides.has(song)) {
        if (at !== i) li.animate([{ transform: from }, { transform: from, offset: OUT, easing: 'ease-in-out' }, { transform: 'none', offset: IN }, { transform: 'none' }], ms);
        return;
      }
      li.animate([{ transform: from, opacity: at < 0 ? 0 : 1 }, { transform: from, opacity: 0, offset: OUT }, { transform: 'none', opacity: 0, offset: OUT },
        { transform: 'none', opacity: 0, offset: IN }, { transform: 'none', opacity: 1 }], ms);
    });
    was.forEach((song, at) => {
      if (rows.has(song)) return;
      const { li } = old.get(song), gone = () => li.remove();
      li.setAttribute('aria-hidden', 'true');
      li.inert = true;
      li.classList.add('lb-gone');
      li.style.top = `${at * height}px`;
      list.append(li);
      li.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms * OUT, fill: 'forwards' }).finished.then(gone, gone);
    });
  }

  // root: the node to put in the page. show(i, song, every): the board after show i of the run (top-songs-run.js)
  // with that song picked; every: ms from one show to the next while playing, 0 at rest.
  HUB.topSongsBoard = function topSongsBoard(run, titleOf) {
    const list = el('ol', { class: 'lb-list' }), note = el('p', { class: 'lb-note' });
    const root = el('div', { class: 'lb' }, [list, note]);
    // placed: the show the board is of, or is moving to; it may trail the one asked for while playing.
    let rows = new Map(), placed = null, resting = true, busyUntil = 0, landing = 0;

    function count(row, i) {
      row.n = run.plays(row.song, i);
      row.count.textContent = fmt(row.n);
      row.bar.style.width = `${(row.n / run.plays(run.leader(i), i)) * 100}%`;
    }

    function reorder(top) {
      const focused = document.activeElement;
      rows = new Map(top.map((r) => [r.song, rows.get(r.song) || makeRow(r.song, titleOf(r.song))]));
      list.replaceChildren(...[...rows.values()].map((row) => row.li));
      if (list.contains(focused)) focused.focus({ preventScroll: true });
    }

    // The whole board after show i: order, plays, places and arrows.
    function arrange(i, every) {
      const { rows: top, tied } = run.board(i), old = rows, changed = !sameOrder(top);
      // At rest an arrow says what the show on screen changed; while playing, what changed since the board last up.
      const moved = run.movesBetween(every && placed !== null && placed < i ? placed : i - 1, i);
      const moves = changed && placed !== null && !HUB.env.reducedMotion && list.isConnected && list.clientHeight > 0;
      clearTimeout(landing);
      landing = 0;
      if (changed) {
        for (const { li } of old.values()) li.getAnimations().forEach((a) => a.cancel());
        reorder(top);
      }
      // A row just come in is out of sight until its move ends, so it can be right from the start.
      for (const r of top) if (!old.has(r.song)) { rows.get(r.song).rank.textContent = r.rank; count(rows.get(r.song), i); }
      placed = i;
      const land = () => {
        landing = 0;
        for (const r of top) { count(rows.get(r.song), i); place(rows.get(r.song), r.rank, moved(r.song), every > 0); }
        note.textContent = tied ? `${plural(tied, 'more song')} tied at ${fmt(top.at(-1).n)}.` : '';
      };
      if (!moves) { land(); return; }
      const ms = every ? MOVE_MS : JUMP_MS;
      travel(list, old, rows, ms);
      // Plays and places change half way, while the rows that trade are out of sight, so they never read out of order.
      landing = setTimeout(land, ms / 2);
      busyUntil = performance.now() + ms + (every && every < ms ? REST_MS : 0);
    }

    function sameOrder(top) {
      const was = [...rows.keys()];
      return top.length === was.length && top.every((r, k) => r.song === was[k]);
    }

    function show(i, song, every = 0) {
      const stopped = !every && !resting;
      if (i !== placed) {
        if (!every && !stopped) for (const row of rows.values()) { clearTimeout(row.arrow); row.arrow = 0; }
        // While playing, a move under way ends first, and a new order also waits for its rest.
        if (!every || (!landing && (performance.now() >= busyUntil || sameOrder(run.board(i).rows)))) arrange(i, every);
      }
      resting = !every;
      for (const [s, row] of rows) row.button.setAttribute('aria-pressed', String(s === song));
    }

    return Object.freeze({ root, show });
  };
})();
