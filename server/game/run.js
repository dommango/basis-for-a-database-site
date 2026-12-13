// The run the Sixer Card is played on: Bisco Sixer '26, six nights at The Ardmore Music Hall.
// Cards lock on the server's clock at the band's published start of Night 1 (Seated's
// starts-at, 7:00 pm Eastern on 14 December), and the page reads the lock from here.
// hub/src/modules/sixer-card-prices.js carries the same run for pricing and for a page
// served with no game server; tests/sixer-run.test.mjs holds the two to each other.
export const SIXER = Object.freeze({
  id: 'sixer-2026',
  title: 'Bisco Sixer ’26',
  venue: 'The Ardmore Music Hall',
  nights: Object.freeze(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18', '2026-12-19', '2026-12-20']),
  locksAt: '2026-12-15T00:00:00Z',
});

// A card holds this many songs, plus a call on the run's first and last song.
export const PICKS = 12;

export const isLocked = (run, at) => at >= Date.parse(run.locksAt);
