"""Load the source's own per-track facts from a get_setlists raw cache into the archive.

Usage: python3 -I import_setlists.py RAW_CACHE [db.sqlite]
RAW_CACHE is what fetch_setlists.py wrote. Default archive: export.DB ($BISCO_DB, or db.sqlite in
$BISCO_ARCHIVE_DIR or ../archive).

Checks the cache's shape first and changes nothing if any field the import reads has changed
shape (verify()): the page would trust these flags over its own rules, so a source that starts
sending something else must stop the import, not slip through. Then, for every show and track
the archive already holds, it adds what the source knows beyond the setlist itself: the
source's track id, its all-timer mark, its duration, its performance flags (any value), the
earlier tracks a track completes (kept as given, even when that show is not in the archive),
the lineup and the sit-ins. The setlist columns it does not own (title, segue, notes) are left
as they are, so data.json is unchanged until a view reads the new tables.

Annotation text is stored raw in setlist_tracks.annotations; sanitize_archive.py turns it into
the teases table and then empties it, like the other fan notes. Run sanitize after this.
"""
import json
import os
import re
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export  # noqa: E402

KNOWN_FLAGS = ("INVERTED", "UNFINISHED", "DYSLEXIC", "BEGINNING_ONLY", "MIDDLE_ONLY",
               "ENDING_ONLY")
FLAG_RE = re.compile(r"^[A-Z][A-Z_]*$")
NEW_COLUMNS = (("all_timer", "integer"), ("duration_sec", "integer"), ("track_uuid", "text"),
               ("annotations", "text"))
SCHEMA = """
create table if not exists track_flags (
    show_slug text not null references shows(slug), set_name text not null,
    position integer not null, flag text not null,
    primary key (show_slug, set_name, position, flag));
create table if not exists completions (
    show_slug text not null references shows(slug), set_name text not null,
    position integer not null,
    completed_show_slug text not null, completed_set text not null,
    completed_position integer not null,
    primary key (show_slug, set_name, position,
                 completed_show_slug, completed_set, completed_position));
create table if not exists musicians (slug text primary key, name text);
create table if not exists show_lineup (
    show_slug text not null references shows(slug),
    musician text not null references musicians(slug), instruments text,
    primary key (show_slug, musician));
create table if not exists sit_ins (
    show_slug text not null references shows(slug), set_name text, position integer,
    musician text not null references musicians(slug), instruments text);
create index if not exists idx_sit_ins_show on sit_ins(show_slug);
create table if not exists teases (
    show_slug text not null references shows(slug), set_name text not null,
    position integer not null, kind text not null, title text not null, artist text,
    song_slug text references songs(slug));
create index if not exists idx_teases_show on teases(show_slug);
"""
RICH_TABLES = ("track_flags", "completions", "show_lineup", "sit_ins", "teases")

# What each field the import reads must look like: a missing optional field is fine, a field
# that is there in another shape is not.
STR, INT, BOOL, LIST, DICT = (str,), (int,), (bool,), (list,), (dict,)
NUMBER, OPT_STR, OPT_BOOL = (int, float), (str, type(None)), (bool, type(None))
SETLIST_FIELDS = {"showSlug": STR, "sets": LIST, "lineup": LIST}
SET_FIELDS = {"label": STR, "tracks": LIST}
TRACK_FIELDS = {"id": STR, "position": INT, "songTitle": STR, "songSlug": OPT_STR,
                "segue": OPT_STR, "flags": LIST, "completes": LIST, "annotations": LIST,
                "trackMusicians": LIST, "note": OPT_STR,
                "duration": NUMBER + (type(None),), "allTimer": OPT_BOOL}
MUSICIAN_FIELDS = {"musicianSlug": STR, "musicianName": OPT_STR, "instruments": LIST,
                   "knownFrom": OPT_STR, "present": OPT_BOOL}
COMPLETES_FIELDS = {"showSlug": STR, "set": STR, "position": INT}
REQUIRED = {"setlist": ("showSlug", "sets"), "set": ("label", "tracks"),
            "track": ("position", "songTitle"), "musician": ("musicianSlug",),
            "completes": ("showSlug", "set", "position")}


def check(where, kind, value, fields):
    """Problems with one object: not an object, a required field missing, a field misshapen."""
    if not isinstance(value, dict):
        return [f"{where}: a {kind} is {type(value).__name__}, not an object"]
    out = [f"{where}: {kind} has no {k}" for k in REQUIRED[kind] if k not in value]
    for key, types in fields.items():
        if key in value and not fits(value[key], types):
            out.append(f"{where}: {kind}.{key} is {type(value[key]).__name__}")
    return out


def fits(value, types):
    """isinstance, except that True and False are never numbers here."""
    if isinstance(value, bool):
        return bool in types
    return isinstance(value, types)


def check_musician(where, m):
    out = check(where, "musician", m, MUSICIAN_FIELDS)
    if isinstance(m, dict):
        for i in m.get("instruments") or []:
            if not isinstance(i, (str, dict)):
                out.append(f"{where}: an instrument is {type(i).__name__}")
    return out


def check_track(where, t):
    out = check(where, "track", t, TRACK_FIELDS)
    if out:
        return out
    for flag in t.get("flags") or []:
        if not (isinstance(flag, str) and FLAG_RE.match(flag)):
            out.append(f"{where}: flag {flag!r} is not an upper-case word")
    for c in t.get("completes") or []:
        out += check(where, "completes", c, COMPLETES_FIELDS)
    out += [f"{where}: an annotation is {type(a).__name__}"
            for a in t.get("annotations") or [] if not isinstance(a, str)]
    for m in t.get("trackMusicians") or []:
        out += check_musician(where, m)
    return out


def verify(cache):
    """Every shape problem in the cache, as one line each: empty when the import may go ahead."""
    setlists = cache.get("setlists") if isinstance(cache, dict) else None
    if not isinstance(setlists, dict):
        return ["the cache has no setlists object"]
    out = []
    for slug, item in sorted(setlists.items()):
        problems = check(slug, "setlist", item, SETLIST_FIELDS)
        if problems:
            out += problems
            continue
        if item["showSlug"] != slug:
            out.append(f"{slug}: filed under another show's slug ({item['showSlug']})")
        for m in item.get("lineup") or []:
            out += check_musician(f"{slug} lineup", m)
        for s in item["sets"]:
            set_problems = check(slug, "set", s, SET_FIELDS)
            out += set_problems
            for t in [] if set_problems else s["tracks"]:
                out += check_track(f"{slug} {s['label']}", t)
    return out


def new_flags(cache):
    """Flag values the source sends that KNOWN_FLAGS does not list yet: kept, but worth a look."""
    return sorted({f for item in cache["setlists"].values() for s in item["sets"]
                   for t in s["tracks"] for f in t.get("flags") or []} - set(KNOWN_FLAGS))


def ensure_schema(con):
    have = {row[1] for row in con.execute("pragma table_info(setlist_tracks)")}
    for name, kind in NEW_COLUMNS:
        if name not in have:
            con.execute(f"alter table setlist_tracks add column {name} {kind}")
    con.executescript(SCHEMA)


def instruments(entry):
    names = [i if isinstance(i, str) else i.get("name") or i.get("slug") or ""
             for i in entry.get("instruments") or []]
    return ", ".join(n for n in names if n) or None


def add_musician(con, m):
    con.execute("insert into musicians (slug, name) values (?, ?) on conflict(slug) do update "
                "set name = coalesce(excluded.name, musicians.name)",
                (m["musicianSlug"], m.get("musicianName")))


def same_song(ours, theirs):
    return export.tidy_title(ours or "").casefold() == export.tidy_title(theirs or "").casefold()


def import_track(con, slug, label, t):
    """One track's facts, onto the archive row it matches; False when there is no such row."""
    row = con.execute("select song_title from setlist_tracks where show_slug = ? and "
                      "set_name = ? and position = ?", (slug, label, t["position"])).fetchone()
    if not row or not same_song(row[0], t["songTitle"]):
        return False
    key = (slug, label, t["position"])
    duration = t.get("duration")
    con.execute("update setlist_tracks set all_timer = ?, duration_sec = ?, track_uuid = ?, "
                "annotations = ? where show_slug = ? and set_name = ? and position = ?",
                (int(bool(t.get("allTimer"))), round(duration) if duration else None,
                 t.get("id"), json.dumps(t["annotations"], ensure_ascii=False)
                 if t.get("annotations") else None, *key))
    for flag in t.get("flags") or []:
        con.execute("insert or ignore into track_flags values (?, ?, ?, ?)", (*key, flag))
    for c in t.get("completes") or []:
        con.execute("insert or ignore into completions values (?, ?, ?, ?, ?, ?)",
                    (*key, c["showSlug"], c["set"], c["position"]))
    for m in t.get("trackMusicians") or []:
        if m.get("present") is not False:
            add_musician(con, m)
            con.execute("insert into sit_ins values (?, ?, ?, ?, ?)",
                        (*key, m["musicianSlug"], instruments(m)))
    return True


def import_show(con, item):
    """One show's lineup, whole-show guests and tracks; the tracks it could not place."""
    slug = item["showSlug"]
    for table in RICH_TABLES:
        con.execute(f"delete from {table} where show_slug = ?", (slug,))
    for m in item.get("lineup") or []:
        add_musician(con, m)
        con.execute("insert or replace into show_lineup values (?, ?, ?)",
                    (slug, m["musicianSlug"], instruments(m)))
        if m.get("knownFrom"):
            con.execute("insert into sit_ins values (?, null, null, ?, ?)",
                        (slug, m["musicianSlug"], instruments(m)))
    return [f"{slug} {s['label']} {t['position']} {t['songTitle']}"
            for s in item["sets"] for t in s["tracks"]
            if not import_track(con, slug, s["label"], t)]


def import_cache(con, cache):
    """Load the whole cache in one transaction: (shows loaded, shows unknown, tracks unplaced)."""
    problems = verify(cache)
    if problems:
        raise SystemExit("the source changed shape; nothing imported:\n  " +
                         "\n  ".join(problems[:40]))
    known = {r[0] for r in con.execute("select slug from shows")}
    ensure_schema(con)
    loaded, unknown, unplaced = [], [], []
    with con:
        for slug, item in sorted(cache["setlists"].items()):
            if slug not in known:
                unknown.append(slug)
                continue
            unplaced += import_show(con, item)
            loaded.append(slug)
    return loaded, unknown, unplaced


def main(argv):
    if len(argv) < 2:
        raise SystemExit(__doc__)
    db = argv[2] if len(argv) > 2 else export.DB
    with open(argv[1], encoding="utf-8") as fh:
        cache = json.load(fh)
    con = sqlite3.connect(db)
    loaded, unknown, unplaced = import_cache(con, cache)
    con.close()
    out = [f"{len(loaded):,d} shows loaded into {db}"]
    if unknown:
        out.append(f"{len(unknown):,d} shows the archive does not hold, skipped: "
                   + ", ".join(unknown[:10]))
    if unplaced:
        out.append(f"{len(unplaced):,d} tracks with no matching archive row, skipped:\n  "
                   + "\n  ".join(unplaced[:40]))
    flags = new_flags(cache)
    if flags:
        out.append("flags not seen before, kept as sent: " + ", ".join(flags))
    sys.stdout.write("\n".join(out) + "\nnext: python3 -I sanitize_archive.py\n")


if __name__ == "__main__":
    main(sys.argv)
