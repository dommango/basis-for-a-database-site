// The game's link to the page's own server (server/game/route.js), and what this device keeps: its key,
// made once on its first save and stored only here (the server keeps a hash of it), and the Sixer Card
// and Tonight's Five being filled in, so a reload does not lose them. Call the Jam's boards keep their own
// key and call through makeKey and request here (name-that-jam-rows.js, name-that-jam-board.js, name-that-jam-totals.js). Same-origin calls only, so A7
// sees no new host.
(function () {
  const BASE = '/api/game/sixer';
  const KEY = 'sixer-key';
  const DRAFT = 'sixer-draft';
  const FIVE_DRAFT = 'sixer-five-draft';

  // 32 random bytes as base64url: the server's key rule is 32 to 128 of A-Z a-z 0-9 - _.
  function makeKey() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function deviceKey(make) {
    const kept = HUB.storage.get(KEY);
    if (kept || !make) return kept || null;
    const key = makeKey();
    HUB.storage.set(KEY, key);
    HUB.pwa.keyMinted();
    return key;
  }

  // { ok, status, data, error, json }: status 0 when the server could not be reached at all (a copy of
  // the page with no game server behind it, or no network); json, the whole reply.
  async function request(url, body) {
    let res;
    try {
      res = await fetch(url, body
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : { cache: 'no-store' });
    } catch (e) {
      return { ok: false, status: 0, data: null, error: null, json: null };
    }
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    return { ok: res.ok && !!(json && json.success), status: res.status, data: json ? json.data : null, error: (json && json.error) || null, json };
  }

  const call = (path, body) => request(BASE + path, body);
  // run: a run's id, or nothing for the one on now.
  const state = (run) => call(run ? `?run=${run}` : '');
  function mine(run) {
    const key = deviceKey(false);
    return key ? call('/mine', run ? { key, run } : { key }) : Promise.resolve({ ok: true, status: 200, data: null, error: null, json: { fives: [] } });
  }
  const save = (card, trap) => call('/card', { ...card, key: deviceKey(true), website: trap });
  const five = (entry, trap) => call('/five', { ...entry, key: deviceKey(true), website: trap });

  // A kept card is whatever this device last filled in; anything that is not one is ignored.
  const text = (x) => (typeof x === 'string' ? x : '');
  function readDraft() {
    let d = null;
    try { d = JSON.parse(HUB.storage.get(DRAFT) || 'null'); } catch (e) { return null; }
    if (!d || typeof d !== 'object' || !Array.isArray(d.picks)) return null;
    return { picks: d.picks.filter((t) => typeof t === 'string'), opener: text(d.opener), closer: text(d.closer),
      segues: Number.isInteger(d.segues) ? d.segues : null, name: text(d.name) };
  }
  const writeDraft = (card) => HUB.storage.set(DRAFT, JSON.stringify(card));

  // The Tonight's Fives being picked: the name, and by night the songs and tags. A single five, as this was
  // kept when only one night was open at a time, reads as the one night's.
  function readFiveDraft() {
    let d = null;
    try { d = JSON.parse(HUB.storage.get(FIVE_DRAFT) || 'null'); } catch (e) { return null; }
    if (!d || typeof d !== 'object') return null;
    const all = Array.isArray(d.picks) ? { [text(d.night)]: d } : d.nights && typeof d.nights === 'object' ? d.nights : {};
    const nights = Object.entries(all).filter(([, f]) => f && Array.isArray(f.picks))
      .map(([night, f]) => [night, { night, picks: f.picks.filter((t) => typeof t === 'string'), opener: text(f.opener), encore: text(f.encore) }]);
    return { name: text(d.name), nights: Object.fromEntries(nights) };
  }
  const writeFiveDraft = (entry) => HUB.storage.set(FIVE_DRAFT, JSON.stringify(entry));

  HUB.sixerApi = Object.freeze({ state, mine, save, five, readDraft, writeDraft, readFiveDraft, writeFiveDraft, deviceKey, makeKey, request });
})();
