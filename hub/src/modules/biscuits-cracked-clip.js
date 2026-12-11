// Bisco Cracked's film sound: the tape under the video. The film carries one moment, the fan's own top night
// (HUB.crackedFacts' tape): its strongest take, from its jam (HUB.tapeCue's 'jam'), for at most 15 seconds and
// never into the last 15% of the take. It is streamed from archive.org through api.relisten.net as Hear the tape
// is, only once Make the video is pressed, and goes into the recording, not the speakers. It rises over 500 ms
// and falls over the last 1,500 ms. Credit: the date, the room, the night's tapes on archive.org and who taped them.
(function () {
  const CLIP = 15000, MIN = 3000, IN = 500, OUT = 1500, WAIT = 10000, EDGE = 0.15, LEVEL = 0.9;

  // The two credit lines for moment m: the night, then the night's tapes on archive.org and who taped them, as
  // Inside one show credits them (HUB.lmaLine): which of them relisten streams is not known. The tapers come last, so a long list is what gets cut.
  function lines(m) {
    const s = m.show, v = s.venue || {}, lma = s.lma || { kinds: 0, tapers: [] };
    const where = [v.name, v.city, v.state].filter(Boolean).join(', ');
    const kinds = HUB.LMA_KINDS.filter(([bit]) => lma.kinds & bit).map(([, w]) => w).join(' and ');
    const what = kinds ? `${kinds[0].toUpperCase()}${kinds.slice(1)} tapes` : 'Tapes';
    const names = lma.tapers.length > 2 ? `${lma.tapers.slice(0, 2).join(', ')} and others` : lma.tapers.join(' and ');
    return Object.freeze([`${s.date}${where ? ` · ${where}` : ''}`, `${what} on archive.org${names ? ` · taped by ${names}` : ''}`]);
  }

  // Resolve true once el has fired `ok`, false on `bad` or after WAIT.
  const until = (el, ok, bad = 'error') => new Promise((done) => {
    const end = (x) => () => { clearTimeout(timer); el.removeEventListener(ok, yes); el.removeEventListener(bad, no); done(x); };
    const yes = end(true), no = end(false), timer = setTimeout(end(false), WAIT);
    el.addEventListener(ok, yes, { once: true });
    el.addEventListener(bad, no, { once: true });
  });

  // Made inside the press of Make the video, the one gesture iOS needs to let a tape play.
  function open() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || typeof (AC.prototype.createMediaStreamDestination) !== 'function') return null;
    const ac = new AC(), audio = new Audio(), gain = ac.createGain(), out = ac.createMediaStreamDestination();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    gain.gain.value = 0;
    ac.createMediaElementSource(audio).connect(gain).connect(out);
    audio.src = HUB.crackedMixer.SILENT;
    audio.play().catch(() => {});
    audio.pause();
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    let tape = null, cue = null, timer = 0, closed = false;

    async function seek(j, at) {
      audio.src = tape.tracks[j].url;
      if (!(await until(audio, 'loadedmetadata'))) return false;
      if (at <= 0) return true;
      const sought = until(audio, 'seeked');
      audio.currentTime = at;
      return sought;
    }
    // The tape runs on: a take split across tape tracks plays its next one.
    audio.addEventListener('ended', () => {
      if (!tape || closed || cue.now + 1 >= tape.tracks.length) return;
      cue.now++;
      audio.src = tape.tracks[cue.now].url;
      audio.play().catch(() => {});
    });

    // Ask for moment m's tape and cue it. Resolves with the clip, at most `most` ms long, or null.
    async function load(m, most) {
      const got = await HUB.fetchTape(m.show);
      const at = got && HUB.tapeCue(m.show, got, m.k, 'jam');
      if (!at || closed) return null;
      const secs = m.show.tracks[m.k].tapeSecs;
      const ms = Math.round(Math.min(CLIP, most, (secs * (1 - EDGE) - secs * HUB.tapeJam(secs)) * 1000));
      if (ms < MIN) return null;
      tape = got;
      cue = { j: at.j, at: at.at, now: at.j };
      if (!(await seek(at.j, at.at)) || closed) return null;
      const track = out.stream.getAudioTracks()[0];
      return track ? Object.freeze({ track, ms, lines: lines(m), play, stop }) : null;
    }

    // From the cue: up over IN, down over the last OUT, then paused. A second take starts from the cue again.
    function play(ms) {
      clearTimeout(timer);
      if (cue.now !== cue.j || Math.abs(audio.currentTime - cue.at) > 0.25) {
        cue.now = cue.j;
        if (audio.getAttribute('src') !== tape.tracks[cue.j].url) audio.src = tape.tracks[cue.j].url;
        audio.currentTime = cue.at;
      }
      const p = gain.gain, now = ac.currentTime;
      p.cancelScheduledValues(now);
      p.setValueAtTime(0, now);
      p.linearRampToValueAtTime(LEVEL, now + IN / 1000);
      p.setValueAtTime(LEVEL, now + (ms - OUT) / 1000);
      p.linearRampToValueAtTime(0, now + ms / 1000);
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      audio.play().catch(() => {});
      timer = setTimeout(() => audio.pause(), ms + 50);
    }

    function stop() {
      clearTimeout(timer);
      gain.gain.cancelScheduledValues(ac.currentTime);
      gain.gain.value = 0;
      audio.pause();
    }

    function close() {
      closed = true;
      stop();
      audio.removeAttribute('src');
      ac.close().catch(() => {});
    }

    return { load, close };
  }

  HUB.crackedClip = Object.freeze({ open, lines, CLIP, IN, OUT });
})();
