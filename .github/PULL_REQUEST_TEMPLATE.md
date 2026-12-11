## What changed

<!-- What this PR does, and why. -->

## Changelog line (or 'none')

<!-- One line for CHANGELOG.md, in fans' words, or 'none' if this PR has nothing fan-facing. -->

## Checklist

- [ ] `npm test` passes.
- [ ] `data.json` stays under the 1,000,000-byte `SIZE_LIMIT`.
- [ ] No new outside host is loaded (the acceptance suite's A7 check enforces this).
- [ ] A renamed view gets an `OLD_NAMES` alias so old links keep working.
- [ ] Data fixes go into `hub/export.py`, never into `archive/db.sqlite`.
