// Call the Jam's wait for its tape. archive.org can take many seconds to answer (3.5 to 13.3 s for one request on
// 2026-12-23, and a clip needs two), so the clip is asked for two ways at once, by the track's usual address and from its
// item's own server (name-that-jam-server.js), and the first to bring it wins. No request is ever dropped for being
// slow: when the usual address has gone quiet for AGAIN ms a second goes out to it beside the first. A fetch that fails
// before any press is quietly tried again; one a press is waiting on is tried afresh once, then said to have failed. The
// item's own server only ever races: what to do next is settled by the usual address alone, except that nothing is said
// to have failed while a try there is still out. Only winning, settling for a stream or closing the page ends a request.
(function () {
  const AGAIN = 25000;                        // ms with nothing heard from the usual address before a second request goes to it
  const RETRY = [1000, 3000, 9000, 27000];    // ms before each quiet retry of a fetch that failed with no press waiting

  // one({ signal, pressed, fresh, own, heard }) makes one try, by the item's own server where `own`, and resolves with
  // a clip or null; it calls heard() whenever a host answers. A clip with no `slice` is only an address to stream, used
  // once no other try by the usual address is out.
  // free(clip) lets go of a clip nobody will play. waiting(on) is told when a wait starts and ends.
  function jamFetch({ one, free, waiting }) {
    const runs = new Map();   // the tries still out: each one's AbortController, and whether it asks the item's own server
    let answer = null, clip = null, spare = null, settle = () => {}, pressed = false, lost = 0, quiet = 0, retry = 0;

    const out = (own) => [...runs.values()].filter((x) => x === own).length;

    function heard() {
      clearTimeout(quiet);
      quiet = setTimeout(() => { if (out(false) < 2) ask({ fresh: true }); }, AGAIN);
    }

    function ask({ pressed: forPress = false, fresh = false, own = false }) {
      const ctl = new AbortController();
      runs.set(ctl, own);
      if (!own) heard();
      one({ signal: ctl.signal, pressed: forPress, fresh, own, heard: () => { if (!own && runs.has(ctl)) heard(); } })
        .catch(() => null).then((got) => ended(ctl, got, own, forPress));
    }

    // Ask both ways at once, or only the usual one while a try by the item's own server is still out.
    function start() {
      clearTimeout(retry);
      retry = 0;
      ask({ pressed });
      if (!out(true)) ask({ pressed, own: true });
    }

    function ended(ctl, got, own, forPress) {
      if (!runs.delete(ctl)) { if (got) free(got); return; }
      if (got && got.slice) finish(got);
      else if (own) { if (!out(false) && !retry) finish(null); }
      else {
        spare = got || spare;
        if (out(false)) heard(); else spent(forPress);
      }
    }

    // No try by the usual address is left.
    function spent(forPress) {
      clearTimeout(quiet);
      if (spare) finish(spare);
      else if (pressed && !forPress) start();
      else if (!pressed && lost < RETRY.length) retry = setTimeout(start, RETRY[lost++]);
      else if (!out(true)) finish(null);
    }

    function halt() {
      clearTimeout(quiet);
      clearTimeout(retry);
      retry = 0;
      spare = null;
      const left = [...runs.keys()];
      runs.clear();
      left.forEach((ctl) => ctl.abort());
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
        start();
      } else if (!clip && o.press) {
        pressed = true;
        if (!out(false)) start();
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
