# Changelog

All notable changes to this plugin are recorded here. Entries are newest first.

Versions follow [Semantic Versioning](https://semver.org/). Until 1.0.0 a minor
bump may include behaviour changes, so read the entry before upgrading.

## Unreleased

## 0.2.1 — 2026-12-24

A patch release. It fixes a test script that could not run on a Node version
the package claims to support, and roughly halves the plugin's startup import
cost. There are no changes to how deletion, restore, or purge behave.

### Performance

- **Startup cost cut roughly in half.** The plugin ships as a bundle, so DSH imports `src/index.js` before the window appears. That entry pulled in 13 ES modules, and Node charges a fixed resolution-and-link cost per module that dominated the plugin's own work. All 11 host modules and 2 shared modules are now inlined into `src/index.js` in dependency order; bodies are unchanged and the internal surface is still re-exported so the test suite exercises it directly. Measured cold import, median of 5: **10.252 ms → 5.563 ms (-45.7%)**. The merged file is 84,663 B in one module, so Node still parses all of it — only the per-module overhead disappeared, which is why the saving is smaller than a naive one-module floor suggests.
- `journal.js` and `trash-store.js` each independently declared byte-identical `tempCounter` and `writeAtomic` helpers. Concatenating them naively would have thrown a duplicate-declaration `SyntaxError`, so the merged file keeps one shared definition. A dedicated check interleaves 400 concurrent journal and trash writes to confirm the shared monotonic counter causes no temp-file collisions.
- `npm pack` now ships 13 files instead of 24.

### Fixed

- **`npm test` now works on Node 24.** The script passed bare directories to `node --test` (`test/unit test/integration`). Node 26 expands those to the test files inside, but Node 24 treats each one as a module path and dies with `Cannot find module .../test/unit` before running a single test. It now uses explicit globs (`"test/unit/*.test.mjs" "test/integration/*.test.mjs"`), which behave the same on both. This affected the published 0.2.0 package for anyone on Node 24, which `engines.node` explicitly allows. Found by the new CI job, whose first run failed in under a second because no test had actually started.
- **The completion state is shown instead of a stuck busy dialog.** After a permanent delete finished, the dialog could stay on its busy state with no way forward.
- **The trash page no longer crashes on a function-valued locale string.** Locale copy that resolves to a function is now called rather than rendered as a value.
- **The last trash row has room below it**, so the final entry is not flush against the panel edge.
- **`PLUGIN_VERSION` now reads the real package version.** It was hardcoded to `0.1.0`, so every audit record written after the 0.2.0 release claimed the wrong version. It now derives from `package.json`, which keeps the audit trail honest without a second place to update.

### Added

- `CHANGELOG.md`, this file.
- `CONTRIBUTING.md`, `SECURITY.md` and `PRIVACY.md`.
- Issue templates under `.github/ISSUE_TEMPLATE/`.
- A CI workflow with a test job and a real-app job that installs DSH on Linux, adds the plugin, and confirms it loads.
- `npm run verify` to run the test suite, the syntax check, and a packaging dry run in one step.

### Tooling

- **The real-app CI job now proves the plugin actually loads.** It exchanges the launch token for the session cookie that plugin routes require (accepting the `303` a repeat exchange returns), and boots the `DSH_HOME` the workflow prepared rather than a fresh one, which never contained the plugin. The probe also stopped deleting that directory on exit: a caller-supplied home is not ours to remove, and removing it destroyed the profile the workflow had just installed into, so the first run poisoned every later one. npm is invoked through its own CLI script, which avoids a shell on every platform.

## 0.2.0 — 2026-12-22

The first published release, and the version currently on npm.

### Added

- **Recoverable trash instead of deletion.** Moving a session renames its directory into a plugin-owned trash directory under `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/`. Nothing is erased until you explicitly purge.
- **Undo.** The confirmation dialog offers Undo after a move, and the trash panel can restore any entry. Restore is verified.
- **Lineage-aware moves.** Subagent descendants (`origin: 'subagent'`) move together as one family; forks survive.
- **Activity gate.** The host's own `workspace/session-activity` waterfall refuses the whole family when a session, subagent, job, or schedule is still active. A refusal writes nothing.
- **Crash-safe journal.** Every move is recorded in a durable write-ahead journal and replayed on startup, so a crash never leaves a half-moved family.
- **Verified moves.** After every move the original path is re-checked for absence and the trash entry for presence; claimed and actual bytes are reported.
- **Dedicated Session trash page** in the sidebar, with search, project sections, size and age filters, restore, permanent delete, and empty-trash.
- **Audit trail** appended to `audit/audit.jsonl`.

### Safety

- Routes are registered on the authenticated Connection fetch channel under `/api/dsh-session-delete-trash/*`, not as anonymous web routes.
- Session ids are validated and encoded with DSH's own path-segment encoding before any filesystem use.
- The session directory must be the encoded session id directly under `$DSH_HOME/sessions`, and is re-checked before every rename.
- A live session must leave the in-memory store before its log is moved; if that eviction cannot be proven, the operation refuses.
- Permanent delete is irreversible and always behind a second confirmation; move-to-trash is the default action.

## 0.0.0-stage — 2026-12-22

A placeholder publish used to reserve the package name before the first real
release. It contains no usable plugin code.
