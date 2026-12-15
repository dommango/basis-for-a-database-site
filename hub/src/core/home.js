// The home screen: the title, the band's next announced show (core/upcoming.js), three doors, every night as a strip with the disc
// that reads it (core/home-strip.js), the night under the disc drawn (core/home-night.js), then one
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
      el('div', { class: 'home-head' }, [el('div', { class: 'home-title-row' }, [h1]), el('div', { class: 'home-sub' }, [lede])]),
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
      el('span', { class: 'tile-badge' + (def.badgeTone === 'accent' ? ' tile-badge-accent' : '') }, def.badge),
    ]) : el('h3', { class: 'tile-name', text: def.title });
    return el('li', { class: def.key ? 'key' : null }, el('a', { class: 'tile', href: '#' + def.id, 'data-id': def.id,
      onclick: HUB.hub.go(def.id) }, [
      el('span', { class: 'tile-pic' }, def.art(ctx)),
      name,
      el('p', { class: 'tile-does', text: typeof def.does === 'function' ? def.does(ctx) : def.does }),
    ]));
  }

  // The Ardmore run's next night, as a short line next to the Live games heading: how long until it starts
  // (Night 1 locks Sixer Card; each later night opens and locks a Tonight's Five), or that it is underway for
  // a few hours after its start. A night still waiting on the night before's setlist is given by its time and what
  // it waits for, not counted down to as if it could be played. Once the last night is over there is no line.
  // Ticks while the home screen is shown; HUB.sixer may not be loaded yet when this runs, so it is written defensively.
  const UNDERWAY_MS = 5 * 3600_000;
  let countdownEl = null, countdownTimer = null, gameNights = null;
  const waiting = (i) => !!gameNights && !!gameNights[i] && gameNights[i].five === 'waiting';
  const nextNight = () => HUB.sixer.RUN.starts.findIndex((t) => Date.parse(t) > Date.now());
  function countdownWords() {
    const run = HUB.sixer && HUB.sixer.RUN;
    if (!run) return null;
    const now = Date.now(), starts = run.starts.map(Date.parse);
    const underway = starts.findLastIndex((t) => t <= now && now < t + UNDERWAY_MS);
    if (underway >= 0) return `Night ${underway + 1} of the Ardmore run is underway.`;
    const next = nextNight();
    if (next < 0) return null;
    if (waiting(next)) return `Night ${next + 1} at ${HUB.sixer.shortStart(next)}. Picks open once Night ${next}’s setlist is in.`;
    const mins = Math.max(1, Math.round((starts[next] - now) / 60000));
    const days = Math.floor(mins / 1440), hours = Math.floor((mins % 1440) / 60), rest = mins % 60;
    const parts = [days ? `${days} day${days === 1 ? '' : 's'}` : null, days || hours ? `${hours} hr` : null, `${rest} min`].filter(Boolean);
    return `Night ${next + 1} of the Ardmore run in ${parts.join(', ')}.`;
  }
  function updateCountdown() {
    if (!countdownEl) return;
    const words = countdownWords();
    if (words) countdownEl.textContent = words;
    else { countdownEl.remove(); countdownEl = null; }
  }
  function gamesCountdown() {
    const words = countdownWords();
    if (!words) return null;
    countdownEl = el('p', { class: 'games-countdown mono' }, words);
    return countdownEl;
  }

  // One row per shelf: key views under Start here, then each view's own group, in tile order, then the
  // Workshop's held-back views where the page shows them. The Live games shelf also gets a countdown to
  // the Ardmore run's next night, next to its heading.
  function groups(ctx) {
    return HUB.registry.shelves().map(({ id, name, views }) => {
      const h2 = el('h2', { class: 'label tile-group-h', id: 'group-' + id, text: name });
      const countdown = id === 'games' ? gamesCountdown() : null;
      return el('section', { class: 'tile-group', 'aria-labelledby': 'group-' + id }, [
        countdown ? el('div', { class: 'tile-group-head' }, [h2, countdown]) : h2,
        el('ul', { class: 'tiles' + (id === 'key' ? ' tiles-key' : '') }, views.map((def) => tile(def, ctx))),
      ]);
    });
  }

  // The game as the server has it when the home screen is built: one fetch on the way in, not a poll.
  // It tells the countdown which nights are open, and Sixer Card's tile gets the run's entry count once
  // it reaches 10. The game page fetches it again after the reader's own save.
  function liveGame(root) {
    readNights().then((r) => {
      const node = root.querySelector('a.tile[data-id="sixer-card"] .tile-does');
      if (!r || !r.ok || !node) return;
      const n = r.data.cards.length || r.data.entries;
      if (n >= 10) node.textContent = `${HUB.fmt(n)} card${n === 1 ? '' : 's'} ${r.data.locked ? 'locked in' : 'in so far'}. ${node.textContent}`;
    });
  }

  async function readNights() {
    if (!HUB.sixerApi) return null;
    const r = await HUB.sixerApi.state();
    if (r.ok && Array.isArray(r.data.nights)) { gameNights = r.data.nights; updateCountdown(); }
    return r;
  }
  // Coming back to the home screen, or to the page, while the next night waits: it may be open by now.
  function readAgain() {
    if (countdownTimer && !document.hidden && gameNights && waiting(nextNight())) readNights();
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
    const first = HUB.homeNight.opening(ctx), years = el('nav', { class: 'night-years', 'aria-label': 'The year' });
    night = HUB.homeNight.build(root.querySelector('#home-night'), ctx, { first, years, wait: true, onDeal: (s) => strip.go(s.i) });
    strip = HUB.homeStrip.build(root.querySelector('#home-strip'), ctx, { first: first.show, onNight: night.put, onLand: (animate) => night.land(animate) });
    root.querySelector('#home-strip-foot').replaceChildren(years);
    root.querySelector('#home-tiles').replaceWith(el('nav', { id: 'home-tiles', 'aria-label': 'Views' }, groups(ctx)));
    liveGame(root);
    document.addEventListener('visibilitychange', readAgain);
    strip.enter();
  }

  HUB.home = Object.freeze({
    shell, fill, failure,
    resize() { if (home) placeFoot(home); if (night) night.resize(); if (strip) strip.resize(); },
    // The home screen came on or went off: the disc takes the clock while it is on, and the Ardmore
    // countdown ticks only while it is on screen to read.
    shown(on) {
      if (on && home) placeFoot(home);
      if (strip) strip.show(on);
      if (on && night) night.resize();
      if (on) { updateCountdown(); if (!countdownTimer) countdownTimer = setInterval(updateCountdown, 30000); readAgain(); }
      else if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    },
    motionChanged() { if (strip) strip.motionChanged(); },
    strip: () => strip,
  });
})();
