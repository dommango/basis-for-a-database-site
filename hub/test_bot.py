"""Tests for the archive bot's rules (hub/bot/): settings, the one rolling PR, and its git.

Run: python3 -m unittest test_bot (from this directory). Offline: GitHub is a fake transport, and
the git checks run against throwaway local repositories, never a network remote.
"""
import base64
import datetime
import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "bot"))

import config  # noqa: E402
import git_ops  # noqa: E402
import github_api  # noqa: E402
import proposal  # noqa: E402
import refresh  # noqa: E402

ENV = {"DISCOBISCUITS_API_KEY": "k-test", "BOT_GITHUB_TOKEN": "t-test"}


def pr(number, state, digest=None, merged=False):
    body = "text" + (f"\n{proposal.MARK.format(digest)}\n" if digest else "")
    return {"number": number, "state": state, "body": body,
            "merged_at": "2026-12-01T00:00:00Z" if merged else None}


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True,
                          check=True).stdout


def repo_with(files):
    """A throwaway repository on main holding `files`, with a bare 'origin' beside it."""
    top = tempfile.mkdtemp(prefix="bot-test-")
    work, bare = os.path.join(top, "work"), os.path.join(top, "origin.git")
    git(top, "init", "--quiet", "--bare", bare)
    git(top, "init", "--quiet", "-b", "main", work)
    for path, text in files.items():
        os.makedirs(os.path.dirname(os.path.join(work, path)), exist_ok=True)
        with open(os.path.join(work, path), "w", encoding="utf-8") as fh:
            fh.write(text)
    git(work, "add", ".")
    git(work, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "init")
    git(work, "remote", "add", "origin", bare)
    git(work, "push", "-q", "origin", "main")
    return work, bare


class Settings(unittest.TestCase):
    def test_the_defaults_and_what_is_required(self):
        self.assertEqual(config.read(ENV), {"key": "k-test", "token": "t-test",
                                            "repo": config.DEFAULT_REPO, "mode": "refresh"})
        for missing in ENV:
            with self.assertRaises(SystemExit):
                config.read({k: v for k, v in ENV.items() if k != missing})

    def test_a_bad_mode_or_repository_is_refused(self):
        with self.assertRaises(SystemExit):
            config.read({**ENV, "BOT_MODE": "merge"})
        with self.assertRaises(SystemExit):
            config.read({**ENV, "BOT_REPO": "https://github.com/x/y"})


class Decide(unittest.TestCase):
    def test_no_pr_yet_opens_one(self):
        self.assertEqual(proposal.decide([], "abc"), ("create", None))

    def test_an_open_pr_is_updated_unless_it_already_holds_the_proposal(self):
        live = pr(5, "open", "old")
        self.assertEqual(proposal.decide([live], "new"), ("update", live))
        self.assertEqual(proposal.decide([pr(5, "open", "new")], "new")[0], "skip")

    def test_a_proposal_closed_without_merging_is_never_made_again(self):
        closed = pr(4, "closed", "abc")
        self.assertEqual(proposal.decide([closed], "abc")[0], "skip")
        self.assertEqual(proposal.decide([pr(6, "open", "x"), closed], "abc")[0], "skip")
        self.assertEqual(proposal.decide([closed], "def"), ("create", None))

    def test_a_merged_proposal_does_not_block_the_same_change_again(self):
        self.assertEqual(proposal.decide([pr(3, "closed", "abc", merged=True)], "abc"),
                         ("create", None))

    def test_the_hash_follows_the_change_and_not_the_order_files_come_in(self):
        a = proposal.digest("diff", {"x.json": b"1", "y.json": b"2"})
        self.assertEqual(a, proposal.digest("diff", {"y.json": b"2", "x.json": b"1"}))
        self.assertNotEqual(a, proposal.digest("diff", {"x.json": b"1", "y.json": b"3"}))
        self.assertNotEqual(a, proposal.digest("other", {"x.json": b"1", "y.json": b"2"}))


class Words(unittest.TestCase):
    def test_the_title_counts_what_changed(self):
        self.assertEqual(proposal.title(["2026-12-16", "2026-12-14", "2026-12-15"], 2, True,
                                        False),
                         "Archive refresh: +3 shows (2026-12-14…16), 2 corrections, "
                         "tour dates updated")
        self.assertEqual(proposal.title(["2026-12-31", "2027-01-01"], 0, False, True),
                         "Archive refresh: +2 shows (2026-12-31…2027-01-01), tapes updated")
        self.assertEqual(proposal.title([], 1, False, False), "Archive refresh: 1 correction")
        self.assertEqual(proposal.title([], 0, False, False, rated=True),
                         "Archive refresh: ratings updated")

    def test_the_body_carries_the_hash_the_notes_and_the_diff(self):
        body = proposal.body("abc123", {"Gone": ["2027-01-06 Vilar"], "Empty": []}, "### Shows",
                             "total 672,333 bytes raw")
        self.assertIn("**Gone**\n\n- 2027-01-06 Vilar", body)
        self.assertNotIn("Empty", body)
        self.assertIn("### Shows", body)
        self.assertTrue(body.rstrip().endswith(proposal.MARK.format("abc123")))
        self.assertEqual(proposal.held({"body": body}), "abc123")

    def test_a_huge_diff_is_cut_but_keeps_its_hash(self):
        body = proposal.body("abc123", {}, "x" * 100_000, "ok")
        self.assertLessEqual(len(body), proposal.BODY_MAX + 1)
        self.assertEqual(proposal.held({"body": body}), "abc123")


class GitHubCalls(unittest.TestCase):
    def test_the_token_rides_only_in_the_header_and_prs_are_listed_newest_first(self):
        sent = []

        def send(method, url, headers, data):
            sent.append((method, url, headers, data))
            return 200, json.dumps([{"number": 2}, {"number": 9}])

        gh = github_api.GitHub("t-test", "owner/repo", send)
        self.assertEqual([p["number"] for p in gh.pulls(config.BRANCH)], [9, 2])
        method, url, headers, _ = sent[0]
        self.assertEqual(headers["Authorization"], "Bearer t-test")
        self.assertNotIn("t-test", url)
        self.assertIn("head=owner:bot/archive-refresh", url)

    def test_a_refusal_stops_the_run(self):
        gh = github_api.GitHub("t", "o/r", lambda *a: (403, "nope"))
        with self.assertRaises(SystemExit):
            gh.create("t", "b", config.BRANCH, config.BASE)


class Git(unittest.TestCase):
    def test_the_token_reaches_git_only_as_an_environment_header(self):
        env = git_ops.auth_env("t-test")
        self.assertEqual(env["GIT_CONFIG_KEY_0"], "http.https://github.com/.extraheader")
        basic = env["GIT_CONFIG_VALUE_0"].split()[-1]
        self.assertEqual(base64.b64decode(basic), b"x-access-token:t-test")

    def test_only_the_bot_branch_is_pushed_and_main_is_untouched(self):
        work, bare = repo_with({"archive/upcoming.json": "{}\n"})
        main_before = git(bare, "rev-parse", "main")
        with open(os.path.join(work, "archive/upcoming.json"), "w", encoding="utf-8") as fh:
            fh.write('{"v":1}\n')
        self.assertEqual(git_ops.changed(work, ["archive/upcoming.json"]),
                         ["archive/upcoming.json"])
        git_ops.commit(work, ["archive/upcoming.json"], "Archive refresh: tour dates updated")
        git_ops.push(work, "t-test")
        self.assertEqual(git(bare, "rev-parse", "main"), main_before)
        self.assertIn("tour dates updated", git(bare, "log", "-1", "--format=%s",
                                                config.BRANCH))
        self.assertEqual(git(bare, "log", "-1", "--format=%an", config.BRANCH).strip(),
                         git_ops.NAME)

    def test_a_branch_that_is_not_a_bot_branch_is_never_pushed(self):
        held = config.BRANCH
        try:
            config.BRANCH = config.BASE
            with self.assertRaises(SystemExit):
                git_ops.push(tempfile.gettempdir(), "t")
        finally:
            config.BRANCH = held

    def test_a_cache_whose_only_change_is_its_date_is_put_back(self):
        old = '{\n"v":1,\n"fetched":"2026-12-01",\n"items":[\n[1]\n]\n}\n'
        work, _ = repo_with({"archive/lma-cache.json": old})
        path = os.path.join(work, "archive/lma-cache.json")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(old.replace("2026-12-01", "2026-12-09"))
        refresh.put_back_stamp_only(work, "archive/lma-cache.json")
        self.assertEqual(git_ops.changed(work, ["archive/lma-cache.json"]), [])
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(old.replace("[1]", "[2]"))
        refresh.put_back_stamp_only(work, "archive/lma-cache.json")
        self.assertEqual(git_ops.changed(work, ["archive/lma-cache.json"]),
                         ["archive/lma-cache.json"])


class Outages(unittest.TestCase):
    def quiet(self, fn, *args):
        held = refresh.log
        try:
            refresh.log = lambda line: None
            return fn(*args)
        finally:
            refresh.log = held

    def test_an_unreadable_tour_feed_keeps_the_dates_still_ahead(self):
        held_get = refresh.fetch_upcoming.get

        def down(url):
            raise SystemExit(f"{url}: unreachable")
        past = ["2026-12-14", "2026-12-14", "A", "B", "PA"]
        ahead = ["2027-01-05", "2027-01-05", "C", "D", "CO"]
        try:
            refresh.fetch_upcoming.get = down
            self.assertEqual(self.quiet(refresh.tour_feed, [past, ahead], "2026-12-20"), [ahead])
        finally:
            refresh.fetch_upcoming.get = held_get

    def test_a_failed_tape_host_leaves_its_cache_as_main_holds_it(self):
        old = '{\n"v":1,\n"fetched":"2026-12-01",\n"shows":[\n["d"]\n]\n}\n'
        work, _ = repo_with({"archive/relisten-cache.json": old,
                             "archive/lma-cache.json": old.replace("shows", "items")})
        held_run = refresh.run_script

        def fail(root, *args):
            with open(args[-1], "w", encoding="utf-8") as fh:
                fh.write("half written")
            raise SystemExit(f"{args[0]} failed")
        try:
            refresh.run_script = fail
            missed = self.quiet(refresh.tapes, work, datetime.date(2026, 12, 20))
        finally:
            refresh.run_script = held_run
        self.assertEqual(missed, list(refresh.CACHES))
        self.assertEqual(git_ops.changed(work, list(refresh.CACHES)), [])


class KeyCheck(unittest.TestCase):
    def test_the_check_logs_the_status_and_rate_limit_headers(self):
        class Rest:
            def request(self, path, params):
                self.asked = (path, params)
                return 200, {"ratelimit-remaining": "299", "x-other": "no"}, "{}"

        rest = Rest()
        lines = []
        held = refresh.log
        try:
            refresh.log = lines.append
            self.assertEqual(refresh.key_check(rest), 200)
        finally:
            refresh.log = held
        self.assertEqual(rest.asked, ("/shows", {"limit": 1}))
        self.assertIn('"ratelimit-remaining": "299"', lines[0])
        self.assertNotIn("x-other", lines[0])


if __name__ == "__main__":
    unittest.main()
