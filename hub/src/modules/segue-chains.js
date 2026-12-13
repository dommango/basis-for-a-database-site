// Segue chains: start on a song the band has opened a show with, then follow the segues out of it.
// Every list and count on the page is read off the archive's setlists; nothing here is a prediction.
(function () {
  const { el, fmt } = HUB;
  const OPENERS_SHOWN = 10; // the openers list starts this long, with the rest a click away
  const MOVES_SHOWN = 8;    // the ways out of one song, most played first

  // Songs the band has opened a countable show with, most often first. The archive files an unnamed
  // opening jam as "Jam", which is not a song, so it is left out.
  function openers(ctx) {
    const m = new Map();
    for (const s of ctx.derived.countable()) {
      const t = s.tracks[0];
      if (t && !/^jam$/i.test(ctx.data.songs[t.song].title)) m.set(t.song, (m.get(t.song) || 0) + 1);
    }
    return [...m].map(([song, n]) => ({ song, n })).sort((a, b) => b.n - a.n || a.song - b.song);
  }

  // Every song the band has segued into out of this one, most played first.
  function movesOut(ctx, song) {
    const list = ctx.derived.pairs().list.filter((p) => p.a === song && p.b !== song);
    return { list, total: list.reduce((a, p) => a + p.c, 0) };
  }

  // How many times the band played these songs in this order, segueing, inside one set.
  function timesPlayed(ctx, seq) {
    let n = 0;
    for (const s of ctx.derived.setlists()) {
      const t = s.tracks;
      for (let k = 0; k + seq.length <= t.length; k++) {
        let ok = true;
        for (let j = 0; j < seq.length && ok; j++) ok = t[k + j].song === seq[j] && (j === seq.length - 1 || ctx.derived.segueAt(s, k + j));
        if (ok) n++;
      }
    }
    return n;
  }

  // The most-played chain the band has really played from this song: each step takes the way out
  // that keeps the whole chain most often played, and the walk stops when no way out has been played.
  function mostPlayedRoad(ctx, start, steps) {
    let path = [start];
    for (let k = 0; k < steps; k++) {
      const best = movesOut(ctx, path[path.length - 1]).list.reduce((a, p) => {
        const n = timesPlayed(ctx, [...path, p.b]);
        return n > a.n ? { b: p.b, n } : a;
      }, { b: null, n: 0 });
      if (!best.n) break;
      path = [...path, best.b];
    }
    return path;
  }

  function poster(root, ctx) {
    const ops = openers(ctx);
    const v = { ctx, ops, openedShows: new Map(ops.map((o) => [o.song, o.n])), path: [ops[0].song], shown: OPENERS_SHOWN };
    v.map = el('div', { class: 'call-map', 'aria-label': 'The chain so far' });
    v.run = el('p', { class: 'call-run', 'aria-live': 'polite' });
    v.q = el('h2', { class: 'call-q' });
    v.sum = el('p', { class: 'muted call-sum' });
    v.moves = el('ol', { class: 'call-moves' });
    v.back = el('button', { type: 'button', class: 'link', text: 'Back one song' });
    v.again = el('button', { type: 'button', class: 'btn', text: 'Back to the opener' });
    v.listEl = el('ol', { class: 'call-openers' });
    v.more = el('button', { type: 'button', class: 'link call-more' });
    root.append(
      el('p', { class: 'lede' }, ['The band has opened a show with ', el('b', { text: fmt(ops.length) }),
        ' different songs. Pick one, then follow the segues the band actually played out of it.']),
      el('div', { class: 'call-card' }, [v.map, v.run, v.q, v.sum, v.moves, el('div', { class: 'call-nav' }, [v.back, v.again])]),
      el('h2', { class: 'label call-h', text: 'Every song the band has opened with · click one to start a chain' }),
      v.listEl, v.more);
    renderList(v, OPENERS_SHOWN);
    render(v);
    return v;
  }

  function renderList(v, n) {
    const D = v.ctx.data;
    v.shown = n;
    v.listEl.replaceChildren(...v.ops.slice(0, n).map((o, i) => el('li', {}, el('button', { type: 'button', class: 'call-open',
      'data-song': o.song, 'aria-pressed': String(o.song === v.path[0]) }, [
      el('span', { class: 'num rk', text: String(i + 1) }),
      el('span', { class: 'st', text: D.songs[o.song].title }),
      el('span', { class: 'num ln', text: fmt(o.n) + ' shows' }),
    ]))));
    v.more.hidden = n >= v.ops.length;
    v.more.textContent = `Show all ${fmt(v.ops.length)} openers`;
  }

  // The line under the chain: a chain of one is counted as an opener, a longer one by how often
  // the band played it in that order. A chain always starts on a song from the openers list.
  function runLine(v) {
    const D = v.ctx.data, cur = v.path[v.path.length - 1];
    if (v.path.length === 1) {
      return [D.songs[cur].title + ' has opened ', el('b', { class: 'num', text: fmt(v.openedShows.get(cur)) }), ' shows.'];
    }
    const n = timesPlayed(v.ctx, v.path);
    return n
      ? ['The band has played this chain, in this order, ', el('b', { class: 'num', text: fmt(n) }), ` time${n === 1 ? '' : 's'}.`]
      : ['The band has never played this chain in this order.'];
  }

  function summary(v, list, total) {
    const D = v.ctx.data, cur = v.path[v.path.length - 1];
    if (!list.length) return '';
    const left = list.length - MOVES_SHOWN;
    return `${fmt(total)} segue${total === 1 ? '' : 's'} out of ${D.songs[cur].title} into ${fmt(list.length)} different song${list.length === 1 ? '' : 's'}.`
      + ` The top one takes ${HUB.pct(list[0].c / total)}.`
      + (left > 0 ? ` ${fmt(left)} rarer one${left === 1 ? '' : 's'} ${left === 1 ? 'is' : 'are'} not listed.` : '');
  }

  function renderMoves(v, list, grow) {
    const D = v.ctx.data, top = list.slice(0, MOVES_SHOWN), max = top.length ? top[0].c : 1;
    v.moves.replaceChildren(...top.map((p, i) => el('li', {}, el('button', { type: 'button', class: 'call-move', 'data-b': p.b }, [
      el('span', { class: 'num rk', text: String(i + 1) }),
      el('span', { class: 'cm', text: D.songs[p.b].title }),
      el('span', { class: 'cb' }, el('i', { style: { width: (grow ? 0 : 100 * p.c / max) + '%' }, 'data-w': (100 * p.c / max).toFixed(1) })),
      el('span', { class: 'num', text: fmt(p.c) }),
    ]))));
    // The bars grow on the downbeat when the reader moves along the chain; at rest they are already drawn.
    if (!grow) return;
    const bars = [...v.moves.querySelectorAll('.cb i')];
    HUB.clock.animate(HUB.motion.T.beat, (p) => bars.forEach((b) => { b.style.width = (+b.dataset.w * HUB.motion.easeOut(p)) + '%'; }));
  }

  function render(v, grow) {
    const D = v.ctx.data, cur = v.path[v.path.length - 1];
    v.map.replaceChildren(...v.path.flatMap((s, i) => [i ? el('span', { class: 'call-chev', 'aria-hidden': 'true', text: '>' }) : '',
      el('span', { class: i === v.path.length - 1 ? 'cur' : '', text: D.songs[s].title })]));
    v.back.hidden = v.path.length < 2;
    v.again.hidden = v.path.length < 2;
    v.run.replaceChildren(...runLine(v));
    const { list, total } = movesOut(v.ctx, cur);
    v.q.textContent = list.length ? `Out of ${D.songs[cur].title}` : `${D.songs[cur].title} never segued into another song.`;
    v.sum.textContent = summary(v, list, total);
    renderMoves(v, list, grow);
  }

  // Start a new chain on one song, and mark it in the openers list.
  function startAt(v, song) {
    v.path = [song];
    renderList(v, v.shown);
    render(v, true);
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    on(v.moves, 'click', (e) => {
      const b = e.target.closest('.call-move');
      if (!b) return;
      HUB.hub.clearTry();
      v.path = [...v.path, +b.dataset.b];
      render(v, true);
    });
    on(v.back, 'click', () => { HUB.hub.clearTry(); v.path = v.path.slice(0, -1); render(v, true); });
    on(v.again, 'click', () => { HUB.hub.clearTry(); v.path = [v.path[0]]; render(v, true); });
    on(v.listEl, 'click', (e) => {
      const b = e.target.closest('.call-open');
      if (!b) return;
      HUB.hub.clearTry();
      startAt(v, +b.dataset.song);
    });
    on(v.more, 'click', () => renderList(v, v.ops.length));
    return { destroy() { off.forEach((f) => f()); } };
  }

  const names = (ctx, seq) => seq.map((s) => ctx.data.songs[s].title).join(' > ');

  const tries = [
    { label: 'The most common opener', run(v, ctx) {
      const o = v.ops[0];
      startAt(v, o.song);
      return `${ctx.data.songs[o.song].title} has opened ${fmt(o.n)} shows, more than any other song.`;
    } },
    { label: 'Follow the most-played road', run(v, ctx) {
      v.path = mostPlayedRoad(ctx, v.path[0], 3);
      render(v, true);
      if (v.path.length < 2) return `${ctx.data.songs[v.path[0]].title} never segued into another song, so the chain stops where it starts.`;
      return `${names(ctx, v.path)}. ${runLine(v).map((x) => (typeof x === 'string' ? x : x.textContent)).join('')}`;
    } },
    { label: 'The rarest way out of here', run(v, ctx) {
      const cur = v.path[v.path.length - 1], { list } = movesOut(ctx, cur);
      if (!list.length) return `${ctx.data.songs[cur].title} has never segued into another song: 0 ways out of it.`;
      const rare = list[list.length - 1];
      v.path = [...v.path, rare.b];
      render(v, true);
      return `${ctx.data.songs[cur].title} > ${ctx.data.songs[rare.b].title}, played ${fmt(rare.c)} time${rare.c === 1 ? '' : 's'}.`;
    } },
  ];

  // The tile: the longest unbroken segue on record, one block a song, in two rows that turn at the end, each
  // song in its own colour so a chain that comes back through its songs shows it. The path stroke is
  // --segue, so the node shades skip it and cycle the site's other muted tokens instead.
  const SHADES = ['var(--return)', 'var(--now)', 'var(--segue-fill)', 'var(--ground)', 'var(--return-fill)', 'var(--now-fill)', 'var(--ground-fill)'];
  function art(ctx) {
    const d = ctx.derived;
    let best = [];
    for (const s of d.setlists()) {
      let run = [];
      s.tracks.forEach((t, k) => {
        run.push(t.song);
        if (!d.segueAt(s, k)) { if (run.length > best.length) best = run; run = []; }
      });
    }
    const songs = best.slice(0, 16), seen = [...new Set(songs)], per = Math.ceil(songs.length / 2) || 1;
    const at = songs.map((_, i) => (i < per ? [12 + i * 13.4, 13] : [12 + (per - 1 - (i - per)) * 13.4, 34]));
    const turn = at.length > per ? ` L${at[per - 1][0] + 6} 13 Q${at[per - 1][0] + 12} 23 ${at[per][0] + 6} 34` : '';
    const path = 'M' + at.slice(0, per).map((p) => p.join(' ')).join(' L') + turn + (at.length > per ? ' L' + at.slice(per).map((p) => p.join(' ')).join(' L') : '');
    return HUB.tileArt([
      ['path', { d: path, fill: 'none', stroke: 'var(--segue)', 'stroke-width': 1.6 }],
      ...songs.map((s, i) => ['rect', { x: at[i][0] - 4.6, y: at[i][1] - 3.4, width: 9.2, height: 6.8, rx: 1.2, fill: SHADES[seen.indexOf(s) % SHADES.length] }]),
    ]);
  }

  HUB.register({ id: 'segue-chains', by: 'dommango', order: 15, group: 'segues', title: 'Segue chains', does: 'Pick an opener, follow what came next.',
    how: 'Each song lists what the band played out of it, most often first. Click one to carry the chain on.',
    art, tries, poster, mount });
})();
