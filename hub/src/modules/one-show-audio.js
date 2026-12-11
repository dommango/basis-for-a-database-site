// Hear the tape: the only part of the page that goes to the network after load, and only
// when the reader asks. Pressing Hear the tape fetches this night's recording from
// api.relisten.net and streams its archive.org mp3s in an <audio> element. If the request
// fails, or the host the page is published on blocks it, the control says so quietly and
// offers the show on relisten.net instead. Nothing loads until the button is pressed.
(function () {
  const { el, mmss } = HUB;
  const API = 'https://api.relisten.net/api/v2/artists/disco-biscuits/shows/';
  const RELISTEN = 'https://relisten.net/disco-biscuits/';
  const AUDIO_HOST = /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//;

  // relisten's own data, so it is checked at the boundary: an mp3 must be https on archive.org,
  // a length must be a positive number, and a title is only ever written with textContent.
  // Follow the Tour reads its year songs off the same recordings, so this boundary, the api
  // address and the relisten.net address are the hub's, not this view's.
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
  // fade-out (JAM). A row the tape split in two runs across several tape tracks.
  const JAM = Object.freeze({ long: 480, inLong: 0.55, inShort: 0.5 });   // a row of 8 minutes or more starts in its jam
  // How far into a row of secs seconds its 'jam' cue starts, as a share of the row.
  HUB.tapeJam = (secs) => (secs >= JAM.long ? JAM.inLong : JAM.inShort);
  HUB.tapeCue = function tapeCue(show, tape, k, cue = 'top', tail = 20) {
    const j0 = tape && tape.map ? tape.map[k] : -1, row = show.tracks[k];
    if (!(j0 >= 0) || !row || !row.tapeSecs) return null;
    const secs = row.tapeSecs, jam = secs * HUB.tapeJam(secs);
    let at = cue === 'third' ? secs / 3 : cue === 'tail' ? Math.max(0, secs - tail) : cue === 'jam' ? jam : 0, j = j0;
    while (j + 1 < tape.tracks.length && at >= tape.tracks[j].secs) { at -= tape.tracks[j].secs; j++; }
    return Object.freeze({ j, at });
  };

  HUB.showAudio = function showAudio(ctx, hooks = {}) {
    const start = el('button', { type: 'button', class: 'btn aud-start' }, [HUB.icon('play', 14, true), 'Hear the tape']);
    const status = el('p', { class: 'aud-status muted', 'aria-live': 'polite' });
    const away = el('a', { class: 'link', target: '_blank', rel: 'noopener', text: 'Open this show on relisten.net' });
    const title = el('span', { class: 'aud-title' });
    const clock = el('span', { class: 'aud-clock num' });
    const prev = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous track' }, HUB.icon('prev'));
    const next = el('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next track' }, HUB.icon('next'));
    const toggle = el('button', { type: 'button', class: 'icon-btn aud-toggle', 'aria-label': 'Play' }, HUB.icon('play', 18, true));
    const seek = el('input', { type: 'range', class: 'aud-seek', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Seek within the track' });
    const bar = el('div', { class: 'aud-bar', hidden: true }, [el('div', { class: 'aud-tr' }, [prev, toggle, next]), title, seek, clock]);
    const root = el('div', { class: 'aud' }, [el('div', { class: 'aud-head' }, [start, status, away]), bar]);
    let show = null, tape = null, map = null, cur = -1, audio = null, loading = false, gen = 0;

    function say(text, offer) {
      status.textContent = text;
      away.hidden = !offer;
    }

    function streaming() {
      if (!map) return 'Streaming from archive.org, in order. This recording does not match the lengths on this page, so a song on the arcs cannot jump to its place on the tape.';
      if (!map.some((j) => j >= 0)) return 'Streaming from archive.org, in order. This tape has no track lengths, so a song on the arcs cannot jump to its place on it.';
      return 'Streaming from archive.org. Click a song on the arcs to jump to it.';
    }

    function sound(on) {
      toggle.replaceChildren(HUB.icon(on ? 'pause' : 'play', 18, true));
      toggle.setAttribute('aria-label', on ? 'Pause' : 'Play');
    }

    function reset(s) {
      gen++;
      show = s;
      tape = null;
      map = null;
      cur = -1;
      loading = false;
      if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
      bar.hidden = true;
      start.hidden = false;
      start.replaceChildren(HUB.icon('play', 14, true), 'Hear the tape');
      away.href = RELISTEN + s.date.replace(/-/g, '/');
      say(!s.source ? 'No relisten.net recording could be matched to this night, so there is nothing to stream.'
        : s.tapeTimed ? 'Streams this night’s recording on relisten.net from archive.org. Nothing loads until you press it.'
          : 'Streams this night’s recording from archive.org, in order. Its tape has no track lengths to find a song by. Nothing loads until you press it.', false);
      start.disabled = !s.source;
    }

    function element() {
      if (audio) return audio;
      audio = el('audio', { preload: 'none' });
      audio.addEventListener('ended', () => playTape(cur + 1));
      audio.addEventListener('error', () => { if (audio.getAttribute('src')) say('That track would not load from archive.org.', true); });
      audio.addEventListener('timeupdate', () => {
        const total = audio.duration || (tape && tape.tracks[cur] ? tape.tracks[cur].secs : 0);
        clock.textContent = `${mmss(audio.currentTime || 0)} / ${total ? mmss(total) : '—'}`;
        if (total) seek.value = String(Math.round(((audio.currentTime || 0) / total) * 1000));
      });
      audio.addEventListener('playing', () => { if (tape) say(streaming(), true); });
      audio.addEventListener('play', () => sound(true));
      audio.addEventListener('pause', () => sound(false));
      root.append(audio);
      return audio;
    }

    function playTape(j) {
      if (!tape || j < 0 || j >= tape.tracks.length) return;
      cur = j;
      const track = tape.tracks[j];
      title.textContent = track.title;
      clock.textContent = `0:00 / ${mmss(track.secs)}`;
      seek.value = '0';
      const a = element();
      a.src = track.url;
      a.play().catch((e) => { if (!e || e.name !== 'AbortError') say('This browser would not start the audio. Press play again.', true); });
      const k = map ? map.indexOf(j) : -1;
      if (k >= 0 && hooks.onTrack) hooks.onTrack(k);
    }

    // The reader asked for a song on the arcs: play the tape track it was baked from.
    function playTrack(k) {
      if (!tape) return false;
      const j = map && map[k] >= 0 ? map[k] : -1;
      if (j < 0) return false;
      playTape(j);
      return true;
    }

    async function open(k) {
      if (loading || !show || !show.source) return;
      loading = true;
      const asked = gen;
      start.replaceChildren('Finding the tape…');
      say('Asking api.relisten.net for this night’s recording.', false);
      const found = await HUB.fetchTape(show);
      if (asked !== gen) return;
      loading = false;
      tape = found;
      if (!tape) {
        start.hidden = false;
        start.replaceChildren(HUB.icon('play', 14, true), 'Hear the tape');
        say('Audio unavailable: this page could not get this night’s recording from api.relisten.net.', true);
        return;
      }
      map = tape.map;
      start.hidden = true;
      bar.hidden = false;
      say(streaming(), true);
      if (hooks.onOpen) hooks.onOpen();
      if (!(k >= 0 && playTrack(k))) playTape(0);
    }

    start.addEventListener('click', () => { HUB.visits.event('tape/play'); open(ctx.store.get().cursor); });
    toggle.addEventListener('click', () => { if (audio) (audio.paused ? audio.play().catch(() => {}) : audio.pause()); });
    prev.addEventListener('click', () => playTape(cur - 1));
    next.addEventListener('click', () => playTape(cur + 1));
    seek.addEventListener('input', () => {
      const total = (audio && audio.duration) || 0;
      if (total) audio.currentTime = (+seek.value / 1000) * total;
    });

    return {
      root,
      reset,
      playTrack,
      destroy() { if (show) reset(show); },
    };
  };
})();
