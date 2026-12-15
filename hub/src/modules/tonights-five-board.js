// Tonight's Five's boards: one night's fives, shown once the night starts and scored once its
// setlist is in, and the run so far, each player's scored nights added up. A song that was played
// is ticked, and a five's tags are named beside their songs. The reader's own row is marked, with
// their result and a link to it above the board. The Sixer Card's board is built from the same parts.
(function () {
  const { el, fmt } = HUB;
  const tagNote = (t, f) => (f.opener === t ? ' (opener)' : f.encore === t ? ' (encore)' : '');

  const pointsWords = (n) => `${fmt(n)} point${n === 1 ? '' : 's'}`;
  const playedWords = (hits, of) => `${fmt(hits)} of ${fmt(of)} played`;
  // 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st
  function place(n) {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    return fmt(n) + ((!teen && ['th', 'st', 'nd', 'rd'][n % 10]) || 'th');
  }

  const tick = () => el('span', { class: 'sx-tick', role: 'img', 'aria-label': 'Played:', text: '✓' });

  function picksLine(picks, score, entry) {
    const hits = new Set(score ? score.hits : []);
    return el('span', { class: 'sx-entry-picks' }, picks.flatMap((t, k) => [k ? ' · ' : '',
      hits.has(t) ? el('span', { class: 'sx-hit' }, [tick(), '\u00a0' + t + tagNote(t, entry)]) : el('span', { text: t + tagNote(t, entry) })]));
  }

  const badgeList = (names) => (names.length ? el('span', { class: 'sx-badges' }, names.map((b) => el('span', { class: 'sx-badge', text: b }))) : null);

  // score: { points, hits, of } once there is one, hits and of being counts; you: the reader's own row.
  function head({ rank, name, score, you }) {
    return el('span', { class: 'sx-entry-head' }, [rank ? el('span', { class: 'num sx-rank', text: String(rank) }) : null,
      el('b', { text: name }), you ? el('span', { class: 'sx-you-tag', text: 'you' }) : null,
      score ? el('span', { class: 'num sx-score', text: `${pointsWords(score.points)} · ${playedWords(score.hits, score.of)}` }) : null]);
  }

  // One row of any board. The reader's own can take focus, so the link to it lands a keyboard there too.
  const row = (you, children) => el('li', { class: you ? 'sx-entry sx-you' : 'sx-entry', tabindex: you ? '-1' : null }, children);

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

  function entry(r, prices, you) {
    return row(you, [head({ rank: r.rank, name: r.name, score: scoreOf(r), you }), picksLine(r.picks, r.score, r),
      badgeList(HUB.sixerScore.badges(r.score, r.picks, prices))]);
  }

  // The board under its heading; above it, where the reader has a row, their result and the link to it.
  function fill(section, { title, result, link, items }) {
    const own = result ? el('h2', { class: 'label sx-h sx-result', text: result }) : null;
    section.replaceChildren(...[own, link ? jump(link, 'tonights-five', section) : null, el('h2', { class: 'label sx-h', text: title }),
      el('ol', { class: 'sx-board' }, items)].filter(Boolean));
  }

  // The reader's own five in a night's fives: the one under the name they saved that night's under.
  const isMine = (v, f) => v.mine.has(f.night) && v.mine.get(f.night).name === f.name;

  // v: the view (its nights, fives, prices, the reader's own fives and the night shown, v.i); n: that night.
  function night(section, v, n) {
    const rows = n.five === 'started' ? HUB.sixerScore.nightBoard(v.fives.filter((f) => f.night === n.date), n.setlist, v.prices) : [];
    section.hidden = !rows.length;
    if (!rows.length) return section.replaceChildren();
    const own = rows.find((r) => isMine(v, r)), s = own && scoreOf(own);
    return fill(section, { title: `Every five for Night ${v.i + 1} · ${fmt(rows.length)}`, link: own && 'Jump to my five',
      result: s && `Your five for Night ${v.i + 1} · ${pointsWords(s.points)} · ${place(own.rank)} of ${fmt(rows.length)} · ${playedWords(s.hits, s.of)}`,
      items: rows.map((r) => entry(r, v.prices, r === own)) });
  }

  // A player may go by another name on another night, so the reader's row is found by their public id,
  // read off any of their own fives.
  function run(section, v) {
    const rows = HUB.sixerScore.fiveRunBoard(v.fives, v.nights, v.prices);
    section.hidden = !rows.length;
    if (!rows.length) return section.replaceChildren();
    const mine = v.fives.find((f) => isMine(v, f)), own = mine && rows.find((r) => r.player === mine.player);
    const scoreFor = (r) => ({ points: r.points, hits: r.hits, of: r.nights * HUB.sixer.FIVE });
    const nightsWords = (r) => `${r.nights} night${r.nights === 1 ? '' : 's'}`;
    return fill(section, { title: `The run so far · ${fmt(rows.length)} player${rows.length === 1 ? '' : 's'}`, link: own && 'Jump to my place',
      result: own && `Your run so far · ${pointsWords(own.points)} after ${nightsWords(own)} · ${place(own.rank)} of ${fmt(rows.length)} · ${playedWords(own.hits, scoreFor(own).of)}`,
      items: rows.map((r) => row(r === own, [head({ rank: r.rank, name: r.name, score: scoreFor(r), you: r === own }),
        el('span', { class: 'mono muted', text: `${nightsWords(r)} · best night ${r.best}` })])) });
  }

  HUB.fiveBoard = Object.freeze({ night, run, row, head, picksLine, badgeList, tick, jump, place, pointsWords, playedWords, scoreOf });
})();
