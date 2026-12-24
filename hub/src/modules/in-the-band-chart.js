// The chart of It's Good to Have You in the Band, a column a show: the line of different songs so far over a
// square for each song's first time with Marlon. A gap between columns is a break between tours.
(function () {
  const { svg } = HUB;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = (date) => MONTHS[+date.slice(5, 7) - 1];
  const BIG = 5;        // a night with this many first times may be named beside its squares
  const PHONE = 216;    // the line and the squares under it, together, so a phone shows them with Play and the song

  // Where everything sits at a width: narrow is a phone.
  function layout(facts, width) {
    const narrow = width < 560, { shows, starts, firsts, sofar, allen } = facts;
    const left = narrow ? 26 : 44, right = narrow ? 50 : 132, gap = narrow ? 3 : 8, sq = narrow ? 5 : 10, pad = narrow ? 1 : 2;
    const breaks = starts.filter(Boolean).length - 1, col = (width - left - right - breaks * gap) / shows.length;
    let x = left;
    const xs = shows.map((s, n) => { if (n && starts[n]) x += gap; const at = x; x += col; return at; });
    // On a phone a night of many first times takes its room from the line, never from the screen.
    const stack = Math.max(...firsts.map((f) => f.length)) * (sq + pad);
    const top = 18, high = narrow ? Math.min(150, PHONE - stack) : 250, most = 1.1 * Math.max(sofar.at(-1), allen.sofar[Math.min(shows.length, allen.sofar.length) - 1] || 0);
    const base = top + high + (narrow ? 30 : 46) + stack;
    return { narrow, left, end: width - right, width, col, xs, top, high, most, base, sq, pad, height: base + (narrow ? 34 : 40),
      y: (songs) => top + high - (songs / most) * high };
  }

  const text = (cls, x, y, words, anchor = 'start') => svg('text', { class: cls, x, y, 'text-anchor': anchor, text: words });
  // A line that steps up at the start of each show's column.
  const steps = (at, values) => values.map((v, n) => (n ? `H${at.xs[n].toFixed(1)}V${at.y(v).toFixed(1)}` : `M${at.xs[0].toFixed(1)},${at.y(v).toFixed(1)}`)).join('')
    + `H${(at.xs[values.length - 1] + at.col).toFixed(1)}`;
  const line = (cls, d) => svg('path', { class: cls, d });

  function axes(at) {
    const ticks = [];
    for (let v = 0; v < at.most; v += 50) ticks.push(v);
    return [...ticks.flatMap((v) => [svg('line', { class: 'band-rule', x1: at.left, x2: at.end, y1: at.y(v), y2: at.y(v) }),
      v ? text('band-ax', at.left - 6, at.y(v) + 4, v, 'end') : null]),
    text('band-cap', at.left, at.top - 6, 'Different songs so far'),
    text('band-cap', at.left, at.top + at.high + (at.narrow ? 20 : 32), 'First times that night'),
    svg('line', { class: 'band-rule', x1: at.left, x2: at.end, y1: at.base + 1, y2: at.base + 1 })];
  }

  // The first show of each month, with the year under it where it changes.
  function months({ shows }, at) {
    let free = -Infinity, year = '';
    return shows.flatMap(({ date }, n) => {
      if ((n && date.slice(0, 7) === shows[n - 1].date.slice(0, 7)) || at.xs[n] < free) return [];
      const words = n || at.narrow ? month(date) : `${+date.slice(8)} ${month(date)}`, turned = date.slice(0, 4) !== year;
      year = date.slice(0, 4);
      free = at.xs[n] + words.length * 7 + 5;
      return [text('band-ax', at.xs[n], at.base + (at.narrow ? 15 : 18), words), turned ? text('band-ax', at.xs[n], at.base + (at.narrow ? 27 : 32), year) : null];
    });
  }

  // The squares, first times at the foot. While it plays (step), those still to come are dark.
  function squares({ firsts }, at, { picked, step }) {
    const wide = Math.max(1.5, at.col - (at.narrow ? 1 : 2.5));
    const dark = (n, k) => step && (n > step.n || (n === step.n && k >= step.lit));
    return firsts.flatMap((rows, n) => {
      const x = at.xs[n], dim = picked != null && picked !== n;
      if (!rows.length) return [svg('rect', { class: 'band-none', x, y: at.base - 1.5, width: wide, height: 1.5 })];
      return rows.map((row, k) => svg('rect', { x, y: at.base - (k + 1) * (at.sq + at.pad) + at.pad, width: wide, height: at.sq,
        class: ['band-sq', dark(n, k) ? 'dark' : row.kind, dim && 'dim', step && n === step.n && k === step.lit - 1 && 'now'].filter(Boolean).join(' ') }));
    });
  }

  // The two dots on the line, and on a wide chart the two biggest nights after New Year's Eve.
  function notes({ shows, starts, sofar, firsts }, at) {
    const tour = starts.indexOf(true, 1) - 1, eve = shows.findIndex((s) => s.date.slice(5) === '12-31');
    const dot = (n, words) => {
      const x = at.xs[n] + at.col, y = at.y(sofar[n]);
      return [svg('circle', { class: 'band-dot', cx: x, cy: y, r: 3.5 }), text('band-note', x + (at.narrow ? 8 : 12), y + (at.narrow ? 16 : 20), words)];
    };
    const days = tour > 0 ? Math.round(HUB.bandFacts.daysFrom(shows[0].date, shows[tour].date)) + 1 : 0;
    const said = tour > 0 ? dot(tour, `${sofar[tour]} after the first tour${at.narrow ? '' : `: ${tour + 1} shows in ${days} days`}`) : [];
    if (at.narrow || eve <= tour) return said;
    const big = firsts.map((rows, n) => ({ n, many: rows.length })).filter((x) => x.n > eve && x.many >= BIG)
      .sort((a, b) => b.many - a.many || a.n - b.n).slice(0, 2).sort((a, b) => a.n - b.n);
    return [...said, ...dot(eve, `${sofar[eve]} by New Year’s Eve`), ...big.map(({ n, many }, i) => {
      const before = i === 0 && big.length > 1, { date, venue } = shows[n];
      return text('band-note', before ? at.xs[n] - 6 : at.xs[n] + at.col + 6, at.base - many * (at.sq + at.pad) + 10,
        `${many} in ${venue.city}, ${+date.slice(8)} ${month(date)}`, before ? 'end' : 'start');
    })];
  }

  function allenLine({ allen, shows }, at) {
    const values = allen.sofar.slice(0, shows.length), y = at.y(values.at(-1));
    return [line('band-allen', steps(at, values)), text('band-total allen', at.end + 8, y + 5, values.at(-1)),
      ...(at.narrow ? [] : [text('band-ax', at.end + 8, y + 21, 'Allen’s first'), text('band-ax', at.end + 8, y + 35, `${values.length} shows`)])];
  }

  // The line as far as playback has got, over the whole of it in the dark.
  function climbTo({ sofar }, at, { n, lit }) {
    const songs = (n ? sofar[n - 1] : 0) + lit, x = at.xs[n] + at.col, y = at.y(songs), late = x > at.end - 60;
    return [line('band-ghost', steps(at, sofar)), line('band-line', steps(at, [...sofar.slice(0, n), songs])),
      svg('circle', { class: 'band-dot', cx: x, cy: y, r: 4 }), text('band-total', x + (late ? -10 : 10), y + 24, songs, late ? 'end' : 'start')];
  }

  // look: { picked: a show to mark, step: how far playback has got, allen: his line too }.
  HUB.bandChart = function bandChart(facts, width, look) {
    const at = layout(facts, width), { picked = null, step = null, allen = false } = look;
    const total = facts.sofar.at(-1);
    const line_ = step ? climbTo(facts, at, step) : [line('band-line', steps(at, facts.sofar)), text('band-total', at.end + 8, at.y(total) + 6, total),
      at.narrow ? null : text('band-ax', at.end + 8, at.y(total) + 22, 'with Marlon'), ...notes(facts, at)];
    const root = svg('svg', { class: 'band-svg' + (at.narrow ? ' narrow' : ''), viewBox: `0 0 ${width} ${at.height}`, width, height: at.height, role: 'img',
      'aria-label': `Different songs played with Marlon after each of ${facts.shows.length} shows, ${total} by the last, and each song’s first time` }, [
      ...axes(at),
      picked == null ? null : svg('rect', { class: 'band-mark', x: at.xs[picked] - 1, y: at.top, width: at.col + 1, height: at.base - at.top }),
      ...(allen ? allenLine(facts, at) : []), ...line_, ...squares(facts, at, { picked, step }), ...months(facts, at)]);
    // The show whose column is nearest a point across the page.
    const showAt = (clientX) => {
      const box = root.getBoundingClientRect(), x = ((clientX - box.left) * width) / box.width - at.col / 2;
      return at.xs.reduce((best, left, n) => (Math.abs(left - x) < Math.abs(at.xs[best] - x) ? n : best), 0);
    };
    return Object.freeze({ root, showAt });
  };
})();
