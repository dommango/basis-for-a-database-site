"""Tests for the archive bot's weekly sweep and data-quality rules (hub/bot/quality.py, issues.py,
the sweep's fetch and carry-forward).

Run: python3 -m unittest test_bot_quality (from this directory). Offline: GitHub and the source
are fakes, archives are tiny invented ones or a copy of the committed one, and git runs against
throwaway local repositories.
"""
import contextlib
import datetime
import io
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "bot"))

import config  # noqa: E402
import git_ops  # noqa: E402
import github_api  # noqa: E402
import issues  # noqa: E402
import quality  # noqa: E402
import refresh  # noqa: E402

import add_shows  # noqa: E402
import archive_diff  # noqa: E402
import export  # noqa: E402
import fetch_shows  # noqa: E402
import import_setlists  # noqa: E402
from test_add_shows import (  # noqa: E402
    ARDMORE,
    FIXTURE_HALL,
    PALLADIUM,
    FakeHttp,
    FakeMcp,
    archive_copy,
    bundle,
    listed,
    rows,
)
from test_bot import ENV, git, repo_with  # noqa: E402

PHANTOM = next(iter(export.PHANTOM_SHOWS))
ALIAS = next(iter(export.VENUE_SLUG_ALIASES))


def tiny(sql=""):
    """A tiny archive: two identical rows of one night (as dedupe() catches), the phantom show,
    and a show at each aliased venue, all in Charlottesville; then `sql`."""
    fd, path = tempfile.mkstemp(suffix=".sqlite")
    os.close(fd)
    os.remove(path)
    add_shows.create(path, "test")
    # One show per venue alias, so the alias check is about the mechanism and not about how many
    # rooms upstream has filed under two slugs this month.
    aliases = list(export.VENUE_SLUG_ALIASES)
    rooms = dict.fromkeys(aliases + list(export.VENUE_SLUG_ALIASES.values()))
    venue_values = "".join(f", ('{slug}')" for slug in rooms)
    alias_shows = "".join(
        f",\n            ('2010-01-{i:02d}-aliased', '2010-01-{i:02d}', '{slug}', "
        "'Charlottesville', 'VA', 1, 1)" for i, slug in enumerate(aliases, start=1))
    alias_tracks = "".join(f", ('2010-01-{i:02d}-aliased', 'S1', 1, 'Basis for a Day', '>')"
                           for i in range(1, len(aliases) + 1))
    con = sqlite3.connect(path)
    import_setlists.ensure_schema(con)
    con.executescript(f"""
        alter table shows add column status text;
        insert into songs (slug, title) values ('basis', 'Basis for a Day');
        insert into venues (slug) values ('suwannee'), ('park'){venue_values};
        insert into shows (slug, date, venue_slug, venue_city, venue_state, ratings_count,
            count_for_stats) values
            ('2025-10-31', '2025-10-31', 'suwannee', 'Live Oak', 'FL', 0, 1),
            ('2025-10-31-suwannee', '2025-10-31', 'suwannee', 'Live Oak', 'FL', 5, 1),
            ('{PHANTOM}', '2015-04-22', 'park', 'Atlanta', 'GA', 1, 1){alias_shows};
        insert into setlist_tracks (show_slug, set_name, position, song_title, segue) values
            ('2025-10-31', 'S1', 1, 'Basis for a Day', '>'),
            ('2025-10-31-suwannee', 'S1', 1, 'Basis for a Day', '>'){alias_tracks};
    """ + sql)
    con.commit()
    con.close()
    return path


def keys(found):
    return [f["key"] for f in found]


class Sweep(unittest.TestCase):
    def test_sunday_utc_is_the_sweep(self):
        self.assertTrue(config.is_sweep(datetime.date(2026, 12, 13)))
        self.assertFalse(config.is_sweep(datetime.date(2026, 12, 14)))

    def test_the_full_fetch_refreshes_every_held_show_the_source_lists(self):
        src = bundle()
        rows_ = [{**listed(s["slug"])[0], "venue": s["venue"], "date": s["date"]}
                 for s in src["shows"]] + listed("2001-01-01-held-unanswered")
        http = FakeHttp({"/shows": [{"data": rows_}]})
        state = {"shows": {PALLADIUM: "2026-10-31", "2001-01-01-held-unanswered": "2001-01-01",
                           "1999-01-01-held-unlisted": "1999-01-01"},
                 "venues": {"ardmore-music-hall", "the-palladium", "fixture-hall"},
                 "songs": {"basis-for-a-day", "shelby-rose", "42", "fixture-new-song"},
                 "built": "2026-11-30"}
        out, listing = fetch_shows.fetch_full(
            fetch_shows.Rest("k", http.get, http.clock, http.sleep), FakeMcp(src), state,
            datetime.date(2026, 12, 16))
        self.assertEqual(len(http.sent), 1)
        self.assertNotIn("updated_since", http.sent[0][1])
        self.assertEqual(out["add"], [ARDMORE, FIXTURE_HALL])
        self.assertEqual(out["refresh"], ["2001-01-01-held-unanswered", PALLADIUM])
        self.assertEqual(len(listing), 4)
        # get_shows had nothing for the unanswered held show: its row is left alone.
        self.assertEqual(sorted(s["slug"] for s in out["shows"]),
                         [PALLADIUM, ARDMORE, FIXTURE_HALL])

    def test_refreshing_a_held_show_keeps_the_reason_kept_for_it(self):
        path = archive_copy()
        slug, status = rows(path, "select slug, status from shows where status is not null "
                                  "order by slug limit 1")[0]
        rec = {"slug": slug, "date": slug[:10], "venue": {"name": "V", "city": "C",
                                                          "state": "ST", "slug": "v"},
               "countForStats": False, "notes": None}
        add_shows.apply(path, {"shows": [rec], "setlists": {}, "venues": [], "songs": []})
        self.assertEqual(rows(path, "select status, venue_name from shows where slug = ?", slug),
                         [(status, "V")])

    def test_the_sweep_fetches_every_tape_and_a_failed_host_keeps_what_the_run_found(self):
        old = '{\n"v":1,\n"fetched":"2026-12-01",\n"shows":[\n["d"]\n]\n}\n'
        work, _ = repo_with({"archive/relisten-cache.json": old,
                             "archive/lma-cache.json": old.replace("shows", "items")})
        carried = old.replace('["d"]', '["carried"]')
        with open(os.path.join(work, refresh.CACHES[0]), "w", encoding="utf-8") as fh:
            fh.write(carried)
        asked = []
        held_run, held_log = refresh.run_script, refresh.log

        def fail(root, *args, env=None):
            asked.append(args)
            raise SystemExit(f"{args[0]} failed")
        try:
            refresh.run_script, refresh.log = fail, lambda line: None
            refresh.tapes(work, datetime.date(2026, 12, 13), weekly=True)
        finally:
            refresh.run_script, refresh.log = held_run, held_log
        self.assertNotIn("--since", asked[0])
        with open(os.path.join(work, refresh.CACHES[0]), encoding="utf-8") as fh:
            self.assertEqual(fh.read(), carried)


class Findings(unittest.TestCase):
    def test_a_held_show_the_source_no_longer_lists_is_an_issue(self):
        held = ["2001-01-01-a", "2001-01-02-b", "2025-10-31", "2025-10-31-suwannee", PHANTOM]
        listed_ = {"2001-01-01-a", "2025-10-31-suwannee"}
        self.assertEqual(keys(quality.gone(held, listed_)), ["gone 2001-01-02-b"])

    def test_a_listing_missing_many_held_shows_is_one_issue(self):
        held = [f"2001-01-{i:02d}-s" for i in range(1, quality.GONE_MANY + 2)]
        found = quality.gone(held, set())
        self.assertEqual(len(found), 1)
        self.assertTrue(found[0]["key"].startswith("gone-many "))
        self.assertEqual(len(found[0]["lines"]), len(held) + 1)

    def test_adjustments_that_still_apply_raise_nothing(self):
        path = tiny()
        self.assertEqual(quality.stale_adjustments(path), [])
        self.assertEqual(quality.stale_adjustments(path, {PHANTOM}), [])

    def test_each_adjustment_that_no_longer_applies_is_named(self):
        path = tiny(f"""
            delete from shows where slug in ('2025-10-31', '{PHANTOM}');
            update shows set venue_slug = 'jefferson-theater' where venue_slug = '{ALIAS}';""")
        self.assertEqual(keys(quality.stale_adjustments(path)),
                         [f"stale PHANTOM_SHOWS {PHANTOM}", "stale dedupe",
                          f"stale VENUE_SLUG_ALIASES {ALIAS}"])
        self.assertEqual(keys(quality.stale_adjustments(tiny(), {"other"})),
                         [f"stale PHANTOM_SHOWS {PHANTOM}"])

    def test_an_announced_date_three_days_gone_without_a_setlist_is_an_issue(self):
        events = [["2026-12-14", "2026-12-14", "Hall", "Ardmore", "PA"],
                  ["2026-12-15", "2026-12-16", "Fest", "Town", ""]]
        self.assertEqual(keys(quality.unplayed(events, datetime.date(2026, 12, 17))),
                         ["unplayed 2026-12-14 Ardmore, PA"])
        self.assertEqual(keys(quality.unplayed(events, datetime.date(2026, 12, 19))),
                         ["unplayed 2026-12-14 Ardmore, PA", "unplayed 2026-12-15 Town"])

    def test_a_city_the_gazetteer_cannot_place_is_an_issue(self):
        fd, gaz = tempfile.mkstemp(suffix=".json")
        with os.fdopen(fd, "w") as fh:
            json.dump({"v": 1, "places": [["Live Oak", "FL", -82.98, 30.29]]}, fh)
        self.assertEqual(keys(quality.unplaced(tiny(), gaz)),
                         ["unplaced Atlanta, GA", "unplaced Charlottesville, VA"])

    def test_each_consistency_case_is_its_own_finding(self):
        path = tiny()
        found, lines = quality.consistency(path, path + ".none.json", "2026-12-10")
        self.assertEqual(sorted({k.split()[1] for k in keys(found)}),
                         ["no-setlist", "shared-date"])
        self.assertIn("check shared-date 2025-10-31", keys(found))
        self.assertIn("2025-10-31", lines[0])
        con = sqlite3.connect(path)
        con.execute("insert into shows (slug, date, venue_slug) values "
                    "('2001-01-01-park', '2001-01-01', 'park')")
        con.commit()
        con.close()
        grown, _ = quality.consistency(path, path + ".none.json", "2026-12-10")
        self.assertEqual(set(keys(grown)) - set(keys(found)), {"check no-setlist 2001-01-01-park"})


def change(table, changed=(), added=(), removed=(), key=("slug",)):
    return {table: {"cols": [], "key": list(key), "changed": list(changed),
                    "added": list(added), "removed": list(removed)}}


TRACK_KEY = ("show_slug", "set_name", "position")


class PullRequest(unittest.TestCase):
    def test_vote_drift_is_one_count_and_the_biggest_movers(self):
        changes = change("shows", [
            (("a",), [("average_rating", 4.0, 4.1), ("ratings_count", 10, 11)]),
            (("b",), [("average_rating", 3.0, 3.9)]),
            (("c",), [("likes_count", 1, 2)]),
            (("d",), [("venue_name", "X", "Y")])])
        lines = quality.drift(changes, refresh.VOLATILE)
        self.assertEqual(lines[0], "3 shows' ratings or vote counts moved; the biggest moves:")
        self.assertEqual(lines[1], "b: average rating 3.00 → 3.90")
        self.assertEqual(lines[3], "c: likes, photos or videos only")
        shown = archive_diff.drop_columns(changes, refresh.VOLATILE)
        self.assertEqual(shown["shows"]["changed"], [(("d",), [("venue_name", "X", "Y")])])
        self.assertEqual(archive_diff.drop_columns(change("shows", [(("c",), [(
            "likes_count", 1, 2)])]), refresh.VOLATILE), {})

    def test_setlist_changes_in_held_shows_need_a_look_and_new_shows_do_not(self):
        changes = change("setlist_tracks", key=TRACK_KEY, changed=[
            (("old", "S1", 2), [("song_title", "A", "B"), ("duration_sec", 1, 2)]),
            (("old", "S1", 3), [("duration_sec", 1, 2)])],
            added=[{"show_slug": "new", "set_name": "S1", "position": 1, "song_title": "X",
                    "segue": None},
                   {"show_slug": "old", "set_name": "E1", "position": 1, "song_title": "Y",
                    "segue": ">"}])
        self.assertEqual(quality.setlist_changes(changes, ["new"]),
                         ["old E1 1: added `Y` >", "old S1 2: song_title: `A` → `B`"])

    def test_a_guarded_count_that_falls_says_what_explains_it(self):
        before = {"tracks": 100, "segues": 50, "lengths": 90, "timed": 80, "taped": 90}
        after = {"tracks": 99, "segues": 49, "lengths": 90, "timed": 70, "taped": 90}
        removed = [{"show_slug": "s", "set_name": "S1", "position": 3, "segue": ">",
                    "duration_sec": None}]
        lines = quality.guards(before, after, change("setlist_tracks", key=TRACK_KEY,
                                                     removed=removed), tapes_changed=False)
        self.assertEqual(lines[0], "tracks 100 → 99, explained: 1 tracks removed upstream")
        self.assertIn("explained: 1 segue marks dropped upstream", lines[1])
        self.assertIn("relisten match rate 88.9% → 77.8%, explained: 1 setlist rows", lines[2])
        bare = quality.guards(before, after, {}, tapes_changed=False)
        self.assertTrue(all("not explained" in line for line in bare))
        self.assertEqual(quality.guards(before, before, {}, False), [])


class FakeGitHub:
    def __init__(self, filed=(), labels=()):
        self.filed, self.labels, self.created, self.made = list(filed), set(labels), [], []

    def send(self, method, url, headers, data):
        path = url.split("/repos/o/r", 1)[1]
        body = json.loads(data) if data else None
        if method == "GET" and path.startswith("/issues"):
            page = int(path.rsplit("page=", 1)[1])
            return 200, json.dumps(self.filed[(page - 1) * 100:page * 100])
        if method == "GET" and path.startswith("/labels/"):
            return (200 if path[8:] in self.labels else 404), "{}"
        if path == "/labels":
            self.made.append(body["name"])
            return 201, "{}"
        self.created.append(body)
        return 201, json.dumps({"html_url": "https://github.invalid/o/r/issues/1"})


class Issues(unittest.TestCase):
    ITEMS = [issues.finding("gone a", "discobiscuits.net no longer lists a", ["why"]),
             issues.finding("unplaced X", "The gazetteer cannot place X", ["why"])]

    def test_a_finding_filed_before_open_or_closed_is_not_filed_again(self):
        filed = [{"title": "discobiscuits.net no longer lists a [archive-bot gone a]",
                  "state": "closed"},
                 {"title": "A pull request [archive-bot unplaced X]", "pull_request": {}}]
        gh = FakeGitHub(filed, labels={"bot"})
        new = issues.file_all(github_api.GitHub("t", "o/r", gh.send), self.ITEMS * 2, False,
                              lambda line: None)
        self.assertEqual(keys(new), ["unplaced X"])
        self.assertEqual(gh.made, ["data"])
        self.assertEqual(gh.created[0]["labels"], ["data", "bot"])
        self.assertTrue(gh.created[0]["title"].endswith("[archive-bot unplaced X]"))
        self.assertIn("never edits `archive/db.sqlite`", gh.created[0]["body"])

    def test_a_dry_run_files_nothing(self):
        gh = FakeGitHub()
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            issues.file_all(github_api.GitHub("t", "o/r", gh.send), self.ITEMS, True, print)
        self.assertEqual((gh.created, gh.made), ([], []))
        self.assertIn("would file: The gazetteer cannot place X [archive-bot unplaced X]",
                      out.getvalue())

    def test_every_page_of_issues_is_read(self):
        filed = [{"title": f"t [archive-bot k{i}]"} for i in range(150)]
        gh = github_api.GitHub("t", "o/r", FakeGitHub(filed).send)
        self.assertEqual(len(gh.issues("bot")), 150)

    def test_a_long_list_is_cut_in_the_body(self):
        text = issues.body(issues.finding("k", "t", [str(i) for i in range(150)]))
        self.assertIn("- 99\n- … and 50 more", text)


class CarryForward(unittest.TestCase):
    PATHS = ["archive/db.sqlite"]

    def setUp(self):
        self.work, self.bare = repo_with({"archive/db.sqlite": "main\n", "README": "x\n"})

    def bot_branch(self, text, author=git_ops.NAME, on_main_change=None):
        other = tempfile.mkdtemp(prefix="bot-carry-")
        git(other, "clone", "-q", "-b", "main", self.bare, "c")
        clone = os.path.join(other, "c")
        if on_main_change:
            with open(os.path.join(clone, on_main_change[0]), "w", encoding="utf-8") as fh:
                fh.write(on_main_change[1])
            git(clone, "-c", "user.name=t", "-c", "user.email=t@x.invalid", "commit", "-qam", "m")
            git(clone, "push", "-q", "origin", "main")
        git(clone, "checkout", "-q", "-b", config.BRANCH)
        with open(os.path.join(clone, "archive/db.sqlite"), "w", encoding="utf-8") as fh:
            fh.write(text)
        git(clone, "-c", f"user.name={author}", "-c", "user.email=b@x.invalid", "commit",
            "-qam", "proposal")
        git(clone, "push", "-q", "origin", config.BRANCH)

    def read(self):
        with open(os.path.join(self.work, "archive/db.sqlite"), encoding="utf-8") as fh:
            return fh.read()

    def test_the_open_proposal_is_carried_onto_main(self):
        self.bot_branch("swept\n")
        self.assertTrue(git_ops.carry_forward(self.work, "t", self.PATHS))
        self.assertEqual(self.read(), "swept\n")

    def test_nothing_is_carried_without_a_branch(self):
        self.assertFalse(git_ops.carry_forward(self.work, "t", self.PATHS))

    def test_nothing_is_carried_onto_an_archive_main_has_changed_since(self):
        self.bot_branch("swept\n")
        with open(os.path.join(self.work, "archive/db.sqlite"), "w", encoding="utf-8") as fh:
            fh.write("merged by hand\n")
        git(self.work, "-c", "user.name=t", "-c", "user.email=t@x.invalid", "commit", "-qam",
            "hand")
        self.assertFalse(git_ops.carry_forward(self.work, "t", self.PATHS))
        self.assertEqual(self.read(), "merged by hand\n")

    def test_a_branch_someone_else_pushed_to_is_not_carried(self):
        self.bot_branch("hand edit\n", author="someone")
        self.assertFalse(git_ops.carry_forward(self.work, "t", self.PATHS))
        self.assertEqual(self.read(), "main\n")

    def test_main_moving_elsewhere_still_carries(self):
        self.bot_branch("swept\n", on_main_change=("README", "y\n"))
        self.assertTrue(git_ops.carry_forward(self.work, "t", self.PATHS))
        self.assertEqual(self.read(), "swept\n")


class FakeBotGitHub:
    def __init__(self, *args):
        self.made = []

    def pulls(self, branch):
        return []

    def issues(self, label):
        return []

    def __getattr__(self, name):
        raise AssertionError(f"a dry run must not call GitHub's {name}")


class WeeklyDryRun(unittest.TestCase):
    """refresh.main on a Sunday, in dry-run: the network steps are stubbed, everything after them
    (the add, the checks, the issues, both exports, the guards and the PR body) runs for real on a
    clone-like copy of the committed archive."""

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="bot-sweep-")
        shutil.copytree(os.path.join(HERE, "..", "archive"), os.path.join(self.root, "archive"))
        os.symlink(HERE, os.path.join(self.root, "hub"))
        git(self.root, "init", "-q", "-b", "main")
        git(self.root, "add", "archive")
        git(self.root, "-c", "user.name=t", "-c", "user.email=t@x.invalid", "commit", "-qm", "a")
        self.held = [r[0] for r in rows(os.path.join(self.root, refresh.DB),
                                        "select slug from shows order by slug")]
        self.saved = {n: getattr(refresh, n) for n in
                      ("key_check", "shows_from_source", "tour_feed", "tapes", "log")}
        self.saved_gh = refresh.github_api.GitHub

    def tearDown(self):
        for name, fn in self.saved.items():
            setattr(refresh, name, fn)
        refresh.github_api.GitHub = self.saved_gh
        shutil.rmtree(self.root, ignore_errors=True)

    def test_a_sweep_reports_corrections_drift_guards_and_issues(self):
        src = bundle()
        record = {**src["shows"][2], "averageRating": 1.5}
        sweep = {"v": 1, "add": [], "refresh": [PALLADIUM], "reimport": [], "bulk": 0,
                 "shows": [record], "venues": [], "songs": [],
                 "setlists": {PALLADIUM: src["setlists"][PALLADIUM]}}
        unlisted = "2001-09-11-water-street-music-hall-rochester-ny"
        listing = [{"slug": s} for s in self.held if s != unlisted]
        lines = []
        refresh.key_check = lambda rest: 200
        refresh.shows_from_source = lambda cfg, db, today, weekly: (sweep, listing, self.held)
        refresh.tour_feed = lambda held, today: held
        refresh.tapes = lambda root, today, weekly=False: []
        refresh.log = lines.append
        refresh.github_api.GitHub = FakeBotGitHub
        cfg = {**config.read(ENV), "mode": "dry-run"}
        refresh.main(cfg, self.root, datetime.date(2026, 12, 13))
        text = "\n".join(lines)
        self.assertIn("run: weekly sweep (dry-run)", text)
        self.assertIn(f"would file: discobiscuits.net no longer lists {unlisted} "
                      f"[archive-bot gone {unlisted}]", text)
        self.assertIn("**Setlist changes in shows the archive already held: needs a look**",
                      text)
        self.assertIn("**Source corrections: 1 shows the archive already held", text)
        self.assertIn(f"- {PALLADIUM}: average rating", text)
        self.assertIn("**Regression guards: export.py's own counts that fell**", text)
        self.assertRegex(text, r"- tracks [\d,]+ → [\d,]+, explained: [\d,]+ tracks removed")
        self.assertIn("**This run was the weekly sweep**", text)
        self.assertNotIn("average_rating: `", text)
        self.assertEqual(git(self.root, "branch", "--list", config.BRANCH), "")


if __name__ == "__main__":
    unittest.main()
