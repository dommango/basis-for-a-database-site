// The leaderboard in Top songs by year: a year's ten most-played songs as numbered rows with a bar each.
// When the year changes the rows slide to their new places, songs that drop out fall off the foot and
// new ones come up from it. The rows stay in rank order in the page, so they read aloud in order too.
(function () {
  const { el } = HUB;
  const MOVE_MS = HUB.motion.T.beat * 1.6;
  const EASE = 'cubic-bezier(.4,0,.2,1)';
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function moveMark(move) {
    if (move === null) return { text: '', said: '', kind: 'same' };
    if (move === 'new') return { text: 'new', said: ', new this year', kind: 'new' };
    if (move === 'back') return { text: 'back', said: ', not played the year before', kind: 'back' };
    if (move === 0) return { text: '=', said: ', same place as the year before', kind: 'same' };
    const up = move > 0, n = Math.abs(move);
    return { text: `${up ? '▲' : '▼'}${n}`, said: `, ${up ? 'up' : 'down'} ${plural(n, 'place')} from the year before`, kind: up ? 'up' : 'down' };
  }

  function makeRow(song) {
    const rank = el('span', { class: 'lb-rank num' }), name = el('span', { class: 'lb-name' });
    const move = el('span', { class: 'lb-move num' }), count = el('span', { class: 'lb-n num' });
    const bar = el('span', { class: 'lb-bar' });
    const button = el('button', { type: 'button', class: 'lb-row', 'data-song': song },
      [rank, name, move, count, el('span', { class: 'lb-track' }, bar)]);
    return { li: el('li', {}, button), button, rank, name, move, count, bar, share: 0 };
  }

  function fill(row, r, share) {
    const m = moveMark(r.move);
    row.rank.textContent = r.rank;
    row.name.textContent = r.title;
    row.move.textContent = m.text;
    row.move.dataset.kind = m.kind;
    row.count.textContent = r.n;
    row.bar.style.width = `${share * 100}%`;
    row.share = share;
    row.button.setAttribute('aria-label', `${r.rank}. ${r.title}, ${plural(r.n, 'show')}${m.said}`);
  }

  // root: the node to put in the page. show(year, song): draw that year with that song picked.
  HUB.topSongsBoard = function topSongsBoard(ranks) {
    const list = el('ol', { class: 'lb-list' });
    const note = el('p', { class: 'lb-note' });
    const root = el('div', { class: 'lb' }, [list, note]);
    let rows = new Map(), shown = null;

    const slide = (node, frames) => node.animate(frames, { duration: MOVE_MS, easing: EASE });

    // Where each row is on screen now, part way through a slide or not, measured from the top of the list.
    function places() {
      const top = list.getBoundingClientRect().top;
      return new Map([...rows].map(([song, row]) => [song, { y: row.li.getBoundingClientRect().top - top,
        bar: row.bar.getBoundingClientRect().width / (row.bar.parentElement.clientWidth || 1) }]));
    }

    function drop(row, y) {
      row.li.setAttribute('aria-hidden', 'true');
      row.li.inert = true;
      row.li.classList.add('lb-gone');
      list.append(row.li);
      slide(row.li, [{ transform: `translateY(${y}px)`, opacity: 1 }, { transform: `translateY(${list.clientHeight}px)`, opacity: 0 }])
        .finished.then(() => row.li.remove(), () => row.li.remove());
    }

    function settle(before, gone) {
      const top = list.getBoundingClientRect().top;
      const now = [...rows].map(([song, row]) => [song, row, row.li.getBoundingClientRect().top - top]);
      for (const [song, row, y] of now) {
        const was = before.get(song) || { y: list.clientHeight, bar: 0 };
        slide(row.li, [{ transform: `translateY(${was.y - y}px)`, opacity: before.has(song) ? 1 : 0 }, { transform: 'none', opacity: 1 }]);
        slide(row.bar, [{ width: `${was.bar * 100}%` }, { width: `${row.share * 100}%` }]);
      }
      for (const [song, row] of gone) drop(row, before.get(song).y);
    }

    function setYear(year) {
      const { rows: top, tied } = ranks.board(year);
      const moving = shown !== null && !HUB.env.reducedMotion && list.isConnected && list.clientHeight > 0;
      const before = moving ? places() : null, old = rows, focused = document.activeElement;
      for (const row of old.values()) for (const n of [row.li, row.bar]) n.getAnimations().forEach((a) => a.cancel());
      rows = new Map(top.map((r) => [r.song, old.get(r.song) || makeRow(r.song)]));
      for (const r of top) fill(rows.get(r.song), r, r.n / top[0].n);
      list.replaceChildren(...[...rows.values()].map((row) => row.li));
      if (list.contains(focused)) focused.focus({ preventScroll: true });
      if (moving) settle(before, [...old].filter(([song]) => !rows.has(song)));
      note.textContent = !top.length ? `No setlists for ${year}.`
        : tied ? `${plural(tied, 'more song')} tied at ${top[top.length - 1].n}.` : '';
      shown = year;
    }

    function show(year, song) {
      if (year !== shown) setYear(year);
      for (const [s, row] of rows) row.button.setAttribute('aria-pressed', String(s === song));
    }

    return Object.freeze({ root, show });
  };
})();
