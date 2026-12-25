"""Tests for export.py. Run: python3 -m unittest test_export (from this directory)."""
import collections
import contextlib
import io
import json
import os
import tempfile
import unittest
from unittest import mock

import archive_totals
import export
import gazetteer
import relisten
import tease_names

DB = export.DB
_built = []


def baked(titles, tape):
    """What assign gives a one-show night with one recording: (recording id, lengths)."""
    source, secs = relisten.assign([(0, titles)], [{"id": 11, "rating": 9.0, "tracks": tape}])[0]
    return source["id"], secs


def built():
    """The export, built once and shared: reading the archive and matching the tapes is not cheap."""
    if not _built:
        _built.append(export.build(DB))
    return _built[0]


class ExportTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = built()
        cls.raw = export.serialize(cls.data)
        cls.archive = archive_totals.connect(DB)

    @classmethod
    def tearDownClass(cls):
        cls.archive.close()

    def test_packing_round_trips(self):
        for song in (0, 1, 552):
            for set_ix in range(len(export.SETS)):
                for segue in (0, 1):
                    self.assertEqual(export.unpack(export.pack(song, set_ix, segue)), (song, set_ix, segue))

    def test_check_totals_match_archive(self):
        """Every total is what the archive's own rows add up to, counted in SQL (archive_totals.py, which names
        the three rows that never export), so a new night moves both sides. "timed" counts relisten's tapes,
        not the archive's rows: AudioTest holds it to the audio rows."""
        d = self.data
        self.assertEqual({k: n for k, n in d["check"].items() if k != "timed"}, archive_totals.check(self.archive))
        self.assertEqual(d["check"]["shows"], d["counts"]["rows"] - len(archive_totals.DROPPED))
        for what, least in archive_totals.FLOORS.items():
            self.assertGreaterEqual(d["check"][what], least, what)
        countable = sum(1 for r in d["shows"] if not r[5] & 1)
        self.assertEqual(countable, archive_totals.one(self.archive, "select count(*) from kept where count_for_stats"))

    def test_length_rows_carry_the_sources_own_length_for_every_track(self):
        """discobiscuits.net's own duration_sec, one per packed track, 0 where it gives none,
        on every night it gives any, including the nights relisten has no recording of."""
        rows = self.data["lengths"]
        self.assertEqual(len(rows), archive_totals.nights_with(self.archive, "duration_sec > 0"))
        self.assertEqual([r[0] for r in rows], sorted({r[0] for r in rows}))
        for i, *secs in rows:
            self.assertEqual(len(secs), len(self.data["shows"][i][6]), self.data["shows"][i][0])
            self.assertTrue(all(isinstance(x, int) and x >= 0 for x in secs), self.data["shows"][i][0])
            self.assertTrue(any(secs), self.data["shows"][i][0])
        self.assertEqual(sum(1 for r in rows for x in r[1:] if x), self.data["check"]["lengths"])

    def test_a_length_is_the_sources_even_where_relisten_disagrees(self):
        """2026-10-02 opens with Story of the World: 13:41 by the source, 47:31 on the relisten tape,
        which runs the segued songs after it into one file. 2016-01-02's 55:44 I-Man has no tape at all."""
        shows, lengths = self.data["shows"], {r[0]: r[1:] for r in self.data["lengths"]}
        audio = {r[0]: r[2] for r in self.data["audio"]}
        at = {r[0]: i for i, r in enumerate(shows)}
        self.assertEqual(lengths[at["2026-10-02"]][0], 821)
        self.assertEqual(audio[at["2026-10-02"]][0], 2851)
        self.assertEqual(lengths[at["2016-01-02"]][7], 3344)
        self.assertNotIn(at["2016-01-02"], audio)

    def test_an_archive_with_no_durations_ships_no_lengths(self):
        row = {"set_name": "S1", "position": 1}
        self.assertEqual(export.length_rows([{"slug": "a"}], {"a": [row]}), [])

    def test_all_timer_rows_point_at_the_marked_tracks_and_ship_every_mark(self):
        """Every all-timer the archive marks on an exported show ships once, at its track's place in
        the packed setlist: the whole of the get_setlists import."""
        rows = self.data["allTimers"]
        self.assertEqual(len(rows), archive_totals.nights_with(self.archive, "all_timer = 1"))
        self.assertEqual(sum(len(r) - 1 for r in rows), self.data["check"]["allTimers"])
        self.assertEqual([r[0] for r in rows], sorted({r[0] for r in rows}))
        for i, *marked in rows:
            self.assertTrue(marked and marked == sorted(set(marked)))
            self.assertLess(marked[-1], len(self.data["shows"][i][6]))
        con = export.sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
        con.row_factory = export.sqlite3.Row
        tracks = export.load_tracks(con)
        by_date = collections.defaultdict(list)
        for i, *marked in rows:
            row = self.data["shows"][i]
            by_date[row[0]] += [export.tidy_title(self.data["songs"][row[6][k] >> 4][0]) for k in marked]
        want = collections.defaultdict(list)
        for s in export.kept_shows(con, tracks):
            want[s["date"]] += [export.tidy_title(t["song_title"])
                                for t in export.ordered_tracks(tracks, s["slug"]) if t["all_timer"]]
        self.assertEqual(dict(by_date), {d: t for d, t in want.items() if t})
        self.assertIn("2025-12-31", by_date)

    def test_sit_in_rows_name_the_guest_and_point_at_their_tracks(self):
        """Every guest credit on an exported show ships at its track's place in the packed setlist,
        a whole-show guest with no track at all; band members on another instrument are not guests."""
        d = self.data
        guests, plays, rows = d["guests"], d["plays"], d["sitIns"]
        held = archive_totals.guests(self.archive)
        self.assertEqual(guests, sorted({c["name"] for c in held}))
        self.assertEqual(len({r[0] for r in rows}), len({c["show_slug"] for c in held}))
        self.assertEqual(sum(max(1, len(r) - 3) for r in rows), d["check"]["sitIns"])
        self.assertEqual(rows, sorted(rows))
        for i, g, p, *ks in rows:
            self.assertLess(g, len(guests))
            self.assertLess(p, len(plays))
            self.assertEqual(ks, sorted(set(ks)))
            self.assertTrue(not ks or ks[-1] < len(d["shows"][i][6]))
        on = collections.defaultdict(set)
        for i, g, _, *ks in rows:
            row = d["shows"][i]
            on[(i, row[0], guests[g])] |= {export.tidy_title(d["songs"][row[6][k] >> 4][0]) for k in ks}
        by_date = {(date, name): songs for (_, date, name), songs in on.items()}
        self.assertEqual(len(by_date[("2010-12-31", "Sam Altman")]), 9)  # ten tracks, Helicopters twice
        self.assertNotIn(("2000-03-11", "Jon Gutwillig"), by_date)
        self.assertEqual(by_date[("2010-04-16", "Tom Hamilton")], set())
        nights = collections.Counter(name for _, _, name in on)
        self.assertGreaterEqual(nights["Tom Hamilton"], 37)

    def test_tease_rows_ship_only_the_parsed_facts_at_their_tracks(self):
        """Every tease sanitize read on an exported track ships as trackIdx * 8 + kind and a place in
        "teased": an archive song's index, or a [title, artist] pair. No annotation text ships."""
        d = self.data
        kinds, teased, rows = d["teaseKinds"], d["teased"], d["teases"]
        self.assertEqual(kinds, export.TEASE_KINDS)
        self.assertEqual(rows, sorted(rows))
        self.assertEqual(sum((len(r) - 1) // 2 for r in rows), d["check"]["teases"])
        self.assertEqual(len(rows), len({show for show, *_ in archive_totals.quotes(self.archive)}))
        songs = [t for t in teased if isinstance(t, int)]
        self.assertEqual(songs, sorted(set(songs)))
        for t in teased[len(songs):]:
            self.assertIsInstance(t, list)
            self.assertEqual(len(t), 2)
            self.assertTrue(all(isinstance(x, str) for x in t))
        for i, *pairs in rows:
            self.assertEqual(len(pairs) % 2, 0)
            for n, t in zip(pairs[::2], pairs[1::2], strict=True):
                self.assertLess(n >> 3, len(d["shows"][i][6]))
                self.assertLess(n & 7, len(kinds))
                self.assertLess(t, len(teased))
        named = collections.Counter()
        for _, *pairs in rows:
            for t in pairs[1::2]:
                entry = teased[t]
                named[d["songs"][entry][0] if isinstance(entry, int) else entry[0]] += 1
        for title, held in (("Happy New Year", 34), ("Basis for a Day", 25), ("Crickets", 19)):
            self.assertGreaterEqual(named[title], held, title)

    def test_teased_list_merges_spellings_and_keeps_the_common_artist(self):
        rows = [{"title": "Dark Star", "artist": "Grateful Dead", "song_slug": None},
                {"title": "dark star", "artist": None, "song_slug": None},
                {"title": "Crickets", "artist": None, "song_slug": "crickets"}]
        teased, ix = export.teased_list(rows, {"crickets": 7})
        self.assertEqual(teased, [7, ["Dark Star", "Grateful Dead"]])
        self.assertEqual(ix[("song", 7)], 0)
        self.assertEqual(ix["dark star"], 1)

    def test_tidy_teases_links_spellings_splits_glued_titles_and_fixes_artists(self):
        """A spelling of an archive song links to it, a title glued to another splits in two, the
        source's misspelt artist reads right, and a row already linked keeps its link."""
        slugs = {"shem rah boo": "shem-rah-boo", "floodlights": "floodlights", "crickets": "crickets"}
        row = {"show_slug": "s", "set_name": "S1", "position": 1, "kind": "tease"}
        rows = [{**row, "title": "Shem Rah Boo", "artist": None, "song_slug": None},
                {**row, "title": "Floodlights + ‘Crickets", "artist": None, "song_slug": None},
                {**row, "title": "Mind Left Body Jam", "artist": "Gratedul Dead", "song_slug": None},
                {**row, "title": "Svengali", "artist": None, "song_slug": None},
                {**row, "title": "Helicopters", "artist": None, "song_slug": "helicopters"}]
        got = [(r["title"], r["artist"], r["song_slug"]) for r in export.tidy_teases(rows, slugs)]
        self.assertEqual(got, [("Shem Rah Boo", None, "shem-rah-boo"),
                               ("Floodlights", None, "floodlights"), ("Crickets", None, "crickets"),
                               ("Mind Left Body Jam", "Grateful Dead", None),
                               ("Svengali", None, "svenghali"),
                               ("Helicopters", None, "helicopters")])

    def test_teased_ships_band_songs_linked_and_no_split_spellings(self):
        """The band's own songs the notes spell their own way ship as the archive's song, and no two
        entries for another artist's song differ only in spelling."""
        d = self.data
        titles = [d["songs"][t][0] for t in d["teased"] if isinstance(t, int)]
        for song in ("Shem-Rah Boo", "The Great Abyss", "Svenghali", "Tourists (Rocket Ship)",
                     "Funky Town", "Don't Stop till You Get Enough", "Pat and Dex",
                     "And the Ladies Were the Rest of the Night", "Bernstein and Chasnoff"):
            self.assertIn(song, titles)
        others = [t for t in d["teased"] if not isinstance(t, int)]
        keys = collections.Counter(tease_names.other_key(title) for title, _ in others)
        self.assertEqual([k for k, n in keys.items() if n > 1], [])
        self.assertNotIn("Gratedul Dead", [artist for _, artist in others])
        band = {title for title, artist in others if artist == tease_names.BAND}
        self.assertLessEqual({"History of the Disco Biscuits 2.0", "Tractorbeam (Eden)"}, band)
        self.assertNotIn("Floodlights + ‘Crickets", [title for title, _ in others])

    def test_flag_rows_carry_every_mark_on_an_exported_track(self):
        """The source's performance marks ship as trackIdx * 64 + bits, one bit per FLAGS entry:
        every one the archive holds but those on a show the export drops."""
        rows = self.data["flags"]
        self.assertEqual([r[0] for r in rows], sorted({r[0] for r in rows}))
        per_flag = collections.Counter()
        for i, *ns in rows:
            ks = [n >> 6 for n in ns]
            self.assertEqual(ks, sorted(set(ks)))
            self.assertLess(ks[-1], len(self.data["shows"][i][6]))
            for n in ns:
                self.assertTrue(n % 64)
                per_flag.update(f for b, f in enumerate(export.FLAGS) if n >> b & 1)
        self.assertEqual(sum(per_flag.values()), self.data["check"]["flags"])
        self.assertEqual(per_flag, archive_totals.flags(self.archive))

    def test_completion_rows_link_a_finish_to_an_earlier_play(self):
        """Each ships as [showIdx, trackIdx, openShowIdx, openTrackIdx], the finish never dated before its start."""
        rows = self.data["completions"]
        self.assertEqual(len(rows), self.data["check"]["completions"])
        self.assertEqual(rows, sorted(rows))
        shows = self.data["shows"]
        for i, k, j, m in rows:
            self.assertLess(k, len(shows[i][6]))
            self.assertLess(m, len(shows[j][6]))
            self.assertLess(j, i)
            self.assertLessEqual(shows[j][0], shows[i][0])

    def test_noted_finishes_ship_the_two_pairs_the_setlist_notes_name(self):
        d, unfinished = self.data, 1 << export.FLAGS.index("UNFINISHED")
        marks = {(i, n >> 6): n % 64 for i, *ns in d["flags"] for n in ns}

        def play(i, k):
            return d["shows"][i][0], d["songs"][export.unpack(d["shows"][i][6][k])[0]][0]
        self.assertEqual([(play(j, m), play(i, k)) for i, k, j, m in d["notedFinishes"]], [
            (("2002-05-03", "Helicopters"), ("2002-05-05", "Helicopters")),
            (("2003-04-10", "Magellan"), ("2003-04-12", "Magellan Reprise"))])
        for _, _, j, m in d["notedFinishes"]:
            self.assertTrue(marks.get((j, m), 0) & unfinished)

    def test_a_noted_finish_fails_the_build_when_a_track_has_moved_and_ships_nothing_without_its_shows(self):
        shows = [{"slug": end[0]} for pair in export.NOTED_FINISHES for end in reversed(pair)]
        tracks = {slug: [{"set_name": s, "position": p, "song_title": title}]
                  for pair in export.NOTED_FINISHES for slug, s, p, title in pair}
        self.assertEqual(export.noted_finish_rows(shows, tracks), [[1, 0, 0, 0], [3, 0, 2, 0]])
        self.assertEqual(export.noted_finish_rows(shows[1:], tracks), [[2, 0, 1, 0]])
        self.assertEqual(export.noted_finish_rows([], {}), [])
        for moved in ({"song_title": "Spacebird"}, {"position": 9}):
            slug = shows[0]["slug"]
            with self.assertRaises(SystemExit):
                export.noted_finish_rows(shows, {**tracks, slug: [{**tracks[slug][0], **moved}]})

    def test_a_noted_ending_ships_the_play_that_finished_an_unfinished_one_the_same_night(self):
        d = self.data
        flags = {(i, n >> 6): n % 64 for i, *ns in d["flags"] for n in ns}
        for i, k in d["notedEndings"]:
            song = [export.unpack(n)[0] for n in d["shows"][i][6]]
            self.assertTrue(any(song[j] == song[k] and flags.get((i, j), 0)
                                & 1 << export.FLAGS.index("UNFINISHED") for j in range(k)))
        self.assertEqual([(d["shows"][i][0], d["songs"][export.unpack(d["shows"][i][6][k])[0]][0])
                          for i, k in d["notedEndings"]], [("2026-12-19", "Spraypaint")])

    def test_a_noted_ending_fails_the_build_when_its_track_has_moved(self):
        slug, s, p, title = export.NOTED_ENDINGS[0]
        track = {"set_name": s, "position": p, "song_title": title}
        self.assertEqual(export.noted_ending_rows([{"slug": slug}], {slug: [track]}), [[0, 0]])
        self.assertEqual(export.noted_ending_rows([], {}), [])
        for moved in ({"song_title": "Spacebird"}, {"position": 9}):
            with self.assertRaises(SystemExit):
                export.noted_ending_rows([{"slug": slug}], {slug: [{**track, **moved}]})

    def test_lineup_runs_give_every_show_the_sources_lineup(self):
        """Every exported show the source gives a lineup carries it (all but two 2006 Higher Ground nights,
        to 2026), in runs that start at the first show and change only where the lineup does."""
        d = self.data
        players, plays, lineups, runs = d["players"], d["instruments"], d["lineups"], d["lineupRuns"]
        self.assertEqual(runs[0][0], 0)
        self.assertEqual([r[0] for r in runs], sorted({r[0] for r in runs}))
        self.assertTrue(all(a[1] != b[1] for a, b in zip(runs, runs[1:], strict=False)))
        self.assertEqual(len(runs), d["check"]["lineupRuns"])
        ends = [r[0] for r in runs[1:]] + [len(d["shows"])]
        nights = [(k, d["shows"][k][0], at) for (i, at), end in zip(runs, ends, strict=True)
                  for k in range(i, end)]
        of = {date: at for _, date, at in nights}
        bare = archive_totals.without_lineup(self.archive)
        self.assertEqual([(k, date) for k, date, at in nights if at < 0], bare)
        self.assertEqual([date for _, date in bare if date < "2026"], ["2006-04-14", "2006-04-15"])

        def drums(date):
            row = lineups[of[date]]
            return [players[row[k]] for k in range(0, len(row), 2) if plays[row[k + 1]] == "drums"]
        self.assertEqual(drums("1999-12-31"), ["Sam Altman"])
        self.assertEqual(drums("2005-11-19"), [])
        self.assertEqual(drums("2025-10-31"), ["Marlon Lewis"])

        def names(date):
            row = lineups[of[date]]
            return [(players[row[k]], plays[row[k + 1]]) for k in range(0, len(row), 2)]
        self.assertEqual(names("2011-01-21"), [("Jon Gutwillig", "guitar, vocals"), ("Aron Magner", "keyboards, vocals"),
                                               ("Marc Brownstein", "bass, vocals"), ("Allen Aucoin", "drums")])

    def test_mayan_holidaze_keeps_stasik_a_one_song_guest_on_on_time(self):
        """2011-01-21: Brownstein is back in the lineup (above), and Ryan Stasik is a guest on the On Time
        encore only, not a whole-show guest."""
        d = self.data
        at = next(i for i, r in enumerate(d["shows"]) if r[0] == "2011-01-21")
        rows = [r for r in d["sitIns"] if r[0] == at]
        self.assertEqual([(d["guests"][g], d["plays"][p], ks) for _, g, p, *ks in rows], [("Ryan Stasik", "bass", [11])])
        self.assertEqual(d["songs"][d["shows"][at][6][11] >> 4][0], "On Time")

    def test_lineup_fix_fails_the_build_when_the_upstream_lineup_has_changed(self):
        con = export.sqlite3.connect(":memory:")
        con.row_factory = export.sqlite3.Row
        con.execute("create table musicians (slug, name)")
        con.execute("create table show_lineup (show_slug, musician, instruments)")
        slug, (upstream, fixed) = next(iter(export.LINEUP_FIXES.items()))
        con.executemany("insert into musicians values (?, ?)",
                        [(m, m.replace("-", " ").title()) for m, _ in {*upstream, *fixed}])
        con.executemany("insert into show_lineup values (?, ?, ?)", [(slug, m, p) for m, p in upstream])
        self.assertEqual([p for _, p in export.lineups_held(con)[slug]], [p for _, p in fixed])
        con.execute("delete from show_lineup where musician = 'ryan-stasik'")
        with self.assertRaises(SystemExit):
            export.lineups_held(con)

    def test_counts_block_gives_the_about_pages_three_numbers(self):
        """The upstream rows, and how the About page splits the dates it does not count into cancelled and
        other: the three numbers data.json's own arrays cannot be totalled into."""
        self.assertEqual(self.data["counts"], archive_totals.counts(self.archive))

    def test_phantom_shows_are_dropped(self):
        """2015-04-22 at Centennial Olympic Park is a phantom; 2016-04-22, the real show, must still export."""
        dates_at_venue = {(r[0], r[1]) for r in self.data["shows"]}
        venue_ix = {tuple(v): i for i, v in enumerate(self.data["venues"])}
        atlanta = venue_ix[("Centennial Olympic Park", "Atlanta", "GA")]
        self.assertNotIn(("2015-04-22", atlanta), dates_at_venue)
        self.assertIn(("2016-04-22", atlanta), dates_at_venue)

    def test_unconfirmed_shows_are_left_out_everywhere(self):
        """2023-10-13 at Harpa, Reykjavik is on discobiscuits.net's index only: no show on that date
        exports, while the real May 2023 Harpa run still does."""
        dates = [r[0] for r in self.data["shows"]]
        self.assertNotIn("2023-10-13", dates)
        for date in ("2023-05-20", "2023-05-21", "2023-05-22"):
            self.assertIn(date, dates)
        self.assertNotIn(b"2023-10-13", self.raw)

    def test_no_two_shows_share_a_date_venue_and_setlist(self):
        """The archive stored 2025-10-31 at Suwannee twice. An export must never carry a pair like it."""
        seen = set()
        for date, venue, _avg, _votes, _cal, _flags, packed in self.data["shows"]:
            if not packed:
                continue
            key = (date, venue, tuple(packed))
            self.assertNotIn(key, seen, f"{date} at venue {venue} is exported twice with the same setlist")
            seen.add(key)

    def test_dedupe_keeps_the_better_documented_row(self):
        """Of the two identical 2025-10-31 rows, the one with 17 fan ratings is the one kept."""
        rows = [r for r in self.data["shows"] if r[0] == "2025-10-31"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][3], 17)

    def test_every_not_counted_date_carries_its_reason_in_the_flags(self):
        """Every date the archive does not count says why, but for the three on check_archive.py's allowlist
        (an open mic, the Electron billing, an acoustic busk). A counted show never carries one."""
        reasons = collections.Counter(
            self.data["reasons"][(r[5] >> 4) - 1] if r[5] >> 4 else None for r in self.data["shows"] if r[5] & 1)
        self.assertEqual(reasons, archive_totals.reasons(self.archive))
        self.assertFalse(any(r[5] >> 4 for r in self.data["shows"] if not r[5] & 1))

    def test_the_reason_bits_leave_the_rock_opera_bits_alone(self):
        operas = collections.Counter((r[5] >> 2) & 3 for r in self.data["shows"])
        self.assertEqual(sum(n for k, n in operas.items() if k), archive_totals.one(
            self.archive, "select count(*) from kept where coalesce(rock_opera_slugs, '[]') != '[]'"))
        self.assertLessEqual(max(r[5] >> 4 for r in self.data["shows"]), len(self.data["reasons"]))

    def test_no_fan_note_text_ships_with_the_reasons(self):
        for gone in ("Band injury", "van broke down", "Hurricane Irene", "Open mic"):
            self.assertNotIn(gone.encode(), self.raw)

    def test_song_titles_use_one_kind_of_quote_mark_and_no_stray_spaces(self):
        titles = [row[0] for row in self.data["songs"]]
        self.assertFalse([t for t in titles if "\u2018" in t or "\u2019" in t or t != t.strip()])
        self.assertEqual(len(set(titles)), len(titles))
        self.assertIn("Improvised Score to 'Beetlejuice'", titles)
        self.assertIn("Can't Decide", titles)

    def test_tidying_a_title_keeps_the_words(self):
        self.assertEqual(export.tidy_title("Ring the Doorbell Twice x Day \u2018N\u2019 Nite"),
                         "Ring the Doorbell Twice x Day 'N' Nite")
        self.assertEqual(export.tidy_title("unknown"), "unknown")

    def test_size_guard_and_valid_json(self):
        self.assertLessEqual(len(self.raw), export.SIZE_LIMIT)
        self.assertEqual(json.loads(self.raw), self.data)

    def test_song_times_played_matches_the_countable_show_count(self):
        """songs.times_played must equal the number of exported countable shows (flags bit 0 clear)
        whose setlist carries that song, not upstream's count, which still counts the dropped
        2015-04-22 phantom for some songs. Radio and studio sessions do not count."""
        counts = collections.Counter()
        for row in self.data["shows"]:
            if not row[5] & 1:
                counts.update({n >> 4 for n in row[6]})
        for i, s in enumerate(self.data["songs"]):
            self.assertEqual(s[3], counts.get(i, 0), s[0])

    def test_times_played_drops_the_phantom_without_counting_studio_sessions(self):
        played = {s[0]: s[3] for s in self.data["songs"]}
        for title in ("M.E.M.P.H.I.S.", "Run Like Hell", "Confrontation", "Cyclone", "Once the Fiddler Paid"):
            self.assertEqual(played[title], archive_totals.nights_played(self.archive, title), title)

    def test_song_debut_and_last_played_match_the_exported_setlists(self):
        dates = collections.defaultdict(list)
        for row in self.data["shows"]:
            for n in row[6]:
                dates[n >> 4].append(row[0])
        for i, s in enumerate(self.data["songs"]):
            self.assertEqual(s[4], min(dates[i]), s[0])
            self.assertEqual(s[5], max(dates[i]), s[0])

    def test_home_debuted_2015_07_18_with_the_2000_12_28_track_recast_as_home_again(self):
        """The 2000-12-28 S2 pos 4 track is Home Again mis-entered as "Home" upstream
        (TRACK_TITLE_FIXES); Home's debut is upstream's own 2015-07-18, not 2000-12-28."""
        home = next(s for s in self.data["songs"] if s[0] == "Home")
        home_again = next(s for s in self.data["songs"] if s[0] == "Home Again")
        self.assertEqual((home[3], home[4]), (archive_totals.nights_played(self.archive, "Home") - 1, "2015-07-18"))
        self.assertEqual(home_again[4], "2000-08-26")

    def test_track_title_fix_fails_the_build_when_the_upstream_title_has_changed(self):
        con = export.sqlite3.connect(":memory:")
        con.row_factory = export.sqlite3.Row
        con.execute("create table setlist_tracks (show_slug, set_name, position, song_title)")
        rows = [("2000-12-28-the-silo-reading-pa", "S2", 4, "Home"), ("2000-12-28-the-silo-reading-pa", "S2", 5, "Spacebird")]
        con.executemany("insert into setlist_tracks values (?, ?, ?, ?)", rows)
        titles = [t["song_title"] for t in export.load_tracks(con)["2000-12-28-the-silo-reading-pa"]]
        self.assertEqual(titles, ["Home Again", "Spacebird"])
        con.execute("update setlist_tracks set song_title = 'Spacebird' where position = 4")
        with self.assertRaises(SystemExit):
            export.load_tracks(con)

    def test_a_song_no_exported_setlist_plays_is_left_out_but_a_played_one_is_not(self):
        """Upstream renames a track by filing it under a new song and leaving the old row behind
        (2026-12-15's Improv Jam). The stranded row has no plays, no debut and no last played, so
        the export leaves it out; the row the setlists do use stays, named or not."""
        con = export.sqlite3.connect(":memory:")
        con.row_factory = export.sqlite3.Row
        con.execute("create table songs (slug, title, author, times_played, debut, last_played)")
        con.executemany("insert into songs values (?, ?, ?, 1, '', '')",
                        [("improv-jam", "Improv Jam", None),
                         ("sixer-improv-jam", "‘Sixer’ Improv Jam", None),
                         ("home-2", "Home", "Marc Brownstein"), ("home", "Home", "LCD Soundsystem")])
        held = [r["slug"] for r in export.songs_held(con, {"‘Sixer’ Improv Jam": 0, "Home": 1})]
        self.assertEqual(held, ["sixer-improv-jam", "home"])
        self.assertEqual([r["slug"] for r in export.songs_held(con, {"Improv Jam": 0})], ["improv-jam"])

    def test_every_exported_song_is_played_on_an_exported_night(self):
        """The other side of songs_held: nothing ships with an empty debut."""
        self.assertFalse([s[0] for s in self.data["songs"] if not s[4] or not s[5]])

    def test_alter_ego_debuted_at_the_2007_12_20_session_not_upstreams_2007_12_28(self):
        alter_ego = next(s for s in self.data["songs"] if s[0] == "Alter Ego")
        self.assertEqual(alter_ego[4], "2007-12-20")

    def test_kinds_block_names_the_three_kinds_in_order(self):
        self.assertEqual(self.data["kinds"], ["cover", "original", "mashup"])

    def test_mashup_titles_are_their_own_kind_not_original_or_cover(self):
        """The "X x Y" mashups count as neither, even when their
        author string also carries a band member's name (Falling 303 x On Time)."""
        mashup = export.KINDS.index("mashup")
        titles = {s[0] for s in self.data["songs"] if s[2] == mashup}
        self.assertEqual(titles, {s[0] for s in self.data["songs"] if " x " in s[0]})
        self.assertIn("Tricycle x Like a Prayer", titles)
        falling = next(s for s in self.data["songs"] if s[0] == "Falling 303 x On Time")
        self.assertEqual(falling[2], mashup)

    def test_aucoin_and_the_alias_map_flag_misfiled_originals(self):
        """Allen Aucoin's solo songs, three side-project/jam authors the archive
        does not credit to BAND, and the 8 blank-author titles all misfiled as covers."""
        by_title = {s[0]: s[2] for s in self.data["songs"]}
        original = export.KINDS.index("original")
        for title in ("Dwaddle", "Widgets", "Moshi-Drum Jam", "Moshi-Fameus Jam",
                      "I Saw Ya Dancing", "Positive", "Fathead's Set",
                      "Dream Journal", "Simulations", "Price of Sand", "unknown"):
            self.assertEqual(by_title[title], original, title)

    def test_an_ordinary_cover_still_flags_as_a_cover(self):
        run_like_hell = next(s for s in self.data["songs"] if s[0] == "Run Like Hell")
        self.assertEqual(run_like_hell[2], export.KINDS.index("cover"))

    def test_jefferson_theater_shows_merge_into_one_venue(self):
        """Jefferson Theater (venue_slug jefferson-theater) and The Jefferson Theater (venue_slug
        the-jefferson-theater), both in Charlottesville VA, are the same room and must export as
        one venue row under the alias map."""
        names = [v[0] for v in self.data["venues"]]
        self.assertEqual(names.count("Jefferson Theater"), 1)
        self.assertNotIn("The Jefferson Theater", names)
        venue_ix = {tuple(v): i for i, v in enumerate(self.data["venues"])}
        jefferson = venue_ix[("Jefferson Theater", "Charlottesville", "VA")]
        self.assertEqual(sum(1 for r in self.data["shows"] if r[1] == jefferson), archive_totals.one(
            self.archive, "select count(*) from kept where venue_slug in ('jefferson-theater', 'the-jefferson-theater')"))

    def test_capitol_center_shows_merge_despite_differing_capitalization(self):
        """Capitol Center For The Arts and Capitol Center for the Arts already share a venue_slug
        upstream; keying venues on venue_slug merges them with no alias needed."""
        capitol = [v for v in self.data["venues"]
                   if v[1] == "Concord" and v[2] == "NH" and v[0].lower() == "capitol center for the arts"]
        self.assertEqual(len(capitol), 1)


class MatchTest(unittest.TestCase):
    """The title matching, on the shapes relisten's own track titles actually take."""

    def test_normalize_drops_what_the_two_sources_disagree_about(self):
        for title, want in [("Shelby Rose (><)>", "shelby rose"), ("Bernstein & Chasnoff >", "bernstein and chasnoff"),
                            ("Pilin' It High (1) ->", "pilin it high"), ("Reactor (4/11 > end)", "reactor"),
                            ("Above the Waves [><] >", "above the waves"), ("Once The Fiddler Paid", "once the fiddler paid")]:
            self.assertEqual(relisten.normalize(title), want)

    def test_collapse_adds_up_a_song_the_tape_split_in_two(self):
        self.assertEqual(relisten.collapse([("Spaga (end)", 796), ("Spaga (beg) ->", 694)]), [("spaga", 1490)])
        self.assertEqual(relisten.collapse([("Jam", 60), ("Astronaut", 90)]), [("jam", 60), ("astronaut", 90)])

    def test_durations_skip_filler_and_survive_a_misspelling(self):
        titles = ["Plan B", "Norwegian Wood", "Liquid Lazer"]
        tape = [("Banter", 131), ("Plan B", 407), ("Nowegian Wood", 227), ("banter", 51), ("Liquid Lazar", 179)]
        self.assertEqual(relisten.durations(titles, tape), [407, 227, 179])

    def test_durations_leave_a_different_song_unmatched(self):
        """A truncated title is not the same song, so that track gets no length rather than its neighbour's."""
        titles = ["Smoothie King", "Shem-Rah Boo", "Down to the Bottom"]
        tape = [("Smoothie King", 228), ("Shem", 1447), ("Down To The Bottom", 1540)]
        self.assertEqual(relisten.durations(titles, tape), [228, 0, 1540])

    def test_merged_names_mean_several_songs_and_notes_and_trailing_arrows_do_not(self):
        for title, want in [("Reactor -> Crickets* -> King Of The World", True), ("Spacebirdmatingcall>Above The Waves", True),
                            ("Opus 90 (2)->Riddles Are Abound Tonight (1)(3)", True), ("Banter > Caterpillar", True),
                            ("Triumph ->", False), ("Shelby Rose (><)>", False), ("Above the Waves [><] >", False),
                            ("Reactor (4/11 > end)", False), ("Anthem >_16bit", False), ("Spaga (end)", False)]:
            self.assertEqual(relisten.merged(title), want, title)

    def test_a_tape_with_a_merged_track_gets_no_lengths_but_stays_the_nights_tape(self):
        """One tape track named for three songs: there is no telling how its time divides, so no track of the night is timed."""
        titles = ["Pilin' It High", "Reactor", "Crickets", "King of the World", "Mr. Don"]
        tape = [("Pilin' It High ->", 330), ("Reactor -> Crickets* -> King Of The World", 1965), ("Mr. Don", 797)]
        self.assertEqual(baked(titles, tape), (11, [0, 0, 0, 0, 0]))

    def test_pieces_of_a_song_either_side_of_a_merged_track_are_not_timed(self):
        """2007-10-25: Shimmy, then Shimmy > Cyclone on one track, then Shimmy again. 200 + 122 is not its length."""
        shimmy = "Little Shimmy In A Conga Line"
        titles = [shimmy, "Cyclone", shimmy]
        tape = [(shimmy + ">", 200), (shimmy + ">Cyclone>", 2075), (shimmy, 122)]
        self.assertEqual(baked(titles, tape), (11, [0, 0, 0]))

    def test_a_song_in_three_pieces_around_a_merged_track_is_not_timed(self):
        tape = [("Jam>", 100), ("Jam>Reactor>", 500), ("Jam", 50), ("Jam", 30)]
        self.assertEqual(baked(["Jam", "Reactor", "Jam"], tape), (11, [0, 0, 0]))

    def test_a_split_song_adds_up_on_a_tape_with_no_merged_track(self):
        titles = ["Spaga", "Reactor", "Astronaut"]
        tape = [("Spaga (end)", 796), ("Spaga (beg) ->", 694), ("Reactor", 900), ("Astronaut", 826)]
        self.assertEqual(relisten.durations(titles, tape), [1490, 900, 826])

    def test_a_song_the_archive_lists_twice_in_a_row_is_untimed_on_both_rows(self):
        """2002-10-20: jam, jam on the tape sum to 1,987 s, and the archive lists Jam on two rows. Neither row gets it."""
        titles = ["Jam", "Jam", "Manic Depression"]
        tape = [("jam", 960), ("jam", 1027), ("Manic Depression(2)", 299)]
        self.assertEqual(relisten.durations(titles, tape), [0, 0, 299])

    def test_a_song_the_archive_lists_once_still_carries_every_file_of_it(self):
        tape = [("jam", 960), ("jam", 1027), ("Manic Depression(2)", 299)]
        self.assertEqual(relisten.durations(["Jam", "Manic Depression"], tape), [1987, 299])

    def test_a_song_played_twice_with_something_between_keeps_both_lengths(self):
        titles = ["Jam", "Reactor", "Jam"]
        tape = [("Jam", 600), ("Reactor", 500), ("Jam", 400)]
        self.assertEqual(relisten.durations(titles, tape), [600, 500, 400])

    def test_durations_still_time_songs_whose_titles_only_carry_markers(self):
        titles = ["Triumph", "Anthem", "Reactor", "Shelby Rose"]
        tape = [("Triumph ->", 300), ("Anthem >_16bit", 200), ("Reactor (4/11 > end)", 500), ("Shelby Rose (><)>", 100)]
        self.assertEqual(relisten.durations(titles, tape), [300, 200, 500, 100])

    def test_durations_hold_their_place_when_the_tape_runs_long(self):
        """An extra song on the tape must not shift every later length by one."""
        titles = ["Astronaut", "King of the World", "Astronaut", "Paint the Day"]
        tape = [("intro", 118), ("Astronaut >", 826), ("King of the World >", 853), ("Astronaut", 108),
                ("Aceetobee", 667), ("Paint The Day", 454)]
        self.assertEqual(relisten.durations(titles, tape), [826, 853, 108, 454])

    def test_assign_gives_two_shows_on_one_date_different_recordings(self):
        early = (0, ["Plan B", "Pygmy Twylyte"])
        late = (1, ["Astronaut", "Spectacle"])
        sources = [{"id": 11, "rating": 9.0, "tracks": [["Plan B", 407], ["Pygmy Twylyte", 733]]},
                   {"id": 22, "rating": 8.0, "tracks": [["Astronaut", 826], ["Spectacle", 453]]}]
        got = relisten.assign([early, late], sources)
        self.assertEqual({k: (s["id"], secs) for k, (s, secs) in got.items()},
                         {0: (11, [407, 733]), 1: (22, [826, 453])})

    def test_assign_keeps_the_only_recording_of_a_night_that_merges_songs_with_every_length_zero(self):
        titles = ["Plan B", "Pygmy Twylyte", "Mr. Don"]
        tape = [("Plan B -> Pygmy Twylyte", 1140), ("Mr. Don", 797)]
        self.assertEqual(baked(titles, tape), (11, [0, 0, 0]))

    def test_assign_takes_the_recording_that_matches_most_of_the_setlist_lengths_or_not(self):
        """Coverage first: a merged recording that matches more of the night is still its tape,
        with no lengths, rather than a thin one that happens to carry one (2008-06-05)."""
        shows = [(0, ["Plan B", "Pygmy Twylyte", "Mr. Don", "Astronaut"])]
        sources = [{"id": 11, "rating": 9.0, "tracks": [["Plan B", 400], ["Pygmy Twylyte -> Mr. Don", 1500], ["Astronaut", 826]]},
                   {"id": 22, "rating": 5.0, "tracks": [["Plan B", 407]]}]
        got = relisten.assign(shows, sources)
        self.assertEqual({k: (src["id"], secs) for k, (src, secs) in got.items()}, {0: (11, [0, 0, 0, 0])})

    def test_assign_takes_a_recording_with_lengths_ahead_of_a_merged_one_that_matches_as_much(self):
        """Between recordings that match the same number of tracks, the one that can carry
        lengths wins, whatever its rating (2000-06-22)."""
        shows = [(0, ["Plan B", "Pygmy Twylyte", "Mr. Don"])]
        sources = [{"id": 11, "rating": 9.0, "tracks": [["Plan B", 400], ["Pygmy Twylyte -> Mr. Don", 1500]]},
                   {"id": 22, "rating": 5.0, "tracks": [["Plan B", 407], ["Pygmy Twylyte", 733]]}]
        got = relisten.assign(shows, sources)
        self.assertEqual({k: (src["id"], secs) for k, (src, secs) in got.items()}, {0: (22, [407, 733, 0])})

    def test_assign_skips_a_show_no_recording_matches(self):
        shows = [(0, ["Nughuffer", "Eulogy"])]
        sources = [{"id": 11, "rating": 0, "tracks": [["Astronaut", 826]]}]
        self.assertEqual(relisten.assign(shows, sources), {})


class AudioTest(unittest.TestCase):
    """The lengths baked into data.json, against the committed relisten cache."""

    @classmethod
    def setUpClass(cls):
        cls.data = built()
        cache = export.read_cache(export.CACHE)
        cls.tapes = {s["id"]: s["tracks"] for sources in cache.values() for s in sources}
        cls.cache = cache

    def row(self, date):
        """The one audio row of a date. 2013-12-27 has two shows, and only the second has a tape."""
        rows = [r for r in self.data["audio"] if self.data["shows"][r[0]][0] == date]
        self.assertEqual(len(rows), 1, f"{date} has {len(rows)} audio rows")
        return rows[0]

    def test_every_row_lines_up_with_its_show(self):
        seen = set()
        for show_ix, source, secs, *_ in self.data["audio"]:
            show = self.data["shows"][show_ix]
            self.assertNotIn(show_ix, seen, f"show {show_ix} has two recordings")
            seen.add(show_ix)
            self.assertEqual(len(secs), len(show[6]), f"{show[0]} has {len(secs)} lengths for {len(show[6])} tracks")
            self.assertIsInstance(source, int)
            self.assertGreater(source, 0)
            self.assertTrue(all(isinstance(s, int) and s >= 0 for s in secs), show[0])
            self.assertIn(source, self.tapes, f"{show[0]} names a recording the cache does not hold")

    def test_check_counts_the_lengths_the_page_will_find(self):
        timed = sum(1 for _i, _s, secs, *_ in self.data["audio"] for s in secs if s)
        self.assertEqual(self.data["check"]["timed"], timed)

    def test_most_tracks_on_a_taped_night_get_a_length(self):
        """A regression guard on the matcher: titles drift, but most of a taped setlist should match."""
        rows = {i: secs for i, _s, secs, *_ in self.data["audio"]}
        tracks = sum(len(s) for s in rows.values())
        matched = sum(1 for s in rows.values() for x in s if x)
        self.assertGreater(matched / tracks, 0.9, f"only {matched} of {tracks} tracks matched")

    def test_lengths_are_plausible(self):
        """A unit slip (milliseconds for seconds) would be orders of magnitude out and show up here.

        The longest legitimate entry is the 2026-10-31 improvised Beetlejuice score, which the
        archive lists as one song and relisten's tape splits in two: 5,524 seconds together.
        """
        longest = max((s, i) for i, _src, secs, *_ in self.data["audio"] for s in secs)
        self.assertLess(longest[0], 10800, f"a single track runs {longest[0]} seconds, so the unit is probably wrong")
        self.assertGreater(longest[0], 600, "the longest track on tape should run at least ten minutes")

    MERGED_NIGHTS = ("2001-12-05", "2003-08-11", "2007-10-25", "2008-06-05", "2009-09-18", "2010-06-03",
                     "2013-12-27", "2015-04-17", "2019-12-14", "2022-03-03", "2022-08-28", "2025-02-05")

    def test_a_night_whose_tape_has_a_merged_track_keeps_its_recording_with_every_length_zero(self):
        """2001-12-05 runs Reactor, Crickets and King of the World as one 1,965 s track; 2007-10-25 has three more merges."""
        for show_ix, source, secs, *_ in self.data["audio"]:
            merged = [t for t, _d in self.tapes[source] if relisten.merged(t)]
            self.assertEqual(any(secs), not merged, f"{self.data['shows'][show_ix][0]}: lengths {any(secs)} on a tape with {merged}")
        for date in self.MERGED_NIGHTS:
            _i, source, secs, *_ = self.row(date)
            self.assertIn(source, [s["id"] for s in self.cache[date]], date)
            self.assertEqual(set(secs), {0}, date)

    def test_a_clean_recording_is_taken_ahead_of_a_merged_one_on_the_same_night(self):
        """2000-06-22 has two recordings that match three tracks each; the one with no merged track carries the lengths."""
        _i, source, secs, *_ = self.row("2000-06-22")
        self.assertEqual(source, 2762478)
        self.assertEqual(sum(1 for s in secs if s), 3)

    def test_a_song_listed_on_consecutive_rows_has_no_length_on_either(self):
        """2002-10-20: the tape has two 'jam' files for the archive's two Jam rows; their sum belongs to neither."""
        shows = self.data["shows"]
        pairs = 0
        for i, _source, secs, *_ in self.data["audio"]:
            tracks = shows[i][6]
            for k in range(1, len(tracks)):
                if tracks[k] >> 4 == tracks[k - 1] >> 4:
                    pairs += 1
                    self.assertEqual((secs[k - 1], secs[k]), (0, 0), f"{shows[i][0]} track {k}")
        self.assertGreater(pairs, 0)
        _i, _source, secs, *_ = self.row("2002-10-20")
        self.assertNotIn(1987, secs)
        self.assertEqual(secs[7:9], [0, 0])
        self.assertEqual(secs[9], 299)

    def test_a_song_split_across_two_tape_files_carries_both(self):
        """2026-10-31: one archive song, two tape files (Pt. 1 and Pt. 2), one summed length."""
        i = next(k for k, s in enumerate(self.data["shows"]) if s[0] == "2026-10-31")
        row = next(r for r in self.data["audio"] if r[0] == i)
        self.assertEqual(row[2][0], 5524)

    def test_a_row_carries_its_dates_live_music_archive_facts(self):
        """1998-01-29: two soundboards on archive.org, by two tapers; the tapers resolve by index."""
        kinds, *tapers = self.row("1998-01-29")[5:]
        self.assertEqual(kinds, 1)
        self.assertEqual([self.data["tapers"][t] for t in tapers],
                         ["Mark Regopoulos", "Jonathan Lesser"])
        self.assertGreater(sum(len(r) > 5 for r in self.data["audio"]), 1100)

    def test_every_row_counts_its_dates_tapes_and_their_best_rating(self):
        for show_ix, source, _secs, tapes, best, *_lma in self.data["audio"]:
            self.assertTrue(1 <= tapes <= len(self.cache[self.data["shows"][show_ix][0]]), show_ix)
            self.assertTrue(0 <= best <= 10, best)
            rating = next(s["rating"] for s in self.cache[self.data["shows"][show_ix][0]] if s["id"] == source)
            self.assertGreaterEqual(best, round(rating or 0, 1), show_ix)

    def test_a_single_show_date_counts_every_tape_relisten_files_under_it(self):
        row = self.row("2001-09-01")
        self.assertEqual(row[3], len(self.cache["2001-09-01"]))
        self.assertEqual(row[4], export.best_rating(self.cache["2001-09-01"]))

    def test_a_double_date_shares_its_tapes_out_by_setlist(self):
        """2010-10-31's ten recordings are seven of the early show and three of the late one."""
        rows = [r for r in self.data["audio"] if self.data["shows"][r[0]][0] == "2010-10-31"]
        self.assertEqual([(r[3], r[4]) for r in rows], [(7, 10), (3, 0)])

    def test_tapes_by_show_leaves_out_a_tape_that_matches_neither_show(self):
        shows = [(0, ["Plan B", "Mr. Don"]), (1, ["Astronaut", "Spaga"])]
        sources = [{"id": 1, "rating": 9, "tracks": [["Plan B", 400], ["Mr. Don", 300]]},
                   {"id": 2, "rating": 8, "tracks": [["Astronaut", 900]]},
                   {"id": 3, "rating": 10, "tracks": [["Nughuffer", 500]]}]
        got = relisten.tapes_by_show(shows, sources, {})
        self.assertEqual({k: [s["id"] for s in v] for k, v in got.items()}, {0: [1], 1: [2]})

    def test_tapes_by_show_keeps_the_tape_a_show_plays_with_that_show(self):
        shows = [(0, ["Plan B", "Mr. Don"]), (1, ["Plan B", "Spaga"])]
        sources = [{"id": 1, "rating": 9, "tracks": [["Plan B", 400], ["Mr. Don", 300]]},
                   {"id": 2, "rating": 8, "tracks": [["Plan B", 900], ["Mr. Don", 300]]}]
        got = relisten.tapes_by_show(shows, sources, {0: sources[0], 1: sources[1]})
        self.assertEqual({k: [s["id"] for s in v] for k, v in got.items()}, {0: [1], 1: [2]})

    def test_best_rating_rounds_to_a_tenth_and_counts_an_unrated_tape_as_zero(self):
        self.assertEqual(export.best_rating([{"rating": 9.83}, {"rating": 0}, {"rating": None}]), 9.8)
        self.assertEqual(export.best_rating([{"rating": 10.0}]), 10)
        self.assertEqual(export.best_rating([{"rating": 0}]), 0)


class NoCacheTest(unittest.TestCase):
    """The documented no-cache path: with no relisten cache the export carries everything but the
    tapes, the source's own lengths included."""

    def export_without_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "dist", "data.json")
            said = io.StringIO()
            with mock.patch.object(export, "CACHE", os.path.join(tmp, "no-such-cache.json")), \
                    contextlib.redirect_stdout(said):
                export.main(["export.py", DB, out])
            with open(out, "rb") as fh:
                return json.load(fh), said.getvalue()

    def test_main_writes_data_json_and_reports_no_lengths(self):
        data, said = self.export_without_cache()
        self.assertEqual(data["audio"], [])
        self.assertEqual(data["check"]["timed"], 0)
        self.assertIn("exporting without tape lengths", said)
        tapes = [line for line in said.splitlines() if line.startswith("tapes")]
        self.assertEqual(len(tapes), 1, said)
        self.assertIn("no relisten recording", tapes[0])
        self.assertEqual(data["check"]["lengths"], built()["check"]["lengths"])

    def test_everything_but_the_lengths_matches_the_full_export(self):
        data, _said = self.export_without_cache()
        full = built()
        # The tape facts ride on the audio rows, so with no rows there are no tapers either.
        apart = ("audio", "check", "tapers")
        self.assertEqual({k: v for k, v in data.items() if k not in apart},
                         {k: v for k, v in full.items() if k not in apart})
        self.assertEqual(data["check"], {**full["check"], "timed": 0})


class PlacesTest(unittest.TestCase):
    """What Follow the Tour reads out of data.json: one point per city."""

    @classmethod
    def setUpClass(cls):
        cls.data = built()

    def test_one_point_index_per_venue(self):
        self.assertEqual(len(self.data["venuePlace"]), len(self.data["venues"]))
        self.assertEqual(len(self.data["points"]) % 2, 0)

    def test_every_index_points_at_a_real_point_or_at_nothing(self):
        last = len(self.data["points"]) // 2 - 1
        for at in self.data["venuePlace"]:
            self.assertTrue(at == -1 or 0 <= at <= last, at)

    def test_coordinates_are_hundredths_of_a_degree_and_on_the_globe(self):
        points = self.data["points"]
        for i in range(0, len(points), 2):
            self.assertIsInstance(points[i], int)
            self.assertTrue(-18000 <= points[i] <= 18000, points[i])
            self.assertTrue(-9000 <= points[i + 1] <= 9000, points[i + 1])

    def test_most_venues_are_placed(self):
        placed = sum(1 for at in self.data["venuePlace"] if at >= 0)
        self.assertGreater(placed / len(self.data["venuePlace"]), 0.97)

    def test_a_venue_in_a_known_city_lands_where_that_city_is(self):
        at = next(self.data["venuePlace"][i] for i, v in enumerate(self.data["venues"])
                  if v[1] == "Philadelphia" and v[2] == "PA")
        lon, lat = self.data["points"][at * 2] / 100, self.data["points"][at * 2 + 1] / 100
        self.assertAlmostEqual(lon, -75.16, places=1)
        self.assertAlmostEqual(lat, 39.95, places=1)

    def where(self, city, state):
        at = next(self.data["venuePlace"][i] for i, v in enumerate(self.data["venues"]) if v[1:] == [city, state])
        return (self.data["points"][at * 2] / 100, self.data["points"][at * 2 + 1] / 100) if at >= 0 else None

    def test_only_the_shows_with_no_town_are_left_off_the_map(self):
        """The cruise and the unknown venues have no town; any other is on the map once the gazetteer holds it."""
        known = {tuple(place) for place in export.read_gazetteer(export.GAZETTEER)}
        unplaced = {tuple(v[1:]) for v, at in zip(self.data["venues"], self.data["venuePlace"], strict=True) if at < 0}
        self.assertLessEqual({("The Open Seas", "FL"), ("Unknown", "NY"), ("", "")}, unplaced)
        self.assertEqual(unplaced & known, set())

    def test_every_pinned_place_is_a_city_the_archive_uses(self):
        for city, state in gazetteer.PLACE_ALIASES:
            self.assertIsNotNone(self.where(city, state), (city, state))

    def test_pinned_places_land_where_the_archive_meant(self):
        """Nantucket filed under RI lands on the island; the Dominican Holidaze resort shares Punta Cana's dot."""
        lon, lat = self.where("Nantucket", "RI")
        self.assertAlmostEqual(lon, -70.10, places=1)
        self.assertAlmostEqual(lat, 41.28, places=1)
        self.assertEqual(self.where("Carretera Uvero Alto", ""), self.where("Punta Cana", ""))
        self.assertAlmostEqual(self.where("Albuquerque", "MN")[0], -106.65, places=1)

    def test_the_places_fit_in_the_size_budget(self):
        added = len(export.compact(self.data["points"])) + len(export.compact(self.data["venuePlace"]))
        self.assertLess(added, 20_000)


if __name__ == "__main__":
    unittest.main()
