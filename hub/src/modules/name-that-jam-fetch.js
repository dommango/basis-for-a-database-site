// Call the Jam's wait for its tape. archive.org can take many seconds to answer (3.5 to 13.3 s for one request on
// 2026-12-23, and a clip needs two), so no request is ever dropped for being slow: one that has gone quiet for AGAIN
// ms gets a second beside it, and the first to bring the clip wins. A fetch that fails before any press is quietly
// tried again; one a press is waiting on is tried afresh once, then said to have failed. Only winning or closing the page
// ends a request.
(function () {
  const AGAIN = 25000;                        // ms with nothing heard before a second request goes out beside the first
  const RETRY = [1000, 3000, 9000, 27000];    // ms before each quiet retry of a fetch that failed with no press waiting

  // one({ signal, pressed, fresh, heard }) makes one try and resolves with a clip or null; it calls heard() whenever a
  // host answers. A clip with no `slice` is only an address to stream, used once no other try is out.
  // free(clip) lets go of a clip nobody will play. waiting(on) is told when a wait starts and ends.
  function jamFetch({ one, free, waiting }) {
    const runs = new Set();   // the tries still out, as their AbortControllers
    let answer = null, clip = null, spare = null, settle = () => {}, pressed = false, lost = 0, quiet = 0, retry = 0;

    function heard() {
      clearTimeout(quiet);
      quiet = setTimeout(() => { if (runs.size === 1) ask({ fresh: true }); }, AGAIN);
    }

    function ask(o = {}) {
      const ctl = new AbortController();
      runs.add(ctl);
      heard();
      one({ signal: ctl.signal, pressed: !!o.pressed, fresh: !!o.fresh, heard: () => { if (runs.has(ctl)) heard(); } })
        .catch(() => null).then((got) => ended(ctl, got, !!o.pressed));
    }

    function ended(ctl, got, forPress) {
      if (!runs.delete(ctl)) { if (got) free(got); return; }
      if (got && (got.slice || !runs.size)) finish(got);
      else if (runs.size) { spare = got || spare; heard(); }
      else if (spare) finish(spare);
      else if (pressed && !forPress) ask({ pressed: true });
      else if (!pressed && lost < RETRY.length) { clearTimeout(quiet); retry = setTimeout(ask, RETRY[lost++]); }
      else finish(null);
    }

    function halt() {
      clearTimeout(quiet);
      clearTimeout(retry);
      spare = null;
      const out = [...runs];
      runs.clear();
      out.forEach((ctl) => ctl.abort());
    }

    // The wait is over: with a clip, which is kept, or with null, after which the next load() starts again.
    function finish(got) {
      halt();
      clip = got;
      if (!got) answer = null;
      waiting(false);
      settle(got);
    }

    // The clip, asked for once: a later call joins the wait under way or has its answer. o.press: a reader is waiting.
    function load(o = {}) {
      if (!answer) {
        answer = new Promise((done) => { settle = done; });
        pressed = !!o.press;
        lost = 0;
        waiting(true);
        ask({ pressed });
      } else if (!clip && o.press) {
        pressed = true;
        if (!runs.size) { clearTimeout(retry); ask({ pressed: true }); }
      }
      return answer;
    }

    // Let the clip go, fetched or on its way, so the next load() starts again.
    function drop() {
      const was = answer && !clip;
      halt();
      if (clip) free(clip);
      answer = clip = null;
      if (was) { waiting(false); settle(null); }
    }

    return Object.freeze({ load, drop });
  }

  HUB.jamFetch = Object.freeze({ make: jamFetch, AGAIN, RETRY });
})();
