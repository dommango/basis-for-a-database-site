// Call the Jam's tile on the home screen, worded from the games kept in this browser and the reader's clock alone, so
// it asks no server for anything: a new game each day to someone who has never played, today's waiting with the streak
// it would carry on, or today's done with its score and the time to the next. Never a song or a night. core/home-games.js
// re-words it with the other live games' tiles while the home screen is on.
(function () {
  const DOES = 'Name the song from seconds of tape, daily.';
  const MINUTE = 60000;

  // "5h 12min", or "12min" in the last hour.
  function leftWords(ms) {
    const mins = Math.max(1, Math.ceil(ms / MINUTE)), hours = Math.floor(mins / 60);
    return `${hours ? `${hours}h ` : ''}${mins % 60}min`;
  }

  // The tile's two lines for a record of games (jamGame.readRecord) at a moment. A day begun and not finished is still up.
  function words(record, now) {
    const G = HUB.jamGame, day = G.dayNumber(now), g = G.game(record, day);
    if (G.over(g, day)) return Object.freeze({ badge: `Done · ${G.score(g, day)} of ${G.maxScore(day)}`, does: `Next jam in ${leftWords(HUB.jamDayEnd(day) - now.getTime())}` });
    if (!Object.keys(record.days).length) return Object.freeze({ badge: 'New game each day', does: DOES });
    const { streak } = G.stats(record, day);
    return Object.freeze({ badge: `Today’s is up${streak ? ` · streak ${streak}` : ''}`, does: DOES });
  }

  const now = () => words(HUB.jamGame.readRecord(HUB.storage.get('jam')), new Date());

  HUB.jamTile = Object.freeze({ DOES, words, now });
})();
