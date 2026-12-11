"""The archive bot: Railway runs this once a day on a cron schedule, and it exits.

Usage: python3 -I hub/bot/run.py   (settings from the environment: see config.py)

The image holds only this folder. Each run clones fresh main into a temporary folder and runs
that clone's own copy of this script, so the bot always acts on today's archive with today's
code, never on what was current when the image was built. Inside the clone it does the work
refresh.py describes: in BOT_MODE=check only the one keyed request that proves the key works
from here; in dry-run everything but the push, printing the pull request it would open.

It pushes only to the bot branch and opens or updates one pull request; it never pushes to main
and never merges. It keeps no state of its own: git is the state.
"""
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import config  # noqa: E402
import git_ops  # noqa: E402

CLONE_VAR = "BOT_CLONE"


def bootstrap(cfg):
    """Clone main and hand over to the clone's own run.py; the folder is removed afterwards."""
    work = tempfile.mkdtemp(prefix="archive-bot-clone-")
    try:
        root = os.path.join(work, "repo")
        git_ops.clone(cfg["repo"], root, cfg["token"])
        sys.stdout.write(f"cloned {cfg['repo']}@{config.BASE}\n")
        sys.stdout.flush()
        script = os.path.join(root, "hub", "bot", "run.py")
        return os.spawnve(os.P_WAIT, sys.executable, [sys.executable, "-I", script],
                          {**os.environ, CLONE_VAR: "1"})
    finally:
        shutil.rmtree(work, ignore_errors=True)


def main():
    cfg = config.read(os.environ)
    if not os.environ.get(CLONE_VAR):
        sys.exit(bootstrap(cfg))
    import refresh
    refresh.main(cfg, os.path.dirname(os.path.dirname(HERE)))


if __name__ == "__main__":
    main()
