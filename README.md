# DSH Session Delete Trash

Move DeepSeek Harness sessions to trash, undo a move, or restore a conversation later.

**English** · [简体中文](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/README.zh-CN.md)

[![npm version](https://img.shields.io/npm/v/dsh-session-delete-trash?style=flat-square&color=cb3837)](https://www.npmjs.com/package/dsh-session-delete-trash) [![npm downloads](https://img.shields.io/npm/dm/dsh-session-delete-trash?style=flat-square&logo=npm)](https://www.npmjs.com/package/dsh-session-delete-trash) [![license](https://img.shields.io/npm/l/dsh-session-delete-trash?style=flat-square&color=blue)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE) [![CI](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml)

[Website](https://afnath-ahamed.github.io/dsh-session-delete-trash/) · [Install](#install) · [Use](#use) · [Safety](#safety-model) · [Storage](#where-data-lives) · [Changelog](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [Contributing](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md)

## Overview

Moving a session to trash removes it from the sidebar and keeps its files on disk.
To free space, review the entries in **Session trash** and permanently delete the ones you no longer need.

![Illustration of the Session trash page with session rows and action buttons](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/preview.svg)

### Compatibility

| Environment | Requirement or test coverage |
| --- | --- |
| DeepSeek Harness | Package range `^0.4.0-rc.1`. CI checks `0.4.0-rc.1`. |
| Node.js | 24 or later. CI uses Node.js 24. |
| Windows | Used for development and local testing. |
| Linux | CI runs the test suite, starts Harness, and checks the plugin’s `list` route. |
| macOS | Unverified. |

## Key Features

- **Find a conversation.** Browse by project or search by title, session ID, or project. Filter by age or size and sort by date, size, or title.
- **Keep related sessions together.** Moving a parent includes its subagent sessions. Forks stay in the sidebar.
- **Recover a session.** Undo the last move in the dialog or restore a session group from trash. You can reconnect a restored session to a removed project if its folder still exists.
- **Use either language.** The interface supports English and Simplified Chinese.

## Getting Started

### Install

1. Open **Plugins → Add plugin** in DeepSeek Harness.
2. Enter `dsh-session-delete-trash`, install the plugin, and restart Harness.
3. Look for **Session trash** in the sidebar.

For a local checkout, select the repository folder in **Add plugin**.
For a terminal installation, replace `PROFILE_NAME` with your Harness profile.

```sh
dsh plugin --profile PROFILE_NAME add dsh-session-delete-trash
```

Restart Harness after either installation method.

### Use

| Task | Steps |
| --- | --- |
| Move to trash | Open the session’s **…** menu and choose **Move session to trash…**. Review the size and included sessions, then select **Move to trash**. |
| Undo immediately | Select **Undo** while the confirmation dialog is still open. This restores the whole batch. |
| Restore later | Open **Session trash** and select **Restore** for one session or **Restore all** for a group. |
| Reconnect a project | If the restored session appears under **Ungrouped**, choose **Recreate project & attach** when offered. If the folder is gone, the session stays under **Ungrouped**. |
| Delete permanently | Select **Delete permanently**, check whether the prompt includes subagents, and confirm. |

> **Empty trash… deletes every session in trash, including entries hidden by search or filters.**
> Permanent deletion cannot be undone.

### Status and scope

You can permanently delete a single session or a group. You can also empty the trash. The plugin
does not run automatic cleanup rules, remove attachments stored outside
session directories, or expose deletion as an AI agent tool.

## Safety model

- **Activity checks.** Harness checks for active sessions, subagents, jobs, and schedules before a move. If a member is busy, the group stays in place.
- **Path checks.** The host checks the encoded session directory name and verifies that the path stays inside the sessions directory.
- **Verification.** After a move, the plugin checks that the original directory is gone and the trash entry exists.
- **Interrupted operations.** On startup, the plugin uses its journal to attempt recovery. If a recovered entry lacks its original path, the interface shows **Cannot restore**.

## Where data lives

The plugin stores its data under `$DSH_HOME/plugin-data/dsh-session-delete-trash/`.

| Relative path | Contents |
| --- | --- |
| `trash/entries/<entryId>/` | Files for one trashed session |
| `trash/manifest.json` | Index of trash entries and their original locations |
| `journal/` | Operation records used for recovery |
| `audit/audit.jsonl` | Local audit log, limited to 5,000 records |

Uninstalling the plugin leaves these files in place. Use **Restore** to return
a session to its original project directory. If restoration fails, keep the
entry and manifest together. Copying an entry directly into `$DSH_HOME/sessions/`
skips the project directory.

## Project layout

| Path | Purpose |
| --- | --- |
| `src/index.js` | Host service, routes, trash storage, and recovery |
| `src/client.js` | Session menu, dialogs, and trash page |
| `locale/` and `docs/` | Plugin metadata, in-app guides, previews, and manual testing |
| `test/unit/` and `test/integration/` | Client, host, and route tests |
| `cordis.patch.yml` and `package.json` | Plugin registration, dependencies, and compatibility |

## Development

Run `npm run verify` from the repository root with Node.js 24 or later.
It runs `npm test`, `npm run check`, and `npm pack --dry-run`. No dependency
installation or build step is required. Use a temporary `DSH_HOME` for filesystem tests.

See the [manual checklist](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/docs/TESTING.md) and [CI workflow](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml).

## Privacy and security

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
