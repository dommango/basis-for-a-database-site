// The browser's part of picking a clip's start by ear on /admin/game/jams/upcoming: a day's whole jam on a scrub bar
// (jam-take-client.js), one press to start the clip at the second being heard, that clip as players would get it, and
// Save. Where a singing detector's readings exist they are shaded under the bar; they decide nothing.
(function () {
  const TICK = 200;   // ms between two moves of the bar while the jam plays
  const FAILED = 'The tape would not play. Press Play to try again.';
  const clock = (secs) => `${Math.floor(secs / 60)}:${String(Math.floor(secs) % 60).padStart(2, '0')}`;

  let live = null;    // the card whose jam is held, { close }: one at a time, for a phone's memory

  // card: the day's. clip: its recording and start, as the page has them. ask(path, options) asks the server. answer() gives
  // the day's song and night. hear(button, at, said) plays that button's length from second `at` and resolves as HUB.jamSound's play does;
  // press(button, at, said) does the same for a reader's own press on it, where a second one stops it.
  function jamPicker(card, clip, { ask, answer, hear, press }) {
    const part = (name) => card.querySelector(`[data-${name}]`), secs = clip.lengths[clip.k];
    const [button, panel, scrub, play, heard, saved, told] = ['pick', 'picker', 'scrub', 'play', 'pick-heard', 'pick-saved', 'pick-told'].map(part), tried = part('tried');
    const tries = [...card.querySelectorAll('[data-try]')], choices = [...card.querySelectorAll('[data-choose]')];
    const last = Math.floor(secs - HUB.jamGame.CLIP_SECS);   // the latest second the longest clip fits from
    let at = clip.at, chosen = null, take = null, playing = false, dragging = false, timer = 0, demo = 0;

    const place = (sec) => `${(100 * sec) / secs}%`;

    function show() {
      part('now').textContent = clock(at);
      scrub.value = String(at);
      scrub.setAttribute('aria-valuetext', clock(at));
    }

    function strip() {
      const spans = (clip.sung || []).map(([from, to]) => HUB.el('i', { style: `left:${place(from)};width:${place(Math.min(to, secs) - from)}` }));
      part('strip').replaceChildren(...spans, HUB.el('i', { class: 'start', style: `left:${place(chosen ?? clip.at)}` }));
      part('strip-says').textContent = [chosen === null ? 'The bright line is where the game starts the clip now.' : 'The bright line is the start you just set.',
        !clip.sung ? '' : spans.length ? 'Shaded: the singing detector thought it heard a voice, give or take a few seconds. It is often wrong.' : 'The singing detector heard no voice in this jam.'].filter(Boolean).join(' ');
    }

    function rest() {
      playing = false;
      clearInterval(timer);
      timer = 0;
      play.textContent = 'Play';
    }

    function halt() {
      if (take) take.stop();
      rest();
      heard.textContent = '';
    }

    async function start() {
      demo++;
      if (!take) {
        if (live) live.close();
        take = HUB.jamTake.make({ date: clip.date, source: clip.source, tracks: clip.lengths.map((tapeSecs, k) => ({ k, tapeSecs })) }, clip.k,
          { told: (state) => { heard.textContent = state === 'waiting' ? 'Getting the tape…' : ''; } });
        live = { close: () => { halt(); take.close(); take = null; } };
      }
      const mine = take, run = mine.play(at);
      clearInterval(timer);
      timer = setInterval(() => { if (!dragging) { at = Math.min(mine.at(), secs); show(); } }, TICK);
      playing = true;
      play.textContent = 'Pause';
      const turn = timer, out = await run;
      if (turn !== timer) return;   // halted, moved, or played again, since
      rest();
      heard.textContent = out === 'failed' ? FAILED : '';
    }

    function move(to) {
      at = HUB.clamp(to, 0, secs);
      show();
      if (playing) start();
    }

    // The clip from the start just set, at each length in turn, as a player who needs them all hears it.
    async function sample() {
      const mine = ++demo;
      for (const b of tries) if (mine !== demo || await hear(b, chosen, tried) !== 'played') return;
    }

    function set() {
      if (playing) at = take.at();
      halt();
      at = Math.floor(at);
      show();
      if (at > last) { heard.textContent = `The longest clip needs ${HUB.jamGame.CLIP_SECS} seconds, so the latest start is ${clock(last)}.`; return; }
      chosen = at;
      part('chosen').hidden = false;
      part('from').textContent = clock(chosen);
      saved.textContent = '';
      strip();
      sample();
    }

    async function choose(button) {
      const choice = button.dataset.choose === 'start' ? String(chosen) : button.getAttribute('aria-pressed') === 'true' ? '' : button.dataset.choose;
      choices.forEach((b) => { b.disabled = true; });
      saved.textContent = 'Saving…';
      try {
        const { said, copied } = await ask('/pick', { method: 'POST', body: new URLSearchParams({ day: card.dataset.day, take: card.dataset.take, choice }) });
        const line = part('picked');
        line.textContent = said;
        line.dataset.copiedAs = copied;
        line.hidden = !said;
        for (const b of choices) {
          if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(b.dataset.choose === choice));
          if (!b.dataset.choose) b.hidden = !said;
        }
        saved.textContent = said ? 'Saved' : 'Removed';
      } catch (e) {
        saved.textContent = `Not saved: ${e.message}.`;
      }
      choices.forEach((b) => { b.disabled = false; });
    }

    async function toggle() {
      const shut = !panel.hidden;
      panel.hidden = shut;
      button.setAttribute('aria-expanded', String(!shut));
      button.textContent = shut ? 'Pick the 16 seconds' : 'Close';
      if (shut) { demo++; halt(); HUB.player.take('jam-picker', () => {}); return; }
      if (told.childElementCount) return;
      try {
        const { song, night } = await answer();
        told.replaceChildren(HUB.el('b', { text: song }), HUB.el('span', { text: night }));
      } catch (e) {
        told.textContent = `No song or night: ${e.message}.`;
      }
    }

    scrub.max = String(Math.floor(secs));
    part('end').textContent = clock(secs);
    show();
    strip();
    button.disabled = false;
    button.addEventListener('click', toggle);
    scrub.addEventListener('input', () => { dragging = true; at = Number(scrub.value); show(); });
    scrub.addEventListener('change', () => { dragging = false; move(Number(scrub.value)); });
    for (const b of card.querySelectorAll('[data-jump]')) b.addEventListener('click', () => move((playing ? take.at() : at) + Number(b.dataset.jump)));
    play.addEventListener('click', () => { if (playing) { at = take.at(); halt(); show(); } else start(); });
    part('set').addEventListener('click', set);
    for (const b of tries) b.addEventListener('click', () => { demo++; press(b, chosen, tried); });
    for (const b of choices) b.addEventListener('click', () => choose(b));
  }

  HUB.jamPicker = jamPicker;
})();
