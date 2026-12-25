// Every show's side panel: one night drawn whole as its fingerprint (every-show-glyph.js) and
// read out, with its sets and a way into it. It reads the night under the pointer, or else the one picked.
(function () {
  const { el, fmt } = HUB;
  const G = HUB.fingerprintGlyph;
  const BIG = 148;   // the panel's own drawing of the night, in px

  const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;
  const venue = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');
  const titles = (ctx, f, key) => f.plays.map((p, k) => (p[key] ? ctx.data.songs[ctx.derived.songsOf(f.show)[k].song].title : null)).filter(Boolean);
  const gapLine = (x) => `songs had gone ${x.avg.toFixed(1)} setlists unplayed, on average`;
  // The night's all-timers, discobiscuits.net's own jam chart, named when there is room.
  const allTimerLine = (ctx, s, names) => {
    const n = ctx.derived.allTimersIn(s), head = `${n} all-timer${n === 1 ? '' : 's'}`;
    return names ? `${head}: ${ctx.derived.songsOf(s).filter((t) => t.allTimer).map((t) => ctx.data.songs[t.song].title).join(', ')}` : head;
  };

  // One set as a line of titles, with > wherever the band did not stop.
  function setLine(ctx, s, set) {
    return s.tracks.map((t, k) => ({ t, k })).filter((x) => x.t.set === set)
      .map(({ t, k }) => HUB.drumJam.lineTitle(ctx.data.songs[t.song]) + (ctx.derived.segueAt(s, k) ? ' >' : '')).join(' ');
  }

  function bigDisc(ctx, f, by) {
    const cv = el('canvas', { class: 'es-big', 'aria-hidden': 'true' });
    const g = HUB.setCanvasSize(cv, BIG, BIG);
    cv.style.width = BIG + 'px';
    G.draw(g, f, BIG / 2, BIG / 2, BIG * 0.44, ctx.palette, by);
    return cv;
  }

  // Night s in root, its disc filled by `by` ('rating', 'rarity' or 'era'); alike adds the night it reads most like.
  function render(ctx, root, s, by, alike) {
    if (!s) { root.replaceChildren(el('p', { class: 'muted', text: HUB.press() === 'Tap' ? 'Tap a night to read it here.' : 'Point at a night to read it here. Click one to keep it.' })); return; }
    const f = ctx.derived.fingerprints().of(s), stand = ctx.derived.runOf(s);
    const sets = [...new Set(s.tracks.map((t) => t.set))];
    const tag = ctx.derived.showSuffix(s), rare = ctx.derived.rarity().of(s);
    const near = alike ? ctx.derived.closest(s, 1)[0] : null;
    root.replaceChildren(...[
      bigDisc(ctx, f, by),
      el('div', { class: 'es-date num', text: s.date }),
      el('h2', { class: 'es-venue', text: venue(s) + (tag ? ' · ' + tag : '') }),
      el('p', { class: 'es-rate' }, [el('i', { style: { background: s.votes ? ctx.palette.rating[HUB.ratingStep(s.cal)] : 'transparent' } }),
        s.votes ? `${s.avg.toFixed(2)} from ${s.votes} vote${s.votes === 1 ? '' : 's'}` : 'no votes yet',
        stand ? ` · night ${stand.night} of ${stand.run.nights}` : '']),
      el('p', { class: 'es-fp muted', text: `${plural(f.songs, 'song')}, ${fmt(f.segues)} segued into the next` }),
      rare ? el('p', { class: 'es-rare muted', text: gapLine(rare) }) : null,
      ctx.derived.allTimersIn(s) ? el('p', { class: 'es-at muted', text: allTimerLine(ctx, s, true) }) : null,
      f.open ? el('p', { class: 'es-open muted', text: `Left unfinished: ${titles(ctx, f, 'open').join(', ')}` }) : null,
      s.tapes ? el('p', { class: 'es-tapes muted', text: HUB.tapeLine(s) }) : null,
      HUB.lineupNode(s.date, 'p', 'es-lineup muted', s),
      near ? el('p', { class: 'es-near muted', text: `Reads most like ${near.show.date}: ${plural(near.songs, 'song')} and ${plural(near.segues, 'segue')} in common` }) : null,
      ...sets.map((set) => el('p', { class: 'es-set' }, [el('span', { class: 'label', text: ctx.data.setNames[set] }), setLine(ctx, s, set)])),
      el('div', { class: 'es-go' }, [
        el('button', { type: 'button', class: 'pill', 'data-open': s.i, text: 'Open this show' }),
        HUB.attended.button(ctx.data.showKey[s.i]),
        s.listen ? el('a', { class: 'link', href: s.listen, target: '_blank', rel: 'noopener', text: 'Listen' }) : null]),
    ].filter(Boolean));
  }

  HUB.everyShowPanel = Object.freeze({ render, gapLine, allTimerLine });
})();
