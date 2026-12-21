# Setting up the private data repo split

This is the exact, human-only setup for the plan in README's "The real
archive from a separate data repo": the code lives in a public repo, the real
archive in a private one, and the live site's build clones the archive at
build time. The mechanism (the Dockerfile's conditional clone) is inert until
the steps below are carried out: nothing here changes a build that has
neither variable set.

## The two repos, named exactly

1. **Code repo:** [`dommango/basis-for-a-database-site`](https://github.com/dommango/basis-for-a-database-site),
   public. One starting commit cut from the code, with no `archive/` and no
   history. CI there builds and tests on the invented fixture archive only.
2. **Data repo:** `dommango/basis-for-a-database`, private. `archive/` stays
   here, and the refresh bot keeps committing its data changes here. It still
   holds the code it had, but the live site is not built from it once step 3
   below is done.

## Token permissions on the data repo, minimal and confirmed

Two separate consumers use the data repo, each with its own fine-grained
token scoped to `dommango/basis-for-a-database` only:

| Consumer | Permissions on `dommango/basis-for-a-database` | Token |
| --- | --- | --- |
| The live site's Railway build (clones the data repo to get `archive/`) | **Contents: Read-only** | New: create in step 1 |
| The refresh bot (commits its data changes and opens its rolling PR) | **Contents: Read and write**, **Pull requests: Read and write**, **Issues: Read and write** | The bot's existing `BOT_GITHUB_TOKEN`: not a new token |

Only the new Railway-build token is Contents-only: Read-only, and nothing
else. The refresh bot's token also needs Pull requests and Issues (Read and
write) to open and manage its rolling PR. Every other permission on both
tokens stays at "No access", and neither token covers any other repository.

## Exact steps

Do these in order. Each one leaves the live site serving.

1. As `dommango` on GitHub: **Settings → Developer settings → Personal
   access tokens → Fine-grained tokens → Generate new token.**
   - Token name: e.g. `railway-build-archive-pull`.
   - Resource owner: `dommango`.
   - Repository access: **Only select repositories** → `basis-for-a-database`.
   - Permissions → Repository permissions → **Contents: Read-only**. Leave
     every other permission at "No access".
   - Expiration: your choice. When it expires, builds stop at the clone step
     until a new token replaces it; the last good deploy keeps serving.
   - Click **Generate token** and copy the value once. Do not paste it
     anywhere except the Railway field in step 2: not in chat, not in a
     commit, not in an issue.
2. In Railway, open the live web service (project `basis-for-a-database`,
   service `basis-for-a-database`) → **Variables** tab → add two variables:
   - `BISCO_DATA_REPO_URL` = `github.com/dommango/basis-for-a-database.git`
   - `BISCO_DATA_REPO_TOKEN` = paste the value from step 1 directly into this
     field.
   Railway stages variable changes: add both first, then click **Deploy**
   once. A deploy with only one of the two set fails on purpose. The service
   still builds the data repo at this point, so this deploy only proves the
   clone works: its build log shows the clone step print a commit id, and the
   page is the same as before.
3. Same service → **Settings → Source**: change the GitHub repo to
   `dommango/basis-for-a-database-site`, branch `main`, and turn on **Wait for
   CI**. Deploy. The build now comes from the public code repo and reads the
   archive, its two caches, the gazetteer and the announced dates from the
   data repo's clone. Check `/healthz` answers and the footer's build stamp
   links to a commit on the public repo. Had step 3 come before step 2, the
   build would stop at the export with a message naming the two variables,
   and Railway would keep serving the last good deploy.
   **Wait for CI** has been on for this service since 21 December 2026, set
   through Railway's API (`deploymentTriggerUpdate`, `checkSuites: true`).
   A push to `main` now deploys only once its CI run passes; a failed run
   skips the deploy.
4. Leave the `archive-bot` service on the data repo, as it is. It clones the
   data repo's `main` (`BOT_REPO`, default `dommango/basis-for-a-database`)
   and commits there, with its `BOT_GITHUB_TOKEN` scoped as in the table
   above. Nothing changes for it.

## Keeping the site in step with the data

Once step 3 is done, Railway watches only the public code repo, so a data
change merged into the data repo (the refresh bot's rolling PR, say) does not
redeploy the site on its own. Each build clones whatever `main` the data repo
has, but a redeploy of an unchanged code commit may reuse a cached clone. The
optional variable `BISCO_DATA_REPO_SHA` is the fix: it names the data commit
to build and is part of the clone step's cache key, so a new value always
re-clones, and changing it redeploys.

- **By hand:** after merging a data change, set `BISCO_DATA_REPO_SHA` on the
  web service to the data repo's new `main` commit. Railway redeploys with it.
  A hand-set value stays pinned: every later build, code pushes included,
  keeps cloning that one data commit until it is changed again or deleted.
- **Automatically:** add a small GitHub Actions workflow to the data repo,
  triggered on `push` to its `main` (so on a merged data PR, never on the
  bot's own PR-branch commits), that calls Railway to set
  `BISCO_DATA_REPO_SHA` to `github.sha` on the web service and deploy. The
  Railway token that call needs goes in the data repo's **Settings → Secrets
  and variables → Actions** as a repository secret, pasted there directly,
  never in chat.

## What this does not require

- No new token for the refresh bot: its existing token already covers its
  Contents, Pull requests and Issues needs on the data repo.
- No secret value ever belongs in a chat message, a commit, or either
  repository: only in Railway's own Variables field or the data repo's
  Actions secrets, pasted there directly.
