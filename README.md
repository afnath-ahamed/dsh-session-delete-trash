# DSH Session Delete Trash

Move DeepSeek Harness sessions to trash, undo a move, or restore a conversation later.

**English** · [简体中文](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/docs/README.zh-CN.md)

[![Latest GitHub release](https://img.shields.io/github/v/release/afnath-ahamed/dsh-session-delete-trash?style=flat-square&label=release&color=e05d44)](https://github.com/afnath-ahamed/dsh-session-delete-trash/releases/latest) [![Monthly npm downloads](https://img.shields.io/npm/dm/dsh-session-delete-trash?style=flat-square&logo=npm&label=downloads&color=4c1)](https://www.npmjs.com/package/dsh-session-delete-trash) [![MIT license](https://img.shields.io/badge/license-MIT-e05d44?style=flat-square)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE) [![GitHub discussions](https://img.shields.io/badge/GitHub-discussions-0e8ac2?style=flat-square&logo=github)](https://github.com/afnath-ahamed/dsh-session-delete-trash/discussions)

[Website](https://afnath-ahamed.github.io/dsh-session-delete-trash/) · [Install](#quick-start) · [Changelog](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [Contributing](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md)

![DSH Session Delete Trash with the plugin installation path](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/readme-banner.webp)

**DeepSeek Harness plugin** · Primary test target: Harness `0.4.0-rc.2` for web and Windows desktop.

---

## Overview

### Demo

![Move a sample session to trash, undo the move, then restore a second session from Session trash](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/demo.gif)

In the Harness web app, we undo a move for **Homepage redesign**, then restore **Release checklist** from trash. Both are sample sessions. [View the trash page](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/trash.png).

### Compatibility

| Environment | Requirement or test coverage |
| --- | --- |
| Windows Desktop | Tested with DeepSeek Harness `0.4.0-rc.2` for startup recovery. See the [manual UI checklist](docs/TESTING.md#manual-test-checklist). |
| Web browser | Tested with DeepSeek Harness `0.4.0-rc.2` in Chromium on Windows. |
| Linux | CI tests the plugin in Chromium and Firefox. In Chromium, Playwright also verifies moving sessions to trash, undoing moves, restoring sessions, and recovering from interrupted moves after a Harness restart. |
| Web browser | CI tests DeepSeek Harness `0.4.0-rc.1` in Chromium for backward compatibility. |
| macOS | Unverified. |

**Requirements** — Node.js 24 or later and DeepSeek Harness `^0.4.0-rc.1`.

## Key Features

- **See what is in the trash at a glance.** An analytics board above the list shows sessions, projects, disk size and the oldest entry, a size-composition donut and a per-project size ranking. It updates itself from the page's existing read — no refresh button — and patches only the numbers that changed.
- **Find a conversation.** Browse by project or search by title, session ID, or project. Filter by age or size and sort by date, size, or title.
- **Keep related sessions together.** Moving a parent includes its subagent sessions. Forks stay in the sidebar.
- **Recover a session.** Undo the last move in the dialog or restore a session group from trash. You can reconnect a restored session to a removed project if its folder still exists.
- **Clear a workspace.** Choose **Delete all sessions** from a workspace’s menu to permanently remove its sessions after confirmation. Archived and subagent sessions are included; the workspace, its settings, and project files stay.
- **Use either language.** The interface supports English and Simplified Chinese.

## Getting Started

### Quick start

1. Open **Plugins → Add plugin** in DeepSeek Harness.
2. Enter `dsh-session-delete-trash`, install the plugin, and restart Harness.
3. Open a session’s **…** menu and choose **Move session to trash…**.
4. Review the included sessions and select **Move to trash**.

Use **Undo** before closing the dialog, or open **Session trash** in the sidebar to restore the session later.

### Use

| Task | Steps |
| --- | --- |
| Restore later | Open **Session trash** and select **Restore** for one session or **Restore all** for a group. |
| Reconnect a project | If the restored session appears under **Ungrouped**, choose **Recreate project & attach** when offered. If the folder is gone, the session stays under **Ungrouped**. |
| Delete permanently | Select **Delete permanently**, check whether the prompt includes subagents, and confirm. |
| Clear a workspace | Open the workspace’s menu, choose **Delete all sessions**, and confirm. Running work in those sessions is stopped; the workspace and its project files remain. |

> **Empty trash… deletes every session in trash, including entries hidden by search or filters.**
> Permanent deletion cannot be undone.

### Status and scope

You can permanently delete a single session, a group, or every session in a workspace. You can also empty the trash. The plugin
does not run automatic cleanup rules, remove attachments stored outside
session directories, or expose deletion as an AI agent tool.

## Architecture & Performance

- **Host.** A single ES module handles routes, session checks, file moves, and recovery.
- **Client.** The session menu, dialogs, and trash page run directly in Harness. The plugin has no runtime package dependencies.
- **Testing.** Run `npm ci` and `npx playwright install chromium firefox`, then `npm run verify` to build, run unit, integration and browser tests, and check the package. See the [manual checklist](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/docs/TESTING.md) and [CI workflow](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml).

### Local performance measurements

Each operation ran 21 times on Windows with Node.js 26.13.1 and the 0.4.4 plugin code. File operations used a temporary session with 250 sidecar files. Chromium rendered synthetic listings. Search includes the input debounce delay.

<table>
  <thead>
    <tr><th scope="col" width="750">Operation</th><th scope="col" width="250" align="right">Median</th><th scope="col" width="300" align="right">95th percentile</th></tr>
  </thead>
  <tbody>
    <tr><td>Inspect session and measure size</td><td align="right">32.48 ms</td><td align="right">39.85 ms</td></tr>
    <tr><td>Move to trash</td><td align="right">47.63 ms</td><td align="right">54.66 ms</td></tr>
    <tr><td>Restore</td><td align="right">17.49 ms</td><td align="right">19.15 ms</td></tr>
    <tr><td>Open 100 entries</td><td align="right">45.30 ms</td><td align="right">73.10 ms</td></tr>
    <tr><td>Open 1,000 entries</td><td align="right">128.60 ms</td><td align="right">179.10 ms</td></tr>
    <tr><td>Open 3,000 entries</td><td align="right">338.60 ms</td><td align="right">458.00 ms</td></tr>
    <tr><td>Search 3,000 entries</td><td align="right">157.40 ms</td><td align="right">172.70 ms</td></tr>
  </tbody>
</table>

Set the environment variable `PROFILE_RUNS=21` and run `npm run profile` to repeat the measurements. Use `npm run benchmark` separately for cold imports. Results depend on hardware and load.

- **Coverage.** 94 Node regression tests, 12 Vitest tests and 39 Playwright scenarios in both Chromium and Firefox. Separate Harness checks cover reloads, restarts, interrupted moves, permanent deletion and both localized Overviews.

### Safety model

- **Activity checks.** Harness checks for active sessions, subagents, jobs, and schedules before a move. If a member is busy, the group stays in place.
- **Workspace-scoped deletion.** Bulk workspace deletion calls Harness’s native session deletion for each root, so subagent and side-conversation descendants are removed with their creator while the workspace registration, environment, and project files are left untouched.
- **Path checks.** The host checks the encoded session directory name and verifies that the path stays inside the sessions directory.
- **Verification.** After a move, the plugin checks that the original directory is gone and the trash entry exists.
- **Interrupted operations.** On startup, the plugin uses its journal to attempt recovery. If a recovered entry lacks its original path, the interface shows **Cannot restore**.

### Where data lives

The plugin stores its data under `$DSH_HOME/plugin-data/dsh-session-delete-trash/`.

<table>
  <thead>
    <tr><th scope="col" width="450">Relative path</th><th scope="col" width="850">Contents</th></tr>
  </thead>
  <tbody>
    <tr><td><code>trash/entries/&lt;entryId&gt;/</code></td><td>Files for one trashed session</td></tr>
    <tr><td><code>trash/manifest.json</code></td><td>Index of trash entries and their original locations</td></tr>
    <tr><td><code>journal/</code></td><td>Operation records used for recovery</td></tr>
    <tr><td><code>audit/audit.jsonl</code></td><td>Local audit log, limited to 5,000 records</td></tr>
  </tbody>
</table>

Uninstalling the plugin leaves these files in place. Use **Restore** to return
a session to its original project directory. If restoration fails, keep the
entry and manifest together. Copying an entry directly into `$DSH_HOME/sessions/`
skips the project directory.

## Project Directory Tree

```text
dsh-session-delete-trash/
├── .github/                  # CI workflows and issue templates
├── index.js                  # Generated host bundle
├── client.js                 # Generated client bundle
├── icon.svg                  # Plugin icon
├── src/
│   ├── host/                 # Routes, storage, and recovery
│   ├── client/               # Menu, dialogs, and trash page
│   └── shared/               # Shared errors and ID utilities
├── scripts/
│   ├── analysis/             # Analysis and benchmarks
│   ├── ci/                   # Harness integration checks
│   ├── build.mjs             # Bundle generation
│   └── profile.mjs           # Performance profiling
├── locale/                   # English and Simplified Chinese
├── docs/
│   ├── index.html            # Project website
│   ├── history/              # Historical reports
│   ├── TESTING.md            # Testing documentation
│   ├── readme-banner.webp
│   ├── demo.gif
│   └── trash.png
├── tests/
│   ├── browser/              # Playwright tests
│   ├── unit/                 # Unit tests
│   ├── integration/          # Integration tests
│   └── helpers.mjs           # Shared test utilities
├── cordis.patch.yml
├── playwright.config.js
├── vitest.config.js
├── package-lock.json
└── package.json
```

## Privacy & Security

The plugin reads session headers to identify related sessions and their projects.
It uses the authenticated Harness Connection channel for requests and sends no
telemetry. See the [privacy notes](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md) and [security policy](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/policy).

### Help and contributing

- [Report a bug or request a feature](https://github.com/afnath-ahamed/dsh-session-delete-trash/issues/new/choose).
- [Ask a question in Discussions](https://github.com/afnath-ahamed/dsh-session-delete-trash/discussions).
- [Read the contributor guide](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) for testing and session safety requirements.
- [Report security issues privately](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/policy).

## License

[MIT](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE). DSH Session Delete Trash is an independent community plugin with no official affiliation with DeepSeek.
