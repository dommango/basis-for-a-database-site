// The data dictionary: every word this site uses in its own way, in one place (#dictionary), linked from
// the top bar beside About the data and from the footer. A term with a button in a view reads the same
// words from core/glossary.js, and most figures are read from the code that applies them. The rest,
// such as a bust-out's 100 setlists, a scored night's two sets and the six Ardmore nights, are kept by hand.
(function () {
  const { el, fmt } = HUB;
  const G = HUB.GLOSSARY;

  // A term the views already explain, with more to say here if its button has no room for it.
  const shared = (key, more = '') => [G[key].label, [G[key].text, more].filter(Boolean).join(' ')];
  const list = (names) => `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

  function inASetlist() {
    return ['In a setlist', [
      shared('segue'),
      ['segued', 'On a night that is 60% segued, 60% of the songs segued into the next one.'],
      ['segues out of, segues into', 'Segues out of a song start there and segue into another song. Segue chains and Segue Network count them in times: every appearance in a setlist, not shows, so a song that comes back the same night counts again.'],
      ['orbit', 'On Segue Network, a picked song sits in the middle. The songs it segues into ride the solid orbits, nearer for more times. The songs that only segue into it sit on the dashed one, or on a phone in the list under the picture.'],
      ['segue pair', 'Two songs joined by a segue, in that order. A into B and B into A are two different pairs.'],
      ['unbroken run, or chain', 'Songs joined by segues, one after another, with no stop. It ends when the band stops or the set does.'],
      shared('reprise'),
      shared('sandwich'),
      ['opener, closer', `The first and the last song of a set. Segue chains and the games mean the first song of the whole night when they say opener. In Sixer Card, the closer is the last song of Night ${HUB.sixer.RUN.nights.length}, encore included.`],
      ['inverted', 'The band played the parts of the song in reverse order, usually in one go: the ending comes before the beginning.'],
      ['dyslexic', 'The band split the song up and played the pieces out of order, such as the ending first and the beginning later. Other songs or a set break usually come between, or the rest waits for another night.'],
      ['unfinished', 'The band left the song without its ending that night, and discobiscuits.net marks that play unfinished. Unfinished joins it to a later night only if the play there is linked back to it and marked ending only, or a setlist note says which night completed it. A song can also get its ending later the same night. Every other one is left unfinished, with no finish noted.'],
      ['beginning, middle or ending only', 'The band played just that part of the song.'],
      ['tease', 'A bit of one song played inside another. Teases also counts samples, jams on another song, intros, fake-outs (the band makes as if to start a song, then doesn’t) and lyric quotes (a line sung from another song).'],
      ['jam', 'Open playing that the setlist lists by itself, not as part of a song. It counts as one of the night’s songs, but never as a debut or a one-off.'],
      ['Drumz', 'A drum jam that a few setlists list by itself. It’s not a song: it isn’t counted with the night’s songs, and you’ll only find it on those nights’ own setlists.'],
      ['rock opera nights', 'Nights that discobiscuits.net marks as holding one of the band’s rock operas. The button on Every show goes by that mark, not by the songs on the setlist, and dims every other night.'],
    ]];
  }

  function howRare(ctx) {
    const d = ctx.derived;
    return ['How often, how rare', [
      ['counted show', 'A concert the band played for the public. Cancelled dates, radio and studio sessions, web streams and VIP soundchecks are in the archive but not in the show counts.'],
      ['gap', 'How many setlists the band played between two plays of a song. A night with no setlist in the archive doesn’t count toward it.'],
      shared('bust-out', `The games use a shorter wait, ${HUB.sixer.BUSTOUT_GAP} setlists, so more songs are worth bust-out points.`),
      ['longest dark', 'On Song timelines, the most whole calendar years in a row a song sat out before the band played it again, counted shows only. The longest wait comes first. If a song is still gone, the wait it’s on now doesn’t count.'],
      ['debut', 'The first setlist in the archive with that song on it. Many setlists from 1995 to 1998 are missing, so an early debut may not be the true first time.'],
      ['one-off', 'A song the band has played at one counted show and never again.'],
      ['setlist rarity', `How rare a night’s songs were: the gap before each song that night, averaged. Higher is rarer. Jams and first plays are left out. A night is scored only if it has two sets or more and at least ${fmt(d.RARITY_MIN)} songs the band had played before.`],
      ['typical night', 'The songs that opened and closed each set most often that year, and the one that turned up most in the encore.'],
    ]];
  }

  function jamsAndTapes(ctx) {
    const { votes, avg } = HUB.TOP_RATED, d = ctx.derived;
    return ['Jams, tapes and ratings', [
      ['all-timer', 'A version that discobiscuits.net marks as one of the greats on its jam chart. The newest shows may not be charted yet.'],
      ['deepest rooms', `The venues where the most nights hold an all-timer, as a share of the nights played there. It goes by counted shows with a setlist, up to the newest one with an all-timer marked, and a room needs ${fmt(d.ROOM_MIN)} of those or more to be ranked.`],
      ['hottest weekday', `The day of the week with the most all-timers a night: all of them played on that weekday, divided by its nights. It counts shows with a setlist, up to the newest one with an all-timer marked, and a weekday needs ${fmt(d.DAY_MIN)} nights or more.`],
      ['take, version', 'One playing of a song on one night. In the Record book, Longest takes ranks every one of them, and Longest versions gives each song only its longest.'],
      ['soundboard, audience, matrix', 'How a tape was made: straight off the mixing board, from mics in the crowd, or a mix of the two.'],
      shared('adjusted-rating'),
      ['top-rated show', `On Every show, a night with ${votes} votes or more that average ${avg} or better.`],
    ]];
  }

  function whoIsPlaying(ctx) {
    const d = ctx.derived, now = HUB.lineup.eras.at(-1).name;
    const notGuests = HUB.lineup.stretches.filter((s) => s.fillIns).map((s) => `${list(s.fillIns)} aren’t counted as guests at the ${s.name} shows.`);
    const era = (e) => `${e.name} (${e.drums}), ${e.name === now ? `since ${e.first}` : HUB.eraDates(e)}`;
    return ['Who’s playing', [
      ['drummer era', `The shows with one drummer in the band. Sammy → Allen is the stretch between two, with guests on drums. ${d.eras().map(era).join('; ')}.`],
      ...d.stretches().map((s) => [s.name, `The shows from ${HUB.eraDates(s)}, ${s.about}.`]),
      ['first time with Marlon', 'On It’s Good to Have You in the Band, the first night the band played a song with Marlon Lewis on drums. A take with a guest credited on drums doesn’t count, and neither do jams.'],
      ['still to come', 'A song the band played before Marlon and hasn’t played with him yet. It says nothing about what he has rehearsed, only what the setlists show.'],
      ['chance, still to come', 'On It’s Good to Have You in the Band, how likely a song is to get its first time with Marlon in the nights ahead: 1 in 10 is likelier than 1 in 100. It’s an estimate from how often the band played the song, how long it has been gone and how fast first times have been coming, and it changes after each show.'],
      ['sit-in, guest', ['A musician from outside the band who joined in for a song or more.', ...notGuests].join(' ')],
    ]];
  }

  function runsAndTours() {
    const { MIN_SHOWS, MAX_GAP } = HUB.tourLegs;
    return ['Runs and tours', [
      shared('run', 'A multi-night stand in Follow the Tour is the same thing, and the longest stand in one room is the run with the most shows. The list of stands there leaves out a run that starts before or ends after the dates you picked. In the games, a run is a stretch of nights with one board: Ardmore, then Portland, then Colorado.'),
      ['tour', `${MIN_SHOWS} shows or more with no more than ${MAX_GAP} days from one to the next. The archive doesn’t name tours, so each one goes by its dates.`],
    ]];
  }

  function pictures() {
    return ['The pictures', [
      ['show fingerprint', `One night as a disc. The ring is the setlist, clockwise from the top, and a gap is where the band stopped. Blue is an all-timer. The centre is setlist rarity, from grey (heavy rotation) to amber (long gone). Tap ${HUB.fingerprintCard.ASK} by a big one to see it explained.`],
      ['song fingerprint', 'One song as a disc. Each year gets a slice, with a longer bar for a year they played it more. A break in the ring is a new drummer. The centre is how often the song segued into the next one: the deeper the blue, the more often. Grey means it never has.'],
      ['look-alikes', 'Nights whose setlists read most alike, by the songs and segue pairs they share. Sharing something the band rarely plays counts for more. Nights like this one, on Dissect a show, goes by songs alone.'],
    ]];
  }

  function games() {
    const { PICKS, FIVE, CALL_POINTS, TIERS, WINDOW, BUSTOUT_GAP } = HUB.sixer, { OPENER_BONUS, ENCORE_BONUS } = HUB.sixerScore;
    const [staple, regular, rare, bustout] = TIERS, pct = (t) => `${Math.round(t.min * 100)}%`;
    const { LADDER, POINTS } = HUB.jamGame, secs = LADDER.map(String);
    return ['The games', [
      ['staple, regular, rarity', `On the Sixer Card, how often a song was played in the last ${WINDOW} setlists before Ardmore. A staple was on ${pct(staple)} of them or more (${staple.points} point), a regular on ${pct(regular)} or more (${regular.points}), a rarity on fewer (${rare.points}). A song gone ${BUSTOUT_GAP} setlists or more is a bust-out (${bustout.points}).`],
      ['likely song, long shot', `What a Tonight’s Five song is worth from Portland on. Each one shows its chance of being played on any one night, from how often and how lately the band has played it. A likely song earns ${HUB.fiveRuns.POINTS.least} or 3 points, a long shot up to ${HUB.fiveRuns.POINTS.most}. Played on a later night of the run, a pick earns half.`],
      ['lock', 'When picks close. After that nobody can change theirs, and everyone’s are shown.'],
      ['call', `A guess at what the band will play. Sixer Card also takes two calls on where a song lands: the first song of Night 1 and the last of Night 6, ${CALL_POINTS} points each, on top of your ${PICKS} songs. In Tonight’s Five, tag one of your ${FIVE} to open the night (${OPENER_BONUS} more points) and one for the encore (${ENCORE_BONUS} more).`],
      ['seconds', `In Call the Jam, how much of the tape you ask to hear: ${list(secs)}. Naming it in ${LADDER[0]} second scores ${POINTS[LADDER[0]]} points, and each longer listen scores one less.`],
      ['squares', 'Your Call the Jam result to share, one square per length. Green is named, red is a wrong name, white is a length you heard without naming it and black is one you didn’t need. That row starts with a music note. From 26 December a row with a moon has one square for the night: green is right, red is wrong and black is no night given. A flame counts your streak.'],
      ['white whale', 'In Bisco Cracked, the song you’ve never caught that you should have by now, going by how often the band played it in the years you saw them.'],
    ]];
  }

  function page(ctx) {
    const groups = [inASetlist(), howRare(ctx), jamsAndTapes(ctx), whoIsPlaying(ctx), runsAndTours(), pictures(), games()];
    return el('section', { class: 'about wrap', id: 'dictionary', 'aria-labelledby': 'dictionary-h', hidden: true }, [
      el('h1', { id: 'dictionary-h', tabindex: -1, text: 'Data dictionary' }),
      el('p', { class: 'about-credit', text: 'What the words on this site mean, and how each one is counted.' }),
      el('div', { class: 'about-groups' }, groups.map(([name, terms]) => el('section', { class: 'about-group' }, [
        el('h2', { class: 'label', text: name }),
        el('dl', {}, terms.flatMap(([term, text]) => [el('dt', { text: term }), el('dd', { text })])),
      ]))),
      el('p', { class: 'about-end' }, el('a', { class: 'link', href: '#', text: '← Home', onclick: HUB.hub.go('home') })),
    ]);
  }

  HUB.dictionary = Object.freeze({ page });
})();
