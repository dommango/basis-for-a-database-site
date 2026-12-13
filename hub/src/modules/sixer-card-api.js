// The Sixer Card's link to the page's own server (server/game/route.js), and what this device keeps:
// its key, made once on its first save and stored only here (the server keeps a hash of it), and the
// card being filled in, so a reload does not lose it. Same-origin calls only, so A7 sees no new host.
(function () {
  const BASE = '/api/game/sixer';
  const KEY = 'sixer-key';
  const DRAFT = 'sixer-draft';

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
    return key;
  }

  // { ok, status, data, error }: status 0 when the server could not be reached at all (a copy of the
  // page with no game server behind it, or no network).
  async function call(path, body) {
    let res;
    try {
      res = await fetch(BASE + path, body
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : { cache: 'no-store' });
    } catch (e) {
      return { ok: false, status: 0, data: null, error: null };
    }
    let json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    return { ok: res.ok && !!(json && json.success), status: res.status, data: json ? json.data : null, error: (json && json.error) || null };
  }

  const state = () => call('');
  function mine() {
    const key = deviceKey(false);
    return key ? call('/mine', { key }) : Promise.resolve({ ok: true, status: 200, data: null, error: null });
  }
  const save = (card, trap) => call('/card', { ...card, key: deviceKey(true), website: trap });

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

  HUB.sixerApi = Object.freeze({ state, mine, save, readDraft, writeDraft, deviceKey });
})();
