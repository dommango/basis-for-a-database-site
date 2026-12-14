// Visitor counts, through a vendored GoatCounter (vendor/goatcounter-count.js, joined into
// the build right after this file). Off unless the server set GOATCOUNTER_CODE
// (server/config.js), which wrapPage turns into a <meta name="analytics"> tag
// (hub/skeleton.mjs); the test harness passes none, so this stays a no-op there.
//
// Only a view id ever goes out (router.js's `pathFor`, '/', '/about', '/whats-new' or
// '/<view-id>'), never a show date, year, song or any marked show
// (long-segue:yours localStorage) — those never reach an address a view id could carry.
(function () {
  const code = document.querySelector('meta[name="analytics"]')?.content || null;

  // Set before the vendored script runs, so it never auto-counts on load: every count here is
  // deliberate, from router.js on a page change, from a Try/tape press, or
  // from Bisco Cracked's card being made or shared.
  window.goatcounter = window.goatcounter || {};
  window.goatcounter.no_onload = true;
  if (code) window.goatcounter.endpoint = `https://${code}.goatcounter.com/count`;

  let referred = false;

  function send(vars) {
    if (!code || !window.goatcounter.count) return;
    window.goatcounter.count(referred ? { ...vars, referrer: '' } : vars);
    referred = true;
  }

  HUB.visits = Object.freeze({
    count(path) { send({ path }); },
    event(path) { send({ path, event: true }); },
  });
})();
