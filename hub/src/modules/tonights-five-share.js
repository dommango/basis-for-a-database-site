// Tonight's Five as a picture to post, in the Sixer Card picture's frame (sixer-card-share.js): the
// player's name, the night, their five with their points and tags, and the most they can score or,
// once the night's setlist is in, what they scored, with the songs played marked.
(function () {
  const LINK = '/#tonights-five';
  const FILE = 'tonights-five.png';
  const GAP = 30; // the five sit wider apart than a card's twelve

  // five: the saved five; i: its night's place in the run; started: whether that night has begun;
  // setlist: that night's, or null.
  // run: the run's id.
  function facts(five, i, started, setlist, prices, run = HUB.sixer.RUN.id) {
    const { OPENER_BONUS, ENCORE_BONUS, fiveScore } = HUB.sixerScore;
    const score = fiveScore(five, setlist, prices);
    const most = five.picks.reduce((a, t) => a + (prices.byTitle.get(t)?.points || 0), 0) + (five.opener ? OPENER_BONUS : 0) + (five.encore ? ENCORE_BONUS : 0);
    return { run, name: five.name.trim(), night: i, picks: five.picks.map((title) => ({ title, points: prices.byTitle.get(title)?.points || 0 })),
      opener: five.opener, encore: five.encore, most, window: prices.window, started,
      score: score && { points: score.points, hits: score.hits, opener: score.opener, encore: score.encore } };
  }

  // over: the run marks a song its night didn't play (every one after Ardmore).
  function tagOf(F, title, over) {
    const tag = F.opener === title ? 'OPENER' : F.encore === title ? 'ENCORE' : '';
    if (!F.score) return tag;
    const right = tag === 'OPENER' ? F.score.opener : tag === 'ENCORE' ? F.score.encore : null;
    if (right) return tag === 'OPENER' ? 'OPENED IT' : 'IN ENCORE';
    return F.score.hits.includes(title) ? 'PLAYED' : over ? 'NOT PLAYED' : tag;
  }

  function draw(g, F) {
    const RUN = HUB.fiveRuns.byId(F.run), { startWords } = RUN, { Y, X, frame, row, foot, MONO, SOFT, INK } = HUB.sixerShare.kit;
    frame(g, 'TONIGHT’S FIVE', RUN.title.toUpperCase(), F.name, `Night ${F.night + 1} · ${RUN.dayWords(F.night, true)} · ${RUN.venue}`);
    const hits = new Set(F.score ? F.score.hits : []);
    F.picks.forEach((p, k) => row(g, Y.pick + 10 + k * GAP, p.points, p.title, F.score && !hits.has(p.title) ? 'missed' : 'counts', tagOf(F, p.title, RUN.openAll)));
    g.fillStyle = INK; g.font = MONO(11);
    g.fillText(F.score ? `${F.score.hits.length} of ${F.picks.length} played` : `Five songs the run hadn't played`, X, Y.segues);
    g.fillStyle = SOFT;
    foot(g, {
      big: F.score && !F.score.points && RUN.openAll ? `A quiet Night ${F.night + 1}` : F.score ? `${F.score.points} point${F.score.points === 1 ? '' : 's'} on Night ${F.night + 1}` : `Up to ${F.most} points`,
      credit: RUN.openAll ? 'Points from each song’s odds, via discobiscuits.net' : `Points from the last ${F.window} setlists, via discobiscuits.net`,
      cta: F.started ? 'Follow the run' : 'Pick yours',
      when: F.score ? 'Scored from the night’s setlist' : F.started ? `Picks locked at ${startWords(F.night)}` : `Picks lock at ${startWords(F.night)}`,
      link: LINK,
    });
  }

  const picture = (F) => HUB.sixerShare.kit.render((g) => draw(g, F));
  const share = (blob, run) => HUB.sharePicture.share(blob, { file: FILE, title: `Tonight’s Five · ${run.title}`,
    text: `My Tonight’s Five: ${location.origin}${LINK}` });

  HUB.fiveShare = Object.freeze({ FILE, facts, draw, picture, share });
})();
