// Call the Jam's result, drawn once when the day is over: the tape's label, a cream card with the badge, the score,
// the song with its squares, the night and how close the call was, on a line of every night the song was played. Beside
// it are the whole jam, the squares to share, the way to the night, and the streak with the wait for the next jam
// (name-that-jam-week.js). The page is name-that-jam.js; scores, badges and the share text are name-that-jam-game.js's
// and how close a call came name-that-jam-nights.js's.
(function () {
  const { el, svg } = HUB;
  const SAID_MS = 4000;
  const WORDS = Object.freeze({ named: 'named', wrong: 'missed', heard: 'heard', unheard: 'not needed' });
  const WHOLE = 'Play the whole jam', HALT = 'Stop the tape';

  const row = (head, said, points) => [el('dt', { text: head }), el('dd', {}, said), el('dd', { class: 'num nj-got', text: points === null ? '' : `+${points}` })];

  function squares(g) {
    const G = HUB.jamGame, states = G.states(g);
    return el('span', { class: 'nj-grid', role: 'img', 'aria-label': G.LADDER.map((secs, i) => `${secs} s ${WORDS[states[i]]}`).join(', ') },
      states.map((s) => el('i', { class: `nj-${s}` })));
  }

  // Every night of the song on a line that also takes in the call, the tape marked above it and the call below.
  function line(nights, answer, pick) {
    const dates = [...nights, pick || answer].map((s) => s.date).sort(), first = dates[0], last = dates[dates.length - 1];
    const at = (date) => Date.parse(`${date}T00:00:00Z`), span = at(last) - at(first);
    const x = (s) => (span ? (100 * (at(s.date) - at(first))) / span : 50);
    const right = pick === answer;
    return el('div', { class: 'nj-line', role: 'img',
      'aria-label': `Every night of the song on a line, with ${right ? 'the tape, which you called,' : pick ? 'the tape and your call' : 'the tape'} marked` }, [
      el('div', { class: 'nj-axis' }, [
        svg('svg', { viewBox: '0 0 100 10', preserveAspectRatio: 'none' }, [svg('path', { d: nights.map((s) => `M${x(s).toFixed(2)} 0V10`).join('') })]),
        el('i', { class: 'nj-at-tape', style: `left:${x(answer).toFixed(2)}%` }),
        pick && !right ? el('i', { class: 'nj-at-call', style: `left:${x(pick).toFixed(2)}%` }) : null]),
      el('div', { class: 'nj-ends' }, [el('span', { text: first.slice(0, 4) }),
        el('span', {}, [el('i', { class: 'nj-at-tape' }), right ? 'the tape, and your call' : 'the tape', ...(pick && !right ? [el('i', { class: 'nj-at-call' }), 'your call'] : [])]),
        el('span', { text: last.slice(0, 4) })])]);
  }

  // The day's result. `answer` is the night the take is from, `nights` every night of its song and `tours` the band's
  // (HUB.toursOf); `showOf` finds a show by its key and `suffixOf` tells it from another on its date. `url` is the link
  // the share text ends on. A `past` jam, played for fun, has no streak and no wait for the next one beside it.
  function jamResult({ day, title, answer, nights, tours, showOf, suffixOf, url, past = false }) {
    const G = HUB.jamGame, { label, closeness } = HUB.jamNights;
    const read = (s) => label(s, suffixOf(s));
    const next = past ? null : HUB.jamNext();
    const card = el('section', { class: 'nj-card', tabindex: '-1', 'aria-label': 'Your result' });
    const whole = el('button', { type: 'button', class: 'btn nj-whole', text: WHOLE });
    const said = el('span', { class: 'nj-said', role: 'status' });
    const copy = el('pre', { class: 'nj-copy', hidden: true });
    const deckAt = el('div', { class: 'nj-deck-at' }), postAt = el('div', { class: 'nj-post-at' });
    const box = el('div', { class: 'nj-end', hidden: true }, [
      el('div', { class: 'nj-main' }, [card, el('div', { class: 'nj-go' }, [whole,
        el('button', { type: 'button', class: 'btn nj-share', text: 'Share your squares' }),
        el('button', { type: 'button', class: 'link nj-open', text: 'Open the night' }), said]), deckAt, copy, postAt]),
      next && next.el]);
    let timer = 0;

    function close(g, pick) {
      if (g.right) return 'You had the night.';
      return pick ? `You called ${read(pick)}. ${closeness(pick, answer, tours)}` : 'You gave no night.';
    }

    function draw(g) {
      const scored = G.rulesFor(day).nights, score = G.score(g, day), pick = g.night ? showOf(g.night) : null;
      card.replaceChildren(...[
        el('h2', { class: 'nj-badge-name', text: scored ? G.badge(score) : g.r === 'won' ? `Named in ${G.namedAt(g)} s` : 'Not this time' }),
        el('p', { class: 'num nj-badge-score', text: `${score} of ${G.maxScore(day)}` }),
        el('dl', {}, [
          ...row('Song', [el('b', { text: title }), ' ', squares(g)], G.points(g)),
          ...row('Night', read(answer), scored ? (g.right ? G.NIGHT_POINTS : 0) : null),
          ...(scored && g.right && g.r === 'won' ? row('Both', 'Song and night', G.COMBO_POINTS) : [])]),
        scored ? el('p', { class: 'nj-close', text: close(g, pick) }) : null,
        scored ? line(nights, answer, pick) : null].filter(Boolean));
    }

    // Draws the day's result the first time it is asked, and takes in the page's `deck`, which goes on saying what the
    // tape is doing, and its way onto the day's board (`post`, name-that-jam-board.js; none on a past jam). The result then stands: nothing about a finished day changes.
    function show(record, deck, post) {
      if (!box.hidden) return;
      const g = G.game(record, day);
      draw(g);
      copy.textContent = G.shareText(day, g, url, past ? 0 : G.stats(record, day).streak, past);
      deckAt.append(deck);
      if (post) postAt.append(post);
      if (next) next.show(record, day);
      box.hidden = false;
    }

    function sounding(on) {
      const text = on ? HALT : WHOLE;
      if (whole.textContent !== text) whole.textContent = text;
    }

    function say(text) {
      clearTimeout(timer);
      said.textContent = text;
      timer = setTimeout(() => { said.textContent = ''; }, SAID_MS);
    }

    // A phone opens its share sheet; a desk gets the squares on the clipboard. Either way the text is shown, so it can
    // be copied by hand where the browser refuses both.
    async function share() {
      const text = copy.textContent;
      copy.hidden = false;
      if (navigator.share && !HUB.env.finePointer) {
        try { await navigator.share({ text }); return; } catch (err) { if (err.name === 'AbortError') return; }
      }
      try {
        await navigator.clipboard.writeText(text);
        say('Squares copied.');
      } catch (err) {
        say('Copy the squares from the box.');
      }
    }

    function wire(on, { onWhole, onOpen }) {
      on(whole, 'click', onWhole);
      on(box, 'click', (e) => {
        if (e.target.closest('.nj-share')) share();
        else if (e.target.closest('.nj-open')) onOpen();
      });
    }

    return Object.freeze({ el: box, card, show, sounding, wire, focusWhole: () => whole.focus({ preventScroll: true }),
      close() { clearTimeout(timer); if (next) next.close(); } });
  }

  HUB.jamResult = jamResult;
})();
