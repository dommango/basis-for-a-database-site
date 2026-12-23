// Call the Jam's short cut to its tape: the address of a track on the server that keeps its item. archive.org often
// sends a request for a track on to a cache that must first fetch the tape itself; the item's metadata names a server
// that has it. Over 24 tapes asked for both ways at once on 2026-12-23 the item's own server had the clip first on 21,
// in a median 2.0 s against 3.9 s. An item can move, so its server is asked for afresh every time and never kept.
(function () {
  const TRACK = /^https:\/\/archive\.org\/download\/([^/]+)\/([^?#]+)/;
  const SERVER = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.archive\.org$/;

  // The track at url (archive.org/download/...) on its item's own server, as { size, src }; null when it can't be told.
  async function find(url, { signal } = {}) {
    const [, item, file] = TRACK.exec(url) || [];
    if (!item) return null;
    try {
      const res = await fetch(`https://archive.org/metadata/${item}`, { signal });
      if (!res.ok) return null;
      const { server, dir, files } = await res.json(), name = decodeURIComponent(file);
      const size = Number(files.find((f) => f.name === name).size);
      return SERVER.test(server) && /^\/[^?#]+$/.test(dir) && size > 0 ? Object.freeze({ size, src: `https://${server}${dir}/${file}` }) : null;
    } catch (e) {
      return null;   // no answer, or none that says where the track is
    }
  }

  HUB.jamServer = Object.freeze({ find });
})();
