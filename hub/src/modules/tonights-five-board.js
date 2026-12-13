// Tonight's Five's boards: one night's fives, shown once the night starts and scored once its
// setlist is in, and the run so far, each player's scored nights added up. A song that was played
// is marked, and a five's tags are named beside their songs.
(function () {
  const { el, fmt } = HUB;
  const tagNote = (t, f) => (f.opener === t ? ' (opener)' : f.encore === t ? ' (encore)' : '');

  function picksLine(picks, score, entry) {
    const hits = new Set(score ? score.hits : []);
    return el('span', { class: 'sx-entry-picks' }, picks.flatMap((t, k) => [k ? ' · ' : '',
      el('span', { class: hits.has(t) ? 'sx-hit' : null, text: t + tagNote(t, entry) })]));
  }

  const badgeList = (names) => (names.length ? el('span', { class: 'sx-badges' }, names.map((b) => el('span', { class: 'sx-badge', text: b }))) : null);

  function head(rank, name, points) {
    return el('span', { class: 'sx-entry-head' }, [rank ? el('span', { class: 'num sx-rank', text: String(rank) }) : null,
      el('b', { text: name }), points == null ? null : el('span', { class: 'num sx-score', text: `${fmt(points)} point${points === 1 ? '' : 's'}` })]);
  }

  function entry(r, prices) {
    return el('li', { class: 'sx-entry' }, [head(r.rank, r.name, r.score ? r.score.points : null), picksLine(r.picks, r.score, r),
      badgeList(HUB.sixerScore.badges(r.score, r.picks, prices))]);
  }

  // v: the view (its nights, fives, prices and the night shown, v.i); n: that night.
  function night(section, v, n) {
    const rows = n.five === 'started' ? HUB.sixerScore.nightBoard(v.fives.filter((f) => f.night === n.date), n.setlist, v.prices) : [];
    section.hidden = !rows.length;
    if (!rows.length) return section.replaceChildren();
    return section.replaceChildren(el('h2', { class: 'label sx-h', text: `Every five for Night ${v.i + 1} · ${fmt(rows.length)}` }),
      el('ol', { class: 'sx-board' }, rows.map((r) => entry(r, v.prices))));
  }

  function run(section, v) {
    const rows = HUB.sixerScore.fiveRunBoard(v.fives, v.nights, v.prices);
    section.hidden = !rows.length;
    if (!rows.length) return section.replaceChildren();
    return section.replaceChildren(el('h2', { class: 'label sx-h', text: `The run so far · ${fmt(rows.length)} player${rows.length === 1 ? '' : 's'}` }),
      el('ol', { class: 'sx-board' }, rows.map((r) => el('li', { class: 'sx-entry' }, [head(r.rank, r.name, r.points),
        el('span', { class: 'mono muted', text: `${r.nights} night${r.nights === 1 ? '' : 's'} · best night ${r.best} · ${r.hits} song${r.hits === 1 ? '' : 's'} called` })]))));
  }

  HUB.fiveBoard = Object.freeze({ night, run, entry, head, picksLine, badgeList });
})();
