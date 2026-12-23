// How far games of Call the Jam get: as the reader reaches each step of the day (STEPS, name-that-jam-game.js) the
// page tells its own server once, and the server adds one to that day's number for that step. What is sent is the day
// and the step, one to a request, and nothing else: no key, no name and no cookie, so no step can be tied to a player
// or to another step.
//
// This browser keeps which of the day's steps it has already told (long-segue:jam-steps), so a reload, a second listen
// or a redraw tells none of them again. That list never leaves it, and the next day's replaces it. A step is marked
// before it is sent and never sent again, so a step lost on the way is one too few, never one too many.
(function () {
  const URL_STEP = '/api/game/jam/step';
  const KEY = 'jam-steps';

  function toldOn(day) {
    let kept = null;
    try { kept = JSON.parse(HUB.storage.get(KEY) || 'null'); } catch (e) { kept = null; }
    return kept && kept.day === day && Array.isArray(kept.told) ? kept.told : [];
  }

  function count(day, step) {
    if (!HUB.jamGame.stepsFor(day).includes(step)) return;
    const told = toldOn(day);
    if (told.includes(step)) return;
    HUB.storage.set(KEY, JSON.stringify({ day, told: [...told, step] }));
    // Sent on even if the page is closed, and nobody is told when it can't be: the game does not wait on it.
    fetch(URL_STEP, { method: 'POST', keepalive: true, credentials: 'omit', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ day, step }) }).catch(() => {});
  }

  HUB.jamSteps = Object.freeze({ count });
})();
