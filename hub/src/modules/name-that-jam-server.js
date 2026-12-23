// Call the Jam's short cut to its tape: the address of a track on the server that keeps its item. archive.org often
// sends a request for a track on to a cache that must first fetch the tape itself; the item's metadata names a server
// that has it. Over 24 tapes asked for both ways at once on 2026-12-23 the item's own server had the clip first on 21,
// in a median 2.0 s against 3.9 s. An item can move, so its server is asked for afresh every time and never kept.
//
// The metadata itself can take ten seconds to come, so the page's own server, which looks the open days' tapes up ahead
// of time (server/game/jam-tape.js), is asked first. What it says is only a lead: it must be of the same item, and the
// track must answer there. When it has nothing, is wrong or takes over LEAD_MS, archive.org's metadata is asked too,
// and the first of the two to say where the track is stands. A lead still out when the metadata has failed gets LAST_MS.
(function () {
  const TRACK = /^https:\/\/archive\.org\/download\/([^/]+)\/([^?#]+)/;
  const SERVER = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.archive\.org$/;
  const URL_TAPE = '/api/game/jam/tape';
  const LEAD_MS = 1500;
  const LAST_MS = 5000;

  const address = (server, dir, file) => (SERVER.test(server) && /^\/[^?#]+$/.test(dir) ? `https://${server}${dir}/${file}` : null);
  const at = (src, size) => (src && size > 0 ? Object.freeze({ size, src }) : null);

  // The track as archive.org's metadata of its item has it.
  async function look(item, file, signal) {
    try {
      const res = await fetch(`https://archive.org/metadata/${item}`, { signal });
      if (!res.ok) return null;
      const { server, dir, files } = await res.json(), name = decodeURIComponent(file);
      return at(address(server, dir, file), Number(files.find((f) => f.name === name).size));
    } catch (e) {
      return null;   // no answer, or none that says where the track is
    }
  }

  // The track where the page's own server says day `day`'s item is, its size asked of that server.
  async function lead(item, file, day, signal, sent) {
    try {
      const res = await fetch(`${URL_TAPE}?day=${day}`, { signal, credentials: 'omit' });
      if (res.status !== 200) return null;
      const { data: { server, dir } } = await res.json();
      const src = dir.endsWith(`/${item}`) ? address(server, dir, file) : null;
      if (!src) return null;
      sent();
      const head = await fetch(src, { method: 'HEAD', signal });
      return head.ok && !head.redirected ? at(src, Number(head.headers.get('content-length'))) : null;
    } catch (e) {
      return null;
    }
  }

  // The track at url (archive.org/download/...) on its item's own server, as { size, src }; null when it can't be told.
  // o.day: the day it is the take of, to ask the page's own server first; left out, only the metadata is asked.
  // o.sent() is called as a request to archive.org goes out.
  function find(url, { signal, day, sent = () => {} } = {}) {
    const [, item, file] = TRACK.exec(url) || [];
    if (!item) return Promise.resolve(null);
    const metadata = () => { sent(); return look(item, file, signal); };
    if (!day) return metadata();
    return new Promise((done) => {
      const told = lead(item, file, day, signal, sent);
      let looked = null;
      const direct = () => {
        looked = looked || metadata().then((got) => {
          if (got) return done(got);
          setTimeout(done, LAST_MS, null);
          return told.then(done);
        });
      };
      const late = setTimeout(direct, LEAD_MS);
      told.then((got) => {
        clearTimeout(late);
        if (got) done(got); else direct();
      });
    });
  }

  HUB.jamServer = Object.freeze({ find });
})();
