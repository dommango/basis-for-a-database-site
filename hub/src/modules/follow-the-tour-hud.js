// What Follow the Tour writes over its map: the running totals, the callout for a first, the
// name of a town the first time the band plays it, and the bar of years along the bottom.
//
// All of it is HTML laid over the stage, not drawn in the map, so the type stays one size while
// the camera zooms. The town names are the one part that has to follow the map: `layout` puts
// each one back over its town every frame, from the camera's box.
(function () {
  const { el, fmt } = HUB;
  const CALL_MS = 4600;      // how long a callout stays up
  const LABEL_MS = 3800;     // how long a new town keeps its name; the stylesheet fades it over the same time
  const LABELS = 6;          // names on the map at once
  const TICK_EVERY = 5;      // a year is printed under the bar every this many years

  const TALLY = [['shows', 'Shows'], ['towns', 'Cities'], ['states', 'States'], ['countries', 'Countries'], ['miles', 'Miles']];

  HUB.tourHud = function tourHud(story) {
    const cells = new Map(TALLY.map(([key]) => [key, el('div', { class: 'ftt-tally-n' })]));
    const tallyEl = el('dl', { class: 'ftt-tally' }, TALLY.map(([key, label]) =>
      el('div', {}, [el('dt', { class: 'label', text: label }), el('dd', {}, cells.get(key))])));
    const callTitle = el('div', { class: 'ftt-call-title' }), callSub = el('div', { class: 'ftt-call-sub' });
    const calloutEl = el('div', { class: 'ftt-callout', role: 'status', 'aria-hidden': 'true' }, [callTitle, callSub]);
    // A callout that has faded is still text on the page, so it is also taken away from a screen reader.
    const showCall = (on) => { calloutEl.classList.toggle('on', on); calloutEl.setAttribute('aria-hidden', String(!on)); };
    const labelsEl = el('div', { class: 'ftt-labels', 'aria-hidden': 'true' });
    const most = Math.max(1, ...story.years.map((y) => y.stops.length + y.off));
    const bars = story.years.map((y, yi) => el('div', { class: 'ftt-yr', 'data-yi': yi,
      style: `--h:${(0.08 + 0.92 * (y.stops.length + y.off) / most).toFixed(3)}` },
    [el('i'), y.year % TICK_EVERY === 0 ? el('span', { class: 'ftt-yr-n', text: String(y.year) }) : null]));
    // The bar is a second way to the year picker for a pointer; the picker and the step buttons
    // are the ones a keyboard and a screen reader use, so this one stays out of their way.
    const timeline = el('div', { class: 'ftt-timeline', 'aria-hidden': 'true' }, bars);

    let labels = [], callTimer = 0, size = [1, 1], current = -2;

    return Object.freeze({
      tally: tallyEl, callout: calloutEl, labels: labelsEl, timeline,
      setTally(t) {
        for (const [key] of TALLY) cells.get(key).textContent = fmt(Math.round(t[key]));
      },
      // The year the tour is in, and how far through that year's shows: years before it are
      // filled, the year itself fills as it plays. Year -1 fills them all.
      progress(yi, share) {
        if (yi !== current) {
          bars.forEach((bar, k) => {
            bar.classList.toggle('done', yi < 0 || k < yi);
            bar.classList.toggle('cur', k === yi);
            if (k !== yi) bar.style.removeProperty('--p');
          });
          current = yi;
        }
        if (yi >= 0) bars[yi].style.setProperty('--p', HUB.clamp(share, 0, 1).toFixed(3));
      },
      call(first) {
        clearTimeout(callTimer);
        callTitle.textContent = first.title;
        callSub.textContent = first.sub;
        showCall(true);
        callTimer = setTimeout(() => showCall(false), CALL_MS);
      },
      // Name a town on the map for a few seconds. The oldest name makes way past LABELS.
      label(town, now) {
        const node = el('div', { class: 'ftt-label', text: town.name });
        labelsEl.append(node);
        const next = [...labels, { node, x: town.x, y: town.y, until: now + LABEL_MS }];
        next.slice(0, Math.max(0, next.length - LABELS)).forEach((l) => l.node.remove());
        labels = next.slice(-LABELS);
      },
      // Put every name back over its town for this camera box, and drop the ones whose time is up.
      layout(box, now) {
        if (!labels.length) return;
        labels.filter((l) => l.until <= now).forEach((l) => l.node.remove());
        labels = labels.filter((l) => l.until > now);
        // The map is fitted inside the stage and centred, the way the SVG itself is.
        const scale = Math.min(size[0] / box[2], size[1] / box[3]);
        const left = (size[0] - box[2] * scale) / 2, top = (size[1] - box[3] * scale) / 2;
        for (const l of labels) {
          l.node.style.transform = `translate(${(left + (l.x - box[0]) * scale).toFixed(1)}px,${(top + (l.y - box[1]) * scale).toFixed(1)}px)`;
        }
      },
      busy: () => labels.length > 0,
      measure(stage) { size = [stage.clientWidth || 1, stage.clientHeight || 1]; },
      // Take the names and the callout down at once: the tour has jumped somewhere else.
      clear() {
        clearTimeout(callTimer);
        showCall(false);
        labels.forEach((l) => l.node.remove());
        labels = [];
      },
    });
  };
})();
