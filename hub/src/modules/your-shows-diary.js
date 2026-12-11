// The diary half of Your Shows: what the reader's own marked shows add up to, and the
// plain list of dates they can paste in or copy out. The marked list never leaves the browser.
// The figures themselves come from HUB.crackedFacts.stats, so the diary and Bisco Cracked count alike.
(function () {
  const { el, fmt, pct } = HUB;
  const TOP_N = 8;

  // Dates in whatever shape the reader pasted them (core/paste-dates.js). A second show on a date takes the hub's -2 suffix.
  function parseDates(text, ctx) {
    const byKey = ctx.derived.showByKey();
    return HUB.pasteDates(text, (key) => byKey.get(key) != null);
  }

  const toText = (keys) => [...keys].sort().join('\n');

  // One bar per calendar year in RETURN amber; years you missed keep a hairline.
  function drawChart(cv, ctx, byYear) {
    const W = Math.max(240, cv.parentElement.clientWidth || 420), H = 112;
    const g = HUB.setCanvasSize(cv, W, H), P = ctx.palette;
    g.clearRect(0, 0, W, H);
    const max = Math.max(1, ...byYear.map((r) => r.n)), bw = W / byYear.length, base = H - 16;
    g.font = '9px "IBM Plex Mono", monospace';
    g.textAlign = 'center';
    byYear.forEach((r, i) => {
      const h = r.n ? Math.max(2, (r.n / max) * (base - 6)) : 1;
      g.fillStyle = r.n ? P.return : P.rule;
      g.fillRect(i * bw + 1, base - h, Math.max(1, bw - 2), h);
      if (r.y % 5 === 0) {
        // A label wider than its bar, at either end of a narrow canvas, would be cut off: keep it inside.
        const label = String(r.y), half = g.measureText(label).width / 2;
        g.fillStyle = P.textMuted;
        g.fillText(label, Math.min(W - half, Math.max(half, i * bw + bw / 2)), H - 4);
      }
    });
    return max;
  }

  function panel(title, note) {
    const list = el('ol', { class: 'diary-list' });
    const root = el('section', { class: 'diary-panel' },
      [el('div', { class: 'label', text: title }), note ? el('p', { class: 'muted diary-note', text: note }) : null, list]);
    return { root, list };
  }

  const row = (head, tail) => el('li', {}, [el('span', { class: 'dl-h', text: head }), el('span', { class: 'dl-t', text: tail })]);

  function build(ctx) {
    const D = ctx.data;
    const rare = ctx.derived.gaps().filter((g) => g.len >= ctx.derived.BUSTOUT);
    const rareText = `None yet. They are rare: ${fmt(rare.reduce((a, g) => a + g.songs.length, 0))} plays in ${fmt(new Set(rare.map((g) => g.to.i)).size)} shows.`;
    const chartWrap = el('div', { class: 'diary-chart-wrap' });
    const chart = el('canvas', { role: 'img', 'aria-label': 'Your marked shows by year' });
    const chartNote = el('p', { class: 'muted diary-note' });
    chartWrap.append(el('div', { class: 'label', text: 'Your shows by year' }), chart, chartNote);
    const paintChart = (f) => {
      const max = drawChart(chart, ctx, f.byYear);
      const missed = f.byYear.filter((y) => !y.n).length;
      chartNote.textContent = `Busiest year: ${fmt(max)} show${max === 1 ? '' : 's'}. ${fmt(f.byYear.length - missed)} of the archive’s ${fmt(f.byYear.length)} calendar years.`;
    };
    // Your first show: the earliest marked night, with its setlist in the same `>` form Inside
    // one show writes it, so it reads here exactly as it would there.
    const firstWrap = el('div', { class: 'diary-chart-wrap' });
    const firstMeta = el('p', { class: 'muted diary-note' });
    const firstSetlist = el('pre', { class: 'inv-setlist' });
    firstWrap.append(el('div', { class: 'label', text: 'Your first show' }), firstMeta, firstSetlist);
    const top = panel('Most heard');
    const busts = panel('Bust-outs you witnessed', 'Songs the band had set aside for 100 setlists or more.');
    const runs = panel('Runs you caught');
    const whale = panel('White whale');
    const whaleLede = el('p', { class: 'muted diary-note' });
    whale.root.insertBefore(whaleLede, whale.list);
    const vsBandPanel = panel('You vs the band');
    const raritiesPanel = panel('Rarities you caught');
    const empty = el('p', { class: 'muted', text: 'Mark a show in the field, or paste your dates in below, and your diary fills in here.' });
    const panels = el('div', { class: 'diary-cols' }, [top.root, busts.root, runs.root, whale.root, vsBandPanel.root, raritiesPanel.root]);
    const root = el('div', { class: 'diary' }, [empty, chartWrap, firstWrap, panels]);

    const statRow = (label, stat, fn) => row(label, stat ? `${fn(stat.mine)} vs ${fn(stat.band)} band-wide` : 'not enough data yet');

    function render(f) {
      const any = f.shows > 0;
      empty.hidden = any;
      chartWrap.hidden = !any;
      firstWrap.hidden = !any;
      panels.hidden = !any;
      if (!any) return;
      paintChart(f);
      const s = f.first;
      firstMeta.replaceChildren(s.date, HUB.nightBadge.make(ctx, s, HUB.nightBadge.SIZE.inline), ` · ${[s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ')}`);
      firstSetlist.textContent = s.tracks.length ? HUB.setlistText(s, ctx) : 'No setlist in the archive for this night.';
      top.list.replaceChildren(...f.top.map((t) => row(D.songs[t.song].title, `${t.n} show${t.n === 1 ? '' : 's'}`)));
      busts.list.replaceChildren(...(f.busts.length
        ? f.busts.slice(0, TOP_N).map((b) => row(D.songs[b.song].title, `${fmt(b.len)} setlists away · ${b.show.date}`))
        : [el('li', { class: 'muted', text: rareText })]));
      runs.list.replaceChildren(...(f.runs.length
        ? f.runs.slice(0, TOP_N).map((r) => row(`${r.run.venue.name}, ${r.run.from}`, `${r.caught} of ${r.run.nights} nights`))
        : [el('li', { class: 'muted', text: 'No multi-night stand yet.' })]));
      whaleLede.textContent = f.whale
        ? `${D.songs[f.whale.song].title}: ${f.whale.expected.toFixed(1)} expected catch${f.whale.expected === 1 ? '' : 'es'} at the shows you marked, and you still haven’t heard it.`
        : f.songs ? 'Nothing with real odds at your shows is still uncaught.'
          : 'None of your marked shows has a setlist in the archive yet.';
      whale.list.replaceChildren();
      const vb = f.vsBand;
      vsBandPanel.list.replaceChildren(
        statRow('Segue share', vb.segueShare, pct),
        statRow('Average show rating', vb.rating, (x) => x.toFixed(2)),
        statRow('Songs per night', vb.perNight, (x) => x.toFixed(1)),
        statRow('Bust-outs per 100 shows', vb.bustRate, (x) => x.toFixed(1)),
      );
      const rr = f.rarities;
      raritiesPanel.list.replaceChildren(
        row('Debuts you witnessed', fmt(rr.debuts)),
        row('One-offs you caught', fmt(rr.oneOffs)),
        row('Unfinished pairs, both halves seen', fmt(rr.unfinished)),
        row('Sandwiches you were there for', fmt(rr.sandwiches)),
      );
    }
    return { root, render, resize: (f) => { if (f.shows) paintChart(f); } };
  }

  HUB.yoursDiary = Object.freeze({ build, parseDates, toText });
})();
