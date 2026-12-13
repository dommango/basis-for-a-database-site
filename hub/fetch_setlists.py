"""Fetch every show's full setlist from the discobiscuits.net MCP get_setlists tool, to a cache.

Usage: DISCOBISCUITS_API_KEY=... python3 -I fetch_setlists.py [cache.json] [db.sqlite]
Default cache: $BISCO_PRIVATE/setlists-raw.json, or ../private/setlists-raw.json (gitignored).
Default archive: export.DB ($BISCO_DB, or db.sqlite in $BISCO_ARCHIVE_DIR or ../archive), which
supplies the show slugs to ask for.

Hand-run, with your own API key: create one under Settings on your discobiscuits.net profile
(see https://discobiscuits.net/mcp-info; personal, non-commercial use). It is sent as a Bearer
token, read from the DISCOBISCUITS_API_KEY environment variable only, and never printed or
written anywhere. Never part of the build or the tests. Besides the other hub fetchers, only the
server's /admin/game setlist pre-fill (server/game/source.js) reaches discobiscuits.net.

Asks get_setlists for BATCH shows at a time and spaces every request at least MIN_GAP seconds
apart, under the source's 60 requests a minute. The cache is rewritten after every batch, so a
stopped or failed run picks up where it left off: run it again and it asks only for the shows
the cache does not hold yet. The cache holds the source's fan-written annotation and note text,
so it is refused anywhere git could stage it (keep it outside the repository or under private/).
Then run import_setlists.py and sanitize_archive.py.
"""
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export  # noqa: E402  (needs HERE on the path first)

ROOT = os.path.normpath(os.path.join(HERE, ".."))
PRIVATE_DIR = os.environ.get("BISCO_PRIVATE", os.path.join(ROOT, "private"))
MCP_URL = "https://discobiscuits.net/mcp"
TOOL = "get_setlists"
KEY_VAR = "DISCOBISCUITS_API_KEY"
BATCH = 25
MIN_GAP = 1.1
TRIES = 4
CONTACT = "https://github.com/dommango/basis-for-a-database-site"
# The source's API terms ask every client to name its app and how to reach whoever runs it.
UA = f"basis-for-a-database/1.0 (personal, non-commercial fan archive; +{CONTACT})"
PROTOCOL = "2025-06-18"
BARE_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def ignored(path, root=ROOT):
    """True when git would never stage `path`: outside the repository, or ignored inside it."""
    rel = os.path.relpath(os.path.realpath(path), os.path.realpath(root))
    if rel == os.pardir or rel.startswith(os.pardir + os.sep):
        return True
    done = subprocess.run(["git", "-C", root, "check-ignore", "-q", "--no-index", rel],
                          capture_output=True, check=False)
    return done.returncode == 0


class Client:
    """A JSON-RPC session with the MCP server: every POST waits its turn under the rate limit."""

    def __init__(self, key, post=None, clock=time.monotonic, sleep=time.sleep):
        self.headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json",
                        "Accept": "application/json, text/event-stream", "User-Agent": UA}
        self.post = post or http_post
        self.clock, self.sleep = clock, sleep
        self.last = None
        self.ids = 0

    def wait_turn(self):
        if self.last is not None:
            wait = MIN_GAP - (self.clock() - self.last)
            if wait > 0:
                self.sleep(wait)
        self.last = self.clock()

    def send(self, method, params=None, notify=False):
        body = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            body["params"] = params
        if not notify:
            self.ids += 1
            body["id"] = self.ids
        for attempt in range(1, TRIES + 1):
            self.wait_turn()
            status, raw, text = self.post(MCP_URL, self.headers, json.dumps(body).encode())
            headers = {name.lower(): value for name, value in raw.items()}
            if status == 429 or status >= 500:
                self.sleep(5 * attempt)
                continue
            if status in (401, 403):
                raise SystemExit(f"{method}: HTTP {status}. Check that {KEY_VAR} holds a "
                                 "current discobiscuits.net API key")
            if status >= 400:
                raise SystemExit(f"{method}: HTTP {status}")
            session = headers.get("mcp-session-id")
            if session:
                self.headers["Mcp-Session-Id"] = session
            return None if notify else rpc_result(method, headers.get("content-type", ""), text)
        raise SystemExit(f"{method}: still refused after {TRIES} tries")

    def open(self):
        """Start the session on whatever protocol version the server answers with.

        PROTOCOL is only what this client asks for: a server may settle on an older version
        (discobiscuits.net answers 2024-11-05), and the one tool call this makes reads the same
        under either. The version the server chose is sent back on every later request.
        """
        result = self.send("initialize", {
            "protocolVersion": PROTOCOL, "capabilities": {},
            "clientInfo": {"name": "basis-for-a-database", "version": "1.0"}})
        version = result.get("protocolVersion") if isinstance(result, dict) else None
        if isinstance(version, str) and version:
            self.headers["MCP-Protocol-Version"] = version
        self.send("notifications/initialized", notify=True)

    def call(self, tool, arguments):
        result = self.send("tools/call", {"name": tool, "arguments": arguments})
        if result.get("isError"):
            raise SystemExit(f"{tool} said: {json.dumps(result.get('content'))[:300]}")
        if "structuredContent" in result:
            return result["structuredContent"]
        text = "\n".join(c.get("text", "") for c in result.get("content", [])
                         if c.get("type") == "text")
        return json.loads(text)


def http_post(url, headers, data):
    """One POST: (status, headers, body text). An HTTP error status is returned, not raised."""
    request = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return response.status, dict(response.headers), response.read().decode("utf-8")
    except urllib.error.HTTPError as err:
        return err.code, dict(err.headers or {}), ""


def rpc_result(method, content_type, text):
    """The JSON-RPC result from a plain JSON reply or a server-sent event stream."""
    if "text/event-stream" in content_type:
        events = [json.loads(line[5:]) for line in text.splitlines()
                  if line.startswith("data:") and line[5:].strip()]
        message = next((e for e in events if "result" in e or "error" in e), {})
    else:
        message = json.loads(text) if text else {}
    if "error" in message:
        raise SystemExit(f"{method}: {json.dumps(message['error'])[:300]}")
    if "result" not in message:
        raise SystemExit(f"{method}: no result in the reply")
    return message["result"]


def api_key(environ):
    key = (environ.get(KEY_VAR) or "").strip()
    if not key:
        raise SystemExit(f"set {KEY_VAR} to your discobiscuits.net API key (it is never stored)")
    return key


def archive_slugs(db_path):
    """The source slug of every show the archive holds. A placeholder the source has no setlist
    for is refused and kept in the cache's errors, which costs one slot of one batch."""
    con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    rows = con.execute("select slug from shows order by date, slug").fetchall()
    con.close()
    return source_slugs([r[0] for r in rows])


def source_slugs(slugs):
    """The slugs to ask the source for: a bare-date row (2025-10-31) is a copy the archive's
    setlist recovery stored beside the real row for that date, a slug the source does not know.
    When exactly one other row holds that date, its slug is the source's, and it is asked for
    once; a bare date with no such row is still asked for as it is."""
    out = []
    for slug in slugs:
        if BARE_DATE.match(slug):
            dated = [s for s in slugs if s.startswith(f"{slug}-")]
            if len(dated) == 1:
                continue
        out.append(slug)
    return out


def read_cache(path):
    if not os.path.exists(path):
        return {"v": 1, "source": MCP_URL, "tool": TOOL, "fetched": None,
                "setlists": {}, "errors": {}}
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def write_cache(path, cache):
    """Write through a temporary file, so a stopped run never leaves half a cache."""
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(cache, fh, ensure_ascii=False, sort_keys=True)
    os.replace(tmp, path)


def merge(cache, asked, reply):
    """The cache with one batch's reply folded in: each setlist by its slug, each refusal kept."""
    setlists = dict(cache["setlists"])
    errors = {s: e for s, e in cache["errors"].items() if s not in asked}
    for item in reply.get("setlists") or []:
        setlists[item["showSlug"]] = item
    for err in reply.get("errors") or []:
        errors[err.get("slug")] = str(err.get("error"))
    for slug in asked:
        if slug not in setlists and slug not in errors:
            errors[slug] = "not in the reply"
    return {**cache, "setlists": setlists, "errors": errors, "fetched": time.strftime("%Y-%m-%d")}


def fetch(client, slugs, cache, save):
    """Ask for every slug the cache does not hold yet, BATCH at a time, saving after each.
    A refusal of a slug no longer asked for (one source_slugs now maps) is dropped first."""
    wanted = set(slugs)
    errors = {s: e for s, e in cache["errors"].items() if s in wanted}
    if errors != cache["errors"]:
        cache = {**cache, "errors": errors}
        save(cache)
    todo = [s for s in slugs if s not in cache["setlists"]]
    if not todo:
        return cache
    client.open()
    for i in range(0, len(todo), BATCH):
        asked = todo[i:i + BATCH]
        cache = merge(cache, asked, client.call(TOOL, {"showSlugs": asked}))
        save(cache)
        sys.stdout.write(f"{min(i + BATCH, len(todo)):,d}/{len(todo):,d}\n")
    return cache


def main(argv):
    out = argv[1] if len(argv) > 1 else os.path.join(PRIVATE_DIR, "setlists-raw.json")
    db = argv[2] if len(argv) > 2 else export.DB
    if not ignored(out):
        raise SystemExit(f"refusing to write {out}: git could stage it")
    client = Client(api_key(os.environ))
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    cache = fetch(client, archive_slugs(db), read_cache(out), lambda c: write_cache(out, c))
    sys.stdout.write(f"{len(cache['setlists']):,d} setlists, {len(cache['errors']):,d} refused "
                     f"-> {os.path.abspath(out)}\n")


if __name__ == "__main__":
    main(sys.argv)
