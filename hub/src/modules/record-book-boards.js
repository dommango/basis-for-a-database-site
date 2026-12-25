// The boards the Record book ranks, and the one line each of them says about itself. The view
// beside this file draws them; the rankings come from ctx.derived.records.
//
// A board is:
//   id      its name in the picker's value
//   label   the picker's option
//   note    (ctx, opt) => one line on what is being ranked and what it cannot show
//   rows    (ctx, opt) => the ranking, best first
//   row     (x, ctx) => { lead, sub, value, show, k }, one row's four columns and the night it opens
//   option  optional [off, on] labels for a two-way switch; `opt` is true when the second is on
//   find    optional placeholder for a box that filters on the lead column
(function () {
  const { fmt, mmss, hm } = HUB;
  const at = (s) => [s.venue.name, s.venue.city].filter(Boolean).join(', ');
  const title = (ctx, song) => ctx.data.songs[song].title;
  const songs = (n) => `${fmt(n)} song${n === 1 ? '' : 's'}`;
  const take = (x, ctx) => ({ lead: title(ctx, x.song),
    sub: `${x.show.date} · ${at(x.show)}${x.allTimer ? ' · all-timer' : ''}${x.relisten ? ` · ${HUB.FROM_RELISTEN}` : ''}`,
    value: mmss(x.secs), show: x.show, k: x.k, relisten: x.relisten });
  const gap = (avg) => `${avg.toFixed(1)} avg gap`;
  // A whole night names no song: k -1 opens it with the playhead at rest.
  const night = (s, value) => ({ lead: s.date, sub: at(s), value, show: s, k: -1 });
  const timedNight = (s) => ({ ...night(s, hm(s.secs)), sub: at(s) + (s.relistenTimed ? ` · ${HUB.relistenCount(s.relistenTimed)}` : '') });
  const SOURCE = 'Lengths are discobiscuits.net\'s own; a row marked relisten.net is that tape\'s length, where the source gives none.';

  const BOARDS = [
    {
      id: 'versions',
      label: 'Longest versions',
      find: 'Find a song',
      note: (ctx) => {
        const c = ctx.derived.records.counts(), t = ctx.derived.timed();
        return `Each song's own longest version, longest first. ${fmt(c.versions)} songs have a take with a length, on ${fmt(t.shows)} nights, so these are the longest on tape rather than the longest ever played. ${SOURCE}`;
      },
      rows: (ctx) => ctx.derived.records.longestVersions(),
      row: take,
    },
    {
      id: 'takes',
      label: 'Longest takes',
      option: ['Everything', 'Songs only', 'All-timers'],
      note: (ctx, opt) => {
        const n = ctx.derived.records.longestTakes(opt).length;
        if (opt === 2) {
          const a = ctx.derived.allTimers();
          return `The ${fmt(n)} timed takes discobiscuits.net marks as all-timers, longest first, out of ${fmt(a.nights.reduce((x, s) => x + ctx.derived.allTimersIn(s), 0))} all-timers in all: a marked take with no length on tape cannot be ranked.`;
        }
        return opt
          ? `${fmt(n)} timed performances, longest first, with the open jams and the rock-opera scores taken out: these are songs. ${SOURCE}`
          : `Every one of the ${fmt(n)} performances with a length, longest first. A costume-night score or an hour of open playing outruns any song, so switch to songs only to rank the songs. ${SOURCE}`;
      },
      rows: (ctx, opt) => ctx.derived.records.longestTakes(opt),
      row: take,
    },
    {
      id: 'nights',
      label: 'Longest nights',
      note: (ctx) => {
        const c = ctx.derived.records.counts();
        return `The longest shows on tape, by how long they ran. Only the ${fmt(c.timedNights)} nights where every song has a length can be timed, so a night with one gap in its tape cannot appear here. ${SOURCE}`;
      },
      rows: (ctx) => ctx.derived.records.longestNights(),
      row: timedNight,
    },
    {
      id: 'most',
      label: 'Most songs in a night',
      note: (ctx) => `The nights with the most songs in them, counted across every set and encore, out of the ${fmt(ctx.derived.records.counts().nights)} shows the archive has a setlist for.`,
      rows: (ctx) => ctx.derived.records.mostSongs(),
      row: (s, ctx) => night(s, songs(ctx.derived.songsOf(s).length)),
    },
    {
      id: 'fewest',
      label: 'Fewest songs in a night',
      note: (ctx) => `The shortest complete setlists, fewest first. A setlist counts as complete when it holds two sets or more, so the ${fmt(ctx.derived.records.counts().complete)} nights here leave out the one- and two-song rows, which are partial setlists and not short shows.`,
      rows: (ctx) => ctx.derived.records.fewestSongs(),
      row: (s, ctx) => night(s, songs(ctx.derived.songsOf(s).length)),
    },
    {
      id: 'rarity',
      label: 'Rarest nights',
      note: (ctx) => {
        const r = ctx.derived.rarity();
        return `The nights with the rarest setlists, by the average gap of their songs: how many setlists, on average, since the band had last played each one. ${fmt(r.ranked.length)} counted nights with two sets or more and at least ${fmt(ctx.derived.RARITY_MIN)} songs played before can be scored. A song's first play has no gap and jams are left out.`;
      },
      rows: (ctx) => ctx.derived.rarity().ranked,
      row: (x, ctx) => ({ lead: x.show.date, sub: `${at(x.show)} · ${title(ctx, x.top)} back after ${fmt(x.longest)}`,
        value: gap(x.avg), show: x.show, k: x.k }),
    },
    {
      id: 'rooms',
      label: 'Deepest rooms',
      note: (ctx) => {
        const a = ctx.derived.allTimers();
        return `The rooms where the most nights hold an all-timer, by share of the counted nights with a setlist played there. Only the ${fmt(a.rooms.length)} rooms with ${fmt(ctx.derived.ROOM_MIN)} such nights or more are ranked, and only up to ${a.frontier ? a.frontier.date : 'the newest marked night'}, the newest night with an all-timer marked: later nights have not been charted yet.`;
      },
      rows: (ctx) => ctx.derived.allTimers().rooms,
      row: (x, ctx) => ({ lead: x.venue.name, sub: `${x.venue.city} · ${fmt(x.marked)} of ${fmt(x.shows)} nights${x.marked ? ` · most on ${x.best.date}` : ''}`,
        value: `${Math.round(100 * x.share)}%`, show: x.best, k: ctx.derived.allTimersIn(x.best) ? ctx.derived.songsOf(x.best).find((t) => t.allTimer).k : -1 }),
    },
    {
      id: 'runs',
      label: 'Longest unbroken runs',
      option: ['By songs', 'By the clock'],
      note: (ctx, opt) => {
        const c = ctx.derived.records.counts();
        return opt
          ? `The longest stretches with no stop, by the clock. Every song in the run needs a length, which leaves ${fmt(c.timedRuns)} runs that can be timed. ${SOURCE}`
          : 'The longest stretches the band played with no stop, most songs first. A run ends at a set break, because a segue never crosses one.';
      },
      rows: (ctx, opt) => ctx.derived.records.longestRuns(opt),
      row: (x, ctx) => ({
        lead: `${title(ctx, x.show.tracks[x.from].song)} > … > ${title(ctx, x.show.tracks[x.to].song)}`,
        sub: `${x.show.date} · ${ctx.data.setNames[x.set]} · ${at(x.show)}${x.whole && x.relisten ? ` · ${HUB.relistenCount(x.relisten)}` : ''}`,
        value: x.whole ? `${songs(x.n)} · ${hm(x.secs)}` : songs(x.n),
        show: x.show, k: x.from,
      }),
    },
    {
      id: 'sandwiches',
      label: 'Biggest sandwiches',
      note: (ctx) => {
        const c = ctx.derived.records.counts();
        return `A song that came back round inside one unbroken chain, ranked by how many songs it wrapped. ${fmt(c.nested)} of them, and a sandwich inside a sandwich counts as its own.`;
      },
      rows: (ctx) => ctx.derived.records.biggestSandwiches(),
      row: (x, ctx) => ({ lead: title(ctx, x.bread), sub: `${x.show.date} · ${ctx.data.setNames[x.set]} · ${at(x.show)}`,
        value: `${songs(x.fill)} inside`, show: x.show, k: x.from }),
    },
    {
      id: 'rarest',
      label: 'Rarest sandwiches',
      note: (ctx) => {
        const c = ctx.derived.records.counts();
        return `A strict sandwich is a song, one other song, then the same song again, all segued in one set: ${fmt(c.sandwiches)} of them across ${fmt(c.sandwichShows)} shows, from ${fmt(c.pairings)} pairings. These ${fmt(c.pairingsOnce)}, with a song rather than a jam as the bread, happened once, newest first.`;
      },
      rows: (ctx) => ctx.derived.records.rarestSandwiches(),
      row: (x, ctx) => ({ lead: `${title(ctx, x.bread)} > ${title(ctx, x.filling)} > ${title(ctx, x.bread)}`,
        sub: at(x.show), value: x.show.date, show: x.show, k: x.k }),
    },
    {
      id: 'debuts',
      label: 'Biggest debut nights',
      note: () => 'The nights that brought the most songs out for the first time. The archive is missing setlists, almost all of them from 1995 to 1998, so the earliest of these are first known debuts rather than certain ones.',
      rows: (ctx) => ctx.derived.records.debutNights(),
      row: (x, ctx) => ({ lead: x.show.date, sub: at(x.show),
        value: `${fmt(x.songs.length)} debut${x.songs.length === 1 ? '' : 's'}`, show: x.show, k: x.k }),
    },
    {
      id: 'oneoffs',
      label: 'One-offs',
      note: (ctx) => `${fmt(ctx.derived.records.counts().oneOffs)} songs the band played at one counted show only, newest first. A radio or studio session is not a counted show. Jams and other open playing are left off. A song played twice in that one night still counts as one show.`,
      rows: (ctx) => ctx.derived.records.oneOffs(),
      row: (x, ctx) => ({ lead: title(ctx, x.song), sub: at(x.show), value: x.show.date, show: x.show, k: x.k }),
    },
  ];

  HUB.recordBoards = Object.freeze(BOARDS.map((b) => Object.freeze(b)));
})();
