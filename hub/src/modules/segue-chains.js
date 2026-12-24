// Segue chains: start on a song the band has opened a show with, then follow the segues out of it.
// Every list and count on the page is read off the archive's setlists; nothing here is a prediction.
(function () {
  const { el, fmt } = HUB;
  const OPENERS_SHOWN = 10; // the openers list starts this long, with the rest a click away
  const MOVES_SHOWN = 8;    // the segues out of one song, most common first
  const NIGHTS_NAMED = 3;   // a whole chain names its nights up to this many times, and only counts past it
  const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

  // A song is played, a segue goes out of one song and into the next, and both are counted in times:
  // every appearance in a setlist, so a song that came back the same night counts again. Only openers count shows.
  const times = (n) => (n === 1 ? 'once' : `${fmt(n)} times`);
  const shows = (n) => `${fmt(n)} show${n === 1 ? '' : 's'}`;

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

  // Every segue out of this song into another one, most common first.
  function movesOut(ctx, song) {
    const list = ctx.derived.pairs().list.filter((p) => p.a === song && p.b !== song);
    return { list, total: list.reduce((a, p) => a + p.c, 0) };
  }

  // Every night the band segued through these songs in this order inside one set, once for each time it did.
  function chainNights(ctx, seq) {
    return ctx.derived.setlists().flatMap((s) => s.tracks.flatMap((_, k) => (
      seq.every((song, j) => s.tracks[k + j]?.song === song && (j === seq.length - 1 || ctx.derived.segueAt(s, k + j))) ? [s.date] : [])));
  }

  // A chain the band has really segued through from this song: each step takes the segue that keeps the
  // whole chain most common, and the walk stops when no segue out carries it on.
  function commonChain(ctx, start, steps) {
    let path = [start];
    for (let k = 0; k < steps; k++) {
      const best = movesOut(ctx, path[path.length - 1]).list.reduce((a, p) => {
        const n = chainNights(ctx, [...path, p.b]).length;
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
    v.map = el('ol', { class: 'call-map', 'aria-label': 'The chain so far' });
    v.run = el('p', { class: 'muted call-run' });
    v.q = el('h2', { class: 'call-q' });
    v.lead = el('p', { class: 'call-lead', 'aria-live': 'polite' });
    v.sum = el('p', { class: 'muted call-sum' });
    v.cols = el('div', { class: 'label call-cols' }, [el('span', { class: 'cm', text: 'Segues into' }),
      el('span', { class: 'cn', text: 'Times' }), el('span', { class: 'cs', text: 'Share' })]);
    v.moves = el('ol', { class: 'call-moves' });
    v.back = el('button', { type: 'button', class: 'link', text: 'Back one song' });
    v.again = el('button', { type: 'button', class: 'btn', text: 'Back to the opener' });
    v.door = el('a', { class: 'link call-door', href: '#connections' });
    v.listEl = el('ol', { class: 'call-openers' });
    v.more = el('button', { type: 'button', class: 'link call-more' });
    root.append(
      el('p', { class: 'lede' }, ['The band has opened a show with ', el('b', { text: fmt(ops.length) }),
        ' different songs. Pick one, then follow the segues out of it.']),
      el('div', { class: 'call-card' }, [
        el('div', { class: 'call-trail' }, [el('div', { class: 'label', text: 'The chain so far' }), v.map, v.run]),
        v.q, v.lead, v.sum, el('div', {}, [v.cols, v.moves]), el('div', { class: 'call-nav' }, [v.back, v.again, v.door])]),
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
      el('span', { class: 'num ln', text: shows(o.n) }),
    ]))));
    v.more.hidden = n >= v.ops.length;
    v.more.textContent = `Show all ${fmt(v.ops.length)} openers`;
  }

  // One song of the chain: its dot, bluer the more of its plays segued, its name, and the segue on to the next
  // song with that segue's own count. Each segue is picked from the ones the band made, so no count is zero.
  function stop(v, song, i) {
    const { songs } = v.ctx.data, next = v.path[i + 1], cur = next === undefined;
    const c = cur ? 0 : v.ctx.derived.pairs().count(song, next);
    const step = Math.min(4, Math.floor(HUB.songDisc.seguedShare(v.ctx, song) * 5));
    return el('li', { class: 'call-stop' }, [
      el('span', { class: 'call-song' + (cur ? ' cur' : '') }, [
        el('i', { class: 'call-dot', 'data-step': step, 'aria-hidden': 'true' }),
        el('span', { class: 'cq', text: songs[song].title }),
        i ? '' : el('span', { class: 'call-under', text: `opened ${shows(v.openedShows.get(song))}` }),
      ]),
      cur ? '' : el('span', { class: 'call-hop', title: `${songs[song].title} segued into ${songs[next].title} ${times(c)}` }, [
        el('i', { class: 'call-arrow', 'aria-hidden': 'true', style: `--w:${Math.min(5, 1.5 + c / 5)}px` }),
        el('span', { class: 'call-under num', text: times(c) }),
      ]),
    ]);
  }

  // The whole chain as a side note: only for three songs or more, and only when the band has segued through all of them.
  function runLine(v) {
    const n = v.path.length;
    if (n < 3) return [];
    const nights = chainNights(v.ctx, v.path);
    if (!nights.length) return [];
    const named = nights.length <= NIGHTS_NAMED ? `: ${[...new Set(nights)].join(', ')}.` : '.';
    return [`The band has segued through all ${WORDS[n] || fmt(n)} in a row `, el('b', { text: times(nights.length) }), named];
  }

  // The lead: the song this one segues into most, and how many of its segues out that is.
  function leadLine(v, list, total) {
    if (!list.length) return [];
    const top = el('b', { text: v.ctx.data.songs[list[0].b].title });
    if (total === 1) return ['Its only segue out is into ', top, '.'];
    const level = list.filter((p) => p.c === list[0].c).length - 1;
    return [list.length === 1 ? 'Always into ' : 'Most often into ', top, ': ', el('b', { class: 'call-n', text: fmt(list[0].c) }),
      ` of its ${fmt(total)} segues out${level ? `, level with ${fmt(level)} other${level === 1 ? '' : 's'}` : ''}.`];
  }

  // Played and segued side by side, so neither count can be read as the other, or as a count of shows.
  function summary(v, list, total) {
    const cur = v.path[v.path.length - 1];
    const played = `${v.ctx.data.songs[cur].title} has been played ${times(v.ctx.derived.songSegues().get(cur).plays)}, `
      + 'counting every appearance, not shows (a reprise counts again).';
    if (!list.length) return played;
    return played + (total === 1 ? ' Once it segued into another song.'
      : ` ${fmt(total)} of those times it segued into another song${list.length > 1 ? `, ${fmt(list.length)} different songs in all` : ''}.`)
      + (list.length > MOVES_SHOWN ? ` The ${MOVES_SHOWN} it segued into most are listed.` : '');
  }

  function renderMoves(v, list, total, grow) {
    const D = v.ctx.data, top = list.slice(0, MOVES_SHOWN), max = top.length ? top[0].c : 1;
    v.moves.replaceChildren(...top.map((p, i) => el('li', {}, el('button', { type: 'button', class: 'call-move', 'data-b': p.b }, [
      el('span', { class: 'num rk', text: String(i + 1) }),
      el('span', { class: 'cm', text: D.songs[p.b].title }),
      el('span', { class: 'cb' }, el('i', { style: { width: (grow ? 0 : 100 * p.c / max) + '%' }, 'data-w': (100 * p.c / max).toFixed(1) })),
      el('span', { class: 'num cn', text: fmt(p.c) }),
      el('span', { class: 'num cs', text: HUB.pct(p.c / total) }),
    ]))));
    v.cols.hidden = !top.length;
    // The bars grow on the downbeat when the reader moves along the chain; at rest they are already drawn.
    if (!grow) return;
    const bars = [...v.moves.querySelectorAll('.cb i')];
    HUB.clock.animate(HUB.motion.T.beat, (p) => bars.forEach((b) => { b.style.width = (+b.dataset.w * HUB.motion.easeOut(p)) + '%'; }));
  }

  function render(v, grow) {
    const D = v.ctx.data, cur = v.path[v.path.length - 1];
    v.map.replaceChildren(...v.path.map((s, i) => stop(v, s, i)));
    v.back.hidden = v.path.length < 2;
    v.again.hidden = v.path.length < 2;
    const run = runLine(v);
    v.run.replaceChildren(...run);
    v.run.hidden = !run.length;
    const { list, total } = movesOut(v.ctx, cur);
    v.q.textContent = list.length ? `Segues out of ${D.songs[cur].title}` : `${D.songs[cur].title} never segued into another song.`;
    v.lead.replaceChildren(...leadLine(v, list, total));
    v.lead.hidden = !list.length;
    v.sum.textContent = summary(v, list, total);
    v.door.textContent = `See ${D.songs[cur].title} on the Segue Network →`;
    renderMoves(v, list, total, grow);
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
    // The Segue Network opens on the song the readers share, so the door picks the chain's last song first.
    on(v.door, 'click', (e) => { ctx.store.set({ song: v.path[v.path.length - 1] }, 'segue-chains'); HUB.hub.go('connections')(e); });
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
      return `${ctx.data.songs[o.song].title} has opened ${shows(o.n)}, more than any other song.`;
    } },
    { label: 'Follow the most common chain from this opener', run(v, ctx) {
      v.path = commonChain(ctx, v.path[0], 3);
      render(v, true);
      if (v.path.length < 2) return `${ctx.data.songs[v.path[0]].title} has 0 segues out of it, so the chain stops where it starts.`;
      const [a, b] = v.path.map((s) => ctx.data.songs[s].title);
      if (v.path.length === 2) return `${a} segued into ${b} ${times(ctx.derived.pairs().count(...v.path))}, so the chain stops at 2 songs.`;
      return `${names(ctx, v.path)}. ${v.run.textContent}`;
    } },
    { label: 'The rarest segue out of here', run(v, ctx) {
      const cur = v.path[v.path.length - 1], { list, total } = movesOut(ctx, cur);
      if (!list.length) return `${ctx.data.songs[cur].title} has 0 segues out of it.`;
      const rare = list[list.length - 1];
      v.path = [...v.path, rare.b];
      render(v, true);
      return `${ctx.data.songs[cur].title} segued into ${ctx.data.songs[rare.b].title} ${times(rare.c)}, out of its ${fmt(total)} segue${total === 1 ? '' : 's'} into other songs.`;
    } },
  ];

  // The tile: the longest unbroken segue on record, one block a song, in two rows that turn at the end, each
  // song in its own colour so a chain that comes back through its songs shows it. The path stroke is
  // --segue, so the node shades skip it and cycle the site's other muted tokens instead.
  const SHADES = ['var(--return)', 'var(--now)', 'var(--segue-fill)', 'var(--ground)', 'var(--return-fill)'];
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

  HUB.register({ id: 'segue-chains', by: 'dommango', order: 15, group: 'segues', title: 'Segue chains', does: 'Pick an opener, follow the segues out of it.',
    art, tries, poster, mount });
})();
