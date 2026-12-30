# Contributing

Thanks for helping improve DSH Session Delete Trash.

Use [Issues](https://github.com/afnath-ahamed/dsh-session-delete-trash/issues/new/choose)
for bugs and feature requests, and [Discussions](https://github.com/afnath-ahamed/dsh-session-delete-trash/discussions)
for questions. Discuss substantial changes in an issue first. Small fixes
can go straight to a pull request.

Report suspected vulnerabilities privately through [SECURITY.md](SECURITY.md).
Keep session contents, prompts, credentials, and personal paths out of reports,
screenshots, and test fixtures.

## Getting started

1. Fork the repository, clone your fork, and create a branch such as
   `fix/restore-session` or `docs/testing`.
2. Use Node.js 24.15.0 or newer in the 24.x line, or Node.js 26 or later.
   The locked jsdom and Vitest versions exclude Node.js 25. This requirement
   applies to development tooling. Install the locked dependencies.

   ```sh
   npm ci
   npx playwright install chromium firefox
   npm test
   ```

3. Make one focused change and include a regression test.
4. Run `npm run verify` to build the plugin, run Node, Vitest and Playwright
   suites, check syntax and inspect the npm package. Commit both generated
   bundles with the source. CI checks that they match.
5. For a packaged app check, install DeepSeek Harness 0.4.0-rc.1 and pnpm 10
   on PATH and run `npm run test:harness`. Chromium checks Undo and Restore
   against a synthetic session in a temporary home.

## Guidelines

- Keep moving to trash as the default. Require a second confirmation for
  permanent deletion.
- Refuse to move a session family if a session, subagent, job, or schedule
  is active. Check activity before changing session data.
- Preserve session ID validation, path encoding, and directory checks before
  renaming. Keep routes on the authenticated DSH Connection channel under
  `/api/dsh-session-delete-trash/*`.
- Preserve journaling, rollback, and startup recovery. Report failed
  verification instead of showing a successful move or restore.

## Testing

- Put focused tests in `tests/unit/` and service or route tests in
  `tests/integration/`. For bug fixes, include a regression test that fails
  before the fix and passes afterward.
- For filesystem tests, use the helpers in `tests/helpers.mjs` with a temporary
  `DSH_HOME`. Never use real conversations or a personal DSH profile.
- For UI changes, follow the [manual test checklist](docs/TESTING.md) with
  disposable sessions in an isolated profile. CI also checks that the plugin
  loads in a real Harness web app on Linux.

## Repository hygiene

- Edit host logic in `src/host/`, UI and CSS in `src/client/`, and common
  helpers in `src/shared/`. Run `npm run build` to regenerate `index.js` and
  `client.js`. Keep runtime dependencies at zero.
- Use `npm run analyze` to inspect package contents and `npm run benchmark`
  to measure cold imports.
- Review the package file list in `npm run verify` when adding runtime files.
  Update the `files` list in `package.json` if needed.

## Brand assets

Edit `docs/banner.svg` and run `npm run assets` with Playwright Chromium
installed. Inspect the 1280 × 640 PNG and WebP outputs before committing
them with their source. Font availability can affect rasterization. The website
uses `docs/banner.png` for shared links. Both READMEs use `docs/readme-banner.webp`.
GitHub's repository social preview is managed separately in Settings.

Run `npm run assets` to also produce the 192 px touch icon from `icon.svg`.
With FFmpeg on PATH and the Harness test prerequisites installed, use
`npm run capture` to generate a GIF and trash screenshot in `analysis/demo/`.
Review every frame for private information and update the captions in both
READMEs if the sample changes. Capture never overwrites published assets.

## Measurement scripts

- `npm run profile` measures inspection, move, list and restore with temporary
  files. It also times grouping, rendering and debounced search in Chromium
  with 100, 1,000 and 3,000 synthetic entries. The default is seven runs.
  Set `PROFILE_RUNS` from 3 to 100 for median and nearest-rank p95 results.
  With fewer than 20 runs the reported p95 is the maximum.
- `npm run benchmark` starts 11 fresh processes per bundle and reports the
  median import time. Build first. Compare on the same machine.
- `npm run check:files` flags unreachable production modules and documentation
  images without a reference. Review candidates before removing anything.

## Performance testing

Run `npm test` to check the 10,000-entry model budgets and unchanged-list
polling cost. Investigate regressions before adjusting thresholds. Report the
OS, Node version, dataset and timings with performance changes.

Package analysis caps the host at 80 KiB, client at 64 KiB and unpacked
package at 200 KiB. Review bundle growth before changing these budgets.

## Release process

1. Update the package and lockfile versions, changelog and both READMEs.
2. Build and commit both bundles. Run `npm run verify` and `npm run test:harness`.
3. Merge through a reviewed pull request after CI passes. Tag the merged commit
   and create a GitHub release with What changed, Compatibility and install instructions.
4. Publish from that clean commit with `npm publish --access public` after
   release approval. Check the npm version and gitHead against the GitHub tag.

## Commit messages

Use a short, descriptive subject with a prefix such as `fix:`, `feat:`,
`docs:`, `test:`, `perf:`, or `chore:`.

## Pull requests

Explain the problem, the change, and how you verified it. List the commands
and platforms you tested. If you changed session handling, explain how you
tested the safety checks and failure paths. Add a user-facing note under
`Unreleased` in [CHANGELOG.md](CHANGELOG.md).

## Default branch protection

GitHub requires a pull request for changes to `main` and blocks force pushes.
To undo a merged change, open a pull request with a revert commit.

## Translations

Update English and Simplified Chinese together. Dialog and trash page strings
live in `src/client/locale.js`. Plugin titles and descriptions live in
`locale/en.json` and `locale/zh.json`. Keep both READMEs in sync when
documented behavior changes.
