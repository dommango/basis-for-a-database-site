// Tonight's Five's newest result, above the entry: how the reader's own five did on the last night
// scored, where that leaves them in the run, and what was played, with their songs marked in it.
// A reader who sat that night out gets one line: who took it, and which night is open now.
(function () {
  const { el, fmt } = HUB;
  const nightName = (i) => `Night ${i + 1}`;
  const placeWords = ({ rank, of }) => `${HUB.fiveBoard.place(rank)} of ${fmt(of)}`;

  // The newest night scored, from the page's own data: its board, and the reader's row on it and on
  // the run's. null before any night with a five on it is scored.
  function facts({ nights, fives, mine, prices }) {
    const i = nights.findLastIndex((n) => n.setlist);
    if (i < 0) return null;
    const { date, setlist } = nights[i];
    const board = HUB.sixerScore.nightBoard(fives.filter((f) => f.night === date), setlist, prices);
    if (!board.length) return null;
    // A name belongs to one device across the run, so it finds the reader's own row.
    const saved = mine.get(date), row = saved && board.find((r) => r.name === saved.name);
    if (!row) return { i, leaders: board.filter((r) => r.rank === 1).map((r) => r.name), best: board[0].score.points };
    const run = HUB.sixerScore.fiveRunBoard(fives, nights, prices), total = run.find((r) => r.player === row.player);
    return { i, setlist, saved, row, place: { rank: row.rank, of: board.length }, total: { points: total.points, rank: total.rank, of: run.length } };
  }

  function took(names) {
    if (names.length === 1) return names[0];
    return names.length === 2 ? names.join(' and ') : `${names[0]} and ${fmt(names.length - 1)} others`;
  }

  // open: the night open for picks, or -1; below: whether its entry is the one on screen.
  function visitorLine(F, open, below) {
    const won = F.best ? `${took(F.leaders)} took it with ${HUB.fiveBoard.pointsWords(F.best)}.` : 'nobody’s five scored.';
    const next = open < 0 ? '' : ` ${nightName(open)} is open ${below ? 'below' : 'for picks'}.`;
    return el('p', { class: 'sx-result-line', text: `${nightName(F.i)} is scored: ${won}${next}` });
  }

  function setlist({ i, setlist: s, row }) {
    const mine = new Set(row.picks);
    const set = (name, titles) => el('p', { class: 'sx-entry-picks' }, [`${name}: `,
      ...titles.flatMap((t, k) => [k ? ' · ' : '', mine.has(t) ? el('b', { class: 'sx-hit', text: t }) : t])]);
    return el('details', { class: 'sx-setlist' }, [el('summary', { text: `${nightName(i)}’s setlist` }),
      ...s.sets.map((titles, k) => set(`Set ${k + 1}`, titles)), s.encore.length ? set('Encore', s.encore) : null]);
  }

  // on: { share(status), board() }, what the two buttons do; open: the night open for picks, or -1.
  // After Ardmore, a night or a run with no points gives no place, and the night points to the next one.
  function result(F, v, on, open) {
    const B = HUB.fiveBoard, { picks, score } = F.row, kinder = !!v.run.openAll, none = kinder && !score.points, status = el('p', { class: 'sx-status', role: 'status', 'aria-live': 'polite' });
    return [
      el('h2', { class: 'label sx-h', text: none ? `${nightName(F.i)}: none of your five came up this time`
        : `${nightName(F.i)}: you called ${score.hits.length} of ${picks.length} · ${B.pointsWords(score.points)} · ${placeWords(F.place)}` }),
      none ? el('p', { class: 'sx-result-line', text: `A hard night to call.${open < 0 ? '' : ` ${nightName(open)} is open for a fresh five.`}` }) : null,
      B.picksLine(picks, score, F.row, kinder),
      el('p', { class: 'sx-run-line', text: `Run so far: ${kinder && !F.total.points ? B.noneWords(v.nights) : `${B.pointsWords(F.total.points)}, ${placeWords(F.total)}`}` }),
      el('div', { class: 'sx-acts' }, [
        el('button', { type: 'button', class: 'btn sx-result-share', text: `Share my ${nightName(F.i)}`, onclick: () => on.share(status) }),
        el('button', { type: 'button', class: 'link sx-result-board', text: 'See every five', onclick: on.board })]),
      status,
      setlist(F),
    ].filter(Boolean);
  }

  // Drawn again only when what it says changes, so an opened setlist stays open while the reader picks.
  function render(section, v, on) {
    const F = facts(v), open = v.nights.findIndex((n) => n.five === 'open'), below = open === v.i;
    const key = JSON.stringify([F, F && (F.row ? open : [open, below])]);
    if (key === v.resultOf) return;
    v.resultOf = key;
    v.resultNight = F ? F.i : null;
    section.hidden = !F;
    v.resultPicture = F && F.row ? HUB.fiveShare.picture(HUB.fiveShare.facts(F.saved, F.i, true, F.setlist, v.prices, v.run.id)) : null;
    if (v.resultPicture) v.resultPicture.catch(() => {});
    section.replaceChildren(...(!F ? [] : F.row ? result(F, v, on, open) : [visitorLine(F, open, below)]));
  }

  HUB.fiveResult = Object.freeze({ facts, render });
})();
