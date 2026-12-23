// Bisco Cracked's tape slices: SECS seconds of an archive.org tape track fetched by byte range, so a card's song
// costs about 0.3 MB instead of a whole mp3 streamed for the few seconds it is heard. The track's size comes from a
// HEAD (Content-Length is readable across origins), and its answer's address, the item's data node, is kept so a
// slice skips archive.org's redirect. The bytes for second `at` are worked out as if the file were constant bit
// rate: archive.org's VBR mp3s land within a few seconds of the cue. An mp3 is a run of frames that each carry
// their own header, so a slice that starts mid-frame plays from its first whole one.
// Range needs no CORS preflight only in browsers from 2023 on, and archive.org's data nodes refuse a preflight;
// where a slice cannot be had the caller streams the track as before. A host that answers a range with the whole
// file ends slices for the session at once; GETS ranges in a row refused before any answer came (a browser that
// asks first) end them too. A slice whose bytes stop coming after its answer is only that slice lost.
(function () {
  const SECS = 12;
  const GETS = 2;
  const HEAD_MS = 8000;      // ms a HEAD may go unanswered before it is dropped, so a later slice asks afresh (not for o.patient)
  const sizes = new Map();   // track url -> Promise of { size, src } (src: the address the HEAD ended at), or null
  let off = false, misses = 0;

  // The size of the file at url, asked once; a failure is not kept, so a later slice asks again. o.patient waits for as
  // long as o.signal allows; o.fresh asks again beside a HEAD still out.
  function sizeOf(url, o) {
    if (!sizes.has(url) || o.fresh) {
      const ctl = new AbortController(), late = o.patient ? 0 : setTimeout(() => ctl.abort(), HEAD_MS);
      const p = fetch(url, { method: 'HEAD', signal: o.patient ? o.signal : ctl.signal }).then((r) => {
        const size = Number(r.headers.get('content-length'));
        return r.ok && size > 0 ? { size, src: r.url || url } : null;
      }).catch(() => null).finally(() => clearTimeout(late));
      sizes.set(url, p);
      p.then((x) => { if (!x && sizes.get(url) === p) sizes.delete(url); });
    }
    return sizes.get(url);
  }

  async function read(res, arrived) {
    const reader = res.body.getReader(), parts = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return parts;
      parts.push(value);
      if (arrived) arrived();
    }
  }

  // SECS seconds of track ({ url, secs }) from second `at`: { url: a blob: address to play, blob, at, secs, last } (last:
  // the slice reaches the end of the track), or null when it cannot be had. o.secs() may name a shorter length once
  // the size is known; o.signal aborts it; o.arrived() is called as its bytes come in. o.patient is for a caller that
  // tries again by itself: its HEAD is never dropped for being slow, and its lost ranges don't count towards ending slices.
  // o.head(url, o) finds the track's { size, src } some other way than sizeOf, and what its host refuses ends no slices.
  // The caller revokes the address once done with it.
  async function slice(track, at, o = {}) {
    if (off) return null;
    const head = await (o.head || sizeOf)(track.url, o);
    if (!head || off || (o.signal && o.signal.aborted)) return null;
    const per = head.size / track.secs, secs = (o.secs && o.secs()) || SECS;
    const from = Math.min(Math.floor(per * at), head.size - 1), to = Math.min(head.size, Math.floor(per * (at + secs))) - 1;
    let res;
    try {
      res = await fetch(head.src, { headers: { Range: `bytes=${from}-${to}` }, signal: o.signal });
    } catch (e) {
      if (!o.patient && !(o.signal && o.signal.aborted) && ++misses >= GETS) off = true;
      return null;
    }
    misses = 0;
    if (res.status === 200) { off = off || !o.head; res.body.cancel().catch(() => {}); return null; }
    if (res.status !== 206) { res.body.cancel().catch(() => {}); return null; }
    const parts = await read(res, o.arrived).catch(() => null);
    if (!parts) return null;
    const blob = new Blob(parts, { type: res.headers.get('content-type') || 'audio/mpeg' });
    return { url: URL.createObjectURL(blob), blob, at, secs: (to + 1 - from) / per, last: to + 1 >= head.size };
  }

  HUB.crackedSlice = Object.freeze({ slice, SECS });
})();
