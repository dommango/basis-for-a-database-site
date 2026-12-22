import test from 'node:test';
import assert from 'node:assert/strict';
import { createSetlistSource, setlistText } from '../game/source.js';
import { parseSetlist } from '../game/setlist.js';

const KEY = 'test-discobiscuits-key-0123456789';
const NIGHT = '2026-12-14';
const SLUG = `${NIGHT}-ardmore-music-hall-ardmore-pa`;
const ITEM = {
  showSlug: SLUG,
  sets: [
    { label: 'S2', tracks: [{ position: 2, songTitle: 'Crickets', segue: '>' }, { position: 1, songTitle: 'I-Man', segue: '>' }, { position: 3, songTitle: 'Svenghali', segue: null }] },
    { label: 'S1', tracks: [{ position: 1, songTitle: 'Helicopters', segue: '>' }, { position: 2, songTitle: 'Shelby Rose', segue: '' }, { position: 3, songTitle: 'Basis for a Day', segue: '>' }] },
    { label: 'E1', tracks: [{ position: 1, songTitle: 'Home Again' }] },
  ],
};
// The sets by label, whatever order the source lists them in, and each set's tracks by position; a
// segue on a set's last track has nothing to run into on that line.
const TEXT = 'Set 1: Helicopters > Shelby Rose, Basis for a Day\nSet 2: I-Man > Crickets > Svenghali\nEncore: Home Again';

// A stand-in discobiscuits.net: the REST listing and an MCP endpoint that answers in an event stream.
function fakeSource({ listing = [{ slug: `${NIGHT}-the-other-room-ardmore-pa`, date: NIGHT }, { slug: SLUG, date: NIGHT }, { slug: '2026-12-15-ardmore-music-hall-ardmore-pa', date: '2026-12-15' }],
  reply = { setlists: [ITEM], errors: [] }, isError = false, status = 200, fail = null } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    if (fail) throw fail;
    const json = (body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
    if (url.startsWith('https://discobiscuits.net/api/v1/shows?')) return json({ data: listing, nextCursor: null });
    assert.equal(url, 'https://discobiscuits.net/mcp');
    const body = JSON.parse(init.body);
    if (body.method === 'initialize') return json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2024-11-05' } }, { 'mcp-session-id': 'session-1' });
    if (body.method === 'notifications/initialized') return new Response(null, { status: status === 200 ? 202 : status });
    const event = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify(reply) }], ...(isError ? { isError } : {}) } })}\n\n`;
    return new Response(event, { status, headers: { 'content-type': 'text/event-stream' } });
  };
  return { fetch, calls };
}

test('a source setlist is written as the paste text, and reads back to the same sets', () => {
  assert.equal(setlistText(ITEM), TEXT);
  const read = parseSetlist(setlistText(ITEM), null);
  assert.deepEqual([read.sets, read.encore, read.segues], [[['Helicopters', 'Shelby Rose', 'Basis for a Day'], ['I-Man', 'Crickets', 'Svenghali']], ['Home Again'], 3]);
  assert.equal(setlistText({ sets: [{ label: 'S1', tracks: [] }] }), '');
  assert.equal(setlistText({ sets: [{ label: 'E2', tracks: [{ position: 1, songTitle: ' Spacebirdmatingcall ' }] }] }), 'Encore 2: Spacebirdmatingcall');
});

test('with no key there is no source', () => {
  assert.equal(createSetlistSource({ key: undefined }), null);
  assert.equal(createSetlistSource({ key: '' }), null);
});

test('a night is found by its date in the listing, an Ardmore show first, and read over one MCP session with the key', async () => {
  const { fetch, calls } = fakeSource();
  const answer = await createSetlistSource({ key: KEY, fetch }).night(NIGHT);
  assert.deepEqual(answer, { ok: true, text: TEXT, slug: SLUG, sure: true,
    read: { sets: [['Helicopters', 'Shelby Rose', 'Basis for a Day'], ['I-Man', 'Crickets', 'Svenghali']], encore: ['Home Again'], segues: 3, unknown: [] } });
  assert.match(calls[0].url, /\/api\/v1\/shows\?from=2026-12-14&statsOnly=false&limit=100$/);
  assert.deepEqual(calls.slice(1).map((c) => JSON.parse(c.init.body).method), ['initialize', 'notifications/initialized', 'tools/call']);
  for (const { init } of calls) {
    assert.equal(init.headers.authorization, `Bearer ${KEY}`);
    assert.match(init.headers['user-agent'], /^basis-for-a-database\/1\.0 \(personal, non-commercial fan archive; \+https:\/\/github\.com\//);
    assert.ok(init.signal instanceof AbortSignal);
  }
  const call = calls[3].init;
  assert.deepEqual(JSON.parse(call.body).params, { name: 'get_setlists', arguments: { showSlugs: [SLUG] } });
  assert.equal(call.headers['mcp-session-id'], 'session-1');
  assert.equal(call.headers['mcp-protocol-version'], '2024-11-05');
});

test('each miss says why: not listed, not posted, a refused key, no answer, an unreadable one', async () => {
  const miss = async (opts) => createSetlistSource({ key: KEY, fetch: fakeSource(opts).fetch }).night(NIGHT);
  assert.equal((await miss({ listing: [{ slug: 'x', date: '2026-12-15' }] })).reason, 'not-listed');
  assert.equal((await miss({ listing: [{ slug: SLUG, date: `${NIGHT}T00:00:00Z` }] })).ok, true);
  assert.equal((await miss({ reply: { setlists: [], errors: [{ slug: SLUG, error: 'no setlist' }] } })).reason, 'not-posted');
  assert.equal((await miss({ reply: { setlists: [{ showSlug: SLUG, sets: [] }] } })).reason, 'not-posted');
  assert.deepEqual(await miss({ status: 401 }), { ok: false, reason: 'refused', detail: 'HTTP 401' });
  assert.deepEqual(await miss({ status: 503 }), { ok: false, reason: 'unreachable', detail: 'HTTP 503' });
  assert.deepEqual(await miss({ fail: Object.assign(new Error('timed out'), { name: 'TimeoutError' }) }), { ok: false, reason: 'unreachable', detail: 'timed out' });
  assert.equal((await miss({ status: 404 })).reason, 'unreadable');
  assert.deepEqual(await miss({ isError: true, reply: 'quota exceeded' }), { ok: false, reason: 'unreadable', detail: 'get_setlists' });
});

test('a lookup that takes too long gives up', async () => {
  const fetch = (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  const awake = setTimeout(() => {}, 1000); // the deadline's own timer doesn't hold the process open; a server does
  const answer = await createSetlistSource({ key: KEY, fetch, timeoutMs: 30 }).night(NIGHT);
  clearTimeout(awake);
  assert.deepEqual(answer, { ok: false, reason: 'unreachable', detail: 'timed out' });
});

test('a night is asked for at most once a minute, then again', async () => {
  const { fetch, calls } = fakeSource();
  const clock = { at: 0 };
  const source = createSetlistSource({ key: KEY, fetch, now: () => clock.at });
  await Promise.all([source.night(NIGHT), source.night(NIGHT)]);
  assert.equal(calls.length, 4);
  clock.at = 59_000;
  await source.night(NIGHT);
  assert.equal(calls.length, 4);
  clock.at = 61_000;
  await source.night(NIGHT);
  assert.equal(calls.length, 8);
});

test('tracks are read whole: a title keeps its commas, takes the archive’s spelling, and a soundcheck is left out', async () => {
  const item = { showSlug: SLUG, sets: [{ label: 'Soundcheck', tracks: [{ position: 1, songTitle: 'Crickets' }] },
    { label: 'S1', tracks: [{ position: 1, songTitle: 'straight, no chaser', segue: '>' }, { position: 2, songTitle: 'New One (2)' }] }] };
  const known = new Set(['Straight, No Chaser', 'Crickets']);
  const { read, text } = await createSetlistSource({ key: KEY, fetch: fakeSource({ reply: { setlists: [item] } }).fetch }).night(NIGHT, known);
  assert.equal(text, 'Set 1: straight, no chaser > New One (2)');
  assert.deepEqual(parseSetlist(text, known).sets, [['Straight, No Chaser', 'New One']]);
  const pasted = parseSetlist('Set 1: Crickets, Straight, No Chaser*, Crickets > Straight, No Chaser\nEncore: No Chaser, Crickets', known);
  assert.deepEqual([pasted.sets, pasted.encore, pasted.segues], [[['Crickets', 'Straight, No Chaser', 'Crickets', 'Straight, No Chaser']], ['No Chaser', 'Crickets'], 1]);
  assert.deepEqual(read, { sets: [['Straight, No Chaser', 'New One (2)']], encore: [], segues: 1, unknown: ['New One (2)'] });
});

test('two shows listed that day with neither at a run’s hall leave the answer unsure', async () => {
  const listing = [{ slug: SLUG.replace('ardmore-music-hall', 'a-bar'), date: NIGHT }, { slug: 'x', date: NIGHT }];
  const item = { ...ITEM, showSlug: listing[0].slug };
  assert.equal((await createSetlistSource({ key: KEY, fetch: fakeSource({ listing, reply: { setlists: [item] } }).fetch }).night(NIGHT)).sure, false);
});
