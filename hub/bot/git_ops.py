"""The archive bot's git: clone main, commit the refresh on the bot branch, force-push that branch.

The token reaches git only through the environment (an http.extraHeader set by GIT_CONFIG_*), so it
is never on a command line, in .git/config or in any log. The bot pushes exactly one ref, the bot
branch, and refuses to push if that ever names the base branch.
"""
import base64
import os
import subprocess

import config

NAME = "archive-bot"
EMAIL = "archive-bot@users.noreply.github.com"


def auth_env(token):
    """The environment that hands git the token for github.com, and nothing else."""
    basic = base64.b64encode(f"x-access-token:{token}".encode()).decode()
    return {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
            "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {basic}"}


def git(args, cwd=None, env=None):
    """Run one git command; SystemExit with git's own message when it fails."""
    done = subprocess.run(["git", *args], cwd=cwd, env=env, capture_output=True, text=True,
                          check=False)
    if done.returncode:
        raise SystemExit(f"git {args[0]} failed: {done.stderr.strip()[:500]}")
    return done.stdout


def clone(repo, dest, token):
    git(["clone", "--quiet", "--depth", "1", "--branch", config.BASE,
         f"https://github.com/{repo}.git", dest], env=auth_env(token))


def changed(cwd, paths):
    """The paths among `paths` whose content differs from the commit the clone is on."""
    out = git(["status", "--porcelain", "--", *paths], cwd=cwd)
    return sorted(line[3:] for line in out.splitlines() if line.strip())


def committed(cwd, path):
    """A file's bytes as the clone's commit holds them, or None if it holds no such file."""
    done = subprocess.run(["git", "show", f"HEAD:{path}"], cwd=cwd, capture_output=True,
                          check=False)
    return done.stdout if done.returncode == 0 else None


def carry_forward(cwd, token, paths):
    """Put the open proposal's copies of `paths` in the clone, so a run adds to it rather than
    dropping it: a Sunday sweep's corrections are not in a Monday run's daily windows, and the
    branch is rebuilt on every run. Only when the branch's tip is the bot's own commit and the
    main it was built on held the same `paths` as main does now (main can have moved, but not
    under the archive). Returns True when it carried the files over."""
    env = auth_env(token)
    fetched = subprocess.run(["git", "fetch", "--quiet", "--depth", "2", "origin",
                              f"refs/heads/{config.BRANCH}"], cwd=cwd, env=env,
                             capture_output=True, check=False)
    if fetched.returncode:
        return False
    author = git(["log", "-1", "--format=%an", "FETCH_HEAD"], cwd=cwd).strip()
    same = subprocess.run(["git", "diff", "--quiet", "FETCH_HEAD^", "HEAD", "--", *paths],
                          cwd=cwd, capture_output=True, check=False)
    if author != NAME or same.returncode:
        return False
    git(["checkout", "FETCH_HEAD", "--", *paths], cwd=cwd)
    return True


def commit(cwd, paths, message):
    """Commit the paths on the bot branch, started fresh from the clone's main."""
    git(["checkout", "--quiet", "-B", config.BRANCH], cwd=cwd)
    git(["add", "--", *paths], cwd=cwd)
    git(["-c", f"user.name={NAME}", "-c", f"user.email={EMAIL}", "commit", "--quiet",
         "-m", message], cwd=cwd)


def push(cwd, token):
    """Force-push the bot branch: it is rebuilt on fresh main every run, by design."""
    if config.BRANCH == config.BASE or not config.BRANCH.startswith("bot/"):
        raise SystemExit(f"refusing to push to {config.BRANCH}")
    git(["push", "--quiet", "--force", "origin", f"HEAD:refs/heads/{config.BRANCH}"], cwd=cwd,
        env=auth_env(token))
