// Segue Network helper: the key above the picture and the panel beside it.
(function () {
  const { el, svg, fmt } = HUB;
  const { COUNTED, times, segues, movesOut, leadLine, segued } = HUB.segueWords;

  const press = () => (matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click');

  // The segues into this song, most common first.
  const movesInto = (ctx, song) => segues(ctx).filter((p) => p.b === song);

  const icon = (w, shapes) => svg('svg', { width: w, height: 18, viewBox: `0 0 ${w} 18`, 'aria-hidden': 'true' }, shapes.map(([tag, attrs]) => svg(tag, attrs)));
  const dot = (cx, r, fill) => ['circle', { cx, cy: 9, r, fill }];
  const ring = (cx, r, stroke, width, dash) => ['circle', { cx, cy: 9, r, fill: 'none', stroke, 'stroke-width': width, 'stroke-dasharray': dash }];
  const entry = (w, shapes, text) => el('span', {}, [icon(w, shapes), text]);

  // The two keys, the whole web's and a picked song's, lie one on the other so the page doesn't jump between them.
  function key(ctx) {
    const blues = [0, 0.25, 0.5, 0.75, 1].map((x) => HUB.songDisc.tint(x, ctx.palette.segueRamp) || 'var(--ground-fill)');
    const song = () => [
      entry(48, [dot(3, 3, 'var(--ground)'), dot(18, 5.5, 'var(--ground)'), dot(39, 8, 'var(--ground)')], 'bigger: played more'),
      entry(20, [ring(10, 8, 'var(--text)', 2), ring(10, 5, 'var(--ground)', 1.5)], 'ring: the years it was played'),
      entry(66, blues.map((fill, i) => dot(6 + i * 13.5, 5.5, fill)), 'center bluer: segues out more often')];
    const web = el('div', { class: 'legend web-key' }, [...song(),
      entry(28, [['line', { x1: 0, y1: 9, x2: 28, y2: 9, stroke: 'var(--segue)', 'stroke-width': 3 }]], 'thicker: more times')]);
    const picked = el('div', { class: 'legend web-key' }, [...song(),
      entry(18, [ring(9, 7, 'var(--segue)', 1.5)], 'orbit: a segue out of it, nearer for more times'),
      el('span', { class: 'key-into' }, [icon(18, [ring(9, 7, 'var(--ground)', 1, '3 2.5')]), 'dashed orbit: a segue into it']),
      entry(20, [ring(10, 8.5, 'var(--ground)', 1, '3 2.5'), dot(10, 5.5, 'var(--segue-fill)')], 'dashed ring: both ways')]);
    const root = el('div', { class: 'web-keys' }, [web, picked]);
    return { root, show(orbit) {
      web.classList.toggle('off', !!orbit); picked.classList.toggle('off', !orbit);
    }, compact(on) { root.classList.toggle('compact', on); } };
  }

  // The range the undrawn counts span, e.g. "1 to 5 times".
  function range(list) {
    const lo = list[list.length - 1].c, hi = list[0].c;
    return lo === hi ? times(lo) : `${fmt(lo)} to ${fmt(hi)} times`;
  }

  // What the picture leaves out, with a nudge to lower the number only when that can show one of them.
  function undrawn(list, drawn, floor) {
    if (!list.length) return null;
    const one = list.length === 1;
    return `${fmt(list.length)} ${drawn ? `rarer one${one ? '' : 's'}` : `song${one ? '' : 's'} it segued into`} (${range(list)}) ${one ? 'is' : 'are'} not drawn.${
      list[0].c >= floor ? ` Lower the number to see ${one ? 'it' : 'them'}.` : ''}`;
  }

  const row = (ctx, p, max) => el('li', {}, el('button', { type: 'button', class: 'eb-row', 'data-song': p.b }, [
    el('span', { class: 'eb-name', text: ctx.data.songs[p.b].title }),
    el('span', { class: 'eb-bar' }, el('i', { style: { width: (100 * p.c / max) + '%' } })),
    el('span', { class: 'num', text: fmt(p.c) })]));

  // The way back to the web leads the panel: beside the top of the picture, or straight under it on a phone.
  function make() {
    const now = el('div', { class: 'ego-now', 'aria-live': 'polite' }), rest = el('div', { class: 'ego-rest' });
    const back = el('button', { type: 'button', class: 'link ego-back', 'data-clear': '', text: 'Show the whole web' });
    const site = el('a', { class: 'link ego-site', target: '_blank', rel: 'noopener', text: 'Lyrics and notes on discobiscuits.net' });
    return { root: el('aside', { class: 'web-ego' }, [back, now, rest, site]), now, rest, back, site };
  }

  // Every song on the orbits is listed with its count, all of them, whatever the number is set to.
  function render(panel, ctx, song, min, floor) {
    const { now, rest, back, site } = panel, titles = ctx.data.songs;
    back.hidden = site.hidden = song == null;
    if (song == null) {
      now.replaceChildren(el('p', { class: 'muted', text: `${press()} a song to see the segues out of it, and how often.` }));
      rest.replaceChildren();
      return;
    }
    site.href = titles[song].page;
    const { list, total } = movesOut(ctx, song), outs = list.filter((p) => p.c >= min);
    const ins = movesInto(ctx, song).filter((p) => p.c >= min), left = undrawn(list.filter((p) => p.c < min), outs.length, floor);
    const plays = ctx.derived.songSegues().get(song)?.plays || 0;
    now.replaceChildren(el('div', { class: 'label', text: 'Segues out of' }),
      el('div', { class: 'ego-head' }, [HUB.fingerprintCard.song(ctx, song), el('h3', { class: 'ego-h', tabindex: -1, text: titles[song].title })]),
      el('p', { class: 'ego-lead' }, list.length ? leadLine(ctx, list, total) : 'It has never segued into another song.'));
    rest.replaceChildren(...[
      el('p', { class: 'muted ego-sum', text: `Played ${times(plays)}, ${COUNTED}.${list.length ? ` ${segued(list, total)}` : ''}` }),
      outs.length ? el('div', { class: 'label ego-cols' }, [el('span', { text: 'Segues into' }), el('span', { text: 'Times' })]) : null,
      outs.length ? el('ol', { class: 'ego-bars' }, outs.map((p) => row(ctx, p, outs[0].c))) : null,
      left ? el('p', { class: 'muted ego-left', text: left }) : null,
      ins.length ? el('div', { class: 'label', text: 'Segues into it' }) : null,
      ins.length ? el('ul', { class: 'ego-into' }, ins.map((p) => el('li', {}, [el('b', { text: titles[p.a].title }), ` ${fmt(p.c)}`]))) : null,
    ].filter(Boolean));
    // A list too long for its box scrolls, by keyboard too.
    for (const box of rest.querySelectorAll('.ego-bars, .ego-into')) if (box.scrollHeight > box.clientHeight + 1) box.tabIndex = 0;
  }

  HUB.webPanel = Object.freeze({ key, make, render, movesInto, press });
})();
