// Inside one show: one show as an arc diagram with its setlist as tape beneath (one-show-tape.js),
// played back song by song with a narrator line.
(function () {
  const { el, fmt } = HUB;

  // What the narrator says as the playhead lands on song k.
  function narrate(ctx, show, k) {
    const D = ctx.data, d = ctx.derived, t = show.tracks[k], name = (i) => D.songs[show.tracks[i].song].title;
    const arcs = d.returns(show);
    const closes = arcs.find(([, b]) => b === k), opens = arcs.find(([a]) => a === k);
    const inside = arcs.filter(([a, b]) => a < k && k < b && !(closes && closes[0] === a));
    const firstOfSet = k === 0 || show.tracks[k - 1].set !== t.set;
    const bust = closes ? 0 : d.bustOutsFor(show).get(t.song) || 0;
    // Songs left open on another night: this play either finishes one, or is the one left hanging.
    const rows = d.unfinishedFor(show);
    const ends = rows.find((r) => r.to.i === show.i && r.ending.k === k);
    const held = rows.find((r) => r.from.i === show.i && r.open.k === k);
    let main;
    if (closes) main = { a: `back to ${name(k)}`, b: `, ${closes[1] - closes[0]} songs later` };
    else if (opens) main = { a: name(k), b: ` left unfinished … reprised ${opens[1] - opens[0]} songs from now` };
    else if (ends) main = { a: name(k), b: ` — finishing the one left open on ${ends.from.date}` };
    else if (bust) main = { a: name(k), b: ` — back after ${fmt(bust)} setlists away` };
    else if (held) main = { a: name(k), b: ` left open … finished on ${held.to.date}` };
    else if (inside.length) main = { a: name(k), b: ` — still inside ${name(inside[inside.length - 1][0])}` };
    else main = { a: name(k), b: d.segueAt(show, k) ? ' >' : '' };
    const pre = firstOfSet ? `${D.setNames[t.set]} opens: ` : '';
    const marks = HUB.markWords(t.marks).map((w) => ` · ${w}`).join('');
    return { pre, ...main, b: main.b + marks, closes: !!closes };
  }

  function picker(ctx) {
    const sel = el('select', { class: 'pick', id: 'inverted-pick', 'aria-label': 'Choose a show' });
    const byYear = new Map();
    for (const s of ctx.derived.setlists()) { if (!byYear.has(s.year)) byYear.set(s.year, []); byYear.get(s.year).push(s); }
    for (const [y, list] of byYear) {
      sel.append(el('optgroup', { label: String(y) }, list.map((s) => {
        const tag = ctx.derived.showSuffix(s);
        return el('option', { value: s.i, text: `${s.date} · ${s.venue.name}${tag ? ' · ' + tag : ''}` });
      })));
    }
    return sel;
  }

  function poster(root, ctx) {
    const v = { ctx, cursor: -1, timer: 0, speed: 1 };
    v.info = el('div', { class: 'inv-info' });
    v.badge = el('span', { class: 'inv-badge' });
    v.caption = el('p', { class: 'inv-caption', 'aria-live': 'polite' });
    v.play = el('button', { type: 'button', class: 'pill inv-play' }, [HUB.icon('play', 14, true), 'Play the show']);
    v.speedBtn = el('button', { type: 'button', class: 'btn', 'aria-pressed': 'false', text: '2×', disabled: true, title: 'Only enabled once Play is pressed', 'aria-label': 'Only enabled once Play is pressed' });
    v.prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous show' }, HUB.icon('prev'));
    v.next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next show' }, HUB.icon('next'));
    v.pick = picker(ctx);
    v.wasThere = HUB.attended.button('');
    v.listen = el('a', { class: 'link', target: '_blank', rel: 'noopener', text: 'Listen to this show' });
    v.site = el('a', { class: 'link inv-site', target: '_blank', rel: 'noopener', text: 'Notes and reviews on discobiscuits.net' });
    v.stage = el('div', { class: 'stage scroll-x inv-stage', tabindex: '0', 'aria-label': 'Arc diagram. Space plays, arrow keys step through songs.', 'data-tip-anchor': '' });
    v.setlist = el('pre', { class: 'inv-setlist mono' });
    v.near = el('div', { class: 'inv-near' });
    v.draw = HUB.arcDraw(v.stage, ctx);
    v.body = el('div', { class: 'inv-body' }, [v.stage]);
    v.tapeHost = el('div', { class: 'inv-tape', 'data-tip-anchor': '' });
    v.tape = HUB.tapeDraw(v.tapeHost, ctx);
    v.audio = HUB.showAudio(ctx, {
      onTrack: (k) => stepTo(v, k, true),
      onOpen: () => ctx.store.set({ playing: false }, 'one-show'),
    });
    root.append(
      el('div', { class: 'inv-head' }, [v.badge, v.info]),
      el('div', { class: 'inv-controls' }, [v.play, v.speedBtn, el('div', { class: 'inv-step' }, [v.prev, v.pick, v.next]), v.wasThere, v.listen, v.site]),
      v.audio.root,
      v.caption,
      v.body,
      v.tapeHost,
      el('div', { class: 'label', text: 'Setlist · copy and paste it anywhere' }), v.setlist,
      el('div', { class: 'inv-nearby' }, [el('div', { class: 'label', text: 'Nights like this one · most songs in common · click to open' }), v.near]),
      el('div', { class: 'legend' }, [el('span', {}, [el('i', { class: 'line', style: { background: ctx.palette.segue } }), HUB.term('segue'), ' (>)']),
        el('span', {}, [el('i', { class: 'line', style: { background: ctx.palette.return } }), HUB.term('reprise'), ' to an earlier song']),
        el('span', {}, [el('i', { style: { background: 'transparent', boxShadow: `0 0 0 2px ${ctx.palette.now}` } }), 'playhead']),
        el('span', {}, [el('i', { style: { background: 'transparent', boxShadow: `0 0 0 1.5px ${ctx.palette.return}`, borderRadius: '0' } }), HUB.term('bust-out'), ': 100 setlists or more since the last play'])]),
    );
    load(v, false);
    return v;
  }

  function load(v, animate) {
    const ctx = v.ctx, s = ctx.data.shows[ctx.store.get().show];
    if (!s || !s.tracks.length) return;
    v.show = s;
    v.cursor = -1;
    const arcs = ctx.derived.returns(s);
    const busts = ctx.derived.bustOutsFor(s).size;
    let seg = 0; for (let k = 0; k < s.tracks.length - 1; k++) if (ctx.derived.segueAt(s, k)) seg++;
    const stand = ctx.derived.runOf(s);
    v.badge.replaceChildren(HUB.nightBadge.make(ctx, s, HUB.nightBadge.SIZE.header));
    v.info.replaceChildren(...[el('span', { class: 'num', text: s.date }), el('span', { text: [s.venue.name, s.venue.city, s.venue.state].filter(Boolean).join(', ') }),
      stand ? el('span', { class: 'sn', title: `${stand.run.nights} nights at ${stand.run.venue.name}, ${stand.run.from} to ${stand.run.to}`,
        text: `Night ${stand.night} of ${stand.run.nights}` }) : null,
      el('span', { class: 'muted', text: s.votes ? `${s.avg.toFixed(2)} from ${s.votes} votes` : 'no votes yet' }),
      HUB.lineupNode(s.date, 'span', 'inv-lineup muted', s),
      el('span', { class: 'muted', text: `${s.tracks.length} songs · ${arcs.length} reprise${arcs.length === 1 ? '' : 's'} · ${HUB.pct(seg / s.tracks.length)} segued` }),
      s.timed ? el('span', { class: 'muted', text: runtime(s) }) : null,
      s.tapes ? el('span', { class: 'muted inv-tapes', title: 'Recordings of this night on relisten.net, and the best rating its listeners gave one, out of 10',
        text: HUB.tapeLine(s) }) : null,
      HUB.lmaLine(s) ? el('span', { class: 'muted inv-lma', title: 'Tapes of this date on the Live Music Archive at archive.org: off the soundboard, from audience mics, or a matrix of both, and who taped them' }, [
        HUB.lmaLine(s), ' · ', el('a', { class: 'link', href: HUB.lmaSearch(s.date), target: '_blank', rel: 'noopener', text: 'on archive.org' })]) : null,
      busts ? el('span', { class: 'muted', text: `${busts} bust-out${busts === 1 ? '' : 's'}` }) : null].filter(Boolean));
    v.pick.value = String(s.i);
    HUB.attended.show(v.wasThere, ctx.data.showKey[s.i]);
    v.listen.hidden = !s.listen;
    if (s.listen) v.listen.href = s.listen;
    v.site.href = s.page;
    v.draw.render(s, v.stage.clientWidth || 900, { animate });
    v.tape.render(s, tapeWidth(v));
    v.setlist.textContent = HUB.setlistText(s, ctx);
    v.caption.textContent = arcs.length ? `Press play to walk through the show. ${arcs.length} song${arcs.length === 1 ? ' comes' : 's come'} back.` : 'Press play to walk through the show.';
    showNear(v, s);
    v.audio.reset(s);
  }

  function tapeWidth(v) {
    return Math.max(280, (v.body.clientWidth || 900) - 2);
  }

  // How long the night ran, as far as the lengths go. Partial coverage says so rather than
  // passing a part off as the whole show, and lengths relisten stood in for are counted.
  function runtime(s) {
    const whole = s.timed === s.tracks.length;
    return `${HUB.hm(s.secs)} on tape${whole ? '' : ` across ${s.timed} of ${s.tracks.length} songs`}`
      + (s.relistenTimed ? ` (${HUB.relistenCount(s.relistenTimed)})` : '');
  }

  // The nights closest to this one by shared songs, computed when the show loads.
  function showNear(v, s) {
    const near = v.ctx.derived.similar(s, 3);
    v.nearRows = near;
    if (!near.length) {
      v.near.replaceChildren(el('p', { class: 'muted', text: 'This setlist is too short to compare with others.' }));
      return;
    }
    v.near.replaceChildren(...near.map((n, i) => {
      const tag = v.ctx.derived.showSuffix(n.show);
      return el('button', { type: 'button', class: 'near-row', 'data-i': i }, [
        el('span', { class: 'nd', text: n.show.date }),
        el('span', { class: 'nv', text: [n.show.venue.name, n.show.venue.city].filter(Boolean).join(', ') + (tag ? ' · ' + tag : '') }),
        el('span', { class: 'ns', text: `${HUB.pct(n.score)} shared · ${n.shared} songs` }),
      ]);
    }));
  }

  // Type the caption in mono, starting 83ms before the node lands.
  function type(v, line) {
    const head = el('span', { class: 'hi', text: '' }), tail = el('span', { class: 'muted', text: '' });
    v.caption.replaceChildren(line.pre ? el('span', { class: 'muted', text: line.pre }) : '', head, tail);
    if (HUB.env.reducedMotion) { head.textContent = line.a; tail.textContent = line.b; return; }
    HUB.clock.animate(HUB.motion.T.step, (p) => {
      const n = Math.round(p * (line.a.length + line.b.length));
      head.textContent = line.a.slice(0, n); tail.textContent = line.b.slice(0, Math.max(0, n - line.a.length));
    });
  }

  function stepTo(v, k, glide) {
    const ctx = v.ctx, s = v.show;
    k = HUB.clamp(k, 0, s.tracks.length - 1);
    v.cursor = k;
    const line = narrate(ctx, s, k);
    setTimeout(() => type(v, line), 0);
    setTimeout(() => {
      v.draw.setCursor(k, { glide });
      v.tape.setCursor(k);
      if (line.closes) { v.draw.flash(); v.draw.peakBand(k); }
      HUB.clock.wake();
    }, glide && !HUB.env.reducedMotion ? HUB.motion.T.lead : 0);
    if (glide && v.draw.isFilm(k)) v.draw.filmBar(k);
    ctx.store.set({ cursor: k }, 'one-show');
    const [x] = v.draw.at(k);
    if (!v.draw.G.vertical && v.stage.scrollWidth > v.stage.clientWidth) v.stage.scrollTo({ left: x - v.stage.clientWidth / 2, behavior: HUB.env.reducedMotion ? 'auto' : 'smooth' });
  }

  // Speeding up only changes the pace of "Play the show", so the button stays disabled, with an
  // explanation why, until that's actually running.
  function updateSpeedBtn(v, playing) {
    const label = playing ? (v.speed === 2 ? 'Back to normal speed' : 'Play twice as fast') : 'Only enabled once Play is pressed';
    v.speedBtn.disabled = !playing;
    v.speedBtn.title = label;
    v.speedBtn.setAttribute('aria-label', label);
  }

  function setPlaying(v, on) {
    clearTimeout(v.timer);
    v.play.replaceChildren(HUB.icon(on ? 'pause' : 'play', 14, true), on ? 'Pause' : 'Play the show');
    updateSpeedBtn(v, on);
    if (!on) return;
    const tick = () => {
      if (v.cursor >= v.show.tracks.length - 1) { v.ctx.store.set({ playing: false }, 'one-show'); return; }
      stepTo(v, v.cursor + 1, true);
      v.timer = setTimeout(tick, HUB.motion.T.bar / v.speed);
    };
    if (v.cursor >= v.show.tracks.length - 1) v.cursor = -1;
    tick();
  }

  // Songs on the arcs and on the tape answer alike: click one to move the playhead, hover for its
  // tooltip.
  function wireSongs(v, ctx, on, host) {
    on(host, 'click', (e) => {
      const t = e.target.closest('[data-k]');
      if (!t) return;
      const k = +t.dataset.k;
      // With the recording open, a song is a cue to play it; otherwise it moves the playhead.
      if (!v.audio.playTrack(k)) stepTo(v, k, true);
    });
    // Shared with the touch-pin pointerup handler, so hover and tap agree on what the tooltip says.
    const showTipFor = (k, x, y, opts) => {
      const tr = v.show.tracks[k];
      ctx.tip.show([[ctx.data.songs[tr.song].title, ''],
        ['', `${ctx.data.setNames[tr.set]}, song ${k + 1}${tr.segue ? ' >' : ''}`],
        tr.marks ? ['', HUB.markWords(tr.marks).join(', ')] : null,
        tr.secs ? ['', `${HUB.mmss(tr.secs)} on tape${tr.relisten ? ` (${HUB.FROM_RELISTEN})` : ''}`] : v.show.timed ? ['', 'no length on tape'] : null].filter(Boolean), x, y, opts);
    };
    on(host, 'pointerover', (e) => {
      const t = e.target.closest('[data-k]');
      if (!t) return;
      showTipFor(+t.dataset.k, e.clientX, e.clientY);
    });
    on(host, 'pointerout', () => ctx.tip.hide());
    // A tap has no hover: pin the tooltip on the tapped song mark instead of letting it vanish unseen.
    on(host, 'pointerup', (e) => {
      if (e.pointerType === 'mouse') return;
      const t = e.target.closest('[data-k]');
      if (!t) return;
      showTipFor(+t.dataset.k, e.clientX, e.clientY, { pin: true });
    });
  }

  // Each nearby night previews on hover and loads on click, like the other show lists.
  function wireNear(v, ctx, on) {
    const rowAt = (e) => {
      const b = e.target.closest('.near-row');
      return b ? v.nearRows[+b.dataset.i] : null;
    };
    on(v.near, 'click', (e) => {
      const n = rowAt(e);
      if (n) ctx.store.set({ show: n.show.i, playing: false, cursor: 0 }, 'one-show');
    });
    on(v.near, 'pointermove', (e) => {
      const n = HUB.env.finePointer ? rowAt(e) : null;
      if (!n) { HUB.preview.hide(); return; }
      HUB.preview.float(n.show, ctx, e, `${n.show.date} · ${HUB.pct(n.score)} of the songs shared`);
    });
    on(v.near, 'pointerleave', () => HUB.preview.hide());
  }

  function mount(v, ctx) {
    const off = [];
    const on = (n, e, f) => { n.addEventListener(e, f); off.push(() => n.removeEventListener(e, f)); };
    if (!v.show || v.show.i !== ctx.store.get().show) load(v, false);
    on(v.play, 'click', () => ctx.store.set({ playing: !ctx.store.get().playing }, 'one-show'));
    on(v.speedBtn, 'click', () => { v.speed = v.speed === 1 ? 2 : 1; v.speedBtn.setAttribute('aria-pressed', String(v.speed === 2)); updateSpeedBtn(v, ctx.store.get().playing); });
    on(v.wasThere, 'click', () => HUB.attended.press(v.wasThere));
    const step = (dir) => {
      const list = ctx.derived.setlists(), cur = list.findIndex((s) => s.i === ctx.store.get().show);
      go(ctx, list[HUB.clamp(cur + dir, 0, list.length - 1)]);
    };
    on(v.prev, 'click', () => { HUB.hub.clearTry(); step(-1); });
    on(v.next, 'click', () => { HUB.hub.clearTry(); step(1); });
    on(v.pick, 'change', () => { HUB.hub.clearTry(); ctx.store.set({ show: +v.pick.value, playing: false, cursor: 0 }, 'one-show'); });
    on(v.stage, 'keydown', (e) => {
      if (e.key === ' ') { e.preventDefault(); ctx.store.set({ playing: !ctx.store.get().playing }, 'one-show'); }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); stepTo(v, v.cursor + 1, true); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); stepTo(v, v.cursor - 1, true); }
    });
    wireSongs(v, ctx, on, v.stage);
    wireSongs(v, ctx, on, v.tapeHost);
    // Magnetic Play: the one main action leans toward a nearby pointer.
    on(document, 'pointermove', (e) => {
      if (!HUB.env.finePointer || HUB.env.reducedMotion) return;
      const b = v.play.getBoundingClientRect(), cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      const dx = e.clientX - cx, dy = e.clientY - cy, d = Math.hypot(dx, dy);
      const f = d < 90 ? (1 - d / 90) * 0.25 : 0;
      v.play.style.transform = `translate(${dx * f}px, ${dy * f}px)`;
    });
    wireNear(v, ctx, on);
    const unsub = ctx.store.subscribe(['show', 'playing'], (st, changed) => {
      if (changed.includes('show')) { setPlaying(v, false); load(v, true); if (v.audio.row() >= 0) stepTo(v, v.audio.row(), false); }
      if (changed.includes('playing')) setPlaying(v, st.playing);
    });
    if (ctx.store.get().playing) setPlaying(v, true);
    // A link from another view may name a song, the first included: put the playhead on it, once. Otherwise, with
    // this night playing in the bar, the playhead is on the song the tape is on; else a playhead past the first song,
    // left from an earlier visit, stays where it was.
    const st = ctx.store.get(), tape = v.audio.row();
    const named = st.named >= 0 ? st.named : tape >= 0 ? tape : st.cursor > 0 ? st.cursor : -1;
    if (named >= 0 && named < v.show.tracks.length) stepTo(v, named, false);
    ctx.store.set({ named: -1 }, 'one-show');
    return {
      frame(t) { return v.draw.shimmer(v.cursor, t); },
      update(st, changed) { if (changed.includes('motion')) v.draw.shimmer(v.cursor, 0); },
      resize() {
        v.draw.render(v.show, v.stage.clientWidth || 900); v.tape.render(v.show, tapeWidth(v));
        if (v.cursor >= 0) { v.draw.setCursor(v.cursor); v.tape.setCursor(v.cursor); }
      },
      destroy() { off.forEach((f) => f()); unsub(); clearTimeout(v.timer); v.audio.destroy(); HUB.preview.hide(); v.play.style.transform = ''; if (ctx.store.get().playing) ctx.store.set({ playing: false }, 'one-show'); },
    };
  }

  const go = (ctx, s) => ctx.store.set({ show: s.i, playing: false, cursor: 0 }, 'one-show');
  const place = (s) => [s.venue.name, s.venue.city].filter(Boolean).join(', ');
  const most = (list, score) => list.reduce((a, b) => (score(b) > score(a) ? b : a));

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // "Mirrors opens Set II and Basis for a Day closes it": one set's regulars, or null when it has none.
  const titles = (ctx, slot) => slot.songs.map((song) => ctx.data.songs[song].title).join(' or ');
  function slotLine(ctx, slots, set) {
    const [opens, closes] = ['opens', 'closes'].map((role) => slots.find((x) => x.set === set && x.role === role));
    const name = ctx.data.setNames[set];
    if (opens.songs.length && closes.songs.length) return `${titles(ctx, opens)} opens ${name} and ${titles(ctx, closes)} closes it`;
    if (opens.songs.length) return `${titles(ctx, opens)} opens ${name}`;
    return closes.songs.length ? `${titles(ctx, closes)} closes ${name}` : null;
  }

  // The typical night of the picked show's year: each set's regular opener and closer, and the
  // regular encore song. A slot no song held often enough is left unsaid. Opens the year's night
  // that holds the most of those regulars.
  function typicalNight(v, ctx) {
    const from = ctx.data.shows[ctx.store.get().show], t = ctx.derived.typicalSetlist(from.year);
    if (t.thin) return `Only ${plural(t.nights, 'counted setlist')} from ${t.year}, too few to call a typical night.`;
    const head = `Typical ${t.year} night (${t.nights} setlists):`;
    const sets = [...new Set(t.slots.filter((x) => x.role !== 'encore').map((x) => x.set))];
    const encore = t.slots.find((x) => x.role === 'encore' && x.songs.length);
    const lines = [...sets.map((set) => slotLine(ctx, t.slots, set)), encore ? `${titles(ctx, encore)} in the encore` : null].filter(Boolean);
    if (!lines.length || !t.closest) return `${head} no song held the same spot ${t.slotMin} times or more.`;
    go(ctx, t.closest.show);
    return `${head} ${lines.join('; ')}. Closest: ${t.closest.show.date}.`;
  }

  const tries = [
    { label: 'The typical night that year', run: typicalNight },
    { label: 'Shows like this one, by songs and segues', run(v, ctx) {
      const from = ctx.data.shows[ctx.store.get().show];
      const [near] = ctx.derived.closest(from, 1);
      if (!near) return `No counted night shares a song or segue pair with ${from.date}.`;
      go(ctx, near.show);
      return `Closest counted night to ${from.date} by songs and segue pairs: ${near.show.date} ${near.show.venue.name}, sharing ${plural(near.songs, 'song')} and ${plural(near.segues, 'segue')}.`;
    } },
    { label: 'Most reprises in one night', run(v, ctx) {
      const s = most(ctx.derived.setlists(), (x) => ctx.derived.returns(x).length);
      go(ctx, s);
      return `${s.date} at ${place(s)}: the band came back to a song ${ctx.derived.returns(s).length} times.`;
    } },
    { label: 'Longest run without a stop', run(v, ctx) {
      const s = most(ctx.derived.setlists(), (x) => ctx.derived.longestChain(x));
      go(ctx, s);
      return `${s.date} at ${place(s)}: ${ctx.derived.longestChain(s)} songs in a row with no break between them.`;
    } },
    { label: 'Highest-rated night', run(v, ctx) {
      const s = most(ctx.derived.setlists().filter((x) => x.countable && x.votes >= 20), (x) => x.avg);
      go(ctx, s);
      return `${s.date} at ${place(s)}: ${s.avg.toFixed(2)} from ${s.votes} votes.`;
    } },
    { label: 'Surprise me', run(v, ctx) {
      const great = ctx.derived.setlists().filter((x) => x.countable && x.votes >= 10 && x.avg >= 4.5);
      const s = great[Math.floor(Math.random() * great.length)];
      go(ctx, s);
      return `${s.date} at ${place(s)}, one of ${great.length} nights rated 4.5 or better.`;
    } },
  ];

  // The tile: the best-rated night with two or more reprises that fits the canvas, drawn as this view draws a
  // night: the line runs unbroken while the band segues, and an arc joins a song to its reprise.
  function art(ctx) {
    const d = ctx.derived, fits = d.countable().filter((s) => s.votes >= 15 && s.tracks.length <= 22 && d.returns(s).length >= 2);
    const show = fits.reduce((a, s) => (!a || s.cal > a.cal ? s : a), null);
    if (!show) return HUB.tileArt([]);
    const xs = [];
    let x = 0;
    show.tracks.forEach((t, k) => { if (k && t.set !== show.tracks[k - 1].set) x += 8; xs.push(x); x += 8.6; });
    // A long night's raw spacing can run past the 120-wide canvas; scale it down to fit rather than
    // let it run off the edge (fix(hub): keep data-drawn tile art inside its own tile, #10).
    const scale = Math.min(1, 108 / xs[xs.length - 1]);
    const shift = (120 - xs[xs.length - 1] * scale) / 2;
    const at = xs.map((v) => v * scale + shift), base = 36;
    return HUB.tileArt([
      ['line', { x1: 4, y1: base, x2: 116, y2: base, stroke: 'var(--ground)', 'stroke-width': 0.6 }],
      ...show.tracks.flatMap((t, k) => (d.segueAt(show, k) ? [['line', { x1: at[k], y1: base, x2: at[k + 1], y2: base, stroke: 'var(--segue)', 'stroke-width': 3 }]] : [])),
      ...d.returns(show).map(([a, b]) => { const h = Math.min((at[b] - at[a]) * 0.9, (base - 2) / 0.75);
        return ['path', { d: `M${at[a]} ${base} C${at[a]} ${base - h}, ${at[b]} ${base - h}, ${at[b]} ${base}`, fill: 'none', stroke: 'var(--return)', 'stroke-width': 1.4 }]; }),
      ...at.map((cx) => ['circle', { cx, cy: base, r: 2.3, fill: 'var(--text)' }]),
    ]);
  }

  HUB.register({ id: 'one-show', by: 'dommango', order: 4, group: 'shows', title: 'Inside one show', does: 'One night’s setlist, drawn. Play it through.',
    how: 'An arc joins a song to its reprise; the line runs unbroken while the band segues. Press play, or click a song.',
    art, tries, loop: true, reads: ['show'], poster, mount });
})();
