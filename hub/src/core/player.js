// The player: one tape at a time, held in the page's frame, so it plays on whatever page is on screen. A press of
// Play (Hear the tape in Dissect a show, Play this night on the home screen, or Play or Continue on the bar) hands it a night; it asks api.relisten.net
// for that night's recording once and streams the archive.org mp3s a track at a time through two plain <audio>
// elements: the one sounding, and the next track loaded ahead of it, so a segue does not wait on the network. Plain
// elements and not Web Audio, so a phone keeps playing with its screen locked; Bisco Cracked's mixer is the Web Audio
// route, for a story that is on screen. The player holds the night, the nights queued after it, and the place it
// stopped, kept in this browser (long-segue:player) and offered as Continue on the next visit. It never starts by
// itself: nothing is fetched and no element is made until a press. One sound plays at a time: whatever takes the
// speakers (take) stops whatever held them, so the bar, Follow the Tour's jam and Bisco Cracked's sound never overlap.
//
// The tape reader first. It is the hub's, shared with Follow the Tour and Bisco Cracked.
(function () {
  const API = 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/';
  const RELISTEN = 'https://relisten.net/disco-biscuits/';
  const AUDIO_HOST = /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//;

  // relisten's own data, so it is checked at the boundary: an mp3 must be https on archive.org,
  // a length must be a positive number, and a title is only ever written with textContent.
  HUB.relisten = Object.freeze({ API, SHOW: RELISTEN });
  HUB.readTape = function readTape(doc, wanted) {
    const sources = Array.isArray(doc && doc.sources) ? doc.sources : [];
    const source = sources.find((s) => s && s.id === wanted);
    if (!source) return null;
    const tracks = [];
    for (const set of [...(source.sets || [])].sort((a, b) => (a.index || 0) - (b.index || 0))) {
      for (const t of [...(set.tracks || [])].sort((a, b) => (a.track_position || 0) - (b.track_position || 0))) {
        const url = typeof t.mp3_url === 'string' ? t.mp3_url : '';
        const secs = Number(t.duration);
        if (AUDIO_HOST.test(url) && secs > 0) tracks.push(Object.freeze({ title: String(t.title || ''), secs, url }));
      }
    }
    return tracks.length ? Object.freeze({ tracks }) : null;
  };

  // The tape lengths in data.json (tapeSecs, not the source's own lengths) were read off this
  // same recording, in setlist order, so one walk down both lists recovers which tape track each
  // setlist entry came from. A song the tape split in two was baked as the sum of its pieces, so a
  // run of tape tracks can answer for one setlist row. A recording that has changed since the
  // export gives no reliable map at all.
  HUB.tapeMap = function tapeMap(show, tracks) {
    const out = show.tracks.map(() => -1);
    let from = 0;
    for (const t of show.tracks) {
      if (!t.tapeSecs) continue;
      let found = -1;
      for (let a = from; a < tracks.length && found < 0; a++) {
        let sum = 0;
        for (let b = a; b < tracks.length; b++) {
          sum += tracks[b].secs;
          if (sum === t.tapeSecs) { found = a; from = b + 1; break; }
          if (sum > t.tapeSecs) break;
        }
      }
      if (found < 0) return null;
      out[t.k] = found;
    }
    return out;
  };

  // The other way round: for each tape track, the setlist row it is part of, or -1 (a tuning, a set break, or a
  // tape with no map). Every piece of a row the tape split in two answers for that row.
  HUB.tapeRows = function tapeRows(show, tape) {
    const out = tape.tracks.map(() => -1);
    if (!tape.map) return out;
    show.tracks.forEach((t, k) => {
      let sum = 0;
      for (let j = tape.map[k]; j >= 0 && j < tape.tracks.length && sum < t.tapeSecs; j++) { out[j] = k; sum += tape.tracks[j].secs; }
    });
    return out;
  };

  // Ask api.relisten.net for one night's recording: { tracks, map } (map null when the recording has
  // changed since the export), or null when there is none or the request fails.
  HUB.fetchTape = async function fetchTape(show) {
    try {
      const res = await fetch(API + show.date, { headers: { accept: 'application/json' } });
      if (!res.ok) return null;
      const tape = HUB.readTape(await res.json(), show.source);
      return tape ? Object.freeze({ tracks: tape.tracks, map: HUB.tapeMap(show, tape.tracks) }) : null;
    } catch (e) {
      return null;
    }
  };

  // Where to start one setlist row of a night on its tape: the tape track j and the second at in it.
  // cue 'top' is the row's start, 'third' a third of the way in, 'tail' its last `tail` seconds (the tape
  // then runs on into the next row), 'jam' inside the music: past the tuning and the intro, short of the
  // fade-out (JAM); a number is that many seconds into the row. A row the tape split in two runs across
  // several tape tracks.
  const JAM = Object.freeze({ long: 480, inLong: 0.55, inShort: 0.5 });   // a row of 8 minutes or more starts in its jam
  // How far into a row of secs seconds its 'jam' cue starts, as a share of the row.
  HUB.tapeJam = (secs) => (secs >= JAM.long ? JAM.inLong : JAM.inShort);
  HUB.tapeCue = function tapeCue(show, tape, k, cue = 'top', tail = 20) {
    const j0 = tape && tape.map ? tape.map[k] : -1, row = show.tracks[k];
    if (!(j0 >= 0) || !row || !row.tapeSecs) return null;
    const secs = row.tapeSecs, jam = secs * HUB.tapeJam(secs);
    let at = typeof cue === 'number' ? Math.min(Math.max(0, cue), secs) : cue === 'third' ? secs / 3
      : cue === 'tail' ? Math.max(0, secs - tail) : cue === 'jam' ? jam : 0, j = j0;
    while (j + 1 < tape.tracks.length && at >= tape.tracks[j].secs) { at -= tape.tracks[j].secs; j++; }
    return Object.freeze({ j, at });
  };

  // A 1 ms silent wave, played and paused inside a press so an element may play later without one (iOS).
  HUB.SILENT_WAV = 'data:audio/wav;base64,UklGRiwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQgAAACAgICAgICAgA==';
})();

// The player itself.
(function () {
  const AHEAD = 30;      // seconds before a track ends that the next one is loaded on the other element
  const SAVE = 5000;     // ms between two writes of the place while the tape plays
  const KEY = 'player';  // long-segue:player
  const UNAVAILABLE = 'Audio unavailable: this page could not get this night’s recording from api.relisten.net.';
  const NO_LOAD = 'That track would not load.';
  const NO_START = 'The audio would not start.';

  let ctx = null;
  let pair = null;                  // the two <audio> elements, made inside the first press
  let on = 0;                       // which of the pair sounds
  let show = null, tape = null;     // the night on the player and its recording (null until it comes)
  let rows = [];                    // the setlist row of each tape track (HUB.tapeRows)
  let j = -1;                       // the tape track on the sounding element
  let cued = 0;                     // the second the sounding element was asked to start at, its place until it loads
  let ahead = -1;                   // the tape track loaded on the other element, or -1
  let queue = [];                   // the nights to play after this one, in order
  let state = 'idle';               // idle, saved (a place to continue; nothing loaded), finding, ready or failed
  let note = '';                    // what went wrong with the tape, said quietly
  let place = null;                 // while saved: { j, at, k }, where the tape stopped
  let again = null;                 // how the last night was asked for, so a failed one can be asked for again
  let gen = 0, saved = 0;
  const tapes = new Map();          // show index -> Promise of its recording, asked for once in a visit
  const subs = new Set();
  const holders = new Map();        // who holds the speakers -> how they give them up

  const sounding = () => (pair ? pair[on] : null);
  const last = () => (tape ? tape.tracks.length - 1 : -1);
  const second = () => { const a = sounding(); return a.readyState ? a.currentTime : cued; };
  const sounds = (a) => !a.paused && !a.ended && !a.error;
  const secsOf = (n) => (tape && tape.tracks[n] ? tape.tracks[n].secs : 0);

  // What the player holds now. secs is the tape track's length as the recording gives it, the same length the bar
  // draws the night's tape with, and at never runs past it.
  function snap() {
    const a = sounding(), secs = state === 'ready' ? secsOf(j) : 0;
    const at = state === 'saved' ? place.at : a && state === 'ready' ? Math.min(second(), secs) : 0;
    return Object.freeze({ state, show, tape, j: state === 'saved' ? place.j : j, k: state === 'saved' ? place.k : j >= 0 ? rows[j] : -1,
      at, secs, playing: state === 'ready' && !!a && sounds(a), note, queue: Object.freeze([...queue]) });
  }

  function emit(kind = 'state') {
    const s = snap();
    for (const f of [...subs]) f(kind, s);
    if (kind === 'state') lockScreen(s);
    else position(s);
  }

  // ---- one sound at a time

  // `name` takes the speakers: everyone else holding them is told to stop, and `stop` is how `name` gives them up.
  function take(name, stop) {
    for (const [n, s] of [...holders]) if (n !== name) { holders.delete(n); s(); }
    holders.set(name, stop);
  }
  function release(name) { holders.delete(name); }

  // ---- the two elements

  // Inside a press: make the two elements and unlock them with a moment of silence, the one gesture iOS needs, and
  // set the audio session to playback so an iPhone's silent switch does not mute the tape (Safari 16.4 on).
  function arm() {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    if (pair) return;
    pair = [new Audio(), new Audio()];
    for (const a of pair) {
      a.preload = 'auto';
      a.src = HUB.SILENT_WAV;
      a.play().catch(() => {});
      a.pause();
      wire(a);
    }
  }

  const real = (a) => a === sounding() && !!tape && !!a.getAttribute('src') && a.getAttribute('src') !== HUB.SILENT_WAV;

  function wire(a) {
    a.addEventListener('ended', () => { if (real(a)) rollOn(); });
    a.addEventListener('error', () => {
      if (a !== sounding()) { if (a.getAttribute('src')) ahead = -1; return; }
      if (real(a)) { note = NO_LOAD; emit(); }
    });
    a.addEventListener('timeupdate', () => {
      if (!real(a)) return;
      loadAhead(a);
      save(false);
      emit('time');
    });
    a.addEventListener('playing', () => { if (real(a)) { note = ''; emit(); } });
    for (const e of ['play', 'pause']) a.addEventListener(e, () => { if (real(a)) { if (e === 'pause') save(true); emit(); } });
  }

  function empty(a) {
    a.pause();
    if (a.getAttribute('src')) { a.removeAttribute('src'); a.load(); }
  }

  function start(a) {
    a.play().catch((e) => { if (!e || e.name !== 'AbortError') { note = NO_START; emit(); } });
  }

  // The address of a tape track from second at: a media fragment, so the element never plays the top first.
  const cueUrl = (url, at) => (at >= 1 ? `${url}#t=${at.toFixed(2)}` : url);

  // Put tape track n on the sounding element from second at and play it. The next track, already loaded on the
  // other element, is swapped in as it is.
  function seat(n, at = 0) {
    if (!tape || n < 0 || n > last()) return;
    take('bar', pause);
    if (ahead === n && at < 1) {
      const was = sounding();
      on = 1 - on;
      empty(was);
      ahead = -1;
    } else {
      sounding().src = cueUrl(tape.tracks[n].url, at);
      if (ahead !== n + 1) { if (ahead >= 0) empty(pair[1 - on]); ahead = -1; }
    }
    j = n;
    cued = at;
    note = '';
    start(sounding());
    emit();
    save(true);
  }

  // Load the next track on the other element once the one sounding is AHEAD seconds from its end.
  function loadAhead(a) {
    const n = j + 1;
    if (ahead === n || n > last()) return;
    const left = (Number.isFinite(a.duration) ? a.duration : secsOf(j)) - a.currentTime;
    if (left > AHEAD) return;
    pair[1 - on].src = tape.tracks[n].url;
    ahead = n;
  }

  // A track ended: the tape rolls on into the next one, then into the next night queued, and stops at the end.
  function rollOn() {
    if (j < last()) { seat(j + 1); return; }
    if (queue.length) { const [s, ...rest] = queue; open(s, () => ({ j: 0, at: 0 }), rest); return; }
    forget();
    emit();
  }

  // ---- asking for a night

  function tapeOf(s) {
    if (!tapes.has(s.i)) {
      const p = HUB.fetchTape(s);
      tapes.set(s.i, p);
      p.then((t) => { if (!t) tapes.delete(s.i); });
    }
    return tapes.get(s.i);
  }

  // Night s takes the player: its tape is asked for, and once it comes pick(tape) says where to start. The tape
  // that sounded stops at once; a reply that lands after another press is dropped.
  async function open(s, pick, later) {
    const asked = ++gen;
    if (pair) { empty(pair[0]); empty(pair[1]); }
    show = s;
    tape = null;
    rows = [];
    j = -1;
    ahead = -1;
    queue = later;
    note = '';
    place = null;
    again = () => open(s, pick, later);
    state = 'finding';
    emit();
    const got = await tapeOf(s);
    if (asked !== gen) return;
    if (!got) { state = 'failed'; note = UNAVAILABLE; emit(); return; }
    tape = got;
    rows = HUB.tapeRows(s, got);
    state = 'ready';
    const at = pick(got);
    seat(at.j, at.at);
  }

  // The base call: play row k of night s from t seconds into it (k < 0: the top of its tape). The night replaces
  // what the player held, with `later` queued after it. Call it inside the press. A row the tape cannot find plays
  // the tape from its top; the night already on the player is jumped, not asked for again.
  function play(s, k = -1, t = 0, later = []) {
    arm();
    take('bar', pause);
    const pick = (tp) => (k >= 0 && HUB.tapeCue(s, tp, k, t)) || { j: 0, at: 0 };
    if (show === s && tape && state === 'ready') { const at = pick(tape); seat(at.j, at.at); return; }
    open(s, pick, later);
  }

  // Continue: the saved place, from where it stopped.
  function resume() {
    const p = place;
    open(show, (tp) => (p.j < tp.tracks.length ? { j: p.j, at: Math.min(p.at, Math.max(0, tp.tracks[p.j].secs - 1)) } : { j: 0, at: 0 }), queue);
  }

  // ---- the transport

  function pause() { const a = sounding(); if (a && state === 'ready') a.pause(); }

  // The bar's Play: Continue, ask again for a tape that failed, or play and pause the one on the player.
  function toggle() {
    arm();
    if (state === 'saved') { take('bar', pause); resume(); return; }
    if (state === 'failed' && again) { take('bar', pause); again(); return; }
    if (state !== 'ready') return;
    const a = sounding();
    if (sounds(a)) { a.pause(); return; }
    take('bar', pause);
    if (a.ended && j === last()) seat(0);
    else if (a.error) seat(j, second());
    else start(a);
  }

  // Close the bar on a place to continue, or on a tape or a track that failed: the player lets the night go and
  // forgets its place.
  function close() {
    if (state !== 'saved' && !note) return;
    gen++;
    if (pair) { empty(pair[0]); empty(pair[1]); }
    release('bar');
    forget();
    show = null;
    tape = null;
    rows = [];
    j = -1;
    ahead = -1;
    place = null;
    again = null;
    queue = [];
    note = '';
    state = 'idle';
    emit();
  }

  function step(dir) {
    if (state !== 'ready') return;
    if (dir > 0 && j === last()) { if (queue.length) rollOn(); return; }
    seat(Math.max(0, j + dir));
  }

  // Seek to a second of the whole night's tape.
  function seek(secs) {
    if (state !== 'ready') return;
    let n = 0, at = Math.max(0, secs);
    while (n < last() && at >= tape.tracks[n].secs) { at -= tape.tracks[n].secs; n++; }
    goTo(n, at);
  }

  // Move to second at of tape track n: along the track that is loaded, or by loading it.
  function goTo(n, at) {
    const a = sounding();
    if (n === j && Number.isFinite(a.duration) && !a.error) { a.currentTime = Math.min(at, a.duration); return; }
    seat(n, at);
  }

  // ---- the saved place: in this browser only, and only ever read back as a button

  function save(now) {
    if (state !== 'ready' || !ctx) return;
    const t = Date.now();
    if (!now && t - saved < SAVE) return;
    const a = sounding();
    if (a.ended && j === last() && !queue.length) return;
    saved = t;
    HUB.storage.set(KEY, JSON.stringify({ key: ctx.data.showKey[show.i], source: show.source, j, at: Math.floor(second()),
      k: rows[j], queue: queue.map((s) => ctx.data.showKey[s.i]) }));
  }
  function forget() { HUB.storage.set(KEY, ''); }

  // The place kept from an earlier visit, checked at the boundary: a night still in the archive, on the same
  // recording, at a whole tape track and a second in it. Anything else is dropped.
  function restore() {
    let p = null;
    try { p = JSON.parse(HUB.storage.get(KEY) || 'null'); } catch (e) { p = null; }
    if (!p || typeof p !== 'object') return;
    const by = ctx.derived.showByKey(), find = (key) => (typeof key === 'string' && by.has(key) ? ctx.data.shows[by.get(key)] : null);
    const s = find(p.key);
    if (!s || !s.source || s.source !== p.source || !Number.isInteger(p.j) || p.j < 0 || !(p.at >= 0)) return;
    show = s;
    place = Object.freeze({ j: p.j, at: Number(p.at), k: Number.isInteger(p.k) && p.k < s.tracks.length ? p.k : -1 });
    queue = (Array.isArray(p.queue) ? p.queue : []).map(find).filter((x) => x && x.source);
    state = 'saved';
  }

  // ---- the lock screen and headphones

  const session = () => ('mediaSession' in navigator ? navigator.mediaSession : null);

  function lockScreen(s) {
    const ms = session();
    if (!ms || typeof MediaMetadata !== 'function') return;
    ms.playbackState = s.state === 'idle' ? 'none' : s.playing ? 'playing' : 'paused';
    if (s.state === 'idle' || !s.show) return;
    const v = s.show.venue || {};
    const song = s.k >= 0 ? HUB.drumJam.lineTitle(ctx.data.songs[s.show.tracks[s.k].song]) : tape && s.j >= 0 && tape.tracks[s.j] ? tape.tracks[s.j].title : s.show.date;
    const art = artwork(s.show);
    ms.metadata = new MediaMetadata({ title: song, artist: 'The Disco Biscuits',
      album: [s.show.date, v.name, v.city].filter(Boolean).join(' · '), artwork: art ? [{ src: art, sizes: '192x192', type: 'image/png' }] : [] });
  }

  // The night's fingerprint disc as the lock screen's picture, drawn once per night.
  let drawn = { i: -1, src: '' };
  function artwork(s) {
    if (drawn.i !== s.i) drawn = { i: s.i, src: HUB.nightBadge.make(ctx, s, 192).toDataURL('image/png') };
    return drawn.src;
  }

  function position(s) {
    const ms = session();
    if (!ms || !ms.setPositionState || !(s.secs > 0)) return;
    ms.setPositionState({ duration: s.secs, playbackRate: 1, position: Math.min(s.at, s.secs) });
  }

  function lockControls() {
    const ms = session();
    if (!ms) return;
    const act = { play: toggle, pause, previoustrack: () => step(-1), nexttrack: () => step(1),
      seekto: (d) => { if (state === 'ready' && d.seekTime >= 0) goTo(j, d.seekTime); } };
    for (const [name, f] of Object.entries(act)) {
      try { ms.setActionHandler(name, f); } catch (e) { /* this browser has no such lock-screen action */ }
    }
  }

  HUB.player = Object.freeze({
    // Once the archive is in: read back the saved place (as a button, nothing more) and offer the lock-screen controls.
    init(c) {
      ctx = c;
      restore();
      lockControls();
      addEventListener('pagehide', () => save(true));
      document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });
      emit();
    },
    play,
    // Inside a press: make the player's elements ready, so a tape handed to it later (the Top songs film's last
    // one, when the film ends) may start without a press of its own.
    arm,
    toggle,
    pause,
    close,
    next: () => step(1),
    prev: () => step(-1),
    seek,
    take,
    release,
    // Does the player hold night s (finding it, playing it, or waiting to continue it)?
    holds: (s) => !!s && state !== 'idle' && show === s,
    state: snap,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    // For the tests: what the sounding element holds.
    src: () => (sounding() ? sounding().getAttribute('src') : null),
  });
})();
