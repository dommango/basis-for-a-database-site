// The browser's part of /admin/game/jams/upcoming (jam-preview-page.js), run after the game's own sound files
// (jam-preview-script.js). A card plays its day's clip through HUB.jamSound, saves the mark on it as it is made, and asks
// for its answer only when told to, or as its picker (jam-picker-client.js) is opened. The recordings come in one request as the page opens and stay in memory, so nothing
// on the page or in its source says a night; the requests to the tape hosts do, in the browser's own network tab.
(function () {
  const root = document.querySelector('[data-upcoming]');
  if (!root) return;
  const at = root.dataset.upcoming;
  const cards = [...root.querySelectorAll('[data-day]')];
  const FAILED = Object.freeze({
    failed: 'The tape would not play. Press again to try once more.',
    late: 'The tape is still on its way. Press again in a moment.',
  });
  const NO_ANSWER = 'the server could not be reached';

  let live = null;   // the clip with the speakers, { card, at, heard, sound }: one at a time, since a phone allows only a few
  let run = 0;       // which press is the latest

  const say = (el, text) => { el.textContent = text; };
  const part = (card, name) => card.querySelector(`[data-${name}]`);

  // The server's answer to a request, or an Error with its reason in words.
  async function ask(path, options) {
    let res;
    try { res = await fetch(at + path, options); } catch (e) { throw new Error(NO_ANSWER); }
    if (res.status === 401) throw new Error('your sign-in has run out; reload the page');
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error((body && body.error) || NO_ANSWER);
    return body.data;
  }

  // ---- hearing a day

  function settle() {
    for (const button of root.querySelectorAll('[data-secs][aria-pressed="true"], [data-try][aria-pressed="true"]')) button.setAttribute('aria-pressed', 'false');
  }

  function soundOf(card, clip, at, heard) {
    if (live && live.card === card && live.at === at) return live.sound;
    if (live) { live.sound.close(); say(live.heard, ''); }
    const show = { date: clip.date, source: clip.source, tracks: clip.lengths.map((tapeSecs, k) => ({ k, tapeSecs })) };
    // The server says where a tape is kept only for a day open somewhere, so only a locked card asks it.
    const day = 'locked' in card.dataset ? Number(card.dataset.day) : undefined;
    live = { card, at, heard, sound: HUB.jamSound(show, clip.k, at, { day }) };
    return live.sound;
  }

  // Play the length a button names from second `at` of the take, saying how it goes in `heard`: how it ended, as
  // HUB.jamSound's play has it, or 'stopped' for a press made since.
  async function hear(card, clip, button, at = clip.at, heard = part(card, 'heard')) {
    const mine = ++run, secs = Number(button.dataset.secs || button.dataset.try);
    settle();
    button.setAttribute('aria-pressed', 'true');
    const sound = soundOf(card, clip, at, heard);
    sound.open();
    say(heard, 'Getting the tape…');
    const out = await sound.play(secs, { started: () => say(heard, `Playing ${secs} second${secs === 1 ? '' : 's'}`) });
    if (mine !== run) return 'stopped';
    settle();
    say(heard, FAILED[out] || '');
    return out;
  }

  // A press on a length: a second one, while it plays or loads, stops it.
  function press(card, clip, button, at, heard = part(card, 'heard')) {
    if (button.getAttribute('aria-pressed') !== 'true') { hear(card, clip, button, at, heard); return; }
    run++;
    settle();
    live.sound.stop();
    say(heard, '');
  }

  // ---- marking it

  function marking(card) {
    const note = part(card, 'note'), save = part(card, 'save'), said = part(card, 'saved'), buttons = [...card.querySelectorAll('[data-verdict]')];
    if (!note) return;   // a locked day
    let verdict = card.dataset.marked, kept = { verdict, note: note.value }, queue = Promise.resolve();

    const show = () => {
      for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.verdict === verdict));
      save.hidden = note.value.trim() === kept.note.trim();
    };

    // Sends the mark as it stands. One at a time, so the last one made is the last one kept.
    function send() {
      queue = queue.then(async () => {
        const mark = { verdict, note: note.value };
        if (mark.verdict === kept.verdict && mark.note.trim() === kept.note.trim()) return;
        say(said, 'Saving…');
        try {
          await ask('/mark', { method: 'POST', keepalive: true, body: new URLSearchParams({ day: card.dataset.day, take: card.dataset.take, start: card.dataset.start, ...mark }) });
          kept = mark;
          say(said, 'Saved');
        } catch (e) {
          if (verdict === mark.verdict) verdict = kept.verdict;
          say(said, `Not saved: ${e.message}.`);
        }
        show();
      });
    }

    for (const b of buttons) b.addEventListener('click', () => { verdict = verdict === b.dataset.verdict ? '' : b.dataset.verdict; show(); send(); });
    note.addEventListener('input', () => { say(said, ''); show(); });
    note.addEventListener('change', send);
    save.addEventListener('click', send);
    show();
  }

  // ---- the answer, for one day at a time

  const answerOf = (card) => ask(`/answer?${new URLSearchParams({ day: card.dataset.day, take: card.dataset.take })}`);

  function answering(card) {
    const button = part(card, 'answer'), told = part(card, 'told');
    if (!button) return;
    let asked = false;
    button.addEventListener('click', async () => {
      if (!told.hidden) { told.hidden = true; button.textContent = 'Show the answer'; return; }
      if (!asked) {
        button.disabled = true;
        try {
          const { song, night, clip } = await answerOf(card);
          told.replaceChildren(HUB.el('b', { text: song }), HUB.el('span', { text: night }), clip ? HUB.el('small', { text: clip }) : '');
          asked = true;
        } catch (e) {
          told.textContent = `No answer: ${e.message}.`;
        }
        button.disabled = false;
      }
      told.hidden = false;
      button.textContent = asked ? 'Hide the answer' : 'Close';
    });
  }

  // ---- copying the marks

  // A card's marks as lines of text, from what is on it: the day's number, then the verdict and the note as the page words
  // them, and the start picked for it. The answer is never read, so a song or a night is in it only if a note says one.
  function marksOn(card) {
    const day = `#${card.dataset.day}`, flat = (text) => text.replace(/\s+/g, ' ').trim();
    const note = part(card, 'note'), pressed = card.querySelector('[data-verdict][aria-pressed="true"]'), typed = note ? flat(note.value) : '';
    const now = pressed || typed ? [[pressed ? pressed.textContent : 'No mark', typed].filter(Boolean).join(': ')] : [];
    const picked = part(card, 'picked')?.dataset.copiedAs;
    const held = [...card.querySelectorAll('[data-held]')].map((el) => flat(el.textContent));   // a locked day's, and those for an earlier clip or a jam since dropped
    const lines = (texts) => texts.map((text) => `${day}: ${text}`);
    return { marks: lines([...now, ...held]), picks: lines(picked ? [picked] : []) };
  }

  function copying() {
    const [button, said, box] = ['copy', 'copied', 'copy-text'].map((name) => part(document, name));
    button.addEventListener('click', async () => {
      const found = cards.map(marksOn), lines = found.flatMap(({ marks, picks }) => [...marks, ...picks]);
      const counted = [['mark', found.flatMap((f) => f.marks).length], ['pick', found.flatMap((f) => f.picks).length]].filter(([, n]) => n);
      box.hidden = true;
      if (!lines.length) return say(said, 'There are no marks or picks on this page yet.');
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        return say(said, `Copied ${counted.map(([what, n]) => `${n} ${what}${n === 1 ? '' : 's'}`).join(' and ')}.`);
      } catch (e) {
        box.value = lines.join('\n');
        box.hidden = false;
        box.select();
        return say(said, 'This browser would not copy them. Copy them from the box.');
      }
    });
  }

  // ---- the page opens

  async function begin() {
    let clips;
    try {
      clips = new Map((await ask(`/clips?days=${root.dataset.days}`)).map((c) => [c.day, c]));
    } catch (e) {
      return cards.forEach((card) => say(part(card, 'heard'), `No clips: ${e.message}.`));
    }
    for (const card of cards) {
      const clip = clips.get(Number(card.dataset.day)), buttons = [...card.querySelectorAll('[data-secs]')];
      if (!buttons.length) continue;
      if (!clip || clip.take !== card.dataset.take || String(clip.at) !== card.dataset.start) { say(part(card, 'heard'), 'This day has changed since the page opened. Reload it.'); continue; }
      for (const b of buttons) {
        b.disabled = false;
        b.addEventListener('click', () => press(card, clip, b));
      }
      if (part(card, 'pick')) HUB.jamPicker(card, clip, { ask, answer: () => answerOf(card), hear: (...how) => hear(card, clip, ...how), press: (...how) => press(card, clip, ...how) });
    }
    return undefined;
  }

  for (const card of cards) { marking(card); answering(card); }
  copying();
  begin();
})();
