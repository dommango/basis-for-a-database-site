// The home screen: the title, on a phone one line about the run on now (core/home-games.js), the band's
// next announced show (core/upcoming.js), the announcements (core/home-banner.js), two doors, every night as a strip with the disc that reads it (core/home-strip.js), the night under the disc drawn (core/home-night.js), then one
// tile per view sorted under plain headings. The title carries the weight wave; behind it,
// echo outlines step down the rating ramp like 60s poster lettering (aria-hidden ornaments; the
// readable word stays in text colour). It sits on one line on wide screens and breaks after "a" on a phone.
(function () {
  const { el, svg } = HUB;
  const LINES = ['Basis for a ', 'Database'];
  const REST = [[420, 560, 700, 820, 890, 840, 720, 590, 470, 380, 320, 320], [480, 640, 790, 890, 860, 740, 600, 470]];
  let letters = [];

  function titleLayer(cls, style) {
    const node = el('span', { class: cls, style });
    LINES.forEach((line, li) => {
      if (li) node.append(el('br'));
      [...line].forEach((ch, ci) => node.append(el('span', { class: 'ltr', 'data-l': li, 'data-c': ci, text: ch === ' ' ? ' ' : ch })));
    });
    return node;
  }

  function title() {
    const h1 = el('h1', { class: 'mq-title' });
    const echoes = [['var(--return)', 0.3, 12, 15], ['var(--rating-5)', 0.5, 8, 10], ['var(--rating-4)', 0.7, 4, 5]];
    for (const [color, op, x, y] of echoes) {
      h1.append(titleLayer('echo', { WebkitTextStroke: '1px ' + color, opacity: op, transform: `translate(${x}px, ${y}px)` }));
    }
    h1.querySelectorAll('.echo').forEach((e) => e.setAttribute('aria-hidden', 'true'));
    h1.append(titleLayer('main'));
    letters = [...h1.querySelectorAll('.ltr')];
    restWeights();
    return h1;
  }
  function restWeights() {
    for (const l of letters) l.style.fontWeight = REST[l.dataset.l][l.dataset.c];
  }
  // Weight wave: letters swell toward the pointer. Off under reduced motion.
  function wave(h1) {
    const mainLetters = [...h1.querySelector('.main').querySelectorAll('.ltr')];
    h1.addEventListener('pointermove', (e) => {
      if (HUB.env.reducedMotion || !HUB.env.finePointer) return;
      const w = new Map();
      for (const m of mainLetters) {
        const b = m.getBoundingClientRect();
        const d = Math.hypot(e.clientX - (b.left + b.width / 2), (e.clientY - (b.top + b.height / 2)) * 0.6);
        w.set(m.dataset.l + ':' + m.dataset.c, Math.round(200 + 700 * Math.exp(-(d * d) / (2 * 110 * 110))));
      }
      for (const l of letters) l.style.fontWeight = w.get(l.dataset.l + ':' + l.dataset.c);
    });
    h1.addEventListener('pointerleave', restWeights);
  }

  function shell(root) {
    const h1 = title();
    wave(h1);
    const lede = el('p', { class: 'home-lede mono', id: 'home-lede', role: 'status' });
    root.replaceChildren(el('div', { class: 'home wrap' }, [
      el('div', { class: 'home-head' }, [el('div', { class: 'home-title-row' }, [h1]), HUB.homeGames.line(), el('div', { class: 'home-sub' }, [lede])]),
      HUB.homeBanner.build(),
      el('div', { class: 'doors', id: 'home-doors' }),
      el('div', { class: 'strip', id: 'home-strip', role: 'group', 'aria-label': 'Every night' }),
      el('div', { class: 'strip-foot', id: 'home-strip-foot' }),
      el('section', { class: 'night', id: 'home-night', 'aria-label': 'One night, drawn' }),
      el('div', { id: 'home-tiles', 'aria-busy': 'true' }),
    ]));
    placeFoot(root);
    setTimeout(() => { if (!lede.textContent) lede.replaceChildren(HUB.nightBadge.loading(HUB.nightBadge.SIZE.inline), 'Loading the archive…'); }, 100);
  }

  // On a phone, the year doors wait under the night: moved there in the page itself, so the
  // keyboard and a screen reader meet them in the order they are seen.
  // The next announced show sits under the title; on a phone, where that would push the night's key
  // doors off the first screen, it waits under the night instead.
  function placeFoot(root) {
    const foot = root.querySelector('#home-strip-foot'), after = root.querySelector(HUB.env.phone ? '#home-night' : '#home-strip');
    if (foot && after && after.nextElementSibling !== foot) after.after(foot);
    const next = root.querySelector('#home-next');
    if (next) (HUB.env.phone ? root.querySelector('#home-night') : root.querySelector('.home-sub').lastElementChild).after(next);
  }

  function failure(root, err) {
    root.querySelector('#home-tiles').removeAttribute('aria-busy');
    root.querySelector('.home-tonight').remove();
    root.querySelector('.home-banner').remove();
    const msg = err.kind === 'integrity' || err.kind === 'version'
      ? 'The archive file looks incomplete. Nothing has been drawn, so no chart shows partial data.'
      : 'The archive could not load. Check your connection and reload.';
    root.querySelector('#home-lede').replaceWith(el('div', { class: 'status', role: 'alert' }, [el('p', { text: msg }),
      el('button', { type: 'button', class: 'btn', onclick: () => location.reload() }, 'Reload')]));
  }

  // A tile's picture: a small drawing on a 120 by 46 canvas, built from [tag, attributes] pairs.
  HUB.tileArt = function tileArt(shapes) {
    return svg('svg', { class: 'tile-art', viewBox: '0 0 120 46', 'aria-hidden': 'true', preserveAspectRatio: 'xMidYMid meet' },
      shapes.map(([tag, attrs]) => svg(tag, attrs)));
  };
  // Shared by the tiles that draw their view in miniature from the archive: the i-th of n along the
  // canvas, and a fraction (0 to 1) as a step of the rating ramp.
  HUB.tileX = (i, n, x0 = 6, x1 = 114) => x0 + ((x1 - x0) * i) / Math.max(1, n - 1);
  HUB.tileRamp = (f) => `var(--rating-${1 + Math.max(0, Math.min(5, Math.floor(f * 6)))})`;

  // A teaser's tile: the picture, the name and "Coming soon", and nothing to press. A plain block, not a link or a
  // control, so the keyboard and a screen reader pass over it as they would a caption. The view's own address still opens it.
  function soonTile(def, ctx) {
    return el('li', null, el('div', { class: 'tile-soon', 'data-id': def.id }, [
      el('span', { class: 'tile-pic' }, def.art(ctx)),
      el('h3', { class: 'tile-name', text: def.title }),
      el('p', { class: 'tile-does', text: 'Coming soon' }),
    ]));
  }

  function tile(def, ctx) {
    if (HUB.registry.teased(def)) return soonTile(def, ctx);
    const name = def.badge ? el('span', { class: 'tile-name-row' }, [
      el('h3', { class: 'tile-name', text: def.title }),
      el('span', { class: 'tile-badge' + (def.badgeTone === 'accent' ? ' tile-badge-accent' : '') }, typeof def.badge === 'function' ? def.badge() : def.badge),
    ]) : el('h3', { class: 'tile-name', text: def.title });
    return el('li', { class: def.key ? 'key' : null }, el('a', { class: 'tile', href: '#' + def.id, 'data-id': def.id,
      onclick: HUB.hub.go(def.id) }, [
      el('span', { class: 'tile-pic' }, [def.art(ctx), def.top ? def.top() : null]),
      name,
      el('p', { class: 'tile-does', text: typeof def.does === 'function' ? def.does(ctx) : def.does }),
    ]));
  }

  // One row per shelf: the live games, the key views under Explore, then each other view's own group, in tile order, then the
  // Workshop's held-back views where the page shows them.
  function groups(ctx) {
    return HUB.registry.shelves().map(({ id, name, views }) => el('section', { class: 'tile-group', 'aria-labelledby': 'group-' + id }, [
      el('h2', { class: 'label tile-group-h', id: 'group-' + id, text: name }),
      el('ul', { class: 'tiles' + (id === 'key' ? ' tiles-key' : '') }, views.filter((def) => !def.retired()).map((def) => tile(def, ctx))),
    ]));
  }

  let night = null, strip = null, home = null;

  // The strip and the night share one night: the disc hands its night down, Deal hands its night up.
  function fill(root, ctx) {
    home = root;
    const lede = root.querySelector('#home-lede');
    lede.textContent = 'The archive is in.';
    lede.classList.add('sr-only');
    const next = HUB.upcoming.node(ctx.data.upcoming);
    if (next) { root.querySelector('.home-sub').append(next); placeFoot(root); }
    root.querySelector('#home-doors').replaceChildren(...HUB.homeNight.doors(ctx));
    const first = HUB.homeNight.opening(ctx), years = el('nav', { class: 'night-years', 'aria-labelledby': 'year-doors-h' });
    night = HUB.homeNight.build(root.querySelector('#home-night'), ctx, { first, years, wait: true, onDeal: (s) => strip.go(s.i), settle: () => strip.settle() });
    strip = HUB.homeStrip.build(root.querySelector('#home-strip'), ctx, { first: first.show, onNight: night.put, onLand: (animate) => night.land(animate) });
    root.querySelector('#home-strip-foot').replaceChildren(years);
    root.querySelector('#home-tiles').replaceWith(el('nav', { id: 'home-tiles', 'aria-label': 'Views' }, groups(ctx)));
    HUB.homeGames.fill(root);
    strip.enter();
  }

  HUB.home = Object.freeze({
    shell, fill, failure,
    resize() { if (home) placeFoot(home); if (night) night.resize(); if (strip) strip.resize(); },
    // The home screen came on or went off: the disc takes the clock while it is on, and the
    // live games' tiles tick only while they are on screen to read.
    shown(on) {
      if (on && home) placeFoot(home);
      if (strip) strip.show(on);
      if (on && night) night.resize();
      HUB.homeGames.shown(on);
      HUB.homeBanner.shown(on);
    },
    motionChanged() { if (strip) strip.motionChanged(); HUB.homeBanner.motionChanged(); },
    strip: () => strip,
  });
})();
