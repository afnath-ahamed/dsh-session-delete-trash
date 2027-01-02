# Changelog

All notable changes to this plugin are recorded here. Entries are newest first.

Versions follow [Semantic Versioning](https://semver.org/). Until 1.0.0 a minor
bump may include behaviour changes, so read the entry before upgrading.

## Unreleased

## 0.6.7 — 2027-01-02

- Refreshed the dark-mode demo and widened the benchmark and storage tables in the English and Chinese READMEs. No plugin behavior changed.

## 0.6.6 — 2027-01-02

- **Guard in-flight Move-to-Trash and inline Undo dialogs.** Wrapped both `confirm()` and inline `Undo` in `src/client/delete-dialog.js` with `modal.setBusy(true/false)` inside `try / finally` (plus a local `undoBusy` double-click guard) so Escape and backdrop clicks cannot dismiss the dialog while `Working…` is active or hide completion/error feedback. Added unit test coverage (`108/108` Node + `12/12` Vitest).

## 0.6.5 — 2027-01-02

- **Isolate independently trashed ordinary forks.** Persisted the real session header `origin` as `sessionOrigin` (keeping `entry.origin` for `'user'` / `'recovered'`), exposed `sessionOrigin` and `operationId` from `listTrash()`, and updated both `expandTrashFamilies()` and `buildTrashGroups()` so forks are never grouped or purged with their parent while `subagent` and `side` children stay linked.
- **Fix crash-mid-restore durability.** `init()` now runs `replay()` before `trash.reconcile()` so a rolled-back restore returns its directory to Trash before the manifest is pruned, and `restoreEntriesLocked()` flushes the journal immediately after moving the directory back.
- **Enforce offline `workspace-counts` cooldown on wake events.** Removed `{ force: true }` from `onCountsWake` so `focus` and `visibilitychange` respect the `2000ms` TTL when offline.
- **Fix reduced-motion cascade order.** Moved `@media (prefers-reduced-motion:reduce)` below `.sesdel-trash-spinner` and `.sesdel-trash-skel-row` so `animation:none` wins with equal specificity.
- **Fix `Delete permanently` light-theme contrast.** Switched `.sesdel-trash-btn-quiet-danger` rest and hover colors to `color-mix()` against `--dsw-alias-label-primary` so both states exceed WCAG AA `4.5:1` in light and dark themes.
- **Minor edge fixes & tests.** Reported the real matched `workspace.id` on failed path-matched auto-attach, refreshed rolling `7d`/`30d` filters hourly, and added 6 targeted regression tests (`107/107` Node + `12/12` Vitest).

## 0.6.4 — 2027-01-02

- **Include `side` children in family count and move.** `lineageOf()` now follows both `origin === 'subagent'` and `origin === 'side'` descendants (keeping ordinary forks behind), aligning estimate/move with bulk workspace deletion.
- **Disable “Delete all sessions” on real empty workspaces.** Added lock-free host `workspaceSessionCounts()` and authenticated `POST /api/dsh-session-delete-trash/workspace-counts`, with a coalesced TTL-guarded client cache (`2000ms` cooldown on both success and failure) for hosts like DSH `0.4.0-rc.2` that do not expose `workspaceRegistry` or counts on the menu target.
- **Add Retry on failed workspace attach.** `openRestoredNotice()` now offers **Try again** when `workspace.status === 'failed'`, calling the existing `reattach` route with localized completion copy (`reattachRetryDone`).
- **Harden restore rollback, crash recovery, and audit logging.** `restoreEntriesLocked()` records and flushes a `detach-workspace` undo step after each `attachSession()`, logs `ok: false` with `workspaceIssues` for missing/failed attachments, and audits rolled-back restores and failed purges.
- **Guard in-flight dialogs.** Escape and backdrop clicks are blocked while `openConfirm` or `reattach` is running, with `busy` / `setBusy` wrapped in `try / finally`.
- **Accessibility, keyboard, and UI fixes.** Fixed light-theme contrast on `Delete permanently` and `Clear filters` (AA-safe semantic token fallbacks), fixed `.sesdel-trash-results[hidden]`, extended `prefers-reduced-motion: reduce` to spinner/skeleton animations, delegated sort listbox `keydown` handling to `sortWrap`, and refreshed active time-based filter chips across day boundaries.

## 0.6.3 — 2027-01-02

- **Auto-attach restored sessions to recreated workspace by path.** `restoreEntriesLocked()` now calls `findWorkspaceByPath()` when the original workspace ID is missing so restoring additional sessions after recreating the project attaches automatically without re-prompting. Returns the matched `workspace.id` in `workspaceStatus` when attached.
- **Handle all empty-workspace indicators in workspace menu.** Added `isWorkspaceEmpty()` in `src/client/index.js` checking `sessionCount`, `sessionIds`, `sessions`, `isEmpty`, and falling back to `workspaceRegistry` so **Delete all sessions** disables reliably whenever the host reports an empty workspace.

## 0.6.2 — 2027-01-02

- **Clear sidebar ghost rows after Delete all sessions.** `deleteWorkspaceSessions()` now emits `api-session/removed` for every session in `deletedSessionIds` so DSH drops removed rows immediately instead of leaving stale entries under **Ungrouped**.
- **Reuse recreated workspace and reattach full family on restore.** `reattachWorkspace()` now matches an existing workspace by normalized path before creating a duplicate, and `openRestoredNotice()` reattaches all restored sessions from the deleted workspace (parent + subagents) instead of only the first one.

## 0.6.1 — 2027-01-02

- **Fix recent idle chats failing during Delete all sessions.** `deleteWorkspaceSessions()` now evicts idle live handles (`evictSession()`, only after confirming `activity.length === 0`), retries transient Windows lock errors (`EBUSY`/`EPERM`/`EACCES`) up to 3×, and reopens the handle if deletion still fails.
- **Surface failure reasons.** Records `failures: [{ sessionId, code, message }]` in `audit.jsonl` (keeping `failed: count`) and appends the first failure reason in the dialog error line when partial failures occur.

## 0.6.0 — 2027-01-01

- **Delete all sessions in a workspace.** The workspace context menu now places a red **Delete all sessions** action above **Delete workspace** (disabled when the workspace is empty). It opens a confirmation dialog, then permanently deletes the workspace’s sessions, including archived sessions and subagent/side-conversation descendants, while leaving the workspace registration, settings/environment, and project files untouched. Uses `workspaceRegistry.deleteSession` through the authenticated route envelope with bilingual English/Chinese copy, parallelized `sessionActivity()` checks, parent-cycle root promotion, fresh post-delete `remaining` counts, partial-failure reporting, audit logging, and unit/integration tests.

## 0.5.9 — 2027-01-01

- **Fix sub-kilobyte average bytes display.** `formatBytes()` now rounds values under 1 KB with `Math.round()` so averages like `1321 / 3` display as `440 B` instead of `440.3333333333333 B`. Covered by a unit test.
- **Remove stale age-strip leftovers and update docs.** Removed unused `BOARD_AGE_BUCKETS` / `buckets` computation from `model.js`, removed 8 unused `en`/`zh` strings from `locale.js`, cleaned comments/unused query from `board.js` and `board.spec.js`, and updated `README.md`, `docs/README.zh-CN.md`, and `docs/index.html`.
- **Add Playwright coverage for the custom 3D sort dropdown.** Tests open, option selection, `ArrowDown`, `Escape`, and outside-click close in Chromium and Firefox.

## 0.5.8 — 2027-01-01

- **Fix donut circle geometry.** Switched `.sesdel-board-donut`, `::after`, and `.sesdel-board-donut-centre` from `border-radius: 999px` to `border-radius: 50%; corner-shape: round;` with `aspect-ratio: 1/1` so themes applying squircle corners cannot distort the 3D donut into a rounded square.

## 0.5.7 — 2027-01-01

- **Custom 3D sort dropdown.** Replaced the native Windows/Chromium `<select>` popup with a theme-adaptive `role="listbox"` popover menu featuring rounded corners, crisp bevel borders, top specular rim, soft elevation shadow, hover states, active blue checkmark, rotating chevron, click-outside close, and full keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Space`/`Escape`).
- **Sculptural 3D depth for the analytics donut and ranking bars.** Added layered drop shadows, raised bevel rim, and recessed inner saucer behind the donut total, plus cylindrical glossy shading inside deeper recessed grooves for the project ranking bars while keeping all original project colors.

## 0.5.6 — 2027-01-01

- **Progressive connected subagent tree connector.** Replaced disconnected floating `↳` arrows with a continuous vertical trunk line joined to the parent divider, horizontal `├` / `└` branches, and centered junction dots. A smooth, GPU-composited pure-CSS animation (`3.6s` loop) fills downward connecting each subagent one by one, holds with every node lit, fades smoothly, and repeats (respects `prefers-reduced-motion: reduce`).

## 0.5.5 — 2027-01-01

- **Subtle theme-adaptive 3D depth for Session trash controls and cards.** Updated buttons (`Empty trash`, `Restore`, `Delete permanently`), search bar, sort select, filter chips, session family cards, icon tiles, and `ID` footer band using `--dsw-alias-*` tokens with top specular rims, crisp bevel borders, and soft shadows while keeping all original colors.
- **Remove the “Age of trash” strip card from the analytics board.** Keeps KPI tiles, composition donut, and per-project size ranking intact; trims `client.js` by 2.7 KB.
- **Performance optimizations across host and client.** Minified `index.js` (**−46% / −32.9 KB**), cached `Intl.DateTimeFormat` in `formatDate()`, eliminated recursive array spread in `buildTrashGroups()`, reused `defaultSectionsCache` on the default trash view, guarded overlapping background polls with `inFlightCount`, parallelized `directoryStats()` and post-restore/purge verification, converted `expandTrashFamilies()` and restore/undo manifest lookups to O(N) `Map`/`Set` paths, hoisted ID regexes, compacted journal JSON writes, parallelized `listUnfinished()`, and used zero-allocation line counting in `audit.js`.

## 0.5.4 — 2027-01-01

- **The board's age labels and bucket chips now keep up with the clock.** `sameBoard` compared only listing-derived fields, so on a quiet page the minute the board was computed for never changed and the time-derived parts froze: a session deleted 23 h 59 m ago stayed at "0 d ago" until some other trash change forced a rebuild. The board's identity now includes the minute it was computed for (`ageTick`), and the list's early return for an unchanged payload ticks the board instead of skipping it entirely. One repaint per minute at most, in place, no list rebuild, no scroll move; a poll inside the same minute still mutates nothing.
- The age tile reads `board.oldestDays` from the model instead of calling `Date.now()` itself, so there is a single clock read per board and the tile cannot disagree with the minute that triggered the paint.

## 0.5.3 — 2027-01-01

- **Light mode for the analytics board.** The board's surfaces, tiles, chart wells, donut track, bars and legend were built on fixed `rgba(255,255,255,…)` overlays, so a light theme painted white-on-white. Every one of those values now resolves through a `--dsw-alias-*` design token with a light-appropriate fallback, so the board follows the active theme in both directions. Strictly CSS-only: no host, logic or markup change.
- Released from `cc2656c` (PR #55). The version bump landed in this commit rather than in the CSS change, so the tag, the npm tarball and the repository agree from here on.

## 0.5.2 — 2027-01-01

- **Refine the Trash analytics board with responsive 3D depth.** Top-lit gradients, specular rims, recessed bar/strip wells, KPI hover lift, side-by-side donut and legend, tighter project-name-to-bar alignment, color-linked 3D age chips, and clean narrow/phone container queries (`<= 620px` and `<= 420px`) within the `340px` panel height budget. Strictly CSS-only; no host, logic, or other UI changes.

## 0.5.1 — 2027-01-01

- **Fix `Empty trash (0)` on a populated page.** The head action read its count once, while the view was still being built and no listing had arrived, so it always painted zero and nothing rewrote it afterwards. The label now has a single writer that runs from `setEntries`, from the same listing that feeds the rows and the board, so the number matches what is on screen and shrinks with a purge in the same paint. Asserted in unit and browser tests by value (`Empty trash (4)`, then `(1)` after a purge) instead of by shape.

## 0.5.0 — 2027-01-01

- **Trash analytics board.** The Session trash page now opens with a board between the title and the filter row: four tiles (sessions, projects, on-disk size, oldest session), a composition donut over the same totals, a per-project size ranking with the project name on each bar, and an age-allocation strip. Every figure comes from the existing `list` payload, so there is no host change, no new route and no extra request.
- **It keeps itself current.** The board rides the page's existing three-second read and its wake-up on focus; there is deliberately no refresh button. A changed payload patches the affected numbers in place (tile text, donut arcs, bar widths) without rebuilding the board or moving the scroll, and an unchanged payload mutates nothing.
- **Percentages are honest.** Shares are largest-remainder integers that always add up to 100, so three equal projects read 34 / 33 / 33 instead of the old 33.3 × 3 = 99.9.
- The permanent one-line hint above the list is gone; the restore and delete instructions now appear in the empty state only, where they are useful.
- The header action names what it will remove: `Empty trash (n)`.
- The npm payload no longer ships `CONTRIBUTING.md`, `SECURITY.md` and `PRIVACY.md` (they stay in the repository), which keeps the unpacked package under its size cap after the board landed.

## 0.4.9 — 2027-01-01

- Show the bin icon in the Session trash page header, so the page states the same identity as the sidebar row that opens it. The glyph sits beside the heading rather than inside it, which keeps the heading text exact and the title column aligned with the summary line below.

## 0.4.8 — 2026-12-31

- Move `README.zh-CN.md` to `docs/README.zh-CN.md` so `README.md` is the only root README file in the npm package, ensuring npmjs.com displays the English README while keeping the Simplified Chinese Overview in DeepSeek Harness.
- Update the project website design and layout (`docs/index.html`).

## 0.4.7 — 2026-12-31

- Align the English and Simplified Chinese READMEs, clarify compatibility and installation, and expand the project directory tree.
- Update contributor guidance for testing and releases. Plugin behavior is unchanged.

## 0.4.6 — 2026-12-30

- Test Harness `0.4.0-rc.2` as the primary web target alongside `0.4.0-rc.1` compatibility coverage; require the expected runtime version in CI.
- Document the matching Windows desktop target and distinguish npm's latest release candidate from the newer alpha channel in both READMEs.

## 0.4.5 — 2026-12-30

- Verify trash persistence and interrupted moves across Harness restarts, including a Windows desktop startup check.
- Add local performance measurements, browser rendering checks, bundle size budgets and documentation capture tools.

## 0.4.4 — 2026-12-30

- Keep keyboard focus inside dialogs, restore focus on close and fit narrow screens.

- Show the English or Simplified Chinese README in the Harness plugin Overview.
- Add the recovery demo and verification links to the website.
- Expand browser, accessibility and performance checks.

## 0.4.3 — 2026-12-30

### Development

- Split host, client and shared code into modules. esbuild generates the two
  entry points with no runtime dependencies.
- Added jsdom and browser tests alongside the existing Node suite. CI checks
  the packed plugin in an isolated Harness web app and verifies generated files.

### Documentation

- Updated both READMEs with a recovery demo, installation instructions,
  the source layout and testing commands.
- Clarified project recovery and permanent deletion. Emptying the trash
  includes sessions hidden by filters.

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
