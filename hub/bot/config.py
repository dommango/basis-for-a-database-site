"""The archive bot's settings, read once from the environment and checked here, at the boundary.

DISCOBISCUITS_API_KEY  the discobiscuits.net API key (REST and MCP), sent only as a Bearer token
BOT_GITHUB_TOKEN       a fine-grained token for this one repository: Contents, Pull requests and
                       Issues read/write. It clones the private repo, pushes the bot branch and
                       opens the pull request; it is handed to git in the environment, never on a
                       command line, and never printed
BOT_REPO               owner/name of the repository (default dommango/basis-for-a-database)
BOT_MODE               check: clone, make one keyed API request, log what came back, stop
                       dry-run: do the whole refresh and print the pull request, push nothing
                       refresh (default): the daily run, ending in a pushed branch and a PR

The run on Sundays (UTC) is also the weekly full sweep.
"""
import re

MODES = ("check", "dry-run", "refresh")
REPO = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
DEFAULT_REPO = "dommango/basis-for-a-database"
BRANCH = "bot/archive-refresh"
BASE = "main"


def read(environ):
    """The settings as a dict, or SystemExit naming the first one that is missing or wrong."""
    key = (environ.get("DISCOBISCUITS_API_KEY") or "").strip()
    token = (environ.get("BOT_GITHUB_TOKEN") or "").strip()
    repo = (environ.get("BOT_REPO") or DEFAULT_REPO).strip()
    mode = (environ.get("BOT_MODE") or "refresh").strip()
    if not key:
        raise SystemExit("set DISCOBISCUITS_API_KEY on the bot service")
    if not token:
        raise SystemExit("set BOT_GITHUB_TOKEN on the bot service")
    if not REPO.match(repo):
        raise SystemExit(f"BOT_REPO must be owner/name, not {repo!r}")
    if mode not in MODES:
        raise SystemExit(f"BOT_MODE must be one of {', '.join(MODES)}, not {mode!r}")
    return {"key": key, "token": token, "repo": repo, "mode": mode}


def is_sweep(today):
    """True when this run is the weekly full sweep: Sundays (UTC)."""
    return today.weekday() == 6
