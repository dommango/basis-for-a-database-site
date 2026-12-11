// The jam's beat grid, and the map of the tour's stops onto it.
//
// hub/analyse_jam.py measures the chosen jam once and commits src/jam.json: the recording to
// stream, the track on it, and every beat in it, as the first beat's millisecond and the gap to
// each beat after it. build.mjs inlines that file here, so the page ships the grid and asks no
// one for it.
//
// Spreading the tour over the grid is the whole trick: stop i belongs to beat round(i * B / S),
// so the first stop lands on the first beat, the last on the last, and the full run of shows
// takes exactly as long as the jam. Everything the view draws is then a function of where the
// tape is, which is why pausing, seeking and jumping a year need no clock of their own.
(function () {
  const JAM = /*@JAM*/null;

  function times(beats) {
    const out = new Float64Array(beats.length);
    let at = 0;
    for (let i = 0; i < beats.length; i++) { at += beats[i]; out[i] = at / 1000; }
    return out;
  }

  const grid = Object.freeze({ ...JAM, at: times(JAM.beats) });

  HUB.tourJamPick = grid;

  // How far through its current beat the jam is at `secs`: 0 on the beat, 1 just before the next.
  HUB.tourBeat = function tourBeat(secs) {
    let lo = 0, hi = grid.at.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (grid.at[mid] <= secs) lo = mid; else hi = mid - 1;
    }
    const from = grid.at[lo], to = grid.at[Math.min(lo + 1, grid.at.length - 1)];
    return to > from ? HUB.clamp((secs - from) / (to - from), 0, 1) : 0;
  };

  // The schedule for `stops` stops: when each one is due, and which one is due at a given second.
  HUB.tourSchedule = function tourSchedule(stops) {
    const last = stops - 1;
    const beats = grid.at.length - 1;
    const when = (i) => grid.at[Math.round(HUB.clamp(i, 0, last) * beats / Math.max(1, last))];
    return Object.freeze({
      when,
      // The stop playing at `secs`, found by bisection so a seek costs the same as a frame.
      at(secs) {
        let lo = 0, hi = last;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (when(mid) <= secs) lo = mid; else hi = mid - 1;
        }
        return lo;
      },
      // How far between stop i and the next one `secs` has travelled, 0 to 1.
      into(i, secs) {
        const a = when(i), b = when(i + 1);
        return b > a ? HUB.clamp((secs - a) / (b - a), 0, 1) : 1;
      },
    });
  };
})();
