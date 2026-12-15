// Follow the Tour: thirty years of touring as one journey across the map, to one long jam.
//
// The map is the committed Natural Earth basemap (follow-the-tour-map.js); the music is a single
// highly-rated jam, chosen and measured once (hub/analyse_jam.py, follow-the-tour-sound.js).
// The jam is also the clock: every stop of the tour is pinned to one of its beats
// (follow-the-tour-beats.js), so the run of shows takes exactly as long as the jam, each show
// lands on the beat, and jumping a year jumps the tape to that year's place in it.
//
// What the reader watches is the band's reach growing. The camera starts close on the first
// city and widens only as the tour does (follow-the-tour-camera.js); every town played stays on
// the map and every state and country stays lit (follow-the-tour-stage.js); the totals, the
// firsts and the bar of years are written over it (follow-the-tour-story.js,
// follow-the-tour-hud.js). The year on screen is also in the address, which is what Share hands
// on (follow-the-tour-share.js). A venue the gazetteer could not place is left off the map and counted
// on screen rather than guessed at.
//
// Two more ways to read the same map took over from the retired Tour map: a tour of eight or more
// shows can be picked and followed stop by stop on its own stretch of the jam
// (follow-the-tour-tours.js), and the States lens shades every state by its shows over a span of
// years or an era, with the multi-night stands under the stage (follow-the-tour-states.js).
(function () {
  const { el, fmt, clamp } = HUB;
  const CAM = HUB.tourCamera;
  const COARSE = 250;        // ms between steps when the hub has stopped drawing frames
  const MAX_DT = 0.1;        // the longest step the camera's spring takes, in seconds, after a stall

  const place = (show) => [show.venue.name, show.venue.city, show.venue.state].filter(Boolean).join(', ');
  const still = () => HUB.env.reducedMotion || HUB.clock.level() >= 3;

  function controls(v) {
    v.play = el('button', { type: 'button', class: 'pill' }, [HUB.icon('play', 14, true), 'Play the tour']);
    v.prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous year' }, HUB.icon('prev'));
    v.next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next year' }, HUB.icon('next'));
    v.pick = el('select', { class: 'pick', id: 'ftt-year', 'aria-label': 'Jump to a year' },
      v.years.map((y, i) => el('option', { value: i, text: `${y.year} · ${y.stops.length + y.off} shows` })));
    v.full = el('button', { type: 'button', class: 'icon-btn ftt-full', 'aria-label': 'Full screen' }, HUB.icon('full'));
    return el('div', { class: 'ftt-controls', role: 'group', 'aria-label': 'Play the years' },
      [v.play, v.prev, v.next, el('label', { class: 'ftt-jump' }, ['Year ', v.pick]), v.jam.mute, v.share.button, v.share.said, v.full]);
  }

  // The row over the stage: which lens the map is in, then that lens's own controls.
  function modes(v) {
    v.lensBtns = [['route', 'Route'], ['states', 'States']].map(([lens, text]) =>
      el('button', { type: 'button', 'data-lens': lens, 'aria-pressed': String(lens === 'route'), text }));
    v.tourPick = el('select', { class: 'pick', id: 'ftt-tour', 'aria-label': 'Follow one tour' },
      [el('option', { value: -1, text: 'Year by year' }), ...v.tours.listed.map((t, k) =>
        el('option', { value: k, text: `${t.from} → ${t.to} · ${t.shows.length} shows` }))]);
    v.tourCtl = el('label', { class: 'ftt-jump ftt-tour' }, ['Tour ', v.tourPick]);
    v.states.controls.hidden = true;
    v.lensHint = el('p', { class: 'view-hint', text: 'Switch to States to count where they played.' });
    return el('div', { class: 'ftt-modes' },
      [el('div', { class: 'switch ftt-lens', role: 'group', 'aria-label': 'What the map shows' }, v.lensBtns), v.tourCtl, v.states.controls, v.lensHint]);
  }

  function poster(root, ctx, opts = {}) {
    const story = HUB.tourStory(ctx);
    // `ghost` is the view before the reader has touched it: the whole footprint, with no year on it.
    const v = { ctx, story, years: story.years, line: story.line, yi: 0, at: -1, i: 0, running: false, timer: 0, ghost: true, last: 0,
      lens: 'route', tour: null };
    v.sched = HUB.tourSchedule(v.line.length);
    v.jam = HUB.tourJam(ctx, () => halt(v));
    v.stage = HUB.tourStage(story);
    v.hud = HUB.tourHud(story);
    v.share = HUB.tourShare();
    v.svgEl = v.stage.root;
    v.head = v.stage.head;
    v.cam = CAM.rest(CAM.HOME);
    v.aim = CAM.HOME;
    v.yearOut = el('div', { class: 'ftt-year' });
    v.count = el('div', { class: 'num' });
    v.stop = el('div', { class: 'ftt-stop-out' });
    v.note = el('p', { class: 'muted ftt-note' });
    v.card = el('div', { class: 'ftt-card', 'aria-live': 'polite' }, [v.yearOut, v.count, v.stop]);
    v.stageEl = el('div', { class: 'stage ftt-stage' }, [v.stage.root, v.hud.labels, v.card, v.hud.tally, v.hud.callout, v.stage.inset,
      el('div', { class: 'ftt-bar' }, [controls(v), v.hud.timeline])]);
    v.tours = HUB.tourLegs(ctx, story);
    v.states = HUB.tourStates(ctx, v.stage.root.querySelector('#ftt-geo'), () => sayStates(v));
    v.states.panels.hidden = true;
    root.append(modes(v), v.stageEl, v.states.panels, el('div', { class: 'ftt-below' }, [v.jam.root, v.note]));
    picture(v, false);
    // Tour map's old address opens the States lens.
    if (opts.step === 'states') setLens(v, 'states');
    return v;
  }

  // The stop of the line the map is drawn up to: the stop the tour is on, or the last stop of
  // the year before when this year is held with nothing drawn.
  function reached(v) {
    if (v.ghost) return v.line.length - 1;
    if (v.tour) return v.at < 0 ? v.tour.first - 1 : v.i;
    const start = v.story.starts[v.yi];
    return v.at < 0 ? start - 1 : start + v.at;
  }

  // The drummer eras (and the Triscuits) a year's shows fall in, in order: "Sammy era · Sammy → Allen · Allen era".
  function erasOf(row) {
    const names = [];
    for (const { show } of row.stops) {
      const l = HUB.lineupOn(show.date);
      for (const n of [l.era, l.stretch]) if (n && !names.includes(n)) names.push(n);
    }
    return names.join(' · ');
  }

  // The card while one tour is picked: the tour's own count, then the stop it is on.
  function sayTour(v) {
    const t = v.tour, n = t.last - t.first + 1, s = v.at >= 0 && v.story.flat[v.i] ? v.story.flat[v.i].show : null;
    v.yearOut.textContent = String(s ? s.year : +t.from.slice(0, 4));
    v.count.textContent = s ? `Tour · stop ${v.i - t.first + 1} of ${fmt(n)}` : `${t.shows.length} shows · ${v.tours.where(t)} · ${t.days} days`;
    v.stop.replaceChildren(...(s ? [el('div', { class: 'ftt-date', text: s.date }), el('div', { text: place(s) }),
      el('div', { class: 'ftt-lineup muted', text: HUB.lineupLine(s.date, s) })]
      : [el('div', { class: 'muted', text: `${t.from} to ${t.to}. Press play to follow the tour.` })]));
    v.note.textContent = n < t.shows.length ? `${t.shows.length - n} of the tour's shows ${t.shows.length - n === 1 ? 'is' : 'are'} in towns the gazetteer has no coordinates for, so the map steps over them.` : '';
    v.svgEl.setAttribute('aria-label', `Map of the tour from ${t.from} to ${t.to}`);
  }

  // The card in the States lens: the span, how many shows it holds, and the state picked.
  function sayStates(v) {
    if (v.lens !== 'states') return;
    const st = v.states.get(), span = v.states.spanText(), whole = /^\d{4}(–\d{4})?$/.test(span);
    const era = v.states.controls.querySelector('.era-switch [aria-pressed="true"]');
    v.yearOut.textContent = whole ? span : era ? era.textContent : span;
    v.count.textContent = `${whole ? '' : span + ' · '}${fmt(st.shows)} show${st.shows === 1 ? '' : 's'} · ${st.places} states and provinces`;
    const n = st.pick ? st.counts.get(st.pick) : 0;
    v.stop.replaceChildren(el('div', st.pick ? { text: `${v.states.nameOf(st.pick)}: ${fmt(n)} show${n === 1 ? '' : 's'}` }
      : { class: 'muted', text: 'Pick a state on the map or in the list.' }));
    v.note.textContent = '';
    v.svgEl.setAttribute('aria-label', `Shows by state, ${span}`);
    const a = +st.a.slice(0, 4), b = +st.b.slice(0, 4);
    for (const bar of v.hud.timeline.children) {
      const y = v.years[+bar.dataset.yi].year;
      bar.classList.toggle('in', y >= a && y <= b);
    }
  }

  function say(v) {
    if (v.tour) { sayTour(v); return; }
    const row = v.years[v.yi], total = row.stops.length + row.off, k = v.at;
    const all = v.years.reduce((sum, y) => sum + y.stops.length + y.off, 0);
    v.yearOut.textContent = v.ghost ? `${v.years[0].year}–${v.years[v.years.length - 1].year}` : String(row.year);
    v.count.textContent = v.ghost ? `${fmt(all)} shows`
      : k < 0 ? `${fmt(total)} show${total === 1 ? '' : 's'}` : `Show ${k + 1} of ${fmt(row.stops.length)} on the map`;
    const s = !v.ghost && k >= 0 && row.stops[k] ? row.stops[k].show : null;
    const idle = v.ghost ? 'Press play to follow the tour from the first show.'
      : row.stops.length ? 'Press play to draw the year.' : 'No show this year could be placed on the map.';
    v.stop.replaceChildren(...(s ? [el('div', { class: 'ftt-date', text: s.date }), el('div', { text: place(s) }),
      el('div', { class: 'ftt-lineup muted', text: HUB.lineupLine(s.date, s) })]
      : [el('div', { class: 'muted', text: idle }), ...(v.ghost ? [] : [el('div', { class: 'ftt-lineup muted', text: erasOf(row) })])]));
    v.note.textContent = v.ghost || row.off === 0 ? ''
      : `${row.off} of this year's ${fmt(total)} shows ${row.off === 1 ? 'is in a town' : 'are in towns'} the gazetteer has no coordinates for, so ${row.off === 1 ? 'it is' : 'they are'} left off the map.`;
    v.svgEl.setAttribute('aria-label', v.ghost ? `Map of every show, ${v.yearOut.textContent}`
      : `Map of the shows up to ${row.year}: ${fmt(row.stops.length)} of that year's ${fmt(total)} placed`);
  }

  // Draw the map, the totals and the card for where the tour stands. `live` is a tour that has
  // just stepped on by one show, which is the only time a stop rings, names its town or calls a first.
  function picture(v, live) {
    const g = reached(v), row = v.years[v.yi];
    const fresh = v.stage.paint(g, v.ghost ? v.line.length : v.tour ? v.tour.first : v.story.starts[v.yi]);
    v.stage.travel(v.ghost || v.at < 0 ? -1 : g);
    v.hud.setTally(v.tour ? HUB.tourLegTally(v.story, v.tour, g) : v.story.tally(g));
    v.hud.progress(v.ghost ? -1 : v.yi, row.stops.length ? (v.at + 1) / row.stops.length : 0);
    say(v);
    if (live) land(v, g, fresh);
    else v.hud.clear();
  }

  function land(v, g, fresh) {
    const stop = v.story.flat[g];
    if (!stop) return;
    if (HUB.clock.level() < 2) v.stage.ping(stop, v.cam.box[2]);
    v.stage.flash(fresh);
    if (stop.first) v.hud.label(v.story.towns[stop.town], performance.now());
    const first = v.story.firsts.get(g);
    if (first) v.hud.call(first);
  }

  // Send the camera to a box. It glides there on its spring, frame by frame; with motion off, or
  // once the hub has stopped drawing frames, it is simply there.
  function aimAt(v, box) {
    v.aim = box;
    if (still()) { v.cam = CAM.rest(box); v.stage.view(box); v.hud.layout(box, performance.now()); return; }
    HUB.clock.wake();
  }

  // Where the camera should be: riding with a running tour, or holding the whole year.
  function frameUp(v) {
    if (v.ghost) return CAM.HOME;
    if (v.running && !HUB.env.reducedMotion) return CAM.ride(v.story.flat, v.i);
    if (v.tour) return CAM.frame(v.story.flat.slice(v.tour.first, v.tour.last + 1).filter(Boolean));
    return CAM.frame(v.years[v.yi].stops);
  }

  function setStop(v, k) {
    v.at = clamp(k, -1, v.years[v.yi].stops.length - 1);
    picture(v, false);
  }

  // Put the map on one stop of the line. `rest` holds the year with nothing of it drawn, which
  // is how a stopped tour shows a year.
  function goTo(v, i, rest) {
    const to = clamp(i, 0, v.line.length - 1);
    const live = v.running && !v.ghost && !HUB.env.reducedMotion && to === v.i + 1;
    v.ghost = false;
    v.i = to;
    const row = v.line[v.i];
    v.yi = row.yi;
    v.pick.value = String(v.yi);
    // The year goes into the address, so the address bar and Share both lead back here.
    v.ctx.store.set({ year: v.years[v.yi].year }, 'follow-the-tour');
    // Under reduced motion nothing travels, so a running tour shows each year whole.
    v.at = rest ? -1 : HUB.env.reducedMotion && v.running ? v.years[v.yi].stops.length - 1 : row.at;
    picture(v, live);
    aimAt(v, frameUp(v));
  }

  function halt(v) {
    clearTimeout(v.timer);
    v.timer = 0;
    v.running = false;
    v.jam.pause();
    v.stageEl.classList.remove('playing');
    v.play.replaceChildren(HUB.icon('play', 14, true), 'Play the tour');
  }

  // One frame of a running tour: the map is wherever the jam has reached. Nothing else moves it.
  function frameTick(v) {
    if (!v.running) return false;
    const t = v.jam.clock();
    if (t < 0) return false;
    const end = v.tour ? v.tour.last : v.line.length - 1;
    // The tour ends on the whole country, with everything it left there; one picked tour ends on itself.
    if (t >= v.sched.when(end)) { goTo(v, end); halt(v); aimAt(v, v.tour ? frameUp(v) : CAM.HOME); return false; }
    // A tape that joins the tour a moment behind the map reads one stop back for a few frames.
    // That is not a jump: the map holds its stop until the tape has caught up with it.
    const due = v.sched.at(t), i = due === v.i - 1 ? v.i : due;
    if (i !== v.i) goTo(v, i);
    if (v.line[v.i].at >= 0) v.stage.travel(v.i, HUB.motion.easeOut(v.sched.into(v.i, t)));
    if (HUB.clock.level() < 2) v.stage.beat(HUB.tourBeat(t));
    return true;
  }

  // One frame of the view: the tour if it is running, then the camera on its way to its box.
  function frame(v, now) {
    const dt = Math.min(MAX_DT, Math.max(0, (now - v.last) / 1000));
    v.last = now;
    const run = frameTick(v);
    const moving = !CAM.arrived(v.cam, v.aim);
    if (moving) { v.cam = CAM.ease(v.cam, v.aim, dt); v.stage.view(v.cam.box); }
    v.hud.layout(v.cam.box, now);
    return run || moving || v.hud.busy();
  }

  function pulse(v) {
    clearTimeout(v.timer);
    v.timer = setTimeout(() => {
      if (!v.running) return;
      if (HUB.clock.level() >= 3 && !frameTick(v)) return;
      pulse(v);
    }, COARSE);
  }

  // Under reduced motion nothing travels: the tour shows each year whole and holds it for a
  // fixed beat, rather than drawing a year out over its full share of the jam. The tape is moved
  // to each year's own place in the jam as the year arrives, so what plays still belongs to it.
  function holdTick(v) {
    if (v.tour) {
      if (v.i >= v.tour.last) { halt(v); return; }
      goTo(v, v.i + 1);
      v.jam.seek(v.sched.when(v.i));
      v.timer = setTimeout(() => holdTick(v), HUB.motion.T.hold);
      return;
    }
    const next = v.yi + 1;
    if (next >= v.years.length) { halt(v); return; }
    goTo(v, v.story.starts[next]);
    v.jam.seek(v.sched.when(v.i));
    v.timer = setTimeout(() => holdTick(v), HUB.motion.T.hold);
  }

  function start(v) {
    if (v.running) { halt(v); return; }
    setLens(v, 'route');
    const t = v.tour, end = t ? t.last : v.line.length - 1;
    const from = t ? (v.at < 0 || v.i >= end ? t.first : v.i) : v.ghost || v.i >= end ? 0 : v.i;
    v.running = true;
    v.stageEl.classList.add('playing');
    v.play.replaceChildren(HUB.icon('pause', 14, true), 'Pause');
    v.stageEl.scrollIntoView({ block: 'nearest', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
    goTo(v, from);
    v.jam.start(v.sched.when(v.i));
    if (HUB.env.reducedMotion) { v.timer = setTimeout(() => holdTick(v), HUB.motion.T.hold); return; }
    // The stop the tour starts on lands like any other: it rings, and a first town is named.
    land(v, reached(v), []);
    v.hud.layout(v.cam.box, performance.now());
    HUB.clock.wake();
    pulse(v);
  }

  // Step or pick a year: the map goes there and, if the tour is running, so does the tape.
  function step(v, to) {
    leaveTour(v);
    const was = v.running;
    clearTimeout(v.timer);
    v.timer = 0;
    goTo(v, v.story.starts[clamp(to, 0, v.years.length - 1)], !was);
    if (!was) { halt(v); return; }
    v.jam.seek(v.sched.when(v.i));
    if (HUB.env.reducedMotion) v.timer = setTimeout(() => holdTick(v), HUB.motion.T.hold);
    else { HUB.clock.wake(); pulse(v); }
  }

  // Hold a whole year on the map, stopped: what a Try shows.
  function showYear(v, yi) {
    halt(v);
    leaveTour(v);
    setLens(v, 'route');
    goTo(v, v.story.starts[yi], true);
    setStop(v, v.years[yi].stops.length - 1);
  }

  // Switch the map between the route the band travelled and its shows counted by state.
  function setLens(v, lens) {
    if (lens === v.lens) return;
    halt(v);
    v.lens = lens;
    const states = lens === 'states';
    v.stageEl.classList.toggle('states', states);
    v.lensBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lens === lens)));
    v.tourCtl.hidden = v.lensHint.hidden = states;
    v.states.controls.hidden = v.states.panels.hidden = !states;
    v.hud.clear();
    if (!states) { picture(v, false); aimAt(v, frameUp(v)); return; }
    // A span of years is not one year, so the address drops its year.
    v.ctx.store.set({ year: null }, 'follow-the-tour');
    aimAt(v, CAM.HOME);
    sayStates(v);
  }

  // Follow one tour: the map holds it with nothing drawn, and the step buttons move a stop at a time.
  function pickTour(v, k) {
    if (k < 0) { if (v.tour) { leaveTour(v); halt(v); goTo(v, v.story.starts[v.yi], true); } return; }
    halt(v);
    setLens(v, 'route');
    v.tour = v.tours.listed[k];
    v.tourPick.value = String(k);
    v.prev.setAttribute('aria-label', 'Previous stop');
    v.next.setAttribute('aria-label', 'Next stop');
    goTo(v, v.tour.first, true);
  }

  function leaveTour(v) {
    if (!v.tour) return;
    v.tour = null;
    v.tourPick.value = '-1';
    v.prev.setAttribute('aria-label', 'Previous year');
    v.next.setAttribute('aria-label', 'Next year');
  }

  // One stop on or back inside the picked tour; a running tour's tape follows.
  function stepStop(v, by) {
    const t = v.tour, from = v.at < 0 ? t.first - 1 : v.i;
    goTo(v, clamp(from + by, t.first, t.last));
    if (!v.running) return;
    clearTimeout(v.timer);
    v.jam.seek(v.sched.when(v.i));
    if (HUB.env.reducedMotion) v.timer = setTimeout(() => holdTick(v), HUB.motion.T.hold);
    else { HUB.clock.wake(); pulse(v); }
  }

  function share(v) {
    if (v.tour) {
      v.share.send(v.years[v.yi].year, `The Disco Biscuits on tour, ${v.tour.from} to ${v.tour.to}: ${v.tour.shows.length} shows on the map.`);
      return;
    }
    if (v.ghost) {
      v.share.send(null, `The Disco Biscuits on tour, ${v.years[0].year} to ${v.years[v.years.length - 1].year}: every show on one map.`);
      return;
    }
    const row = v.years[v.yi], total = row.stops.length + row.off;
    v.share.send(row.year, `The Disco Biscuits on tour in ${row.year}: ${fmt(total)} show${total === 1 ? '' : 's'} on the map.`);
  }

  function fullScreen(v) {
    if (document.fullscreenElement) document.exitFullscreen();
    else v.stageEl.requestFullscreen().catch(() => { v.full.hidden = true; });
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    const fit = () => { v.hud.measure(v.stageEl); v.hud.layout(v.cam.box, performance.now()); };
    v.full.hidden = !v.stageEl.requestFullscreen;
    on(v.play, 'click', () => { if (!v.running) HUB.visits.event('tape/play'); start(v); });
    on(v.prev, 'click', () => (v.tour ? stepStop(v, -1) : step(v, v.ghost ? 0 : v.yi - 1)));
    on(v.next, 'click', () => (v.tour ? stepStop(v, 1) : step(v, v.ghost ? 0 : v.yi + 1)));
    on(v.tourPick, 'change', () => pickTour(v, +v.tourPick.value));
    on(v.lensBtns[0].parentNode, 'click', (e) => { const b = e.target.closest('[data-lens]'); if (b) setLens(v, b.dataset.lens); });
    // In the States lens a state on the map is a button; in Route it is not, so a click cannot pull a tour off its beat.
    on(v.stageEl, 'click', (e) => {
      if (v.lens !== 'states') return;
      const bar = e.target.closest('[data-yi]');
      if (bar) { const y = v.years[+bar.dataset.yi].year; v.states.setYears(y, y); return; }
      const key = v.states.keyAt(e.target);
      if (key) v.states.toggle(key);
    });
    on(v.pick, 'change', () => step(v, +v.pick.value));
    on(v.full, 'click', () => fullScreen(v));
    on(v.share.button, 'click', () => share(v));
    on(document, 'fullscreenchange', () => {
      v.full.setAttribute('aria-label', document.fullscreenElement === v.stageEl ? 'Leave full screen' : 'Full screen');
      fit();
    });
    on(v.hud.timeline, 'click', (e) => { const bar = e.target.closest('[data-yi]'); if (bar && v.lens === 'route') step(v, +bar.dataset.yi); });
    // Shared with the touch-pin pointerup handler, so hover and tap agree on what the tooltip says.
    const tipFor = (e) => {
      const key = v.lens === 'states' ? v.states.keyAt(e.target) : null;
      if (key) return { rows: v.states.tipRows(key) };
      const bar = e.target.closest('.ftt-yr'), hit = bar ? null : v.stage.townOf(e.target.closest('.ftt-town.on'));
      if (bar) return { rows: [[String(v.years[+bar.dataset.yi].year), ''], ['', `${fmt(v.years[+bar.dataset.yi].stops.length + v.years[+bar.dataset.yi].off)} shows`]] };
      if (hit) return { rows: [[[hit.town.name, hit.town.state].filter(Boolean).join(', '), ''], ['', `${fmt(hit.shows)} show${hit.shows === 1 ? '' : 's'} so far`]] };
      return null;
    };
    on(v.stageEl, 'pointermove', (e) => {
      const t = tipFor(e);
      if (t) ctx.tip.show(t.rows, e.clientX, e.clientY);
      else ctx.tip.hide();
    });
    on(v.stageEl, 'pointerleave', () => ctx.tip.hide());
    // A tap has no hover: pin the tooltip on the tapped year bar or town instead of letting it vanish unseen.
    on(v.stageEl, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const t = tipFor(e);
      if (t) ctx.tip.show(t.rows, e.clientX, e.clientY, { pin: true });
    });
    fit();
    // An address with a year in it opens on that year, drawn whole: that is what a shared link shows.
    const asked = v.lens === 'route' ? v.years.findIndex((y) => y.year === ctx.store.get().year) : -1;
    if (asked >= 0) showYear(v, asked);
    else ctx.store.set({ year: null }, 'follow-the-tour');
    // A year typed into the address while the view is open moves the map there too.
    const unsub = ctx.store.subscribe(['year'], (state, _changed, source) => {
      const to = v.years.findIndex((y) => y.year === state.year);
      if (source !== 'hash' || to < 0 || (!v.ghost && to === v.yi)) return;
      if (v.running) step(v, to); else showYear(v, to);
    });
    return {
      resize: fit,
      frame: (now) => frame(v, now),
      // The home screen's year door: the States lens on that one year.
      showYear(y) { setLens(v, 'states'); v.states.setYears(y, y); },
      // The Motion switch changes how a tour runs — riding stop by stop, or a whole year at a
      // time — so a running tour is started again from where it stands, in the new way.
      update(_state, changed) {
        if (!changed.includes('motion')) return;
        if (v.running) { halt(v); start(v); } else aimAt(v, v.aim);
      },
      destroy() {
        off.forEach((f) => f()); unsub(); halt(v); v.hud.clear(); v.share.destroy(); v.jam.destroy(); v.states.destroy();
        ctx.store.set({ year: null }, 'follow-the-tour');
      },
    };
  }

  const abroad = (s) => !HUB.dotLayouts.TILES[s.venue.state];

  const tries = [
    // A Try moves the chart; it never starts the jam, because nothing may reach the
    // network until the reader presses play themselves.
    { label: 'The first year they toured', run(v) {
      showYear(v, 0);
      const row = v.years[0], cities = new Set(row.stops.map((s) => s.show.venue.city));
      const where = cities.size > 1 ? `in ${cities.size} cities` : `${row.off ? 'every placed show' : 'all'} in ${row.stops[0].show.venue.city}`;
      return `${row.year}: ${fmt(row.stops.length + row.off)} shows, ${row.stops[0].show.date} to ${row.stops[row.stops.length - 1].show.date},`
        + ` ${where}. Press play to run on from there.`;
    } },
    { label: 'The year they covered most ground', run(v) {
      const miles = v.story.miles;
      const widest = v.years.reduce((a, b) => (miles(b) > miles(a) ? b : a));
      showYear(v, v.years.indexOf(widest));
      return `${widest.year}: ${fmt(widest.stops.length)} shows and about ${fmt(Math.round(miles(widest)))} miles between them as the crow flies, more than any other year.`;
    } },
    { label: 'The years they left the country', run(v) {
      const count = (y) => y.stops.filter((s) => abroad(s.show)).length;
      const out = v.years.filter((y) => count(y) > 0);
      const farthest = out.reduce((a, b) => (count(b) > count(a) ? b : a), out[0] || v.years[0]);
      showYear(v, v.years.indexOf(farthest));
      return `${out.length} years have a show outside the United States and Canada: ${out.map((y) => y.year).join(', ')}.`
        + ` ${farthest.year} has the most, ${count(farthest)}.`;
    } },
    { label: 'Everywhere they have played', run(v) {
      halt(v);
      leaveTour(v);
      setLens(v, 'route');
      goTo(v, v.line.length - 1);
      aimAt(v, CAM.HOME);
      const t = v.story.tally(v.line.length - 1);
      return `${fmt(t.towns)} cities in ${t.states} states and ${t.countries} countries, with about ${fmt(Math.round(t.miles / 1000) * 1000)} miles between the shows as the crow flies.`;
    } },
    { label: 'The longest tour', run(v) {
      const t = v.tours.longest;
      if (!t) return 'No run of eight shows or more is on record.';
      pickTour(v, 0);
      return `${t.shows.length} shows in ${t.days} days across ${v.tours.where(t)}, ${t.from} to ${t.to}. Press play to follow it.`;
    } },
    { label: 'Where did they play most?', run(v) {
      const { Y0, Y1 } = v.ctx.derived.range();
      setLens(v, 'states');
      v.states.setYears(Y0, Y1);
      const [key, n] = v.states.top();
      if (!n) return 'No show on record has a state.';
      v.states.pick(key);
      return `${v.states.nameOf(key)}: ${fmt(n)} shows. Its best-rated nights are listed under the map.`;
    } },
    { label: 'The longest stand in one room', run(v) {
      const { Y0, Y1 } = v.ctx.derived.range();
      setLens(v, 'states');
      v.states.setYears(Y0, Y1);
      v.states.pick(null);
      const runs = v.ctx.derived.runs();
      if (!runs.length) return 'No multi-night stand is on record.';
      const run = runs.reduce((a, b) => (b.nights > a.nights ? b : a));
      v.states.showRun(run);
      v.states.panels.scrollIntoView({ block: 'nearest', behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
      return `${run.nights} nights at ${run.venue.name}, ${run.from} to ${run.to}.`;
    } },
  ];

  const tileXY = (lon, lat) => [60 + (lon + 95.5) * 1.2, 23 - (lat - 37.5) * 1.5];
  const FAR = ['AK', 'HI'];   // states the tile's frame of the lower 48 leaves out
  const STEP = 0.7;           // tile units a state's outline must move before it gets another point

  // The states they played, each shaded by how many shows it hosted, as the States lens shades them.
  function tint(ctx) {
    const BASE = HUB.tourMapBase, { placeKey } = HUB.dotLayouts, counts = new Map();
    const shape = new Map([...HUB.tourOutlines(ctx)].filter(([place, outline]) => outline.startsWith('states:') && !FAR.includes(place))
      .map(([place, outline]) => [place, +outline.split(':')[1]]));
    for (const s of ctx.derived.countable()) {
      const k = placeKey(s);
      if (shape.has(k)) counts.set(k, (counts.get(k) || 0) + 1);
    }
    const max = Math.max(1, ...counts.values());
    const outline = (rings) => rings.map((ring) => {
      let last = null, d = '';
      for (const [x, y] of ring) {
        const p = tileXY(...BASE.lonLat(x, y));
        if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < STEP) continue;
        d += `${d ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
        last = p;
      }
      return d + 'Z';
    }).join('');
    return [...counts].map(([k, n]) => ['path', { d: outline(BASE.shapeRings('states', shape.get(k))), fill: 'var(--segue-fill)',
      'fill-opacity': (0.15 + 0.6 * Math.log(n + 1) / Math.log(max + 1)).toFixed(2) }]);
  }

  // The tile: the states they played, shaded by shows; every US city on them, faint; and the tour that
  // crossed the most of the map as one route. A tour is a run of 12 or more nights with no gap over four days.
  function art(ctx) {
    const at = (s) => (s.venue.lon != null && s.venue.lon > -125 && s.venue.lon < -66 && s.venue.lat > 24 && s.venue.lat < 50
      ? tileXY(s.venue.lon, s.venue.lat) : null);
    const shows = ctx.derived.countable(), cities = new Map(), runs = [];
    const day = (s) => Date.parse(s.date + 'T00:00:00Z') / 864e5;
    let run = [];
    for (const s of shows) {
      const p = at(s);
      if (p) cities.set(p.join(), p);
      if (run.length && day(s) - day(run[run.length - 1]) > 4) { runs.push(run); run = []; }
      run.push(s);
    }
    runs.push(run);
    const span = (r) => { const xs = r.map(at).filter(Boolean).map((p) => p[0]); return xs.length ? Math.max(...xs) - Math.min(...xs) : 0; };
    const tour = runs.filter((r) => r.length >= 12).reduce((a, r) => (!a || span(r) > span(a) ? r : a), null);
    const route = tour ? tour.map(at).filter(Boolean) : [];
    return HUB.tileArt([
      ...tint(ctx),
      ...[...cities.values()].map(([cx, cy]) => ['circle', { cx, cy, r: 0.6, fill: 'var(--ground-fill)' }]),
      ...(route.length > 1 ? [['path', { d: 'M' + route.map((p) => p.join(' ')).join(' L'), fill: 'none', stroke: 'var(--segue)', 'stroke-width': 0.9, 'stroke-linejoin': 'round' }]] : []),
      ...route.map(([cx, cy], i) => ['circle', { cx, cy, r: i ? 1.1 : 1.8, fill: i ? 'var(--now)' : 'var(--return)' }]),
    ]);
  }

  HUB.register({ id: 'follow-the-tour', by: 'dommango', order: 1, key: true, title: 'Follow the Tour',
    does: 'Follow the band show by show.',
    how: 'Follow the band show by show.',
    art, tries, poster, mount });
})();
