// A whole Call the Jam take to go through by ear, for picking where its clip starts (jam-picker-client.js). It is fetched
// and played a piece of about PIECE seconds at a time, each cut from the tape as the game cuts a clip (HUB.crackedSlice):
// the game finds a second of a tape by its share of the file's bytes, which on some tapes is several seconds from where
// a plain player would say it is. Cut the same way, and followed by its mp3 frames within a piece, the second read here is
// the second a clip started there begins at.
(function () {
  const PIECE = 20;
  const KEEP = 5;          // pieces held decoded, about 8 MB each, so a small jump back or on is at once
  const SHORT = 1;         // s of a take left on a tape track too short to be worth a piece
  const AGAIN = 1000;      // ms before a piece that failed is asked for once more
  const SOON = 0.05;       // s ahead that a piece is set to start
  const NAME = 'jam-take';

  // Kilobits a second by an mp3 frame's own index, for MPEG 1 and for MPEG 2 and 2.5, and samples a second by version bits.
  const BITRATES = Object.freeze({ 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] });
  const RATES = Object.freeze({ 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] });

  // The length in bytes of the mp3 frame (layer III) whose header is at i, or 0 where there is none.
  function frameAt(b, i) {
    if (i + 4 > b.length || b[i] !== 255 || (b[i + 1] & 0xe6) !== 0xe2) return 0;
    const version = (b[i + 1] >> 3) & 3, bits = b[i + 2] >> 4, rate = RATES[version]?.[(b[i + 2] >> 2) & 3];
    if (!rate || !bits || bits === 15) return 0;
    return Math.floor(((version === 3 ? 144000 : 72000) * BITRATES[version === 3 ? 3 : 2][bits]) / rate) + ((b[i + 2] >> 1) & 1);
  }

  // Where each frame of a slice of mp3 begins, as a share of its bytes. Every frame is the same length of sound, so the
  // n-th share is that of the n-th equal part of it. [0] for anything that is not mp3, which is taken as even throughout.
  function framesOf(b) {
    const found = [];
    for (let i = 0, long; i < b.length; i += long || 1) {
      long = frameAt(b, i);
      if (long && (i + long >= b.length || frameAt(b, i + long))) found.push(i / b.length); else long = 0;
    }
    return Object.freeze(found.length ? found : [0]);
  }

  // The share of a piece's bytes reached at a share of its sound, and the other way round.
  function byteShare(frames, sound) {
    const x = HUB.clamp(sound, 0, 1) * frames.length, i = Math.min(frames.length - 1, Math.floor(x));
    return frames[i] + (x - i) * ((frames[i + 1] ?? 1) - frames[i]);
  }
  function soundShare(frames, bytes) {
    const i = Math.max(0, frames.findLastIndex((x) => x <= bytes));
    return HUB.clamp((i + (bytes - frames[i]) / ((frames[i + 1] ?? 1) - frames[i])) / frames.length, 0, 1);
  }

  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  // The take (show, k). open() and play() belong inside a press. told(state): 'waiting' for the tape, or 'playing'.
  function jamTake(show, k, { told = () => {} } = {}) {
    const secs = show.tracks[k].tapeSecs, ctl = new AbortController(), pieces = new Map();   // 'j:i' -> Promise of a piece
    let ac = null, gain = null, finding = null, token = 0, wake = () => {}, queue = [], place = 0;   // queue: what is set to sound, { source, begins, piece, off }

    function open() {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        gain = ac.createGain();
        gain.gain.value = 0;
        const limit = ac.createDynamicsCompressor();   // the level is worked out from the first piece alone
        limit.threshold.value = -6;
        limit.ratio.value = 20;
        gain.connect(limit).connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    }

    function find() {
      if (!finding) finding = HUB.fetchTape(show).then((tape) => { if (!tape) finding = null; return tape; });
      return finding;
    }

    // Tape track j of the take: where in the take it begins, how much of the take is on it and how many pieces that is; null past its end.
    function trackOf(tape, first, j) {
      const track = tape.tracks[j], from = tape.tracks.slice(first, j).reduce((sum, t) => sum + t.secs, 0);
      const long = track ? Math.min(track.secs, secs - from) : 0;
      return long > SHORT ? { track, from, long, n: Math.max(1, Math.round(long / PIECE)) } : null;
    }

    async function fetchPiece({ track, from, long, n }, i) {
      const span = long / n, at = i * span;
      const got = await HUB.crackedSlice.slice(track, at, { secs: () => span, signal: ctl.signal, patient: true });
      if (!got) return null;
      URL.revokeObjectURL(got.url);
      const bytes = await got.blob.arrayBuffer(), frames = framesOf(new Uint8Array(bytes)), pcm = await ac.decodeAudioData(bytes);   // which empties `bytes`
      if (!gain.gain.value) gain.gain.value = HUB.jamLevel.gainFor(Array.from({ length: pcm.numberOfChannels }, (_, c) => pcm.getChannelData(c)));
      return Object.freeze({ pcm, frames, from: from + at, span });
    }

    // Piece i of a track, held or fetched, tried twice; null when it can't be had.
    function pieceOf(j, i, part) {
      const id = `${j}:${i}`, once = () => fetchPiece(part, i).catch(() => null);
      const p = pieces.get(id) || once().then((got) => got || (ctl.signal.aborted ? null : pause(AGAIN).then(once)));
      pieces.delete(id);
      pieces.set(id, p);   // the newest asked for is the last let go
      for (const old of [...pieces.keys()].slice(0, -KEEP)) pieces.delete(old);
      p.then((got) => { if (!got && pieces.get(id) === p) pieces.delete(id); });
      return p;
    }

    // The second of the take now sounding, or where it last stopped.
    function at() {
      const now = ac ? ac.currentTime : 0, on = queue.filter((q) => q.begins <= now).pop();
      if (!on) return place;
      const { piece, off } = on;
      return piece.from + byteShare(piece.frames, (off + now - on.begins) / piece.pcm.duration) * piece.span;
    }

    function stop() {
      place = at();
      token++;
      wake();
      for (const { source } of queue) { source.stop(); source.disconnect(); }
      queue = [];
    }

    // Set a piece to sound from `off` seconds in, at once or when the one before it ends. -> when it ends, on the context's clock.
    function sound(piece, off, after) {
      const source = ac.createBufferSource(), begins = Math.max(ac.currentTime + SOON, after);
      source.buffer = piece.pcm;
      source.connect(gain);
      source.start(begins, off);
      place = at();
      queue = [...queue.filter((q) => q.begins + q.piece.pcm.duration > ac.currentTime), { source, begins, piece, off }];
      return begins + piece.pcm.duration - off;
    }

    // Play from second `from` of the take. Resolves 'played' at its end, 'failed' when the tape would not come, or 'stopped'.
    async function play(from) {
      stop();
      open();
      place = from;
      const mine = token, live = () => mine === token, halted = new Promise((done) => { wake = done; });
      const until = (when) => Promise.race([pause(Math.max(0, when - ac.currentTime) * 1000), halted]);
      const end = (out) => { stop(); HUB.player.release(NAME); return out; };
      HUB.player.take(NAME, stop);
      told('waiting');
      const tape = await Promise.race([find(), halted]);
      if (!live()) return 'stopped';
      const first = HUB.tapeCue(show, tape, k, 0), cue = first && HUB.tapeCue(show, tape, k, from);
      if (!cue) return end('failed');
      let j = cue.j, part = trackOf(tape, first.j, j), over = 0;
      let i = part ? Math.min(part.n - 1, Math.floor(cue.at / (part.long / part.n))) : 0, into = part ? cue.at / (part.long / part.n) - i : 0;
      while (part) {
        const piece = await Promise.race([pieceOf(j, i, part), halted]);
        if (!live()) return 'stopped';
        if (!piece) { await until(over); return live() ? end('failed') : 'stopped'; }
        const late = over < ac.currentTime;
        over = sound(piece, into && soundShare(piece.frames, into) * piece.pcm.duration, over);
        into = 0;
        if (late) told('playing');
        await until(queue[queue.length - 1].begins);   // the next piece is asked for as this one starts
        if (!live()) return 'stopped';
        i += 1;
        if (i === part.n) { i = 0; j += 1; part = trackOf(tape, first.j, j); }
        const next = part && pieceOf(j, i, part);
        if (next) { await Promise.race([next, until(over)]); if (live() && ac.currentTime >= over) told('waiting'); }
        if (!live()) return 'stopped';
      }
      await until(over);
      return live() ? end('played') : 'stopped';
    }

    function close() {
      stop();
      ctl.abort();
      pieces.clear();
      HUB.player.release(NAME);
      if (ac) ac.close().catch(() => {});
    }

    return Object.freeze({ play, stop, at, close });
  }

  HUB.jamTake = Object.freeze({ make: jamTake, framesOf, byteShare, soundShare });
})();
