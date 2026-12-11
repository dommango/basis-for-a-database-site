"""The band's announced tour dates, as archive/upcoming.json keeps them, and how they meet the
archive.

Offline: fetch_upcoming.py writes the file from the official feed, export.py reads it. A date
counts as played once the archive holds a show on it in the same city and state, or, where the
two spell the place differently (Beaver Creek on the feed, the town the archive files the venue
under), at the same venue. The feed has no discobiscuits.net slug to match on.

The file is one event per line, sorted by date: [date, end date, venue, city, state].
"""
import json
import os
import re

FOLD = re.compile(r"[^a-z0-9]+")
LEADING_THE = re.compile(r"^the ")


def fold(text):
    return FOLD.sub(" ", LEADING_THE.sub("", (text or "").lower().strip())).strip()


def same_venue(a, b):
    """Two spellings of one venue: equal once folded, or one holding the other."""
    a, b = fold(a), fold(b)
    return bool(a and b) and (a == b or a in b or b in a)


def played(event, shows):
    """True when an archive show matches the event: on a date it covers, same city and state,
    else same venue. shows: (date, venue name, city, state) rows."""
    start, end, venue, city, state = event
    for date, name, s_city, s_state in shows:
        if not start <= date <= (end or start):
            continue
        if (fold(city), fold(state)) == (fold(s_city), fold(s_state)) or same_venue(venue, name):
            return True
    return False


def read(path):
    """The events the file holds, or an empty list when there is no file."""
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)["events"]


def serialize(doc):
    """One event per line, so a diff reads as a list of changed dates."""
    head = {k: v for k, v in doc.items() if k != "events"}
    body = ",\n".join(json.dumps(e, ensure_ascii=False) for e in doc["events"])
    parts = [f"{json.dumps(k)}:{json.dumps(v, ensure_ascii=False)}" for k, v in head.items()]
    parts.append('"events":[\n' + body + "\n]")
    return ("{\n" + ",\n".join(parts) + "\n}\n").encode("utf-8")


def unplayed(events, shows):
    """The events no archive show has flipped to played, as export.py ships them:
    [date, venue, city, state], sorted by date."""
    return sorted([e[0], e[2], e[3], e[4]] for e in events if not played(e, shows))
