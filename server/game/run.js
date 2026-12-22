// The run the Sixer Card and Tonight's Five are played on: Bisco Sixer '26, six nights at The
// Ardmore Music Hall. Night 1 locks at 7:00 pm Eastern and every later night at 8:00 pm (moved
// from the original 7:00 pm by request, not from the band's published listing), all on the
// server's clock: cards at `locksAt`, Night 1's time, and each night's Tonight's Five at its own in
// `starts`. hub/src/modules/sixer-card-prices.js carries the same run for pricing and for a page
// served with no game server; tests/sixer-run.test.mjs holds the two to each other.
export const SIXER = Object.freeze({
  id: 'sixer-2026',
  title: 'Bisco Sixer ’26',
  venue: 'The Ardmore Music Hall',
  nights: Object.freeze(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-18', '2026-12-19', '2026-12-20']),
  locksAt: '2026-12-15T00:00:00Z',
  starts: Object.freeze(['2026-12-15T00:00:00Z', '2026-12-16T01:00:00Z', '2026-12-17T01:00:00Z',
    '2026-12-19T01:00:00Z', '2026-12-20T01:00:00Z', '2026-12-21T01:00:00Z']),
});

// The runs after it, played as Tonight's Five only: Portland, then Colorado, two games with a board each.
// Every night opens with the run (`openAll`) and locks at the show time its venue lists, in its own
// `zone`. A run opens at `opensAt`; one that follows another (`after`) opens sooner, once every night of
// that run has its setlist. The page works a run's prices out from the archive before the first of these
// runs and the setlists of the run it follows (nights.js, priorNights).
// hub/src/modules/five-runs.js carries the same runs; tests/five-runs.test.mjs holds the two to each other.
export const PORTLAND = Object.freeze({
  id: 'portland-2026',
  title: 'Portland New Year’s run',
  venue: 'Revolution Hall',
  zone: 'America/Los_Angeles',
  nights: Object.freeze(['2026-12-31', '2027-01-01', '2027-01-02']),
  starts: Object.freeze(['2027-01-01T04:00:00Z', '2027-01-02T04:00:00Z', '2027-01-03T04:00:00Z']),
  locksAt: '2027-01-01T04:00:00Z',
  openAll: true,
  opensAt: '2026-12-21T17:00:00Z',
});
export const COLORADO = Object.freeze({
  id: 'colorado-2027',
  title: 'Colorado run',
  venue: 'Aspen, Beaver Creek and Denver',
  zone: 'America/Denver',
  nights: Object.freeze(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09']),
  starts: Object.freeze(['2027-01-06T03:00:00Z', '2027-01-07T02:00:00Z', '2027-01-08T03:00:00Z',
    '2027-01-09T03:00:00Z', '2027-01-10T03:00:00Z']),
  locksAt: '2027-01-06T03:00:00Z',
  openAll: true,
  opensAt: '2027-01-04T17:00:00Z',
  after: 'portland-2026',
});
// In the order they are played.
export const RUNS = Object.freeze([SIXER, PORTLAND, COLORADO]);

// A card holds this many songs, plus a call on the run's first and last song.
export const PICKS = 12;
// Tonight's Five: this many songs for one night, every night of the run - Night FIVE_FROM + 1 on.
// Night FIVE_FROM itself has no night before it, so it opens with every archive song; each night
// after it opens once the night before has a confirmed setlist to say what has been played.
export const FIVE = 5;
export const FIVE_FROM = 0;

export const isLocked = (run, at) => at >= Date.parse(run.locksAt);
export const nightStarted = (run, i, at) => at >= Date.parse(run.starts[i]);
