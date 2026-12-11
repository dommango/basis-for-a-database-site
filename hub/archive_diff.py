"""Print what changed between two copies of the archive, row by row, as markdown.

Usage: python3 -I archive_diff.py OLD.sqlite NEW.sqlite

archive/db.sqlite is binary, so GitHub shows no diff for it, and its bytes change on every VACUUM
even when no fact has. This compares the two files' rows instead: each table by its primary key
(a table with none, like sit_ins, as a list of whole rows), grouped by kind and, for the tables
that hang off a show, by show. A column that only records when a row was fetched (fetched_at) is
not a change. The meta table is reported last and on its own: a build date moving is not a change
to any fact, so substantive() leaves it out.

Exits 0 either way; prints "No changes." when the two copies hold the same facts.
"""
import collections
import sqlite3
import sys

IGNORED_COLUMNS = frozenset({"fetched_at"})
IGNORED_TABLES = frozenset({"fetch_log", "sqlite_sequence"})
SHOW_KEYED = ("setlist_tracks", "track_flags", "completions", "show_lineup", "sit_ins", "teases")
TITLES = {"shows": "Shows", "venues": "Venues", "songs": "Songs",
          "setlist_tracks": "Setlists", "track_flags": "Performance flags",
          "completions": "Completions", "show_lineup": "Lineups", "sit_ins": "Sit-ins",
          "teases": "Teases", "musicians": "Musicians", "rock_operas": "Rock operas",
          "song_yearly_plays": "Song plays by year", "meta": "Archive metadata"}
ORDER = ("shows", "setlist_tracks", "track_flags", "completions", "show_lineup", "sit_ins",
         "teases", "venues", "songs", "musicians", "rock_operas", "song_yearly_plays")
LIMIT = 60
# The columns an added row of these tables is summed up by; the rest are in the archive.
BRIEF = {"shows": ("venue_name", "venue_city", "venue_state", "count_for_stats",
                   "ratings_count", "status")}


def tables(con):
    return {r[0] for r in con.execute("select name from sqlite_master where type = 'table'")
            } - IGNORED_TABLES


def columns(con, table):
    info = list(con.execute(f"pragma table_info({table})"))
    cols = [r[1] for r in info]
    key = [r[1] for r in sorted(info, key=lambda r: r[5]) if r[5]]
    return cols, key


def read(con, table):
    """{key: {column: value}} for a keyed table; {row: count} for one with no key."""
    cols, key = columns(con, table)
    rows = [dict(zip(cols, r, strict=True)) for r in con.execute(f"select * from {table}")]
    if not key:
        return cols, None, collections.Counter(tuple(r[c] for c in cols) for r in rows)
    return cols, key, {tuple(r[c] for c in key): r for r in rows}


def every_row(cols, key, rows):
    """The rows read() returned, as a plain list of {column: value}."""
    if key:
        return list(rows.values())
    return [dict(zip(cols, t, strict=True)) for t, n in rows.items() for _ in range(n)]


def diff_table(old, new, table):
    """{'added': [...], 'removed': [...], 'changed': [(key, [(col, old, new)])], 'cols', 'key'}.

    A table with no primary key (or whose key changed) is compared as a list of whole rows."""
    ocols, okey, orows = read(old, table)
    ncols, nkey, nrows = read(new, table)
    cols = [c for c in ncols if c in ocols and c not in IGNORED_COLUMNS]
    if okey != nkey or nkey is None:
        def bag(rows):
            return collections.Counter(tuple(r[c] for c in cols) for r in rows)
        olist, nlist = bag(every_row(ocols, okey, orows)), bag(every_row(ncols, nkey, nrows))

        def listed(counter):
            return sorted((dict(zip(cols, t, strict=True)) for t in counter.elements()),
                          key=sort_key)
        return {"cols": cols, "key": None, "added": listed(nlist - olist),
                "removed": listed(olist - nlist), "changed": []}
    added = [nrows[k] for k in sorted(set(nrows) - set(orows), key=sort_key)]
    removed = [orows[k] for k in sorted(set(orows) - set(nrows), key=sort_key)]
    changed = []
    for k in sorted(set(orows) & set(nrows), key=sort_key):
        cells = [(c, orows[k][c], nrows[k][c]) for c in cols if orows[k][c] != nrows[k][c]]
        if cells:
            changed.append((k, cells))
    return {"cols": cols, "key": nkey, "added": added, "removed": removed, "changed": changed}


def sort_key(value):
    """Sort rows or keys that mix None, numbers and text without a TypeError."""
    items = value.values() if isinstance(value, dict) else value
    return tuple((v is None, str(type(v).__name__), v if v is not None else 0) for v in items)


def diff(old_path, new_path):
    """{table: table diff} for every table whose rows differ, plus 'schema' notes if any."""
    old = sqlite3.connect(f"file:{old_path}?mode=ro", uri=True)
    new = sqlite3.connect(f"file:{new_path}?mode=ro", uri=True)
    out = {}
    have_old, have_new = tables(old), tables(new)
    schema = [f"table {t} added" for t in sorted(have_new - have_old)]
    schema += [f"table {t} removed" for t in sorted(have_old - have_new)]
    for table in sorted(have_old & have_new):
        ocols = columns(old, table)[0]
        ncols = columns(new, table)[0]
        schema += [f"{table}.{c} added" for c in ncols if c not in ocols]
        schema += [f"{table}.{c} removed" for c in ocols if c not in ncols]
        d = diff_table(old, new, table)
        if d["added"] or d["removed"] or d["changed"]:
            out[table] = d
    old.close()
    new.close()
    if schema:
        out["schema"] = schema
    return out


def substantive(changes):
    """True when any fact changed: everything except the archive's own metadata."""
    return any(t != "meta" for t in changes)


def fingerprint(changes, volatile=()):
    """A canonical text of the changes for hashing, without the columns named volatile: which
    rows came and went, and which facts moved. Vote counts that drift daily can be left out, so
    a proposal is the same proposal until a fact changes."""
    out = []
    for table in sorted(t for t in changes if t not in ("meta", "schema")):
        d = changes[table]
        keep = [c for c in d["cols"] if c not in volatile]
        for kind in ("added", "removed"):
            out += sorted(f"{table} {kind} {[row[c] for c in keep]!r}" for row in d[kind])
        for k, cells in d["changed"]:
            moved = [(c, a, b) for c, a, b in cells if c not in volatile]
            if moved:
                out.append(f"{table} changed {list(k)!r} {moved!r}")
    out += [f"schema {line}" for line in changes.get("schema", [])]
    return "\n".join(out)


def drop_columns(changes, dropped):
    """The changes without the changed cells of the columns named, and without any changed row
    left with none: for showing vote-count drift as a summary rather than row by row."""
    out = {}
    for table, d in changes.items():
        if table in ("meta", "schema"):
            out[table] = d
            continue
        changed = [(k, kept) for k, cells in d["changed"]
                   if (kept := [cell for cell in cells if cell[0] not in dropped])]
        if d["added"] or d["removed"] or changed:
            out[table] = {**d, "changed": changed}
    return out


def shows_touched(changes, volatile=()):
    """(new show slugs, slugs of shows already held whose facts changed), a change only to the
    columns named volatile not counting."""
    shows = changes.get("shows", {})
    added = {r["slug"] for r in shows.get("added", [])}
    touched = {k[0] for k, cells in shows.get("changed", [])
               if any(c not in volatile for c, _, _ in cells)}
    for table in SHOW_KEYED:
        d = changes.get(table, {})
        touched |= {r["show_slug"] for r in d.get("added", []) + d.get("removed", [])}
        touched |= {dict(zip(d["key"], k, strict=True))["show_slug"]
                    for k, _ in d.get("changed", [])}
    return sorted(added), sorted(touched - added)


def cell(value):
    if value is None:
        return "∅"
    text = str(value).replace("\n", " ").replace("|", "\\|")
    return f"`{text[:117]}…`" if len(text) > 120 else f"`{text}`"


def describe(row, cols, skip=()):
    return ", ".join(f"{c}={cell(row[c])}" for c in cols if c not in skip and row[c] is not None)


def capped(lines):
    if len(lines) <= LIMIT:
        return lines
    return [*lines[:LIMIT], f"- … and {len(lines) - LIMIT:,d} more"]


def render_table(table, d):
    lines = []
    key = d["key"] or []
    brief = BRIEF.get(table)
    for row in d["added"]:
        if brief:
            named = " ".join(str(row[c]) for c in key)
            lines.append(f"- added {named}: {describe(row, brief)}")
        else:
            lines.append(f"- added {describe(row, d['cols'])}")
    for row in d["removed"]:
        lines.append(f"- removed {describe(row, d['cols'])}")
    for k, cells in d["changed"]:
        what = ", ".join(f"{c}: {cell(a)} → {cell(b)}" for c, a, b in cells)
        lines.append(f"- {' '.join(str(x) for x in k) if key else ''}: {what}")
    return capped(lines)


def track_line(row):
    segue = f" {row['segue']}" if row.get("segue") else ""
    return f"{row['set_name']} {row['position']}: {row['song_title']}{segue}"


def place(row):
    """Where a row sits inside its show, for ordering: set in the page's order, then position."""
    sets = ("S1", "S2", "S3", "S4", "E1", "E2")
    name = row.get("set_name")
    return (sets.index(name) if name in sets else len(sets), str(name or ""),
            row.get("position") or 0)


def render_show_table(table, d):
    """A show-keyed table, one sub-list per show, each show's rows in set order."""
    by_show = collections.defaultdict(list)
    for kind, rows in (("added", d["added"]), ("removed", d["removed"])):
        for row in rows:
            text = (track_line(row) if table == "setlist_tracks"
                    else describe(row, d["cols"], skip=("show_slug",)))
            by_show[row["show_slug"]].append((place(row), f"  - {kind} {text}"))
    for k, cells in d["changed"]:
        named = dict(zip(d["key"], k, strict=True))
        where = " ".join(str(named[c]) for c in d["key"] if c != "show_slug")
        what = ", ".join(f"{c}: {cell(a)} → {cell(b)}" for c, a, b in cells)
        by_show[named["show_slug"]].append((place(named), f"  - {where}: {what}"))
    lines = []
    for slug in sorted(by_show):
        lines.append(f"- {slug}")
        lines += [text for _, text in sorted(by_show[slug], key=lambda p: p[0])]
    return capped(lines)


def render(changes):
    """The whole diff as markdown, grouped by kind."""
    if not changes:
        return "No changes.\n"
    out = []
    names = [t for t in ORDER if t in changes]
    names += sorted(t for t in changes if t not in ORDER and t not in ("meta", "schema"))
    names += [t for t in ("meta",) if t in changes]
    for table in names:
        d = changes[table]
        count = len(d["added"]) + len(d["removed"]) + len(d["changed"])
        out.append(f"### {TITLES.get(table, table)} ({count:,d})")
        out += (render_show_table(table, d) if table in SHOW_KEYED else render_table(table, d))
        out.append("")
    if "schema" in changes:
        out.append("### Schema")
        out += [f"- {line}" for line in changes["schema"]]
        out.append("")
    return "\n".join(out)


def main(argv):
    if len(argv) != 3:
        raise SystemExit(__doc__)
    sys.stdout.write(render(diff(argv[1], argv[2])))


if __name__ == "__main__":
    main(sys.argv)
