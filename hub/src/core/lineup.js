// Who was in the band, night by night, around each change of lineup. Each night's own lineup comes
// from discobiscuits.net's get_setlists data (data.json, decoded in core/data.js); this table, kept by
// hand, holds what that data cannot: the era boundaries, the Triscuits' bass players song by song,
// and the notes and sources for the nights of a change, plus the drums for a night the data gives no
// drummer. Every night names its source: the show's own page on discobiscuits.net (its lineup and
// show notes), or the press report that names who played.
//
// eras: the drummer eras, each from the first show its drummer played to the last. A null first or
// last means the era runs to the edge of the archive. A show belongs to the last era that starts on
// or before its date.
// stretches: marked stretches that overlap the eras without being one: the Triscuits, the 2000 shows
// without Marc Brownstein on bass, and the Mega-Biscuits, spring 2010, with Chris Michetti and Tom
// Hamilton on guitar while Jon's broken wrist healed. `role` names the stretch's own block in
// changes; `fillIns` are the players who filled the gap, so Guests leaves their nights inside the
// stretch out of its sit-in tally.
// changes: each change of lineup as its nights, in order. `who` is the drummer, or for the Triscuits
// whoever played bass, song by song, as the show page lists them. A Triscuits night also names who
// or what kept the beat, from the show page's footnotes, since Sammy sometimes moved to bass. A
// Mega-Biscuits night names who played guitar, its note what Jon did. A Duo night is a set by two of
// the band on their own, not a band show missing the rest.
(function () {
  const DBN = 'https://discobiscuits.net/shows/';
  const night = (date, who, note, source) => Object.freeze({ date, who, note, source });
  const MC505 = 'Sammy, and DJ Mauricio on a Roland MC-505 drum machine when Sammy plays bass';
  const tri = (date, who, drums, note, source) => Object.freeze({ date, who, drums, note, source });

  HUB.lineup = Object.freeze({
    eras: Object.freeze([
      Object.freeze({ name: 'Sammy era', drums: 'Sam Altman', first: null, last: '2005-08-27' }),
      Object.freeze({ name: 'Sammy → Allen', drums: 'guest drummers', first: '2005-09-13', last: '2005-11-19' }),
      Object.freeze({ name: 'Allen era', drums: 'Allen Aucoin', first: '2005-12-28', last: '2025-09-07' }),
      Object.freeze({ name: 'Marlon era', drums: 'Marlon Lewis', first: '2025-10-31', last: null }),
    ]),
    stretches: Object.freeze([
      Object.freeze({ name: 'Triscuits', role: 'Bass', first: '2000-03-11', last: '2000-07-12',
        about: 'without Marc Brownstein on bass' }),
      Object.freeze({ name: 'Mega-Biscuits', role: 'Guitar', first: '2010-03-19', last: '2010-05-08',
        about: 'with Chris Michetti and Tom Hamilton on guitar while Jon’s broken wrist healed',
        fillIns: Object.freeze(['Chris Michetti', 'Tom Hamilton']) }),
    ]),
    changes: Object.freeze([
      Object.freeze({ name: 'Sammy → Allen', role: 'Drums', nights: Object.freeze([
        night('2005-08-26', 'Sam Altman', 'Camp Bisco IV, night one.',
          DBN + '2005-08-26-skye-top-festival-grounds-van-etten-ny'),
        night('2005-08-27', 'Sam Altman', 'Camp Bisco IV, night two. Last show with Sammy on drums; “Salute to Sammy” is on the setlist.',
          DBN + '2005-08-27-skye-top-festival-grounds-van-etten-ny'),
        night('2005-09-13', 'Mike Greenfield, Joe Russo', 'Hurricane Katrina relief benefit. Greenfield to start and for the encore, Russo from partway through Svenghali. Sammy watched from the crowd.',
          'https://jambands.com/news/2005/09/14/charitable-biscuits/'),
        night('2005-11-18', 'Danny Riser, Shawn Hennessey, Brian Griffin', 'The Atlantic City Drum-Off, night one.',
          DBN + '2005-11-18-the-music-box-at-the-borgata-hotel-and-casino-atlantic-city-nj'),
        night('2005-11-19', 'Mike Greenfield, Jim Riordan, Allen Aucoin', 'The Atlantic City Drum-Off, night two. Allen took the second set, Confrontation included, and the encore.',
          DBN + '2005-11-19-the-music-box-at-the-borgata-hotel-and-casino-atlantic-city-nj'),
        night('2005-12-28', 'Allen Aucoin', 'New Year’s Run. First show with Allen on drums.',
          DBN + '2005-12-28-tower-theater-upper-darby-pa'),
        night('2005-12-29', 'Allen Aucoin', 'New Year’s Run.', DBN + '2005-12-29-tower-theater-upper-darby-pa'),
        night('2005-12-30', 'Allen Aucoin', 'New Year’s Run.', DBN + '2005-12-30-hammerstein-ballroom-new-york-ny'),
        night('2005-12-31', 'Allen Aucoin', 'New Year’s Run.', DBN + '2005-12-31-hammerstein-ballroom-new-york-ny'),
      ]) }),
      Object.freeze({ name: 'Allen → Marlon', role: 'Drums', nights: Object.freeze([
        night('2025-09-07', 'Allen Aucoin', 'Between the Trees tour closer. Last show with Allen on drums.',
          DBN + '2025-09-07-mishawaka-amphitheater-bellvue-co'),
        night('2025-10-31', 'Marlon Lewis', 'Hulaween. First show with Marlon on drums.',
          DBN + '2025-10-31-suwannee-music-park-live-oak-fl'),
        night('2025-11-01', 'Marlon Lewis', 'Hulaween late night, played as Tractorbeam.',
          DBN + '2025-11-01-suwannee-music-park-live-oak-fl'),
        night('2025-11-02', 'Marlon Lewis', 'First full headline show with Marlon.',
          'https://relix.com/news/detail/the-disco-biscuits-play-first-shows-with-marlon-b-lewis-at-suwannee-hulaween-and-brooklyn-bowl-nashville/'),
      ]) }),
      Object.freeze({ name: '2010 New Year’s Run, Allen out', role: 'Drums', nights: Object.freeze([
        night('2010-12-27', 'Mike Greenfield', 'Allen out: asthma attack on Christmas Day, hospitalized. He missed the last five shows of 2010.',
          'https://relix.com/news/detail/disco-biscuits-drummer-allen-aucoin-hospitalized-guests-to-sub-in-new-york'),
        night('2010-12-28', 'Adam Deitch, Darren Shearer', 'Allen out: asthma attack, hospitalized. Deitch on set one, Shearer on set two and the encore.',
          DBN + '2010-12-28-terminal-5-new-york-ny'),
        night('2010-12-29', 'Sam Altman', 'Allen out: asthma attack, hospitalized. Sammy back behind the kit for the night.',
          'https://relix.com/news/detail/disco-biscuits-drummer-allen-aucoin-hospitalized-guests-to-sub-in-new-york'),
        night('2010-12-30', 'Sam Altman, Johnny Rabb', 'Allen out: asthma attack, hospitalized. Sammy on drums, Johnny Rabb on Save the Robots, Air Song and Spacebirdmatingcall.',
          DBN + '2010-12-30-tower-theater-upper-darby-pa'),
        night('2010-12-31', 'Johnny Rabb, Sam Altman', 'Allen out: asthma attack, hospitalized. Rabb on set one, Sammy on sets two and three and the encore. Allen was back on 2011-01-13.',
          'https://jambands.com/news/2011/01/14/allen-aucoin-returns-with-the-biscuits/'),
      ]) }),
      Object.freeze({ name: 'Triscuits', role: 'Bass', nights: Object.freeze([
        night('1999-12-31', 'Marc Brownstein', 'Last show before Brownstein left in January 2000.',
          DBN + '1999-12-31-theater-of-the-living-arts-philadelphia-pa'),
        tri('2000-03-11', 'Sammy, Jon Gutwillig, Carol Wade', MC505, 'First show without Marc Brownstein.',
          DBN + '2000-03-11-wetlands-preserve-new-york-ny'),
        tri('2000-04-15', 'Sammy, Clayton Belknap', MC505, '', DBN + '2000-04-15-recher-theatre-towson-md'),
        tri('2000-04-21', 'Sammy, Bill Stites', MC505, '', DBN + '2000-04-21-middle-east-cambridge-ma'),
        tri('2000-04-22', 'Sammy', MC505, '', DBN + '2000-04-22-keene-state-college-keene-nh'),
        tri('2000-04-29', 'Jon Gutwillig, Sammy, Anthony Rogers-Wright', MC505, '', DBN + '2000-04-29-trocadero-philadelphia-pa'),
        tri('2000-05-13', 'Jon Gutwillig', 'Sammy', '', DBN + '2000-05-13-sandwich-high-school-auditorium-east-sandwich-ma'),
        tri('2000-05-19', 'Sammy, Jordan Crisman, Jon Gutwillig', MC505, '',
          DBN + '2000-05-19-zollman-s-pavilion-buffalo-creek-music-festival-lexington-va'),
        tri('2000-05-20', 'Jon Gutwillig, Rob Derhak, Sammy, Jordan Crisman', MC505, '',
          DBN + '2000-05-20-all-good-festival-buffalo-gap-camping-ground-capon-bridge-wv'),
        tri('2000-06-22', 'Les Claypool', 'Sammy', 'The Jammys.', DBN + '2000-06-22-irving-plaza-new-york-ny'),
        tri('2000-06-27', 'Jordan Crisman', 'Sammy', 'Crisman on bass the whole show.', DBN + '2000-06-27-the-roxy-new-york-ny'),
        tri('2000-07-12', 'Jordan Crisman, Marc Brownstein', 'Sammy', 'Before Helicopters the band announces Brownstein has rejoined; he plays the encore.',
          DBN + '2000-07-12-crowbar-state-college-pa'),
      ]) }),
      Object.freeze({ name: 'Mega-Biscuits', role: 'Guitar', nights: Object.freeze([
        night('2010-03-19', 'Chris Michetti, Joe Zarick', 'Jon out: he hurt his wrist after the Albany show the night before. Michetti got the call that day; Zarick on the last three songs.',
          'https://relix.com/news/detail/despite-injury-disco-biscuits-tour-to-continue-update/'),
        night('2010-03-21', 'Chris Michetti, Mike Carter, Sam Altman, Tom Hamilton', 'Jon out. Guitar passed from player to player, song by song.',
          DBN + '2010-03-21-brooklyn-bowl-brooklyn-ny'),
        night('2010-03-26', 'Chris Michetti, Tom Hamilton', 'Jon out. Both Miami shows.', DBN + '2010-03-26-bicentennial-park-miami-fl'),
        night('2010-04-14', 'Chris Michetti, Tom Hamilton', 'Jon back on MIDI keyboard and vocals, three weeks after wrist surgery.',
          'https://relix.com/news/detail/three-weeks-after-wrist-surgery-jon-gutwillig-performs-with-the-disco-biscu/'),
        ...[['2010-04-15', 'lincoln-theater-raleigh-nc'], ['2010-04-16', 'the-national-richmond-va'], ['2010-04-17', 'the-national-richmond-va'],
          ['2010-04-18', 'norva-theater-norfolk-va'], ['2010-04-20', '9-30-club-washington-dc'], ['2010-04-21', 'the-jefferson-theater-charlottesville-va'],
          ['2010-04-22', 'the-klein-memorial-auditorium-bridgeport-ct'], ['2010-04-23', 'the-f-m-kirby-center-wilkes-barre-pa'],
          ['2010-04-24', 'house-of-blues-atlantic-city-nj'], ['2010-04-25', 'webster-theater-hartford-ct']]
          .map(([date, place]) => night(date, 'Chris Michetti, Tom Hamilton', 'Jon on MIDI keyboard and vocals.', `${DBN}${date}-${place}`)),
        night('2010-05-07', 'Jon Gutwillig, Chris Michetti, Tom Hamilton', 'Jon back on guitar, with both fill-ins still in the lineup so he could ease back in.',
          'https://jambands.com/news/2010/05/03/more-mega-biscuits/'),
        night('2010-05-08', 'Jon Gutwillig, Chris Michetti, Tom Hamilton', 'Last night of the Mega-Biscuits line-up.',
          DBN + '2010-05-08-wellmont-theater-montclair-nj'),
      ]) }),
      Object.freeze({ name: 'Magner & Barber', role: 'Duo', nights: Object.freeze([
        night('1999-12-07', 'Aron Magner (piano), Jon Gutwillig (electric guitar)', '',
          'https://discobiscuits.net/shows/year/1999'),
      ]) }),
    ]),
  });
})();
