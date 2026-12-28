---
name: verify
description: Check the live Basis for a Database site after a merge deploys, or when someone reports it broken. Opens the real site as a phone, plays real tapes and times them. Use after every merge to main that touches hub/ or server/, and for "is the site working", "the game is dead", "no sound", or "verify the deploy".
---

# Verify the live site

`npm test` is offline by rule, so it cannot see slow or missing tapes, stale data or a bad deploy. This can.

1. Install once per checkout: `npm --prefix hub ci`, and `npx --prefix hub playwright install chromium` if no browser is found.
2. After a merge, from the repo root, in the background (the deploy can take minutes):
   `node .claude/skills/verify/live.mjs --sha "$(git ls-remote origin refs/heads/main | cut -f1)"`
   To check whatever is live now, leave out `--sha`.
3. Then use what the merge changed on the live site yourself, at 390 px wide, and look at a screenshot.
   Block visitor counts and every non-GET request, as `open()` in `live.mjs` does: a real press adds to the real game's numbers.

## Reading the result

- Exit 0: say what passed, with the Call the Jam waits.
- Exit 1: the site is broken for fans now. Run it once more. If it fails again, report it before anything else, with the
  failing line and the screenshot in `hub/test-results/`. If only L3 or L4 fails, time archive.org itself before blaming the merge.
- Exit 2: neither that commit nor a later one holding it is live. Look at the Railway deploy; do not report the change as shipped.
- Exit 3, or any exit with no PASS or FAIL line: the checks did not run. Fix the setup (step 1); it says nothing about the site.

Never name an open Call the Jam day's song or night in a report. When a fan finds a break this missed, add a check for it to `live.mjs`.
