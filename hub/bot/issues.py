"""What the archive bot files as an issue rather than proposes: a finding a person has to judge.

A finding is (key, title, lines): the key is stable for the same fact (a slug, a date and place,
an adjustment's name, or a check's name and one case), and rides at the end of the issue's title.
An issue with that key, open or closed, means the finding was already filed: it is never filed
twice, so closing an issue is how a person says "seen, leave it". Every issue carries the labels
LABELS, which the bot creates when the repository lacks them.
"""
import hashlib
import re

LABELS = {"data": ("d4c5f9", "A fact in the archive, or how the site reads it"),
          "bot": ("ededed", "Filed or proposed by the archive bot")}
KEY_RE = re.compile(r"\[archive-bot ([^\]]+)\]\s*$")
LIMIT = 100
FOOTER = (
    "Filed by the archive bot (`hub/bot/`). It never edits `archive/db.sqlite` to settle this: "
    "the archive mirrors discobiscuits.net, and a departure from upstream belongs in "
    "`hub/export.py` (CONTRIBUTING.md). Close this issue once handled; the bot files the same "
    "key only once.")


def short_hash(lines):
    return hashlib.sha256("\n".join(sorted(lines)).encode("utf-8")).hexdigest()[:10]


def finding(key, title, lines):
    return {"key": key, "title": title, "lines": list(lines)}


def title(item):
    return f"{item['title']} [archive-bot {item['key']}]"


def body(item):
    lines = item["lines"]
    shown = [f"- {line}" for line in lines[:LIMIT]]
    if len(lines) > LIMIT:
        shown.append(f"- … and {len(lines) - LIMIT:,d} more")
    return "\n".join([*shown, "", FOOTER, ""])


def filed_keys(issues):
    keys = set()
    for issue in issues:
        found = KEY_RE.search(issue.get("title") or "")
        if found:
            keys.add(found.group(1))
    return keys


def to_file(findings, issues):
    """The findings no issue, open or closed, has filed yet, each key once."""
    seen = filed_keys(issues)
    out = []
    for item in findings:
        if item["key"] not in seen:
            seen.add(item["key"])
            out.append(item)
    return out


def file_all(gh, findings, dry_run, log):
    """File what is new; in a dry run only say what would be filed. Returns the new findings."""
    if not findings:
        return []
    new = to_file(findings, gh.issues("bot"))
    if dry_run:
        for item in new:
            log(f"would file: {title(item)}")
    elif new:
        for name, (color, about) in LABELS.items():
            gh.ensure_label(name, color, about)
        for item in new:
            issue = gh.create_issue(title(item), body(item), list(LABELS))
            log(f"issue: {issue['html_url']}")
    log(f"issues: {len(findings)} findings, {len(new)} new")
    return new
