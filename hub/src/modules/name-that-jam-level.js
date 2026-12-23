// Call the Jam's loudness: how far to turn a day's clip up or down so that every day is heard at about the same
// level. Tapes differ by 10 dB and more, and a quiet one-second clip reads as one that never played. The slice is
// decoded offline (no speakers, no press needed), measured over the whole of it, and given one gain, so the
// lengths of one day keep their own ups and downs.
(function () {
  const LEVEL = 0.09;      // the level (RMS) every clip is brought to: what most days came to at the old fixed gain
  const PLAIN = 0.9;       // the gain of a clip that can't be measured
  const PEAK = 0.98;       // the highest a clip's loudest sample may be brought to, so nothing is clipped
  const MOST = 6;          // the most a clip is turned up, so near-silence is not made into hiss
  const RATE = 44100;

  // The gain for a clip given as its channels of samples (-1 to 1).
  function gainFor(channels) {
    let sum = 0, n = 0, peak = 0;
    for (const samples of channels) {
      for (const x of samples) { sum += x * x; peak = Math.max(peak, Math.abs(x)); }
      n += samples.length;
    }
    if (!peak) return PLAIN;
    return Math.min(LEVEL / Math.sqrt(sum / n), PEAK / peak, MOST);
  }

  // The gain for a slice of tape (a Blob); PLAIN where the browser can't decode it.
  async function measure(blob) {
    try {
      const pcm = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
      return gainFor(Array.from({ length: pcm.numberOfChannels }, (_, c) => pcm.getChannelData(c)));
    } catch (e) {
      return PLAIN;
    }
  }

  HUB.jamLevel = Object.freeze({ gainFor, measure, LEVEL, PLAIN, PEAK, MOST });
})();
