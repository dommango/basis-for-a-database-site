// The chart for Segues by year. One SVG that re-states itself for each thing the reader asks to see.
(function () {
  const { svg } = HUB;
  const M = { t: 24, r: 20, b: 30, l: 46 };

  HUB.segueYearChart = function segueYearChart(host, ctx, model) {
    const P = ctx.palette;
    const { Y0, Y1 } = ctx.derived.range();
    const root = svg('svg', { class: 'climb-svg', role: 'img' });
    host.append(root);
    const sel = d3.select(root);
    let W = 0, H = 0, x, y, state = 'share', marked = null;

    sel.append('defs').append('pattern').attr('id', 'era-hatch').attr('width', 6).attr('height', 6)
      .attr('patternUnits', 'userSpaceOnUse').attr('patternTransform', 'rotate(45)')
      .append('line').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 6).attr('stroke', P.return).attr('stroke-opacity', 0.35);
    const gBands = sel.append('g'), gGrid = sel.append('g').attr('class', 'axis'), gX = sel.append('g').attr('class', 'axis');
    const gPeak = sel.append('g'), gMain = sel.append('g'), gAnno = sel.append('g');
    const title = sel.append('text').attr('class', 'lbl climb-title').attr('x', M.l).attr('y', 14);

    function dims() {
      W = host.clientWidth || 600;
      H = Math.round(HUB.clamp(W * 0.62, 260, 440));
      root.setAttribute('width', W); root.setAttribute('height', H); root.setAttribute('viewBox', `0 0 ${W} ${H}`);
      x = d3.scaleLinear().domain([Y0, Y1]).range([M.l, W - M.r]);
    }

    // The chart re-states itself for each thing the reader asks to see, so its name travels with it:
    // one string for the visible title and for the name a screen reader reads.
    function name(text) {
      title.text(text);
      root.setAttribute('aria-label', text);
    }

    function axes(domain, fmtY, label) {
      y = d3.scaleLinear().domain(domain).range([H - M.b, M.t]);
      const dur = HUB.env.reducedMotion ? 0 : HUB.motion.T.bar;
      gX.attr('transform', `translate(0,${H - M.b})`).call(d3.axisBottom(x).ticks(Math.min(7, W / 80)).tickFormat(d3.format('d')).tickSizeOuter(0));
      gGrid.attr('transform', `translate(${M.l},0)`).transition().duration(dur).ease(d3.easeCubicInOut)
        .call(d3.axisLeft(y).ticks(5).tickFormat(fmtY).tickSize(-(W - M.l - M.r)))
        .call((g) => g.selectAll('.tick line').attr('stroke-opacity', 0.5)).call((g) => g.select('.domain').remove());
      name(label);
      gBands.selectAll('*').remove();
      // The drummer eras, faint alternating tints, each named where its band is wide enough.
      const ex = (p) => x(HUB.clamp(p, Y0, Y1));
      ctx.derived.eras().forEach((e, k) => {
        const x0 = ex(e.from), w = ex(e.to) - x0;
        const band = gBands.append('g').attr('class', 'era-band');
        band.append('title').text(`${e.name}, ${HUB.eraDates(e)}`);
        band.append('rect').attr('x', x0).attr('width', w).attr('y', M.t).attr('height', H - M.t - M.b).attr('fill', P.text).attr('opacity', k % 2 ? 0.02 : 0.06);
        if (w >= e.name.length * 7 + 6) band.append('text').attr('class', 'lbl').attr('x', x0 + 3).attr('y', M.t + 12).text(e.name);
      });
      // Marked stretches (the Triscuits) hatch over the eras in a dashed outline, so they read as an overlay.
      ctx.derived.stretches().forEach((s) => {
        const x0 = ex(s.from), w = Math.max(2, ex(s.to) - x0);
        const mark = gBands.append('g').attr('class', 'era-stretch');
        mark.append('title').text(`${s.name}, ${HUB.eraDates(s)}`);
        mark.append('rect').attr('x', x0).attr('width', w).attr('y', M.t + 16).attr('height', H - M.t - M.b - 16)
          .attr('fill', 'url(#era-hatch)').attr('stroke', P.return).attr('stroke-opacity', 0.7).attr('stroke-dasharray', '3 3');
        if (w >= s.name.length * 7 + 6) mark.append('text').attr('class', 'lbl').attr('x', x0 + 3).attr('y', H - M.b - 4).text(s.name);
      });
    }

    function line(data, key, color, draw) {
      gMain.selectAll('*').remove();
      const pts = data.filter((d) => d[key] != null);
      const path = gMain.append('path').datum(pts).attr('fill', 'none').attr('stroke', color).attr('stroke-width', 2.5)
        .attr('d', d3.line().x((d) => x(d.y)).y((d) => y(d[key])).curve(d3.curveMonotoneX));
      const dots = gMain.selectAll('circle').data(pts).join('circle').attr('cx', (d) => x(d.y)).attr('cy', (d) => y(d[key])).attr('r', 3).attr('fill', color)
        .attr('tabindex', 0).attr('aria-label', (d) => model.tipRows(d, key).map((r) => r.join(' ')).join(', '))
        .on('pointermove', (e, d) => ctx.tip.show(model.tipRows(d, key), e.clientX, e.clientY))
        .on('pointerleave', () => ctx.tip.hide())
        // A tap has no hover: pin the tooltip on the tapped point instead of letting it vanish unseen.
        .on('pointerup', (e, d) => { if (e.pointerType !== 'mouse') ctx.tip.showAt(model.tipRows(d, key), e.currentTarget, { pin: true }); })
        // Keyboard: Tab onto a point shows its tooltip, same facts as a hover or tap.
        .on('focus', (e, d) => { if (e.currentTarget.matches(':focus-visible')) ctx.tip.showAt(model.tipRows(d, key), e.currentTarget); })
        .on('blur', () => ctx.tip.hide());
      // A draw-in reveals the line over one beat pair, then fades the dots in behind its front.
      if (draw && !HUB.env.reducedMotion) {
        const L = path.node().getTotalLength(), dur = HUB.motion.T.beat * 2;
        path.attr('stroke-dasharray', L).attr('stroke-dashoffset', L).transition().duration(dur).ease(d3.easeCubicOut).attr('stroke-dashoffset', 0);
        dots.attr('opacity', 0).transition().delay(dur / 2).duration(HUB.motion.T.beat).attr('opacity', 1);
      }
      return pts;
    }

    // PEAK band: where the segue line crosses 50%, a thin thin-film stripe rides the gridline, and its label names the year.
    function peakBand(pts) {
      gPeak.selectAll('*').remove();
      const k = pts.findIndex((d, i) => i > 0 && pts[i - 1].share < 0.5 && d.share >= 0.5);
      if (k < 0) return;
      const x0 = x(pts[k - 1].y), x1 = x(pts[k].y), w = (x1 - x0) / 7;
      P.peak.forEach((c, i) => gPeak.append('rect').attr('x', x0 + i * w).attr('y', y(0.5) - 2).attr('width', w).attr('height', 4).attr('fill', c).attr('opacity', 0.9));
      peakLabel(pts, pts[k].y);
    }

    // The label is one line over the data line where it fits between the marked stretches either side of the
    // crossing, and otherwise two lines under the data line, after the last stretch.
    function peakLabel(pts, year) {
      const right = W - M.r, stretches = ctx.derived.stretches();
      const before = stretches.filter((s) => s.from < year), after = stretches.filter((s) => s.from >= year);
      const from = Math.max(M.l, ...before.map((s) => x(s.to))) + 6, to = Math.min(right, ...after.map((s) => x(s.from))) - 4;
      const label = gPeak.append('text').attr('class', 'lbl peak-label').text(`half of all songs by ${year}`);
      const width = label.node().getComputedTextLength();
      // The points the line runs through over a stretch of the axis, with the one either side of it.
      const heights = (x0, x1) => pts.filter((d, i) => x((pts[i + 1] || d).y) >= x0 && x((pts[i - 1] || d).y) <= x1).map((d) => y(d.share));
      if (width <= to - from) {
        const x0 = Math.min(x(year) + 6, to - width);
        label.attr('x', x0).attr('y', Math.min(...heights(x0, x0 + width)) - 26);
        return;
      }
      const x0 = Math.max(M.l, ...stretches.map((s) => x(s.to))) + 6;
      label.text(null);
      const lines = ['half of all songs ', `by ${year}`].map((text) => label.append('tspan').attr('x', x0).text(text));
      const top = Math.max(...heights(x0, x0 + label.node().getBBox().width)) + 24;
      lines.forEach((l, i) => l.attr('y', top + i * 13));
    }

    function annotate(pts, key, years, fmtV) {
      gAnno.selectAll('*').remove();
      for (const yr of years) {
        const d = pts.find((p) => p.y === yr);
        if (!d) continue;
        gAnno.append('text').attr('class', 'lbl anno').attr('x', x(d.y)).attr('y', y(d[key]) - 10).attr('text-anchor', 'middle').text(fmtV(d[key]));
      }
    }

    // On a draw-in, the peak band and annotations fade in after the line, instead of sitting on an unfinished one.
    function fadeAnnotations(draw) {
      if (!draw || HUB.env.reducedMotion) return;
      [gPeak, gAnno].forEach((g) => g.attr('opacity', 0).transition().delay(HUB.motion.T.beat * 1.5).duration(HUB.motion.T.beat).attr('opacity', 1));
    }

    function setState(next, opts = {}) {
      state = next;
      gPeak.selectAll('*').remove(); gAnno.selectAll('*').remove();
      const pct = d3.format('.0%');
      if (next === 'share') {
        axes([0, 0.85], pct, W < 520 ? 'Share of songs that segue' : 'Share of songs that run straight into the next');
        const pts = line(model.yearly, 'share', P.segue, opts.draw);
        peakBand(pts); annotate(pts, 'share', [1996, 1999, 2002, 2014, 2024], pct);
        fadeAnnotations(opts.draw);
      } else if (next === 'chain') {
        axes([0, 7], (d) => d, W < 520 ? 'Longest segue chain, per show' : 'Longest unbroken chain of segues, average per show (songs)');
        const pts = line(model.yearly, 'chain', P.segue, opts.draw);
        annotate(pts, 'chain', [1996, 2002, 2014, 2024], (v) => v.toFixed(1));
      } else if (next === 'rating') {
        axes([3.4, 4.6], (d) => d.toFixed(1), W < 520 ? 'Fan rating by year (area = votes)' : 'Fan rating by year, weighted by votes (dot area = votes)');
        const pts = line(model.yearly, 'rating', P.ground, opts.draw);
        const vS = d3.scaleSqrt().domain([0, d3.max(pts, (d) => d.votes)]).range([2, 10]);
        gMain.selectAll('circle').attr('r', (d) => vS(d.votes)).attr('fill', (d) => P.rating[HUB.ratingStep(d.rating)]).attr('fill-opacity', 0.85);
      } else if (next === 'returns') {
        returnsBars();
      }
      ring();
    }

    // The year a view was opened on, ringed on whichever line is showing.
    function ring() {
      const d = state === 'returns' ? null : model.yearly.find((p) => p.y === marked && p[state] != null);
      if (d) gAnno.append('circle').attr('class', 'climb-mark').attr('cx', x(d.y)).attr('cy', y(d[state])).attr('r', 8)
        .attr('fill', 'none').attr('stroke', P.text).attr('stroke-width', 1.5);
    }

    function returnsBars() {
      gMain.selectAll('*').remove(); gBands.selectAll('*').remove();
      const data = model.returns;
      const bx = d3.scaleBand().domain(data.map((d) => d.k)).range([M.l, W - M.r]).padding(0.35);
      y = d3.scaleLinear().domain([3.6, 4.3]).range([H - M.b, M.t]);
      gX.attr('transform', `translate(0,${H - M.b})`).call(d3.axisBottom(bx).tickFormat((k) => (k === '4+' && W >= 520 ? '4 or more' : k) + ' reprised').tickSizeOuter(0));
      gGrid.attr('transform', `translate(${M.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat((d) => d.toFixed(1)).tickSize(-(W - M.l - M.r)))
        .call((g) => g.selectAll('.tick line').attr('stroke-opacity', 0.5)).call((g) => g.select('.domain').remove());
      name(W < 520 ? 'Rating by reprised songs' : 'Average fan rating by number of reprised songs (shows with 10+ votes)');
      const dur = HUB.env.reducedMotion ? 0 : HUB.motion.T.bar;
      gMain.selectAll('rect').data(data).join('rect').attr('x', (d) => bx(d.k)).attr('width', bx.bandwidth()).attr('fill', P.returnFill)
        .attr('y', y(3.6)).attr('height', 0).transition().duration(dur).ease(d3.easeCubicInOut)
        .attr('y', (d) => y(d.avg)).attr('height', (d) => y(3.6) - y(d.avg));
      gAnno.selectAll('text').data(data).join('text').attr('class', 'lbl anno').attr('text-anchor', 'middle')
        .attr('x', (d) => bx(d.k) + bx.bandwidth() / 2).attr('y', (d) => y(d.avg) - 8).text((d) => `${d.avg.toFixed(2)} · ${d.n} shows`);
    }

    dims();
    setState('share');
    return {
      setState,
      mark(yr) { marked = yr; gAnno.selectAll('.climb-mark').remove(); ring(); },
      resize() { dims(); setState(state); },
      get state() { return state; },
    };
  };
})();
