# Changelog

All notable changes to this plugin are recorded here. Entries are newest first.

Versions follow [Semantic Versioning](https://semver.org/). Until 1.0.0 a minor
bump may include behaviour changes, so read the entry before upgrading.

## Unreleased

### Documentation

- **The README now says where trashed sessions actually live.** It described `trash/` as holding “moved session directories + manifest.json”, but the sessions are one directory deeper: `trash/entries/<entryId>/`, with `manifest.json` beside it acting only as an index. Someone trying to recover a conversation by hand after uninstalling looked at one JSON file, concluded the sessions were gone, and would have deleted the trash directory that still held them. Both the README and `docs/DETAIL.md` now state the real layout and spell out the one manual recovery step: copy the entry directory back to `$DSH_HOME/sessions/` under its original name. `docs/TESTING.md` already listed `trash/entries/`, so the docs had been contradicting each other.
- **Both READMEs were restructured to the same shape and the same facts.** They now follow Overview, Key Features, Status and scope, Compatibility, Install, Use, Where data lives, Safety model, Project layout, Privacy and security, Development, License — the order the sibling `dsh-project-icons` README uses. The two languages had drifted to 93 and 85 lines with different sections, so a Chinese reader was told a different safety story from an English one. The English and Simplified Chinese files now carry the identical section list.
- **Missing capabilities are stated as a scope section instead of a footnote.** The old status line was buried in the feature list and named the absent features by their internal blueprint terms. It now says what the user is not protected against: no selective-scope or policy-based deletion, no attachment garbage collection, and no agent tool.
- **Features name the controls that exist.** “Size and age filters” became the five real filter chips — All, Today, Last 7 days, Older than 30 days, Large 1 MB+ — and the screenshot that already shipped in `docs/` is now shown in the README instead of being referenced only from the in-app Overview.
- **The safety model records three guarantees it already kept but did not describe:** a refusal writes nothing because the activity gate runs before any mutation, a failed post-move verification is an error rather than a warning, and the audit trail is capped at 5,000 records and stays within that bound across restarts.
- **The Development section no longer duplicates CONTRIBUTING and CHANGELOG.** The startup measurement (10.252 ms → 5.563 ms) appeared in three files and is now kept in the changelog alone; the README links out instead.
- **Removed a test step that described a control the app does not render.** `docs/TESTING.md` told testers to use a “sort selector”, but the trash page has no sort UI: its internal sort is fixed to newest-first.
- No runtime code changed: `src/index.js` and `src/client.js` are untouched, so there is no behavioural difference and the published bundle is identical. The release exists so the corrected documentation reaches the app through the normal npm update.

## 0.4.2 — 2026-12-30

### Changed

- **The npm keyword list is now eleven tags that describe what the plugin does.** The old list mixed three kinds of entry: tags that duplicated each other (`plugin` next to `dsh-plugin`, `trash` next to `session-trash`, `dsh-bundle` next to `dsh-plugin`), and `cordis`, which names DSH's internal plugin framework rather than anything a user searches for. The list is now `dsh`, `dsh-plugin`, `deepseek-harness`, `session-management`, `session-delete`, `session-recovery`, `session-trash`, `recycle-bin`, `rollback`, `undo`, `data-safety`. Every remaining tag maps to a real search — deleting a session, recovering a deleted session, the recycle bin, undo and rollback, and data safety. No runtime behaviour changed.

## 0.4.1 — 2026-12-30

### Fixed

- **Settings → Components no longer prints `dsh-session-delete-trash` twice under the plugin row.** The bundle row now uses the short slug `session-trash` as its `id`, distinct from the package `name`. DSH renders the row id and the module name below the title, each only when it differs from the title, so an id equal to the name showed the same text twice. This follows DSH's own row-id convention, as `dsh-market`/`dshmarket` and `better-sidebar`/`dsh-better-sidebar` do.

## 0.4.0 — 2026-12-29

### Changed

- **The plugin is now called “Session Trash”** in English and “会话回收站” in Chinese, with a shorter detail-page description in both languages.

### Fixed

- **A session restored after its project was deleted no longer lands under Ungrouped without a word.** Deleting a workspace removes its registration but keeps the session logs, so restoring one of its trashed sessions moved the files back and then had nothing to reattach to. The restore reported plain success and DSH filed the session under Ungrouped. A trash entry now records the original workspace title and main folder, and a restore reports per session whether the project was reattached, is missing, or refused the attach. When it is missing, the Trash page explains that the session is under Ungrouped and, if the original folder still exists, offers **Recreate project & attach**, which recreates the workspace from the recorded folder and attaches the session. Entries already in the trash from earlier versions recover the folder from the moved session log, so they can be repaired too. Restore itself still never recreates a workspace on its own.
- **A failed workspace reattach during restore is no longer only a log line.** An `attachSession` refusal is now reported to the caller alongside the restore outcome instead of being swallowed, and the restored session files are kept either way.

### Added

- **A `reattach` route and `reattachWorkspace` service call.** It attaches a restored session to its original workspace, recreating that workspace from the recorded folder when the registration was deleted. It is idempotent, refuses a folder that no longer exists (`project-folder-missing`, HTTP 404), refuses to take a session another workspace already accounts (`session-owned`, HTTP 409), and reports a registry or attach failure as retryable (`workspace-unavailable`, HTTP 503).

## 0.3.0 — 2026-12-29

### Changed

- **Plugins → Overview now shows the full README.** The `meta.detail` entries point at `README.md` for English and the new `README.zh-CN.md` for Chinese; both are pure Markdown with absolute links, so the Overview renders the complete guide instead of a single image. The stale `docs/DETAIL*.md` and `docs/preview.svg` files were removed from the package.
- **CI's real-app job now tests DSH 0.4.0-rc.1**, the version this release declares support for, and the workflow actions are updated to `actions/checkout@v7` / `actions/setup-node@v7`.

### Fixed

- **The audit trail bound now holds across restarts.** The audit writer counted only appends made by the current process, so a log inherited from earlier runs could grow without limit, and after a trim the counter reset to zero instead of the retained count. The writer now seeds its record count from the existing file on the first append and keeps it in sync after every trim, so the trail stays within 5,000 records.
- **Recovered entries that cannot be restored say so up front.** A trash entry adopted without a readable session header (`unreadable: true`) used to show an enabled Restore button that failed only after a click. The row now replaces it with a disabled "Cannot restore" button, shows the localized reason inline, keeps Delete permanently available, and repaints when the flag changes.
- **Cleanup and a negative header-cache fix.** Removed the dead `restoreBody` locale string from both languages and five error codes that were never thrown (`forbidden`, `plan-mismatch`, `unsupported-store`, `not-session-owned`, `lease-held`). Unreadable session-log headers are now actually cached (`headerCache.has`) instead of being re-read on every poll.
- **Each Trash surface now has its own fitting icon.** The sidebar page, every trashed-session row and the empty state all shared one bin-with-up-arrow glyph. The sidebar is now a plain trash can (names the destination page), each session row is a chat bubble (stands for the trashed conversation itself), and the empty state is an open bin with its lifted lid; the "Move session to trash…" menu keeps its bin-and-arrow action glyph and the project folder is unchanged.
- **Narrow trash panels lay out their actions deliberately.** At panel widths up to 520 px the card actions wrapped under the metadata and were pushed to the right edge. A container query now uses an explicit two-column grid and aligns Restore and Delete permanently under the title and metadata; wider panels are unchanged.
- **Works with DSH 0.4.0-rc.1 again.** The plugin declared `engines.dsh` as `>=0.3.0-rc.4 <0.4.0-0`, so DSH 0.4 refused to start it as incompatible. The range is now `^0.4.0-rc.1`. DSH 0.4 also removed `Workspace.path`; the live project path now comes from `workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`, with the old `workspace.path` field kept as a fallback.
- **Count-aware copy now follows the live UI language.** The client read the language from `locale.getLocale().id`, but DSH's locale snapshot carries it in `active`. The summary line, subagent counts, deletion notes and other count-aware strings therefore stayed in English even after switching to Chinese. The active language is now read from the live locale snapshot at call time, and the trash page rebuilds in the new language when it changes; plain strings keep coming from the locale registry.
- **Compressed session logs now yield their original project.** DSH writes `session.v4.jsonl.zstd` logs, but the header reader returned early for `.zstd` files. A trash entry whose workspace had been deleted therefore could not recover its project name and path from the moved log, and orphan adoption could not read its header. The plugin now decodes only the first zstd frame to read the session header, falling back to the existing behaviour when the log is unreadable.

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
