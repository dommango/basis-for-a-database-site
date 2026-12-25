"""Export the hub's data.json (schema v2) from the discobiscuits.net archive.

Usage: python3 -I export.py [db.sqlite] [out.json]
Defaults: $BISCO_DB or ARCHIVE_DIR/db.sqlite, and dist/data.json beside this script.

ARCHIVE_DIR is $BISCO_ARCHIVE_DIR when set (a relative path is taken from the repository root,
whatever the working directory), a directory that holds the real db.sqlite, relisten-cache.json
and lma-cache.json, so the build can read an archive that is not committed; unset, it is the
committed ../archive. $BISCO_DB, $BISCO_RELISTEN and $BISCO_LMA
still override one file each.

Track lengths come from the archive's own setlist_tracks.duration_sec, discobiscuits.net's
figure. The relisten recordings in ARCHIVE_DIR/relisten-cache.json, which fetch_relisten.py
writes, still give each night its tape and fill in a length the archive lacks. Venue
coordinates come from ../archive/gazetteer.json, which fetch_gazetteer.py writes. The band's
announced dates the archive has no show for yet come from ../archive/upcoming.json, which
fetch_upcoming.py writes (see upcoming.py for when a date flips to played). This script
never goes to the network: with no cache it exports everything else and bakes no tape lengths,
and with no gazetteer it exports no coordinates and the Follow the Tour map stays empty.
"""
import collections
import gzip
import json
import os
import re
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# The export runs under python3 -I, which keeps the script's own directory off the import path.
sys.path.insert(0, HERE)

import gazetteer  # noqa: E402  (needs HERE on the path first)
import lma  # noqa: E402
import relisten  # noqa: E402
import tease_names  # noqa: E402
import teases  # noqa: E402
import upcoming  # noqa: E402

SETS = ["S1", "S2", "S3", "S4", "E1", "E2"]
BAND = ("Gutwillig", "Brownstein", "Magner", "Altman", "Friedman", "Disco Biscuits", "Zuniga",
        "Conspirator", "JM2", "Aucoin")

# Authors the archive credits a band-written song to that BAND's substring match still misses:
# a member's side project (Tractorbeam, Jamback, Fathead) or a jam the archive left uncredited.
# I Saw Ya Dancing, Positive, Fathead's Set, and the 8 blank-author titles (Costume Contest Jam,
# Dream Journal, Drumz, Matisyahu Jam, Price of Sand, Run Lola Run Jam, Simulations, unknown) are
# band originals, not covers.
ORIGINAL_AUTHOR_ALIASES = frozenset({"", "Tractorbeam", "Jamback", "Fathead"})

# A mashup title ("Tricycle x Like a Prayer"): half original, half cover, counted as neither.
# 13 titles as of this writing.
MASHUP_TITLE = re.compile(r" x ")

KINDS = ("cover", "original", "mashup")
SIZE_LIMIT = 1_000_000
ARCHIVE_DIR = os.path.join(HERE, "..", os.environ.get("BISCO_ARCHIVE_DIR") or "archive")
DB = os.environ.get("BISCO_DB", os.path.join(ARCHIVE_DIR, "db.sqlite"))
CACHE = os.environ.get("BISCO_RELISTEN", os.path.join(ARCHIVE_DIR, "relisten-cache.json"))
LMA = os.environ.get("BISCO_LMA", os.path.join(ARCHIVE_DIR, "lma-cache.json"))
GAZETTEER = os.environ.get("BISCO_GAZETTEER", os.path.join(HERE, "..", "archive", "gazetteer.json"))
UPCOMING = os.environ.get("BISCO_UPCOMING", os.path.join(HERE, "..", "archive", "upcoming.json"))
# What a build with no archive says instead of a sqlite traceback, since a clone of the public
# repository never has one.
NO_ARCHIVE = (
    "no archive at {path}: this copy of the repository has no real archive (a clone of the "
    "public repository never does). To work on the code, build from the invented one: "
    "npm run build:fixture. To build from a real archive, point BISCO_ARCHIVE_DIR at a folder "
    "that holds db.sqlite, relisten-cache.json and lma-cache.json. The deploy's Docker build "
    "clones one from the private data repo when BISCO_DATA_REPO_URL and BISCO_DATA_REPO_TOKEN "
    "are both set.")

# Shows dropped from the export because they are phantoms upstream, not duplicates dedupe() can
# catch: each key is a slug that holds another show's setlist under the wrong date. The archive's
# setlist facts stay a faithful copy of discobiscuits.net (sanitize_archive.py strips only lyrics,
# fan notes and fan jam reviews); the fix belongs here, at export time.
# Why a date the archive does not count is not a concert, as sanitize_archive.py keeps it in
# shows.status. The page reads the word from data.json's "reasons" by its place in this list.
REASONS = ["cancelled", "radio", "studio", "VIP"]

PHANTOM_SHOWS = {
    "2015-04-22-centennial-olympic-park-atlanta-ga":
        "2016-04-22 SweetWater 420 set filed under 2015 upstream",
}

# Shows left out of the export because nothing but discobiscuits.net's own show index says they
# happened: no setlist, tape, press, Phantasy Tour listing or nugs release. Each one is dropped
# everywhere a phantom is (counts, lists, Every show, lineups, guests), on purpose and only until
# more evidence turns up; the archive row stays untouched, so removing the entry here brings the
# show back. 2023-10-13 at Harpa, Reykjavik is listed "without Allen Aucoin on drums", with Marlon
# Lewis and no setlist; the band's only Harpa run was 2023-05-20 to 05-22 with Allen, October
# 2023 was a US run, and the press dates Marlon's first show to Hulaween, 2025-10-31.
UNCONFIRMED_SHOWS = {
    "2023-10-13-harpa-concert-hall-reykjavik":
        "listed only in discobiscuits.net's own index; no other source records the show",
}

# A night's show-level lineup that upstream's own track data contradicts, fixed here for the same
# reason as PHANTOM_SHOWS. Each key is a show slug, mapped to (upstream lineup, fixed lineup), each
# a tuple of (musician slug, instruments) in the source's order; the build fails if the archive's
# lineup for that night has changed, so a stale fix never overwrites a corrected one. 2011-01-21,
# Mayan Holidaze: upstream lists Ryan Stasik on bass in place of Marc Brownstein, but its track
# data marks Brownstein present on every song but the On Time encore, the one song Stasik sat in
# on, and the press reports that one sit-in only. Brownstein goes back in the lineup; Stasik stays
# a one-song guest on On Time from his own sit-in credit. The correction goes upstream through
# discobiscuits.net's contact form (CONTRIBUTING.md); drop the entry once the source is fixed.
LINEUP_FIXES = {
    "2011-01-21-mayan-holidaze-now-sapphire-resort-puerto-morelos-mexico": (
        (("jon-gutwillig", "guitar, vocals"), ("aron-magner", "keyboards, vocals"),
         ("allen-aucoin", "drums"), ("ryan-stasik", "bass")),
        (("jon-gutwillig", "guitar, vocals"), ("aron-magner", "keyboards, vocals"),
         ("marc-brownstein", "bass, vocals"), ("allen-aucoin", "drums")),
    ),
}

# A single setlist_tracks row whose song title is itself an upstream typo, the same reasoning as
# PHANTOM_SHOWS: the archive's setlist facts stay a faithful copy of discobiscuits.net, so the
# fix belongs here, at export time, never in the sqlite archive. The archive's song "Home" is
# LCD Soundsystem's (songs.author), debut 2015-07-18 with 7 plays; this one track is almost
# certainly Home Again (Marc Brownstein, debuted 2000-08-26), entered under the wrong title
# upstream. Each key is (show_slug, set_name, position), mapped to (upstream title, fixed title);
# the build fails if that row's upstream title has changed, so a stale fix never renames another
# song.
TRACK_TITLE_FIXES = {
    ("2000-12-28-the-silo-reading-pa", "S2", 4): ("Home", "Home Again"),
}

# Later-night finishes a setlist note at discobiscuits.net names but the source's own marks do not
# prove: the later play is not marked ending only, and the first pair is not linked either. The
# archive holds no note text, so each pair was read from the notes by hand and is kept here. A pair
# belongs only when the earlier play is marked unfinished and a note on either play says the song
# was completed on the other's night; "continues" is a weaker claim and does not count.
# Each is (finish, open), both ends (show_slug, set_name, position, upstream title); the build fails
# if either track has changed, so a stale entry never joins two other plays.
NOTED_FINISHES = (
    (("2003-04-12-webster-theater-hartford-ct", "E1", 2, "Magellan Reprise"),
     ("2003-04-10-revolution-hall-troy-ny", "S2", 7, "Magellan")),
    (("2002-05-05-music-midtown-atlanta-ga", "S1", 6, "Helicopters"),
     ("2002-05-03-tipitina-s-new-orleans-la", "S1", 3, "Helicopters")),
)

# The same for a finish later the same night: a play whose setlist note at discobiscuits.net says it
# completes that night's earlier one, though the source does not mark it ending only. Each is the
# finishing track, (show_slug, set_name, position, upstream title), and the page reads it as it reads
# the ending only mark, so an entry the source later marks itself changes nothing.
NOTED_ENDINGS = (
    ("2026-12-19-ardmore-music-hall-ardmore-pa", "S3", 7, "Spraypaint"),
)

# Songs rows the export leaves out by name, keyed by slug, for the one case songs_held() cannot
# see: a row whose title another row already carries, so the setlists keep it alive. Setlist tracks
# name their song by title, not slug, so the second row takes over that title's place in the export
# and leaves the real song with no plays. A row upstream stranded by retitling its only track needs
# no entry: songs_held() drops any row whose title no exported setlist uses at all. Dropped the same
# way and for the same reason as PHANTOM_SHOWS: the archive row stays untouched, so removing an
# entry here brings the song back.
# home-2 is Marc Brownstein's "Home", which upstream created on 2026-12-20 and gave one play,
# the 2000-12-28 Silo track it took off LCD Soundsystem's "Home" — the same upstream typo
# TRACK_TITLE_FIXES reads as Home Again (Brownstein's own song, under its full title). With that
# track reassigned the row holds nothing, and its title collides with the song it was split from.
PHANTOM_SONGS = {
    "home-2": "upstream's second \"Home\" for the 2000-12-28 Silo track, exported as Home Again",
}


# Curly quote marks the archive mixes into a few song titles, read as the straight ' that most
# of its titles use (Can’t Decide beside It's Easy Mmmkay?). Applied to the title the page shows
# only; the archive keeps upstream's spelling, and tracks still join songs on it.
TITLE_QUOTES = str.maketrans({"\u2018": "'", "\u2019": "'"})


def tidy_title(title):
    """A song title as the page shows it: straight quote marks, no stray outer spaces."""
    return title.translate(TITLE_QUOTES).strip()


def slugify(text):
    """discobiscuits.net's slug rule, which the page repeats (siteSlug in hub/src/core/data.js):
    lower case, each run of anything but a-z and 0-9 one hyphen, none at either end."""
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def page_slugs(con, shows, show_list, venues, title_ix):
    """The discobiscuits.net slugs the page cannot rebuild from what it already shows.

    The page links each show and song to its discobiscuits.net page, building the slug with
    slugify from the date, venue, city and state it shows, or the song title. Most match; the rest
    (a venue renamed after its first show, a second show on a date, a song filed under an older
    title) ship here as [index, slug], so the link always lands on the slug the archive holds.
    """
    shows_out = []
    for i, (s, row) in enumerate(zip(shows, show_list, strict=True)):
        name, city, state = venues[row[1]]
        if s["slug"] != slugify(" ".join([s["date"], name, city, state])):
            own = s["date"] + "-"
            shows_out.append([i, s["slug"][len(own):] if s["slug"].startswith(own) else s["slug"]])
    songs_out = sorted([title_ix[r["title"]], r["slug"]]
                       for r in songs_held(con, title_ix)
                       if r["slug"] != slugify(tidy_title(r["title"])))
    return {"shows": shows_out, "songs": songs_out}


def pack(song_ix, set_ix, segue):
    return song_ix * 16 + set_ix * 2 + int(segue)


def unpack(n):
    return n >> 4, (n >> 1) & 7, n & 1


# Venue slugs the archive stores under more than one row for the same physical venue, each mapped
# to the slug the export files that room under. Keying venues on venue_slug merges a pair that
# already shares one and differs only by name capitalization; this map handles the rooms whose
# slug differs too. Most entries are upstream's own slug migration, which it has only half
# applied: on 2026-12-20 discobiscuits.net gave several rooms a new slug (city and state
# appended, or the "the-" dropped) and moved some of that room's shows onto it, leaving the rest
# behind. Each of those entries maps the slug upstream is moving away from to the one it is moving
# to, so the room exports as one venue however far the migration has got; an entry upstream has
# finished with merges nothing and can go.
VENUE_SLUG_ALIASES = {
    # Charlottesville VA: 1 show vs jefferson-theater's 4
    "the-jefferson-theater": "jefferson-theater",
    # Concord NH: the 2026-10-28 show moved, 2010-02-21 stayed behind
    "capitol-center-for-the-arts": "capitol-center-for-the-arts-concord-nh",
    # South Burlington VT: 23 of Higher Ground's 27 shows moved
    "the-new-higher-ground": "higher-ground",
    # Cleveland OH: 1 of the House of Blues' 5 shows moved
    "house-of-blues-cleveland": "house-of-blues-cleveland-oh",
    # New Orleans LA: 1 of the House of Blues' 2 shows moved
    "house-of-blues-new-orleans": "house-of-blues-new-orleans-la",
    # New York NY: 1 of Webster Hall's 2 shows moved
    "webster-hall-new-york": "webster-hall",
}


def venue_key(s):
    return VENUE_SLUG_ALIASES.get(s["venue_slug"], s["venue_slug"])


def ordered_tracks(tracks, slug):
    return sorted(tracks[slug], key=lambda t: (SETS.index(t["set_name"]), t["position"]))


def setlist_key(tr):
    """What makes a setlist itself: the songs, in order, with their set and segue."""
    return tuple((t["song_title"], t["set_name"], t["segue"] == ">") for t in tr)


def dedupe(shows, tracks):
    """Drop a row that repeats a show the archive already holds: same date, venue and setlist.

    The archive's setlist recovery step stored 2025-10-31 at Suwannee Music Park twice, under
    two slugs, and both rows count. Of an identical pair the better-documented row is kept, the
    one with more fan ratings. Rows with no setlist are never merged: an empty setlist says
    nothing about whether two dates are the same show.
    """
    keep = {}
    for i, s in enumerate(shows):
        tr = ordered_tracks(tracks, s["slug"])
        key = (s["date"], venue_key(s), setlist_key(tr)) if tr else (i,)
        held = keep.get(key)
        if held is None or (s["ratings_count"] or 0) > (shows[held]["ratings_count"] or 0):
            keep[key] = i
    kept = set(keep.values())
    return [s for i, s in enumerate(shows) if i in kept]


def load_tracks(con):
    tracks = collections.defaultdict(list)
    for t in con.execute("select * from setlist_tracks"):
        key = (t["show_slug"], t["set_name"], t["position"])
        if key not in TRACK_TITLE_FIXES:
            tracks[t["show_slug"]].append(t)
            continue
        upstream, fixed = TRACK_TITLE_FIXES[key]
        if t["song_title"] != upstream:
            sys.exit(
                f"TRACK_TITLE_FIXES {key}: archive title is {t['song_title']!r}, "
                f"expected {upstream!r}"
            )
        tracks[t["show_slug"]].append({**dict(t), "song_title": fixed})
    return tracks


def kept_shows(con, tracks):
    """Shows after dropping phantoms and unconfirmed shows and deduping — what every exported
    count must agree with."""
    shows = con.execute(
        "select * from shows order by date, coalesce(day_order, 0), slug").fetchall()
    shows = [s for s in shows if s["slug"] not in PHANTOM_SHOWS
             and s["slug"] not in UNCONFIRMED_SHOWS]
    return dedupe(shows, tracks)


def counts_block(con, kept):
    """The three numbers the About page cannot generate from data.json: how many dates
    discobiscuits.net lists before the phantom, the unconfirmed show and the duplicate are
    dropped, and how that gap between the archive and the page's own count splits between
    cancelled shows and shows that were never public concerts (radio, studio, streams, VIP sets)."""
    rows = con.execute("select count(*) from shows").fetchone()[0]
    cancelled = sum(1 for s in kept if s["status"] == "cancelled")
    other = sum(1 for s in kept if not s["count_for_stats"] and s["status"] != "cancelled")
    return {"rows": rows, "cancelled": cancelled, "other": other}


def song_stats(shows, tracks):
    """Recompute times_played, debut and last_played from the exported setlists.

    Upstream's songs.times_played/debut/last_played are copied straight from discobiscuits.net
    and can disagree with the setlists the hub actually draws — they still count a phantom show
    the export drops, or miss a show the archive recovered after they were last refreshed. A
    song played more than once in one night still counts that night only once.

    times_played counts only shows with count_for_stats set, so radio and studio sessions are
    left out of it; debut and last_played still come from every exported setlist, so Alter
    Ego's debut is the 2007-12-20 Sirius Satellite Studios session.
    """
    dates = collections.defaultdict(list)
    played = collections.Counter()
    for s in shows:
        titles = {t["song_title"] for t in tracks[s["slug"]]}
        played.update(titles if s["count_for_stats"] else ())
        for title in titles:
            dates[title].append(s["date"])
    return {title: (played[title], min(d), max(d)) for title, d in dates.items()}


def songs_held(con, titles):
    """The archive's songs rows the export ships, given the titles its setlists use.

    Two rows are left out. One PHANTOM_SONGS names. The other is a row whose title no exported
    setlist uses: upstream renames a track by filing it under a new song and leaving the old row
    behind (2026-12-15's Improv Jam, retitled "'Sixer' Improv Jam" under a new slug), and the
    stranded row would otherwise ship with no plays, no debut and no last played. `titles` is any
    mapping keyed by the titles the export's setlists hold — song_stats()'s, or the title_ix
    song_rows() returns.
    """
    return [s for s in con.execute("select * from songs")
            if s["slug"] not in PHANTOM_SONGS and s["title"] in titles]


def song_rows(con, stats):
    songs = songs_held(con, stats)
    authors = sorted({s["author"] or "" for s in songs})
    author_ix = {a: i for i, a in enumerate(authors)}
    songs = sorted(songs, key=lambda s: (-stats[s["title"]][0], s["title"]))
    rows = []
    for s in songs:
        played, debut, last = stats[s["title"]]
        author = s["author"] or ""
        if MASHUP_TITLE.search(s["title"]):
            kind = KINDS.index("mashup")
        elif any(b in author for b in BAND) or author in ORIGINAL_AUTHOR_ALIASES:
            kind = KINDS.index("original")
        else:
            kind = KINDS.index("cover")
        rows.append([tidy_title(s["title"]), author_ix[s["author"] or ""], kind,
                     played, debut, last])
    return rows, authors, {s["title"]: i for i, s in enumerate(songs)}


def venue_display_names(shows):
    """One (name, city, state) per venue_key: the most common spelling among its shows, ties
    broken alphabetically so the choice is deterministic (Capitol Center For/for the Arts)."""
    counts = collections.defaultdict(collections.Counter)
    for s in shows:
        key = (s["venue_name"] or "", s["venue_city"] or "", s["venue_state"] or "")
        counts[venue_key(s)][key] += 1
    return {k: min(c.items(), key=lambda kv: (-kv[1], kv[0]))[0] for k, c in counts.items()}


def show_rows(shows, tracks, title_ix, con):
    display = venue_display_names(shows)
    venue_keys = sorted(display)
    venue_ix = {k: i for i, k in enumerate(venue_keys)}
    operas = [r["slug"] for r in con.execute("select slug from rock_operas order by slug")]

    rows, links, setlists = [], {}, []
    for i, s in enumerate(shows):
        tr = ordered_tracks(tracks, s["slug"])
        if tr:
            setlists.append((i, s["date"], [t["song_title"] for t in tr]))
        packed = [pack(title_ix[t["song_title"]], SETS.index(t["set_name"]), t["segue"] == ">")
                  for t in tr]
        opera = json.loads(s["rock_opera_slugs"] or "[]")
        url = s["relisten_url"] or ""
        canonical = "https://relisten.net/disco-biscuits/" + s["date"].replace("-", "/")
        on_relisten = int(url == canonical)
        if url and not on_relisten:
            links[str(i)] = url
        reason = REASONS.index(s["status"]) + 1 if s["status"] else 0
        flags = ((0 if s["count_for_stats"] else 1) | on_relisten << 1
                 | (operas.index(opera[0]) + 1 if opera else 0) << 2 | reason << 4)
        votes = s["ratings_count"] or 0
        avg = round(s["average_rating"], 2) if votes else 0
        calibrated = round(s["calibrated_rating"], 2) if votes and s["calibrated_rating"] else 0
        rows.append([s["date"], venue_ix[venue_key(s)], avg, votes, calibrated, flags, packed])
    return rows, [list(display[k]) for k in venue_keys], links, setlists


def length_rows(shows, tracks):
    """The source's own track lengths: [showIdx, seconds per setlist track] for each exported
    show with at least one, 0 for a track it gives no length. discobiscuits.net is the source of
    truth for a length; the page falls back to the relisten tape's only where this holds a 0.
    An archive from before the get_setlists import has no duration_sec column, and ships none."""
    rows = []
    for i, s in enumerate(shows):
        tr = ordered_tracks(tracks, s["slug"])
        if not tr or "duration_sec" not in tr[0].keys():  # noqa: SIM118 (sqlite3.Row)
            continue
        secs = [t["duration_sec"] or 0 for t in tr]
        if any(secs):
            rows.append([i, *secs])
    return rows


def all_timer_rows(shows, tracks):
    """The source's all-timer marks, the band's own jam chart: [showIdx, trackIdx, ...] for each
    exported show with at least one, tracks counted in the order the show's packed array holds
    them. A sparse list rather than another bit in the packed track, because only about one track
    in fifteen is marked and the rest would each pay for it. An archive from before the
    get_setlists import has no all_timer column, and ships no marks."""
    rows = []
    for i, s in enumerate(shows):
        marked = [k for k, t in enumerate(ordered_tracks(tracks, s["slug"]))
                  if "all_timer" in t.keys() and t["all_timer"]]  # noqa: SIM118 (sqlite3.Row)
        if marked:
            rows.append([i, *marked])
    return rows


GUESTS_SQL = """
    select s.show_slug, s.set_name, s.position, m.name, coalesce(s.instruments, '') as plays
    from sit_ins s join musicians m on m.slug = s.musician
    where not exists (select 1 from show_lineup l
                      where l.show_slug = s.show_slug and l.musician = s.musician)
       or exists (select 1 from sit_ins w where w.show_slug = s.show_slug
                  and w.musician = s.musician and w.set_name is null)
"""


def guest_rows(con, shows, tracks):
    """The source's sit-ins: (guest names, instruments, rows).

    Each row is [showIdx, guestIdx, playsIdx, trackIdx, ...].

    A row with no track index is a whole-show guest: one the source puts in the night's lineup
    as a guest rather than on any one song. A credit for a player who is in that night's own
    lineup any other way is left out: that is a band member on another instrument (the bassist
    on rap, the guitarist on bass), not a guest. Tracks are counted in the order the show's
    packed array holds them. An archive from before the get_setlists import has no sit_ins
    table, and ships no guests."""
    tables = {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")}
    if "sit_ins" not in tables:
        return [], [], []
    at = {s["slug"]: i for i, s in enumerate(shows)}
    place = {slug: {(t["set_name"], t["position"]): k
                    for k, t in enumerate(ordered_tracks(tracks, slug))} for slug in at}
    held = collections.defaultdict(set)
    for r in con.execute(GUESTS_SQL):
        if r["show_slug"] not in at:
            continue
        k = place[r["show_slug"]].get((r["set_name"], r["position"]))
        if r["set_name"] is not None and k is None:
            continue
        held[(at[r["show_slug"]], r["name"], r["plays"])].add(k)
    names = sorted({name for _, name, _ in held})
    plays = sorted({p for _, _, p in held})
    rows = sorted([i, names.index(name), plays.index(p), *sorted(k for k in ks if k is not None)]
                  for (i, name, p), ks in held.items())
    return names, plays, rows


def lineups_held(con):
    """Each night's lineup as [(name, instruments)] in the source's order, with LINEUP_FIXES
    applied. Exits if a fixed night's archive lineup is no longer the one the fix was written
    for."""
    held = collections.defaultdict(list)
    for r in con.execute("select l.show_slug, l.musician, m.name, "
                         "coalesce(l.instruments, '') as plays "
                         "from show_lineup l join musicians m on m.slug = l.musician "
                         "order by l.rowid"):
        held[r["show_slug"]].append((r["musician"], r["name"], r["plays"]))
    names = {r[0]: r[1] for r in con.execute("select slug, name from musicians")}
    for slug, (upstream, fixed) in LINEUP_FIXES.items():
        if slug not in held:
            continue
        found = tuple((m, p) for m, _, p in held[slug])
        if found != upstream:
            sys.exit(f"LINEUP_FIXES {slug}: archive lineup is {found!r}, expected {upstream!r}")
        held[slug] = [(m, names[m], p) for m, p in fixed]
    return {slug: [(name, p) for _, name, p in night] for slug, night in held.items()}


def lineup_rows(con, shows):
    """The source's lineup for each night: (players, instruments, lineups, runs).

    Each lineup is [playerIdx, instrumentsIdx, ...] in the source's own order; a run is
    [showIdx, lineupIdx] at each exported show whose lineup differs from the show before it, -1
    for a show the source gives no lineup. Runs rather than one index per show, because the
    lineup holds for years at a time. An archive from before the get_setlists import has no
    show_lineup table, and ships no lineups."""
    tables = {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")}
    if "show_lineup" not in tables:
        return [], [], [], []
    who = lineups_held(con)
    players = sorted({name for night in who.values() for name, _ in night})
    plays = sorted({p for night in who.values() for _, p in night})
    lineups, runs = [], []
    for i, s in enumerate(shows):
        night = [n for name, p in who.get(s["slug"], [])
                 for n in (players.index(name), plays.index(p))]
        if night and night not in lineups:
            lineups.append(night)
        at = lineups.index(night) if night else -1
        if not runs or runs[-1][1] != at:
            runs.append([i, at])
    return players, plays, lineups, runs


# The source's performance marks, one bit each in a flagged track's number (trackIdx * 64 + bits).
FLAGS = ("INVERTED", "DYSLEXIC", "UNFINISHED", "BEGINNING_ONLY", "MIDDLE_ONLY", "ENDING_ONLY")


def track_places(shows, tracks):
    """Each exported show's index, and each of its tracks' place in the show's packed array."""
    at = {s["slug"]: i for i, s in enumerate(shows)}
    place = {slug: {(t["set_name"], t["position"]): k
                    for k, t in enumerate(ordered_tracks(tracks, slug))} for slug in at}
    return at, place


def flag_rows(con, shows, tracks):
    """The source's performance marks: [showIdx, trackIdx * 64 + bits, ...] for each exported show
    with a marked track, bits from FLAGS (inverted, dyslexic, unfinished, beginning, middle or
    ending only). Sparse, like the all-timers: most tracks carry no mark. An archive from before
    the get_setlists import has no track_flags table, and ships no marks."""
    tables = {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")}
    if "track_flags" not in tables:
        return []
    at, place = track_places(shows, tracks)
    bits = collections.defaultdict(lambda: collections.defaultdict(int))
    for r in con.execute("select show_slug, set_name, position, flag from track_flags"):
        k = place.get(r["show_slug"], {}).get((r["set_name"], r["position"]))
        if k is not None and r["flag"] in FLAGS:
            bits[at[r["show_slug"]]][k] |= 1 << FLAGS.index(r["flag"])
    return [[i, *(k * 64 + b for k, b in sorted(marks.items()))]
            for i, marks in sorted(bits.items())]


def completion_rows(con, shows, tracks):
    """The source's completions: [showIdx, trackIdx, openShowIdx, openTrackIdx] for each play
    it links back to an earlier night's, both ends exported. A link alone is no finish; the page
    checks the marks on both plays (src/core/derived.js). An archive from before the
    get_setlists import has no completions table, and ships none."""
    tables = {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")}
    if "completions" not in tables:
        return []
    at, place = track_places(shows, tracks)
    rows = []
    for r in con.execute("select * from completions"):
        k = place.get(r["show_slug"], {}).get((r["set_name"], r["position"]))
        opened = (r["completed_set"], r["completed_position"])
        j = place.get(r["completed_show_slug"], {}).get(opened)
        if k is not None and j is not None:
            rows.append([at[r["show_slug"]], k, at[r["completed_show_slug"]], j])
    return sorted(rows)


def noted_place(name, track, at, place, tracks):
    """[showIdx, trackIdx] of one hand-kept track, failing the build if the archive holds another
    title there. name: the list it is kept in."""
    slug, set_name, position, title = track
    k = place[slug].get((set_name, position))
    found = None if k is None else ordered_tracks(tracks, slug)[k]["song_title"]
    if found != title:
        sys.exit(f"{name} {(slug, set_name, position)}: archive title is "
                 f"{found!r}, expected {title!r}")
    return [at[slug], k]


def noted_ending_rows(shows, tracks):
    """NOTED_ENDINGS as [showIdx, trackIdx], for the shows that are exported."""
    at, place = track_places(shows, tracks)
    return sorted(noted_place("NOTED_ENDINGS", track, at, place, tracks)
                  for track in NOTED_ENDINGS if track[0] in at)


def noted_finish_rows(shows, tracks):
    """NOTED_FINISHES in completion_rows' shape, for the pairs whose two shows are both exported.
    The page still checks that the earlier play is marked unfinished (src/core/derived.js)."""
    at, place = track_places(shows, tracks)
    rows = []
    for pair in NOTED_FINISHES:
        if any(slug not in at for slug, *_ in pair):
            continue
        rows.append([n for track in pair
                     for n in noted_place("NOTED_FINISHES", track, at, place, tracks)])
    return sorted(rows)


# The kinds of quote sanitize_archive.py keeps in the teases table, in the order data.json's
# "teaseKinds" names them; a tease row's kind is its place here.
TEASE_KINDS = ["tease", "sample", "jam", "fakeout", "intro", "lyrics"]


def teased_list(rows, slug_ix):
    """The songs quoted, one entry each: an archive song's index, or [title, artist] for anything
    else, its most common spelling and most common named artist. Spellings tease_names folds
    together are one entry."""
    spell = collections.defaultdict(collections.Counter)
    by = collections.defaultdict(collections.Counter)
    for r in rows:
        if r["song_slug"] not in slug_ix:
            key = tease_names.other_key(r["title"])
            spell[key][tidy_title(r["title"])] += 1
            by[key].update([r["artist"]] if r["artist"] else [])
    pick = lambda c: min(c.items(), key=lambda kv: (-kv[1], kv[0]))[0]  # noqa: E731
    others = {key: [pick(c), pick(by[key]) if by[key] else ""] for key, c in spell.items()}
    songs = sorted({slug_ix[r["song_slug"]] for r in rows if r["song_slug"] in slug_ix})
    names = sorted(others, key=lambda key: others[key])
    ix = {("song", s): n for n, s in enumerate(songs)}
    ix.update({key: len(songs) + n for n, key in enumerate(names)})
    return songs + [others[key] for key in names], ix


def tidy_teases(rows, slugs):
    """The teases table as it ships: two titles glued into one split apart, each spelling linked
    to the archive song it names (tease_names), the band's own segments credited to the band
    and the source's artist misspellings fixed.
    slugs: folded archive title -> song slug."""
    out = []
    for r in rows:
        for title in teases.split_glued(r["title"]):
            out.append({**dict(r), "title": title,
                        "artist": tease_names.artist(r["artist"], title),
                        "song_slug": r["song_slug"] if title == r["title"] and r["song_slug"]
                        else tease_names.song_of(title, slugs)})
    return out


def tease_rows(con, shows, tracks, title_ix):
    """The teases read out of the source's track annotations: (teased, rows).

    Each row is [showIdx, trackIdx * 8 + kind, teasedIdx, ...], one pair per tease on that show,
    kind from TEASE_KINDS and teasedIdx a place in teased_list. Only the parsed facts ship, never
    the annotation text, which sanitize_archive.py has already emptied. An archive from before
    the get_setlists import has no teases table, and ships no teases."""
    tables = {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")}
    if "teases" not in tables:
        return [], []
    at, place = track_places(shows, tracks)
    # Every songs row whose title the export ships, PHANTOM_SONGS included: a tease the source
    # linked to a dropped duplicate is a tease of the song that carries its title, and title_ix
    # sends it there. A row whose title ships nothing has no index to point at, so a tease of it
    # reads as another artist's song, by name.
    songs = [r for r in con.execute("select slug, title from songs") if r["title"] in title_ix]
    slug_ix = {r["slug"]: title_ix[r["title"]] for r in songs}
    slugs = {tease_names.fold(r["title"]): r["slug"] for r in songs}
    rows = [r for r in tidy_teases(con.execute("select * from teases"), slugs)
            if place.get(r["show_slug"], {}).get((r["set_name"], r["position"])) is not None
            and r["kind"] in TEASE_KINDS]
    teased, ix = teased_list(rows, slug_ix)
    held = collections.defaultdict(set)
    for r in rows:
        k = place[r["show_slug"]][(r["set_name"], r["position"])]
        t = ix[("song", slug_ix[r["song_slug"]])] if r["song_slug"] in slug_ix \
            else ix[tease_names.other_key(r["title"])]
        held[at[r["show_slug"]]].add((k * 8 + TEASE_KINDS.index(r["kind"]), t))
    return teased, [[i, *(n for pair in sorted(pairs) for n in pair)]
                    for i, pairs in sorted(held.items())]


def read_gazetteer(path):
    """The committed coordinates for the archive's cities, or nothing if the file is absent."""
    if not os.path.exists(path):
        print(f"no gazetteer at {path}: exporting without venue coordinates")
        return {}
    return gazetteer.read(path)


def read_cache(path):
    """The relisten recordings fetch_relisten.py cached, as {date: [{id, rating, tracks}]}."""
    if not os.path.exists(path):
        print(f"no relisten cache at {path}: exporting without tape lengths")
        return {}
    with open(path, encoding="utf-8") as fh:
        cache = json.load(fh)
    if cache.get("v") != 1:
        sys.exit(f"{path} is version {cache.get('v')}, not the expected 1")
    return {date: [{"id": i, "rating": rating, "tracks": tracks} for i, rating, tracks in sources]
            for date, sources in cache["shows"]}


def read_lma(path):
    """The Live Music Archive's tape facts fetch_lma.py cached, as lma.facts gives them."""
    if not os.path.exists(path):
        print(f"no Live Music Archive cache at {path}: exporting without tape facts")
        return {}, {}
    with open(path, encoding="utf-8") as fh:
        cache = json.load(fh)
    if cache.get("v") != 1:
        sys.exit(f"{path} is version {cache.get('v')}, not the expected 1")
    return lma.facts(cache["items"])


def tape_facts(rows, show_dates, lma_facts):
    """The audio rows with each night's Live Music Archive facts on the end, and the tapers.

    A row gains [kinds, taperIdx...]: kinds ORs lma.SOUNDBOARD, AUDIENCE and MATRIX over the
    date's tapes, and the indexes point into the tapers list this returns. A row whose date the
    archive has no tape of is left as it was. The facts ride on the audio rows because nearly
    every night the Live Music Archive has a tape of is a night relisten streams, and a separate
    table would spend a show index and its brackets again on each.
    """
    by_date, names = lma_facts
    held = [by_date.get(show_dates[row[0]]) for row in rows]
    tapers, at = lma.taper_index((h[1] for h in held if h), names)
    out = [row + [h[0], *(at[key] for key in h[1])] if h else row
           for row, h in zip(rows, held, strict=True)]
    return out, tapers


def best_rating(sources):
    """The highest relisten rating among a date's recordings, to one decimal; 0 when none is rated.

    relisten rates on a 10-point scale, from few reviews, so a lone 10 is common: the page shows
    the number as relisten has it and leaves the judging to the reader.
    """
    best = max((s["rating"] or 0 for s in sources), default=0)
    best = round(best, 1)
    return int(best) if best == int(best) else best


def audio_rows(cache, setlists):
    """Rows and the count of timed tracks.

    A row is one show with a recording:
    [showIdx, recordingId, [seconds per setlist track], tapes, bestRating].
    tapes is how many recordings relisten holds of the show and bestRating the best of their
    ratings (see best_rating). relisten files a double date's early and late tapes under one date,
    so relisten.tapes_by_show shares them out by setlist.

    Lengths are baked in here, once, so the page needs no network to show them. The recording's
    id travels with them, so pressing Play streams the same tape the lengths were read off.
    An unmatched track keeps a 0: the page shows no length rather than a guessed one. A night
    whose tape cannot be timed keeps its row with every length 0, so Play still streams it.
    """
    by_date = collections.defaultdict(list)
    for i, date, titles in setlists:
        by_date[date].append((i, titles))
    rows, matched = [], 0
    for date, shows in sorted(by_date.items()):
        sources = cache.get(date)
        if not sources:
            continue
        taken = relisten.assign(shows, sources)
        chosen = {i: source for i, (source, _secs) in taken.items()}
        held = relisten.tapes_by_show(shows, sources, chosen)
        for i, (source, secs) in taken.items():
            matched += sum(1 for s in secs if s)
            rows.append([i, source["id"], secs, len(held[i]), best_rating(held[i])])
    rows.sort()
    return rows, matched


# What the source's per-track facts (import_setlists.py) must look like once they are in the
# archive. A row that breaks one means the source changed shape, or sanitize_archive.py was not
# run, and the build stops rather than ship it.
SOURCE_FACT_CHECKS = (
    ("setlist_tracks", "annotation text sanitize_archive.py has not emptied",
     "annotations is not null"),
    ("setlist_tracks", "an all-timer mark that is not 0 or 1", "all_timer not in (0, 1)"),
    ("setlist_tracks", "a duration that is not a whole number of seconds",
     "duration_sec is not null and (typeof(duration_sec) != 'integer' or duration_sec <= 0)"),
    ("track_flags", "a flag that is not an upper-case word",
     "flag = '' or flag glob '*[^A-Z_]*' or flag glob '_*'"),
    ("completions", "a completed track with no position",
     "typeof(completed_position) != 'integer' or completed_position <= 0"),
)


def check_source_facts(con):
    columns = {r[1] for r in con.execute("pragma table_info(setlist_tracks)")}
    tables = {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")}
    for table, what, bad in SOURCE_FACT_CHECKS:
        if table not in tables or (table == "setlist_tracks" and "annotations" not in columns):
            continue
        n = con.execute(f"select count(*) from {table} where {bad}").fetchone()[0]
        if n:
            sys.exit(f"archive {table}: {n:,d} rows with {what}")


def build(db_path):
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    check_source_facts(con)
    tracks = load_tracks(con)
    kept = kept_shows(con, tracks)
    songs, authors, title_ix = song_rows(con, song_stats(kept, tracks))
    shows, venues, links, setlists = show_rows(kept, tracks, title_ix, con)
    audio, timed = audio_rows(read_cache(CACHE), setlists)
    audio, tapers = tape_facts(audio, [r[0] for r in shows], read_lma(LMA))
    points, venue_place = gazetteer.place_ix(venues, read_gazetteer(GAZETTEER))
    lengths = length_rows(kept, tracks)
    all_timers = all_timer_rows(kept, tracks)
    guests, plays, sit_ins = guest_rows(con, kept, tracks)
    flags = flag_rows(con, kept, tracks)
    completions = completion_rows(con, kept, tracks)
    players, instruments, lineups, lineup_runs = lineup_rows(con, kept)
    teased, teases = tease_rows(con, kept, tracks, title_ix)
    built = con.execute("select value from meta where key='build_date'").fetchone()[0][:10]
    return {
        "v": 2, "built": built,
        "check": {"shows": len(shows), "tracks": sum(len(r[6]) for r in shows),
                  "segues": sum(n & 1 for r in shows for n in r[6]), "songs": len(songs),
                  "timed": timed, "lengths": sum(1 for r in lengths for x in r[1:] if x),
                  "allTimers": sum(len(r) - 1 for r in all_timers),
                  "sitIns": sum(max(1, len(r) - 3) for r in sit_ins),
                  "flags": sum(bin(n % 64).count("1") for r in flags for n in r[1:]),
                  "completions": len(completions),
                  "lineupRuns": len(lineup_runs),
                  "teases": sum((len(r) - 1) // 2 for r in teases)},
        "counts": counts_block(con, kept),
        "authors": authors, "kinds": list(KINDS), "songs": songs, "venues": venues,
        "operas": [[r["slug"], r["name"], r["short_name"]]
                   for r in con.execute("select * from rock_operas order by slug")],
        "reasons": REASONS, "shows": shows, "links": links, "audio": audio,
        "lengths": lengths, "allTimers": all_timers,
        "guests": guests, "plays": plays, "sitIns": sit_ins,
        "flags": flags, "completions": completions,
        "notedFinishes": noted_finish_rows(kept, tracks),
        "notedEndings": noted_ending_rows(kept, tracks),
        "players": players, "instruments": instruments,
        "lineups": lineups, "lineupRuns": lineup_runs,
        "teaseKinds": TEASE_KINDS, "teased": teased, "teases": teases,
        "tapers": tapers,
        "points": points, "venuePlace": venue_place,
        "pages": page_slugs(con, kept, shows, venues, title_ix),
        "upcoming": upcoming.unplayed(upcoming.read(UPCOMING), [
            (s["date"], s["venue_name"], s["venue_city"], s["venue_state"]) for s in kept]),
    }


def compact(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def serialize(data):
    """One record per line for the big arrays, so diffs stay readable."""
    parts = []
    for key, value in data.items():
        if isinstance(value, list) and value and isinstance(value[0], list):
            body = ",\n".join(compact(r) for r in value)
            parts.append(f"{compact(key)}:[\n{body}\n]")
        else:
            parts.append(f"{compact(key)}:{compact(value)}")
    return ("{\n" + ",\n".join(parts) + "\n}\n").encode("utf-8")


def main(argv):
    db = argv[1] if len(argv) > 1 else DB
    out = argv[2] if len(argv) > 2 else os.path.join(HERE, "dist", "data.json")
    if not os.path.isfile(db):
        sys.exit(NO_ARCHIVE.format(path=os.path.normpath(db)))
    data = build(db)
    raw = serialize(data)
    for key, value in data.items():
        print(f"{key:8s} {len(compact(value).encode('utf-8')):>8,d} bytes")
    print(f"total    {len(raw):>8,d} bytes raw, {len(gzip.compress(raw, 9)):,d} gzip")
    print("check", data["check"])
    timed, tracks = data["check"]["timed"], data["check"]["tracks"]
    taped = sum(len(row[2]) for row in data["audio"])
    own = data["check"]["lengths"]
    print(f"source   {own:,d} of {tracks:,d} archive tracks have the source's own length "
          f"({own / tracks:.1%})")
    if taped:
        nights = len(data["audio"])
        print(f"tapes    {timed:,d} of {taped:,d} tracks matched on the {nights:,d} nights "
              f"relisten has a recording of ({timed / taped:.1%})")
    else:
        print("tapes    no relisten recording was matched")
    if len(raw) > SIZE_LIMIT:
        sys.exit(f"data.json is {len(raw):,d} bytes, over the {SIZE_LIMIT:,d} byte limit")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "wb") as fh:
        fh.write(raw)


if __name__ == "__main__":
    main(sys.argv)
