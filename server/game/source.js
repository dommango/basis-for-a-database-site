// discobiscuits.net, the golden source, read for /admin/game: a night's setlist once it is posted
// there, written out as the text the page would have pasted, for whoever confirms the night to check.
// Nothing here saves or scores anything; a confirm on the page does, or auto.js once the setlist is
// finished. It runs only when DISCOBISCUITS_API_KEY is set on this service (server/config.js): the
// key is sent as a Bearer token and never logged or sent to any page. The REST listing finds the
// night's show and the MCP get_setlists tool gives its tracks, as hub/fetch_shows.py and
// hub/fetch_setlists.py read them. Each night is asked for at most once a CACHE_MS, well under the
// source's limits (20 listings and 60 MCP calls a minute), and a lookup gives up after TIMEOUT_MS.
import { readTracks } from './setlist.js';

const API = 'https://discobiscuits.net/api/v1';
const MCP = 'https://discobiscuits.net/mcp';
const CONTACT = 'https://github.com/dommango/basis-for-a-database-site';
// The source's API terms ask every client to name its app and how to reach whoever runs it.
const UA = `basis-for-a-database/1.0 (personal, non-commercial fan archive; +${CONTACT})`;
const PROTOCOL = '2025-06-18';
const TIMEOUT_MS = 10_000;
const CACHE_MS = 60_000;
const LABELS = Object.freeze({ S1: 'Set 1', S2: 'Set 2', S3: 'Set 3', S4: 'Set 4', E1: 'Encore', E2: 'Encore 2' });
const RANKS = Object.keys(LABELS);
const rank = (set) => (RANKS.includes(set?.label) ? RANKS.indexOf(set.label) : RANKS.length);

// Why a lookup came back empty: the source lists no show that night, lists it with no setlist yet,
// refused the key, could not be reached in time, or answered with something unreadable.
export const MISSES = Object.freeze(['not-listed', 'not-posted', 'refused', 'unreachable', 'unreadable']);

class Miss extends Error {
  constructor(reason, detail = '') {
    super(detail || reason);
    this.reason = reason;
  }
}

// Its sets in label order, each its tracks by position, a set of no known kind (a soundcheck) left out.
const playedSets = (item) => [...(item?.sets || [])].filter((s) => /^[SE]\d+$/.test(s?.label)).sort((a, b) => rank(a) - rank(b));
const setsOf = (item) => playedSets(item).map((set) => ({
  encore: set.label.startsWith('E'),
  tracks: [...(set.tracks || [])].filter((t) => typeof t?.songTitle === 'string' && t.songTitle.trim()).sort((a, b) => a.position - b.position)
    .map((t) => ({ title: t.songTitle.trim(), segue: /^-?>$/.test(t.segue || '') })),
}));

// A get_setlists item as /admin/game's paste text: one set to a line in label order (S1..S4, then
// E1, E2), its label first, songs parted by ", " and a segue (a track whose segue is ">") by " > ".
// '' when it holds no tracks.
export function setlistText(item) {
  const lines = playedSets(item).flatMap((set) => {
    const tracks = [...(set.tracks || [])].filter((t) => typeof t?.songTitle === 'string' && t.songTitle.trim())
      .sort((a, b) => a.position - b.position);
    if (!tracks.length) return [];
    const songs = tracks.map((t, k) => t.songTitle.trim() + (k === tracks.length - 1 ? '' : /^-?>$/.test(t.segue || '') ? ' > ' : ', '));
    return [`${LABELS[set.label] || set.label}: ${songs.join('')}`];
  });
  return lines.join('\n');
}

// The JSON-RPC message in a plain JSON reply or a server-sent event stream.
function rpcMessage(contentType, text) {
  if (/text\/event-stream/.test(contentType)) {
    const events = text.split(/\r?\n/).filter((l) => l.startsWith('data:') && l.slice(5).trim()).map((l) => JSON.parse(l.slice(5)));
    return events.find((e) => 'result' in e || 'error' in e) || {};
  }
  return text ? JSON.parse(text) : {};
}

// The night's show among a listing: the one on that date, at a run's hall first if there are two.
const HALLS = /ardmore-music-hall|revolution-hall|belly-up|vilar|ogden/;
function showOn(rows, date) {
  const on = rows.filter((r) => String(r?.date || '').slice(0, 10) === date && typeof r.slug === 'string');
  const hall = on.find((r) => HALLS.test(r.slug));
  return hall || on[0] ? { slug: (hall || on[0]).slug, sure: !!hall || on.length === 1 } : null;
}

// { night(date, songs) } -> { ok: true, text, slug, sure, read } or { ok: false, reason, detail }; null with no key.
// sure: the show is at a run's hall, or the only one listed that day. read: setlist.js's readTracks.
export function createSetlistSource({ key, fetch = globalThis.fetch, now = () => Date.now(), timeoutMs = TIMEOUT_MS, cacheMs = CACHE_MS } = {}) {
  if (!key) return null;
  const auth = { authorization: `Bearer ${key}`, 'user-agent': UA };
  const cache = new Map();

  async function send(url, init, signal) {
    let res;
    try {
      res = await fetch(url, { ...init, signal });
    } catch (e) {
      throw new Miss('unreachable', e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'timed out' : 'no answer');
    }
    if (res.status === 401 || res.status === 403) throw new Miss('refused', `HTTP ${res.status}`);
    if (res.status === 429 || res.status >= 500) throw new Miss('unreachable', `HTTP ${res.status}`);
    if (!res.ok) throw new Miss('unreadable', `HTTP ${res.status}`);
    return res;
  }

  async function listed(date, signal) {
    const query = new URLSearchParams({ from: date, statsOnly: 'false', limit: '100' });
    const res = await send(`${API}/shows?${query}`, { headers: { ...auth, accept: 'application/json' } }, signal);
    const doc = await res.json().catch(() => { throw new Miss('unreadable', 'listing'); });
    const show = showOn(Array.isArray(doc?.data) ? doc.data : [], date);
    if (!show) throw new Miss('not-listed');
    return show;
  }

  // One MCP session: initialize, the initialized notice, then the one tool call.
  async function tracks(slug, signal) {
    const headers = { ...auth, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const rpc = async (body) => {
      const res = await send(MCP, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', ...body }) }, signal);
      const session = res.headers.get('mcp-session-id');
      if (session) headers['mcp-session-id'] = session;
      if (!('id' in body)) return null;
      let message;
      try { message = rpcMessage(res.headers.get('content-type') || '', await res.text()); } catch { throw new Miss('unreadable', body.method); }
      if (message.error || !message.result) throw new Miss('unreadable', body.method);
      return message.result;
    };
    const opened = await rpc({ id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'basis-for-a-database', version: '1.0' } } });
    if (typeof opened.protocolVersion === 'string' && opened.protocolVersion) headers['mcp-protocol-version'] = opened.protocolVersion;
    await rpc({ method: 'notifications/initialized' });
    const result = await rpc({ id: 2, method: 'tools/call', params: { name: 'get_setlists', arguments: { showSlugs: [slug] } } });
    if (result.isError) throw new Miss('unreadable', 'get_setlists');
    let doc = result.structuredContent;
    if (!doc) {
      const text = (result.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n');
      try { doc = JSON.parse(text); } catch { throw new Miss('unreadable', 'get_setlists'); }
    }
    return (doc?.setlists || []).find((s) => s?.showSlug === slug) || null;
  }

  async function lookUp(date) {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const { slug, sure } = await listed(date, signal);
      const item = await tracks(slug, signal), text = setlistText(item);
      return text ? { ok: true, text, slug, sure, item } : { ok: false, reason: 'not-posted', detail: '' };
    } catch (e) {
      if (e instanceof Miss) return { ok: false, reason: e.reason, detail: e.message === e.reason ? '' : e.message };
      return { ok: false, reason: 'unreadable', detail: '' };
    }
  }

  async function night(date, songs = null) {
    let kept = cache.get(date);
    if (!kept || now() - kept.at >= cacheMs) cache.set(date, kept = { at: now(), answer: lookUp(date) });
    const { item, ...answer } = await kept.answer;
    return answer.ok ? { ...answer, read: readTracks(setsOf(item), songs) } : answer;
  }

  return Object.freeze({ night });
}
