// Segues by year: how much of a show runs without a stop, year by year, and three charts behind it.
(function () {
  const { el, fmt } = HUB;

  // A model needs a 2024 setlist of twelve songs or more, rated shows in every returns group, a year
  // past half segued and a year rated by 100 votes; an archive without them gets null, and no charts.
  function model(ctx) {
    const derived = ctx.derived;
    const yearly = derived.yearly().map((d) => ({ ...d, chain: d.setlists >= 4 ? d.chain : null }));
    const rated = derived.setlists().filter((s) => s.countable && s.votes >= 10);
    const groups = new Map(['0', '1', '2', '3', '4+'].map((k) => [k, []]));
    const share = (s) => { let n = 0; for (let k = 0; k < s.tracks.length - 1; k++) if (derived.segueAt(s, k)) n++; return n / s.tracks.length; };
    const xs = [], ys = [];
    for (const s of rated) {
      const r = derived.returns(s).length;
      groups.get(r >= 4 ? '4+' : String(r)).push(s.avg);
      xs.push(share(s)); ys.push(s.avg);
    }
    const returns = [...groups].map(([k, v]) => ({ k, n: v.length, avg: v.reduce((a, b) => a + b, 0) / v.length }));
    const y2024 = derived.setlists().filter((s) => s.year === 2024 && s.countable && s.tracks.length >= 12);
    if (!y2024.length || returns.some((g) => !g.n) || !yearly.some((d) => d.share >= 0.5) || !yearly.some((d) => d.votes >= 100)) return null;
    const mean = (a) => a.reduce((p, q) => p + q, 0) / a.length;
    const mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0, syy = 0;
    xs.forEach((xv, i) => { sxy += (xv - mx) * (ys[i] - my); sxx += (xv - mx) ** 2; syy += (ys[i] - my) ** 2; });
    const r = sxy / Math.sqrt(sxx * syy);
    const handoff = y2024.reduce((a, b) => (share(b) > share(a) ? b : a));
    const peakYear = yearly.reduce((a, b) => ((b.share || 0) > (a.share || 0) ? b : a));
    const ratingTop = yearly.filter((d) => d.votes >= 100).reduce((a, b) => (b.rating > a.rating ? b : a));
    const chainMax = derived.setlists().reduce((a, b) => Math.max(a, derived.longestChain(b)), 0);
    return { yearly, returns, r, n: rated.length, handoff, handoffShare: share(handoff), peakYear, ratingTop, chainMax,
      tipRows: (d, key) => [[String(d.y), ''], ['', key === 'share' ? `${HUB.pct(d.share)} of songs segued` : key === 'chain' ? `${d.chain.toFixed(1)} songs, average longest chain`
        : `${d.rating.toFixed(2)} from ${fmt(d.votes)} votes`], ['', `${d.shows} shows`]] };
  }

  // What each chart says, in a sentence, under the chart the reader is looking at.
  function captions(m) {
    const y = (yr) => m.yearly.find((d) => d.y === yr) || {};
    const ret = (k) => m.returns.find((d) => d.k === k);
    const half = m.yearly.find((d) => d.share >= 0.5);
    return {
      share: `It climbs for three decades: ${HUB.pct(y(1996).share || 0)} in 1996, past half by ${half.y}, a peak of ${HUB.pct(m.peakYear.share)} in ${m.peakYear.y}.`,
      chain: `An average show in 1996 ran ${(y(1996).chain || 0).toFixed(1)} songs without a stop; in 2024, ${(y(2024).chain || 0).toFixed(1)}. The record is ${m.chainMax} in a row.`,
      rating: `Ratings follow their own line, highest in ${m.ratingTop.y} (${m.ratingTop.rating.toFixed(2)} from ${fmt(m.ratingTop.votes)} votes). Later years draw more voters, so eras are not rated by the same crowd.`,
      returns: `Rating barely tracks segue share (r = ${m.r.toFixed(2)}). It does track coming back to a song: ${ret('0').avg.toFixed(2)} with no reprises, ${Math.max(ret('3').avg, ret('4+').avg).toFixed(2)} with three or more. A pattern, not proof of a cause.`,
    };
  }
  const CHARTS = [['share', 'Segue share'], ['chain', 'Longest run without a stop'], ['rating', 'Fan rating'], ['returns', 'Rating by reprises']];

  function poster(root, ctx) {
    const m = model(ctx);
    if (!m) return HUB.tooThin(root, 'Too few rated setlists on record to chart segues year by year.');
    const v = { ctx, m };
    v.caps = captions(v.m);
    v.pin = el('div', { class: 'climb-pin stage', 'data-tip-anchor': '' });
    v.chartBtns = CHARTS.map(([state, label]) => el('button', { type: 'button', 'data-state': state, 'aria-pressed': String(state === 'share'), text: label }));
    v.cap = el('p', { class: 'climb-cap', 'aria-live': 'polite', text: v.caps.share });
    v.handoffBtn = el('button', { type: 'button', class: 'link', text: `Open the most-segued show of 2024 (${HUB.pct(v.m.handoffShare)} of its songs ran on)` });
    root.append(el('div', { class: 'climb' }, [el('div', { class: 'climb-chart' }, v.pin), el('div', { class: 'climb-side' }, [
      el('div', { class: 'label', text: 'What the chart shows' }),
      el('div', { class: 'switch', role: 'group', 'aria-label': 'What the chart shows' }, v.chartBtns),
      v.cap, v.handoffBtn])]));
    v.chart = HUB.segueYearChart(v.pin, ctx, v.m);
    return v;
  }

  function showChart(v, state) {
    v.chartBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.state === state)));
    v.cap.textContent = v.caps[state];
    if (v.chart.state !== state) v.chart.setState(state, { draw: true });
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    v.chartBtns.forEach((b) => on(b, 'click', () => { HUB.hub.clearTry(); showChart(v, b.dataset.state); }));
    on(v.handoffBtn, 'click', () => HUB.hub.openShow(v.m.handoff.i));
    return {
      resize() { v.chart.resize(); },
      // The home screen's year door: open on that year's share, ringed on the line.
      showYear(y) {
        showChart(v, 'share');
        v.chart.mark(y);
        const d = v.m.yearly.find((r) => r.y === y);
        v.cap.textContent = d && d.share != null ? `${y}: ${HUB.pct(d.share)} of its songs ran straight into the next.` : `${y}: too few songs on record to give a share.`;
      },
      destroy() { off.forEach((f) => f()); },
    };
  }

  const tries = [
    { label: 'The peak year for segues', run(v) {
      showChart(v, 'share');
      const p = v.m.peakYear;
      return `${p.y}: ${HUB.pct(p.share)} of its songs ran straight into the next, the highest share any year reached.`;
    } },
    { label: 'The longest chain ever played', run(v) {
      showChart(v, 'chain');
      const last = v.m.yearly.filter((d) => d.chain != null).pop();
      return `${v.m.chainMax} songs in a row with no stop. An average ${last.y} show runs ${last.chain.toFixed(1)}.`;
    } },
    { label: 'The year fans rated highest', run(v) {
      showChart(v, 'rating');
      const t = v.m.ratingTop;
      return `${t.y}, at ${t.rating.toFixed(2)} from ${fmt(t.votes)} votes across ${t.shows} shows.`;
    } },
    { label: 'Do segues earn better ratings?', run(v) {
      showChart(v, 'returns');
      const ret = (k) => v.m.returns.find((d) => d.k === k).avg.toFixed(2);
      return `Hardly: r = ${v.m.r.toFixed(2)} across ${fmt(v.m.n)} rated shows. Reprises track better, ${ret('0')} with none against ${ret('4+')} with four or more.`;
    } },
  ];

  // The tile: the share of songs that ran straight into the next, year by year, with the halfway line.
  function art(ctx) {
    const years = ctx.derived.yearly(), y = (share) => 42 - share * 40;
    const pts = years.flatMap((r, k) => (r.share == null ? [] : [[HUB.tileX(k, years.length), y(r.share)]]));
    if (pts.length < 2) return HUB.tileArt([]);
    const line = 'M' + pts.map((p) => p.join(' ')).join(' L'), last = pts[pts.length - 1];
    return HUB.tileArt([
      ['path', { d: `${line} L${last[0]} 42 L${pts[0][0]} 42 Z`, fill: 'var(--segue-fill)', opacity: 0.35 }],
      ['line', { x1: 6, y1: y(0.5), x2: 114, y2: y(0.5), stroke: 'var(--ground)', 'stroke-width': 0.5, 'stroke-dasharray': '1.5 2' }],
      ['path', { d: line, fill: 'none', stroke: 'var(--segue)', 'stroke-width': 1.3, 'stroke-linejoin': 'round' }],
      ['circle', { cx: last[0], cy: last[1], r: 1.8, fill: 'var(--now)' }],
    ]);
  }

  HUB.register({ id: 'segues-by-year', by: 'dommango', order: 14, group: 'segues', title: 'Segues by year', does: 'How much of a show runs without a stop.',
    how: 'Share of songs that run straight into the next, year by year. Switch the chart for chain length and fan ratings.',
    art, tries, poster, mount });
})();
