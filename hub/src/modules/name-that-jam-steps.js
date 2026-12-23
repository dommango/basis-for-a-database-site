// How far games of Call the Jam get: as the reader reaches each step of the day (STEPS, name-that-jam-game.js) the
// page tells its own server once, and the server adds one to that day's number for that step. What is sent is the day
// and the step, one to a request, and nothing else: no key, no name and no cookie, so no step can be tied to a player
// or to another step.
//
// This browser keeps which steps it has already told, day by day (long-segue:jam-steps), so a reload, a second listen,
// a redraw or a tab still open on another day tells none of them again. That list never leaves it, and a day is dropped
// from it once it is closed everywhere. A step is marked before it is sent and never sent again, so a step lost on the
// way is one too few, never one too many.
(function () {
  const URL_STEP = '/api/game/jam/step';
  const KEY = 'jam-steps';

  // The steps told, as { [day]: [step] }, for `day` and every other day still open somewhere.
  function toldBeside(day) {
    let kept = null;
    try { kept = JSON.parse(HUB.storage.get(KEY) || 'null'); } catch (e) { kept = null; }
    const { from } = HUB.jamGame.openDays(Date.now());
    return Object.fromEntries(Object.entries(kept || {}).filter(([d, told]) => Array.isArray(told) && (Number(d) === day || Number(d) >= from)));
  }

  function count(day, step) {
    if (!HUB.jamGame.stepsFor(day).includes(step)) return;
    const days = toldBeside(day), told = days[day] || [];
    if (told.includes(step)) return;
    HUB.storage.set(KEY, JSON.stringify({ ...days, [day]: [...told, step] }));
    // Sent on even if the page is closed, and nobody is told when it can't be: the game does not wait on it.
    fetch(URL_STEP, { method: 'POST', keepalive: true, credentials: 'omit', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ day, step }) }).catch(() => {});
  }

  HUB.jamSteps = Object.freeze({ count });
})();
