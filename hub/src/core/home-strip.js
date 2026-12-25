// The home screen's strip: every night in one line, and the disc from the mark that reads it. The
// disc is a real slider: arrows step a night, Page Up and Page Down a year, Home and End the first and
// last night. A pointer moves it on a wide screen, and a click holds the night: pointing elsewhere on the strip still
// shows other nights, but leaving it goes back to the one held. On a phone the strip is dragged sideways through it.
// The night at its centre is handed to the drawn night below. It is a way in: no filters, layouts or legend.
(function () {
  const { el } = HUB;
  const where = (s) => [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ');
  // The disc moves by frames only while motion is on and the clock still draws them.
  const moving = () => !HUB.env.reducedMotion && HUB.clock.level() < 3;

  function build(host, ctx, opts) {
    const mod = HUB.stripPaint.model(ctx), N = mod.nights.length;
    const index = new Map(mod.nights.map((s, i) => [s.i, i]));
    const cv = el('canvas', { class: 'strip-cv', 'aria-hidden': 'true' });
    const range = el('input', { type: 'range', class: 'strip-range', min: 0, max: N - 1, step: 1, value: 0,
      'aria-label': `Every night, ${mod.Y0} to ${mod.Y1}` });
    const paint = HUB.stripPaint.painter(cv, mod, ctx);
    let cur = 0, fx = 0, tx = 0, phone = false, dirty = true, drag = null;
    let enter = null, reveal = 1, lens = 1, shown = true;
    let told = -1, tellTimer = 0, toldAt = 0;
    let held = null; // the night last picked on purpose (a click, a touch, the keyboard, Deal), or null while only pointed at

    host.replaceChildren(el('div', { class: 'strip-stage' }, [cv, range]));

    // Hand the night under the disc to the drawing below, at most once a tick, outside the frame.
    function tell() {
      if (tellTimer || told === cur) return;
      tellTimer = setTimeout(settle, Math.max(0, toldAt + HUB.motion.T.tick - performance.now()));
    }
    function settle() {
      clearTimeout(tellTimer);
      tellTimer = 0; toldAt = performance.now();
      if (told !== cur) { told = cur; opts.onNight(mod.nights[cur]); }
    }

    function select(i, sx, glide = true) {
      cur = HUB.clamp(i, 0, N - 1);
      tx = sx == null ? paint.X(cur) : sx;
      if (!glide || !moving()) fx = tx;
      range.value = cur;
      range.setAttribute('aria-valuetext', `${mod.nights[cur].date}, ${where(mod.nights[cur])}`);
      dirty = true;
      tell();
      schedule();
    }

    // The clock draws the frames; with reduced motion, or with the clock's frames turned off, draw now.
    function schedule() {
      if (!shown) return;
      if (!moving()) frame(performance.now());
      else HUB.clock.wake();
    }

    // One frame: the entrance, the disc's glide to where it was sent, then paint if anything moved.
    function frame(now) {
      if (enter) {
        if (enter.t0 == null) enter.t0 = now;
        const e = now - enter.t0, beat = HUB.motion.T.beat;
        reveal = Math.min(1, e / (3 * beat));
        lens = HUB.clamp((e - 3 * beat) / beat, 0, 1);
        if (!enter.landed && e >= 3 * beat) { enter.landed = true; opts.onLand(true); }
        if (e >= 4 * beat) enter = null;
        dirty = true;
      }
      if (Math.abs(tx - fx) > 0.3 && !drag) { fx += (tx - fx) * 0.3; dirty = true; } else if (fx !== tx) { fx = tx; dirty = true; }
      if (dirty) { paint.paint(cur, fx, reveal, lens, phone); dirty = false; }
      return Boolean(enter || fx !== tx);
    }

    const local = (e) => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    function onPointer(e) {
      if (phone) {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        if (!drag.moved && Math.abs(dx) < 4) return;
        drag.moved = true;
        const to = paint.along(drag.sx - dx);
        fx = to.sx;
        select(to.i, to.sx, false);
        return;
      }
      if (e.pointerType !== 'mouse' && !e.buttons) return;
      const [x, y] = local(e), to = paint.pick(x, y, fx, false);
      select(to.i, to.sx);
      if (e.buttons & 1) held = cur;
    }
    cv.addEventListener('pointermove', onPointer);
    cv.addEventListener('pointerdown', (e) => {
      if (phone) { drag = { x: e.clientX, sx: paint.aim(cur).sx, moved: false }; cv.setPointerCapture(e.pointerId); } else onPointer(e);
    });
    for (const ev of ['pointerup', 'pointercancel']) {
      cv.addEventListener(ev, () => { if (drag) { drag = null; select(cur); held = cur; } });
    }
    // Off the strip, the night held comes back at once, so a pointer on its way to Play this night does not change it.
    cv.addEventListener('pointerleave', () => {
      if (phone || held === null || held === cur) return;
      select(held);
      settle();
    });

    // A night picked other than by pointing: it is held as a clicked one is.
    const choose = (i) => { select(i); held = cur; };
    range.addEventListener('input', () => choose(+range.value));
    range.addEventListener('keydown', (e) => {
      if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
      e.preventDefault();
      choose(yearOn(cur, e.key === 'PageUp' ? 1 : -1));
    });

    // The night nearest the same day of the month a year on (or back), skipping years with no nights.
    function yearOn(i, dir) {
      const s = mod.nights[i];
      for (let y = s.year + dir; y >= mod.Y0 && y <= mod.Y1; y += dir) {
        const same = mod.nights.map((n, j) => [n, j]).filter(([n]) => n.year === y);
        if (!same.length) continue;
        const day = (d) => +d.slice(5, 7) * 31 + +d.slice(8, 10), want = day(s.date);
        return same.reduce((a, b) => (Math.abs(day(b[0].date) - want) < Math.abs(day(a[0].date) - want) ? b : a))[1];
      }
      return i;
    }

    // Motion turned off, or the clock stopped drawing frames: finish the entrance, rest the disc.
    function still() {
      if (enter) { enter = null; reveal = lens = 1; opts.onLand(false); }
      fx = tx; dirty = true; schedule();
    }

    function resize() {
      const w = cv.parentNode.clientWidth;
      if (!w) return;
      phone = HUB.env.phone;
      paint.size(w, phone);
      fx = tx = paint.X(cur);
      dirty = true;
      frame(performance.now());
    }

    const inst = {
      frame,
      // Where the disc stands: its night, as the shows' own index.
      night: () => mod.nights[cur].i,
      // Move the disc to a night chosen elsewhere (Deal another night), without handing it back.
      go(i) { const at = index.get(i); if (at == null) return; told = at; choose(at); },
      // Hand the night over now, not at the next tick: a press on the drawn night means the one the disc is on.
      settle,
      resize,
      // The entrance: the strip draws in from 1995 over three beats, then the disc lands and the night draws.
      enter() {
        if (!moving()) { opts.onLand(false); return; }
        enter = { t0: null, landed: false }; reveal = 0; lens = 0;
        schedule();
      },
      show(on) {
        shown = on;
        if (!on) {
          if (enter) { enter = null; reveal = lens = 1; opts.onLand(false); }
          if (HUB.clock.activeId() === 'home') HUB.clock.setActive(null, null);
          return;
        }
        HUB.clock.setActive('home', inst);
        resize();
      },
      still,
      motionChanged: still,
      // Test hook: where night i sits on the page, so a check can point at it.
      at(i) {
        const b = cv.getBoundingClientRect(), a = paint.aim(index.get(i));
        return phone ? { x: b.left + b.width / 2, y: b.top + a.cy, dx: paint.aim(cur).sx - a.sx } : { x: b.left + a.x, y: b.top + a.y };
      },
    };
    const first = index.get(opts.first.i);
    told = first;
    resize();
    select(first, null, false);
    // The year labels are drawn in the page's mono face, which may arrive after the first paint.
    if (document.fonts) document.fonts.ready.then(resize);
    return inst;
  }

  HUB.homeStrip = Object.freeze({ build });
})();
