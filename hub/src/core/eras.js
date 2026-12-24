// Drummer eras and the Triscuits on a year axis. The eras and their first and last shows live in
// core/lineup.js; this file places them. On a year axis a year's own point is the year itself, so a
// year's column runs from half a year before it to half a year after, and a show date sits inside
// its year's column by how far through the year it falls.

(function () {
  const DAY = 864e5;
  const yearStart = (y) => Date.UTC(y, 0, 1);

  // Where a show date falls on a year axis: 2005-01-01 is at 2004.5, 2005-12-31 just short of 2005.5.
  HUB.datePos = function datePos(date) {
    const y = +date.slice(0, 4), t = Date.parse(date + 'T00:00:00Z');
    return y - 0.5 + (t - yearStart(y)) / (yearStart(y + 1) - yearStart(y));
  };

  // The end of a show date's day on a year axis, so a stretch includes its last night.
  HUB.dateEnd = function dateEnd(date) {
    const y = +date.slice(0, 4), t = Date.parse(date + 'T00:00:00Z') + DAY;
    return y - 0.5 + (t - yearStart(y)) / (yearStart(y + 1) - yearStart(y));
  };

  // The eras inside the archive's span, from its first show to its last. Each era's first and last
  // are dates clamped to those shows; from/to are the stretch its band covers in year units. A band
  // starts on its era's first show and runs to the next era's first show, so the bands meet with no gap.
  HUB.eraSpans = function eraSpans(eras, { Y0, Y1, first: lo, last: hi }) {
    const rows = eras.map((e) => ({ name: e.name, drums: e.drums, a: e.first || lo, b: e.last || hi }));
    const spans = rows.map((e, k) => {
      const next = rows[k + 1];
      const from = Math.max(Y0 - 0.5, e.a <= lo ? Y0 - 0.5 : HUB.datePos(e.a));
      const to = Math.min(Y1 + 0.5, next ? HUB.datePos(next.a) : Y1 + 0.5);
      return { name: e.name, drums: e.drums, first: e.a < lo ? lo : e.a, last: e.b > hi ? hi : e.b, from, to };
    });
    return Object.freeze(spans.filter((e) => e.to > e.from && e.first <= hi && e.last >= lo).map((e) => Object.freeze(e)));
  };

  // Marked stretches (the Triscuits, the Mega-Biscuits) inside the span, each covering its first night to the end of its last.
  HUB.stretchSpans = function stretchSpans(stretches, { Y0, Y1, first: lo, last: hi }) {
    return Object.freeze(stretches.filter((s) => s.first <= hi && s.last >= lo).map((s) => Object.freeze({ name: s.name, about: s.about,
      first: s.first < lo ? lo : s.first, last: s.last > hi ? hi : s.last,
      from: Math.max(Y0 - 0.5, HUB.datePos(s.first)), to: Math.min(Y1 + 0.5, HUB.dateEnd(s.last)) })));
  };

  // The era a show date belongs to: the last era that starts on or before it.
  HUB.eraOf = function eraOf(eras, date) {
    let at = null;
    for (const e of eras) if (!e.first || e.first <= date) at = e;
    return at;
  };

  // The band's three who play every era, each on their own instrument. A lineup line names only who
  // differs from them: someone else in the lineup, one of them on something else, one of them missing.
  const CORE = Object.freeze({ 'Jon Gutwillig': 'guitar', 'Aron Magner': 'keyboards', 'Marc Brownstein': 'bass' });
  const first = (plays) => plays.split(',')[0].trim();
  const drumming = (plays) => /\bdrums\b/.test(plays);
  const unique = (names) => names.filter((n, k) => names.indexOf(n) === k);

  // Who drummed a night, in the order the evidence goes: the source's lineup, then the lineup table's
  // own entry for a night of a change, then the drummers the source credits as sitting in, then the
  // era's drummer for a night the source gives no lineup.
  function drummersOf(show, night, era) {
    const lineup = show && show.lineup;
    const named = lineup ? lineup.filter((m) => drumming(m.plays)).map((m) => m.name) : [];
    if (named.length) return named.join(', ');
    if (night) return night.who;
    const sat = show ? unique((show.sitIns || []).filter((t) => drumming(t.plays)).map((t) => t.guest.name)) : [];
    if (sat.length) return sat.join(', ');
    return lineup ? 'not listed' : era.drums;
  }

  // Who else the source's lineup puts on stage that night, and which of the three it leaves out.
  // `named` are players the line already names in a role of their own (a Mega-Biscuits night's guitar).
  function othersOf(lineup, named = []) {
    if (!lineup) return { with: [], without: [] };
    const others = lineup.filter((m) => !drumming(m.plays) && CORE[m.name] !== first(m.plays) && !named.includes(m.name));
    return Object.freeze({
      with: Object.freeze(others.map((m) => `${m.name} (${m.plays})`)),
      without: Object.freeze(Object.keys(CORE).filter((name) => !lineup.some((m) => m.name === name))),
    });
  }

  // Who was in the band on a show, from the source's lineup for the night (data.js) and, where the
  // source is silent or less exact, core/lineup.js: the era, who drummed, who else played and who was
  // missing, the night's note and its source, and for a show inside a marked stretch its name and who
  // played the stretch's own part. Inside the Triscuits the lineup table's own entry gives the drums
  // and bass, since the source's lineup cannot say that Sammy moved to bass. A duo night is no band
  // show at all: it names the two and nobody missing.
  HUB.lineupOn = function lineupOn(date, show = null) {
    const era = HUB.eraOf(HUB.lineup.eras, date);
    const find = (role) => HUB.lineup.changes.filter((c) => c.role === role).flatMap((c) => c.nights).find((n) => n.date === date) || null;
    const duo = find('Duo');
    if (duo) {
      return Object.freeze({ era: era.name, drums: 'none', stretch: null, bass: null, guitar: null, duo: duo.who,
        with: Object.freeze([]), without: Object.freeze([]), note: duo.note, source: duo.source });
    }
    const drums = find('Drums'), stretch = HUB.lineup.stretches.find((s) => s.first <= date && s.last >= date) || null;
    const part = stretch ? find(stretch.role) : null, triscuits = Boolean(stretch && stretch.role === 'Bass');
    const bass = triscuits ? part : null, guitar = stretch && stretch.role === 'Guitar' ? part : null;
    const night = drums || part;
    const drummer = triscuits ? (bass && bass.drums) || `not specified for this ${stretch.name} night` : drummersOf(show, drums, era);
    const others = triscuits ? othersOf(null) : othersOf(show && show.lineup, guitar ? guitar.who.split(', ') : []);
    return Object.freeze({ era: era.name, drums: drummer, stretch: stretch ? stretch.name : null,
      bass: bass ? bass.who : null, guitar: guitar ? guitar.who : null, duo: null, with: others.with, without: others.without,
      note: night ? night.note : '', source: night ? night.source : null });
  };

  // That lineup as one line: "Drums: Sam Altman", plus a marked stretch and its bass or guitar, and
  // anyone else in the night's lineup or missing from it. The era goes unnamed: that is for charts, filters and
  // personal stats, not one show. A duo night says so instead.
  HUB.lineupLine = function lineupLine(date, show = null) {
    const l = HUB.lineupOn(date, show);
    if (l.duo) return `Duo set: ${l.duo} · no drums or bass`;
    return [`Drums: ${l.drums}`, l.stretch, l.bass ? `Bass: ${l.bass}` : null, l.guitar ? `Guitar: ${l.guitar}` : null,
      l.with.length ? `With: ${l.with.join(', ')}` : null, l.without.length ? `Without: ${l.without.join(', ')}` : null].filter(Boolean).join(' · ');
  };

  // The lineup line as a node for a show's header: the line, then the night's note and a link to its
  // source when the lineup table lists that night.
  HUB.lineupNode = function lineupNode(date, tag, cls, show = null) {
    const l = HUB.lineupOn(date, show);
    const source = l.source ? HUB.el('a', { class: 'link', href: l.source, target: '_blank', rel: 'noopener noreferrer', text: 'source' }) : null;
    return HUB.el(tag, { class: 'lineup ' + cls }, [HUB.lineupLine(date, show) + (l.note ? ` — ${l.note}` : '') + (source ? ' ' : ''), source]);
  };

  // The years an era covers, as the label a reader sees: "1995–2005".
  HUB.eraYears = (e) => (e.first.slice(0, 4) === e.last.slice(0, 4) ? e.first.slice(0, 4) : `${e.first.slice(0, 4)}–${e.last.slice(0, 4)}`);

  // The dates an era or stretch covers: "2005-09-13 to 2005-11-19".
  HUB.eraDates = (e) => `${e.first} to ${e.last}`;

  // Hatch a marked stretch so it reads as an overlay, not as another era: thin diagonal lines inside a
  // dashed outline. Works on a canvas 2D context.
  function hatch(g, x0, x1, top, bottom, P) {
    g.save();
    g.beginPath(); g.rect(x0, top, x1 - x0, bottom - top); g.clip();
    g.strokeStyle = P.return; g.globalAlpha = 0.28; g.lineWidth = 1;
    g.beginPath();
    for (let x = x0 - (bottom - top); x < x1; x += 6) { g.moveTo(x, bottom); g.lineTo(x + (bottom - top), top); }
    g.stroke();
    g.globalAlpha = 0.7; g.setLineDash([3, 3]); g.strokeRect(x0 + 0.5, top + 0.5, x1 - x0 - 1, bottom - top - 1);
    g.restore();
  }

  // Draw the era bands behind a chart: `x` maps a year-unit position to a pixel, `top`/`bottom` bound
  // the band, and a label sits at the top of each band wide enough to hold it. Bands alternate a faint
  // tint so each changeover reads as an edge. Marked stretches hatch over the bands, named along the
  // bottom where they are wide enough. Works on a canvas 2D context.
  HUB.drawEraBands = function drawEraBands(g, spans, x, top, bottom, P, stretches = []) {
    g.save();
    g.font = '11px "IBM Plex Mono", monospace';
    g.textAlign = 'left';
    spans.forEach((e, k) => {
      const x0 = x(e.from), x1 = x(e.to);
      g.fillStyle = P.text; g.globalAlpha = k % 2 ? 0.02 : 0.06;
      g.fillRect(x0, top, x1 - x0, bottom - top);
      g.globalAlpha = 1; g.fillStyle = P.textMuted;
      if (g.measureText(e.name).width + 6 <= x1 - x0) g.fillText(e.name, x0 + 3, top + 11);
    });
    stretches.forEach((s) => {
      const x0 = x(s.from), x1 = Math.max(x0 + 2, x(s.to));
      hatch(g, x0, x1, top + 14, bottom, P);
      g.fillStyle = P.textMuted;
      if (g.measureText(s.name).width + 6 <= x1 - x0) g.fillText(s.name, x0 + 3, bottom - 4);
    });
    g.restore();
  };

  // The same bands as a strip of labelled segments under a year slider, with marked stretches hatched
  // over them. mark(from, to) outlines the years the slider has picked; markDates(a, b) outlines the
  // nights from date a to date b.
  HUB.eraStrip = function eraStrip(ctx) {
    const { el } = HUB, { Y0, Y1 } = ctx.derived.range(), spans = ctx.derived.eras();
    const pct = (p) => `${(HUB.clamp((p - Y0 + 0.5) / (Y1 - Y0 + 1), 0, 1) * 100).toFixed(3)}%`;
    const width = (a, b) => `calc(${pct(b)} - ${pct(a)})`;
    const win = el('span', { class: 'era-win' });
    const place = (a, b) => { win.style.left = pct(a); win.style.width = width(a, b); };
    const root = el('div', { class: 'era-strip mono', 'aria-hidden': 'true' }, [
      ...spans.map((e, k) => el('span', { class: 'era-seg' + (k % 2 ? ' odd' : '') + (e.name.length > 10 ? ' long' : ''), title: `${e.name}, ${HUB.eraDates(e)}`,
        style: { left: pct(e.from), width: width(e.from, e.to) } }, el('span', { text: e.name }))),
      ...ctx.derived.stretches().map((s) => el('span', { class: 'era-seg era-stretch', title: `${s.name}, ${HUB.eraDates(s)}`,
        style: { left: pct(s.from), width: width(s.from, s.to) } }, el('span', { text: s.name }))),
      win]);
    return {
      root,
      mark(from, to) { place(from - 0.5, to + 0.5); },
      markDates(a, b) { place(HUB.datePos(a), HUB.dateEnd(b)); },
    };
  };

  // A segmented control for picking an era: "All years", one button per era, then one per marked
  // stretch. onPick(first, last) gets the pick's first and last dates; sync(first, last) presses
  // whichever button matches dates set some other way.
  HUB.eraSwitch = function eraSwitch(ctx, onPick) {
    const { el } = HUB, { Y0, Y1 } = ctx.derived.range();
    const choices = [{ name: 'All years', first: `${Y0}-01-01`, last: `${Y1}-12-31` }, ...ctx.derived.eras(), ...ctx.derived.stretches()];
    const buttons = choices.map((e, k) => el('button', { type: 'button', 'aria-pressed': 'false', text: e.name,
      class: k > ctx.derived.eras().length ? 'era-pick-stretch' : '', title: k ? HUB.eraDates(e) : `${Y0} to ${Y1}` }));
    const root = el('div', { class: 'switch era-switch', role: 'group', 'aria-label': 'Drummer era' }, buttons);
    const sync = (a, b) => buttons.forEach((btn, k) => btn.setAttribute('aria-pressed', String(choices[k].first === a && choices[k].last === b)));
    root.addEventListener('click', (e) => {
      const k = buttons.indexOf(e.target.closest('button'));
      if (k < 0) return;
      sync(choices[k].first, choices[k].last);
      onPick(choices[k].first, choices[k].last);
    });
    return { root, sync };
  };
})();
