"""What the archive bot proposes, and whether to propose it: the PR's title, body and hash.

A proposal is identified by a hash of what it changes (the row-level archive diff, less the
archive's own metadata, and the bytes of each changed cache), carried in the PR body. That is how a
run knows it has nothing new to say (the open PR already holds this proposal) and how a proposal a
person closed without merging is never opened again: only a change upstream makes a new hash.
"""
import hashlib
import re

MARK = "<!-- archive-bot proposal: {} -->"
MARK_RE = re.compile(r"<!-- archive-bot proposal: (\S+) -->")
BODY_MAX = 60_000

PREAMBLE = (
    "Proposed by the archive bot (`hub/bot/run.py`), which rebuilds this branch from fresh "
    "`main` and force-pushes it on every run that finds something new. Merge it or close it; "
    "please don't push to it, since the next run would overwrite your commit. A proposal closed "
    "without merging is not opened again unless the source changes again.")


def digest(diff_text, files):
    """The proposal's hash: the archive diff's text and each changed file's path and bytes."""
    h = hashlib.sha256(diff_text.encode("utf-8"))
    for path in sorted(files):
        h.update(b"\0" + path.encode() + b"\0" + (files[path] or b""))
    return h.hexdigest()[:16]


def held(pr):
    found = MARK_RE.search(pr.get("body") or "")
    return found.group(1) if found else None


def decide(pulls, proposal):
    """('skip', why), ('update', pr) or ('create', None) for a proposal, given the bot's PRs.

    A proposal some closed, unmerged PR already made is never made again. An open PR is
    updated in place unless it already holds this exact proposal."""
    for pr in pulls:
        if pr["state"] == "closed" and not pr.get("merged_at") and held(pr) == proposal:
            return "skip", f"#{pr['number']} made this proposal and was closed without merging"
    live = next((pr for pr in pulls if pr["state"] == "open"), None)
    if live and held(live) == proposal:
        return "skip", f"#{live['number']} already holds this proposal"
    return ("update", live) if live else ("create", None)


def span(dates):
    first, last = dates[0], dates[-1]
    if first == last:
        return first
    return f"{first}…{last[8:]}" if first[:7] == last[:7] else f"{first}…{last}"


def title(added_dates, corrected, upcoming_changed, tapes_changed, rated=False):
    parts = []
    if added_dates:
        n = len(added_dates)
        parts.append(f"+{n} show{'s' if n != 1 else ''} ({span(sorted(added_dates))})")
    if corrected:
        parts.append(f"{corrected} correction{'s' if corrected != 1 else ''}")
    if upcoming_changed:
        parts.append("tour dates updated")
    if tapes_changed:
        parts.append("tapes updated")
    if rated:
        parts.append("ratings updated")
    return "Archive refresh: " + (", ".join(parts) if parts else "metadata only")


def section(heading, lines):
    return [f"**{heading}**", "", *[f"- {line}" for line in lines], ""] if lines else []


def body(proposal, notes, diff_text, export_line):
    """The PR body. notes: {heading: [lines]} for the reader to act on, in order."""
    out = [PREAMBLE, ""]
    for heading, lines in notes.items():
        out += section(heading, lines)
    out += [f"**Export check:** {export_line}", "",
            "<details><summary>Row-level diff of <code>archive/db.sqlite</code> "
            "(GitHub shows none for the binary file)</summary>", "", diff_text.strip(), "",
            "</details>", "",
            "The text caches (`archive/upcoming.json`, `archive/relisten-cache.json`, "
            "`archive/lma-cache.json`) are one entry per line: their diffs are in the Files tab.",
            ""]
    text = "\n".join(out)
    mark = MARK.format(proposal)
    if len(text) + len(mark) > BODY_MAX:
        text = text[:BODY_MAX - len(mark) - 60] + "\n\n… (cut to fit)\n\n</details>\n"
    return text + "\n" + mark + "\n"
