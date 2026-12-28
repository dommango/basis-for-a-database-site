// Tonight's Five's boards: one night's fives, shown once the night starts and scored once its
// setlist is in, and the run so far, each player's scored nights added up. A row is a rank, a name and
// points; pressing it opens that player's picks, where a song that was played is ticked and a five's
// tags are named beside their songs. The reader's own row is marked, with their result and a link to
// it above the board. The Sixer Card's board is built from the same parts.
(function () {
  const { el, fmt } = HUB;
  const tagNote = (t, f) => (f.opener === t ? ' (opener)' : f.encore === t ? ' (encore)' : '');

  const pointsWords = (n) => `${fmt(n)} point${n === 1 ? '' : 's'}`;
  const playedWords = (hits, of) => `${fmt(hits)} of ${fmt(of)} played`;
  // No points on the run, with nights still to score or with none.
  const noneWords = (nights) => (nights.every((n) => n.setlist) ? 'no points this time' : 'no points yet');
  // 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st
  function place(n) {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    return fmt(n) + ((!teen && ['th', 'st', 'nd', 'rd'][n % 10]) || 'th');
  }

  const tick = () => el('span', { class: 'sx-tick', role: 'img', 'aria-label': 'Played:', text: '✓' });

  const missMark = () => el('span', { class: 'sx-tick', role: 'img', 'aria-label': 'Not played that night:', text: '–' });

  // over: the picks' only night is scored, so a song not played is marked as done with. A Sixer Card's may still be played.
  function picksLine(picks, score, entry, over = false) {
    const hits = new Set(score ? score.hits : []);
    const pick = (t) => {
      const words = t + tagNote(t, entry);
      if (hits.has(t)) return el('span', { class: 'sx-hit' }, [tick(), '\u00a0' + words]);
      return over ? el('span', { class: 'sx-miss' }, [missMark(), '\u2060\u00a0' + words]) : el('span', { text: words });
    };
    return el('span', { class: 'sx-entry-picks' }, picks.flatMap((t, k) => [k ? ' · ' : '', pick(t)]));
  }

  const badgeList = (names) => (names.length ? el('span', { class: 'sx-badges' }, names.map((b) => el('span', { class: 'sx-badge', text: b }))) : null);

  const line = (text) => el('span', { class: 'mono muted', text });

  function setOpen(button, open) {
    button.setAttribute('aria-expanded', String(open));
    button.nextElementSibling.hidden = !open;
  }

  // One row of any board: its button, and the picks the button opens. key: what tells the row from the
  // board's others; score: { points } once there is one; you: the reader's own row, which can take
  // focus, so the link to it lands a keyboard there too.
  let made = 0;
  function row({ key, rank, name, score, you }, detail) {
    const id = `sx-detail-${++made}`;
    const button = el('button', { type: 'button', class: 'sx-entry-head', 'data-key': key, 'aria-expanded': 'false', 'aria-controls': id,
      onclick: () => setOpen(button, button.getAttribute('aria-expanded') !== 'true') }, [
      rank ? el('span', { class: 'num sx-rank', text: String(rank) }) : null,
      el('b', { text: name }), you ? el('span', { class: 'sx-you-tag', text: 'you' }) : null,
      score ? el('span', { class: 'num sx-score', text: pointsWords(score.points) }) : null,
      el('span', { class: 'sx-mark', 'aria-hidden': 'true' })]);
    return el('li', { class: you ? 'sx-entry sx-you' : 'sx-entry', tabindex: you ? '-1' : null }, [button,
      el('div', { class: 'sx-detail', id, hidden: true }, detail)]);
  }

  // Draw a board again: the rows the reader opened stay open, and focus stays on the row it was on.
  function redraw(box, children) {
    const buttons = () => [...box.querySelectorAll('.sx-entry-head')];
    const open = new Set(buttons().filter((b) => b.getAttribute('aria-expanded') === 'true').map((b) => b.dataset.key));
    const at = buttons().find((b) => b === document.activeElement);
    box.replaceChildren(...children);
    for (const b of buttons()) {
      if (open.has(b.dataset.key)) setOpen(b, true);
      if (at && b.dataset.key === at.dataset.key) b.focus({ preventScroll: true });
    }
  }

  // A link to the reader's own row in `board`, found when it is pressed. Its address is the view's own,
  // since the page keeps the part after # for views.
  function jump(text, id, board) {
    return el('a', { class: 'link sx-jump', href: '#' + id, text: text + ' ↓', onclick: (e) => {
      e.preventDefault();
      const own = board.querySelector('.sx-you');
      if (!own) return;
      own.scrollIntoView({ block: 'center', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
      own.focus({ preventScroll: true });
    } });
  }

  const scoreOf = (r) => r.score && { points: r.score.points, hits: r.score.hits.length, of: r.picks.length };

  function entry(r, prices, you, over) {
    const score = scoreOf(r);
    return row({ key: `${r.night} ${r.name}`, rank: r.rank, name: r.name, score, you }, [score ? line(playedWords(score.hits, score.of)) : null,
      picksLine(r.picks, r.score, r, over), badgeList(HUB.sixerScore.badges(r.score, r.picks, prices))]);
  }

  // The board under its heading; above it, where the reader has a row, their result and the link to it.
  function fill(section, { title, result, link, items }) {
    const own = result ? el('h2', { class: 'label sx-h sx-result', text: result }) : null;
    redraw(section, [own, link ? jump(link, 'tonights-five', section) : null, el('h2', { class: 'label sx-h', text: title }),
      el('ol', { class: 'sx-board' }, items)].filter(Boolean));
  }

  // The reader's own five in a night's fives: the one under the name they saved that night's under.
  const isMine = (v, f) => v.mine.has(f.night) && v.mine.get(f.night).name === f.name;

  // Ardmore's boards stay as they were played: a missed song marked, and a zero in kinder words, are for the runs after it.
  const kinder = (v) => !!v.run.openAll;

  // v: the view (its nights, fives, prices, the reader's own fives and the night shown, v.i); n: that night.
  function night(section, v, n) {
    const rows = n.five === 'started' ? HUB.sixerScore.nightBoard(v.fives.filter((f) => f.night === n.date), n.setlist, v.prices) : [];
    section.hidden = !rows.length;
    if (!rows.length) return section.replaceChildren();
    const own = rows.find((r) => isMine(v, r)), s = own && scoreOf(own);
    return fill(section, { title: `Every five for Night ${v.i + 1} · ${fmt(rows.length)}`, link: own && 'Jump to my five',
      result: s && (kinder(v) && !s.points ? `Your five for Night ${v.i + 1} · none of them came up this time`
        : `Your five for Night ${v.i + 1} · ${pointsWords(s.points)} · ${place(own.rank)} of ${fmt(rows.length)} · ${playedWords(s.hits, s.of)}`),
      items: rows.map((r) => entry(r, v.prices, r === own, kinder(v) && !!n.setlist)) });
  }

  // A player's five for each night scored so far, in the run's order.
  const nightPicks = (v, player) => v.nights.flatMap((n, i) => {
    const f = n.setlist && v.fives.find((x) => x.night === n.date && x.player === player);
    if (!f) return [];
    const score = HUB.sixerScore.fiveScore(f, n.setlist, v.prices);
    return [line(`Night ${i + 1} · ${pointsWords(score.points)}`), picksLine(f.picks, score, f, kinder(v))];
  });

  // A player may go by another name on another night, so the reader's row is found by their public id,
  // read off any of their own fives.
  function run(section, v) {
    const rows = HUB.sixerScore.fiveRunBoard(v.fives, v.nights, v.prices);
    section.hidden = !rows.length;
    if (!rows.length) return section.replaceChildren();
    const mine = v.fives.find((f) => isMine(v, f)), own = mine && rows.find((r) => r.player === mine.player);
    const scoreFor = (r) => ({ points: r.points, hits: r.hits, of: r.nights * HUB.sixer.FIVE });
    const nightsWords = (r) => `${r.nights} night${r.nights === 1 ? '' : 's'}`;
    return fill(section, { title: `${v.nights.every((n) => n.setlist) ? 'The run’s final board' : 'The run so far'} · ${fmt(rows.length)} player${rows.length === 1 ? '' : 's'}`, link: own && 'Jump to my place',
      result: own && (kinder(v) && !own.points ? `Your run so far · ${noneWords(v.nights)} after ${nightsWords(own)}` : `Your run so far · ${pointsWords(own.points)} after ${nightsWords(own)} · ${place(own.rank)} of ${fmt(rows.length)} · ${playedWords(own.hits, scoreFor(own).of)}`),
      items: rows.map((r) => row({ key: r.player, rank: r.rank, name: r.name, score: scoreFor(r), you: r === own }, [
        line(`${nightsWords(r)} · best night ${r.best} · ${playedWords(r.hits, scoreFor(r).of)}`), ...nightPicks(v, r.player)])) });
  }

  HUB.fiveBoard = Object.freeze({ night, run, row, redraw, line, picksLine, badgeList, tick, jump, place, pointsWords, noneWords, playedWords, scoreOf });
})();
