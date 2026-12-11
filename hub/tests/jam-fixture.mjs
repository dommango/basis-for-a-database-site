// Follow the Tour's jam, answered locally. Both Follow the Tour suites need the same two
// stand-ins, so they live here rather than twice.
//
// api.relisten.net gets a recording built from the tape lengths in the page's own data.json, so the
// page's tape reader finds the jam exactly where src/jam.json says it is. archive.org gets a
// silence as long as the jam, served in byte ranges: a 25-minute tape cannot be seeked without
// them, and a seek that lands nowhere would prove nothing.
import { silentAudio } from './harness.mjs';

export const RELISTEN = /^https:\/\/api\.relisten\.net\//;
export const ARCHIVE = /^https:\/\/(?:[a-z0-9-]+\.)*archive\.org\//;
export const JAM_MP3 = 'https://archive.org/download/test/jam.mp3';

// What src/jam.json chose, read off the built page, with the lengths a fake reply needs.
export const jamPick = (page) => page.evaluate(() => {
  const jam = window.HUB.tourJamPick;
  if (!jam) return null;
  const show = window.__hub.ctx().data.shows.find((s) => s.date === jam.date && s.source === jam.source);
  return { date: jam.date, source: jam.source, track: jam.track, secs: jam.secs, song: jam.song,
    bpm: jam.bpm, beats: jam.beats.length, lengths: show ? show.tracks.map((t) => t.tapeSecs) : [] };
});

export function tapeFixture(jam) {
  const tracks = [{ title: 'Crowd/Tuning', duration: 41, mp3_url: 'https://archive.org/download/test/filler.mp3' }];
  jam.lengths.forEach((secs, k) => {
    if (!secs) return;
    tracks.push({ title: `Tape track ${k}`, duration: secs,
      mp3_url: k === jam.track ? JAM_MP3 : `https://archive.org/download/test/t${k}.mp3` });
  });
  return { sources: [{ id: jam.source, sets: [{ index: 1, tracks: tracks.map((t, i) => ({ ...t, track_position: i + 1 })) }] }] };
}

// Answer both tape hosts. `sources: null` stands for a night api.relisten.net has no recording
// of; `hold` delays its reply, to catch what the view does while the tape is still on its way.
// A dozen megabytes of silence, built once however many pages ask for it.
const streams = new Map();
function stream(seconds) {
  if (!streams.has(seconds)) streams.set(seconds, silentAudio(seconds));
  return streams.get(seconds);
}

export async function routeTape(page, jam, opts = {}) {
  const body = opts.sources === null ? '{"sources":[]}' : JSON.stringify(tapeFixture(jam));
  await page.route(RELISTEN, async (route) => {
    if (opts.hold) await new Promise((go) => setTimeout(go, opts.hold));
    await route.fulfill({ status: 200, contentType: 'application/json', body }).catch(() => {});
  });
  const tape = stream(Math.ceil(jam.secs) + 20);
  await page.route(ARCHIVE, (route) => {
    const want = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '');
    if (!want) {
      return route.fulfill({ status: 200, contentType: 'audio/wav', body: tape,
        headers: { 'accept-ranges': 'bytes', 'content-length': String(tape.length) } });
    }
    const from = Math.min(+want[1], tape.length - 1);
    const to = want[2] ? Math.min(+want[2], tape.length - 1) : tape.length - 1;
    return route.fulfill({ status: 206, contentType: 'audio/wav', body: tape.subarray(from, to + 1),
      headers: { 'accept-ranges': 'bytes', 'content-length': String(to - from + 1),
        'content-range': `bytes ${from}-${to}/${tape.length}` } });
  });
}
