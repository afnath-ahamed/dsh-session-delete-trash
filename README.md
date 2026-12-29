# dsh-session-delete-trash

[![npm version](https://img.shields.io/npm/v/dsh-session-delete-trash?color=cb3837)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![npm downloads](https://img.shields.io/npm/dm/dsh-session-delete-trash)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![license](https://img.shields.io/npm/l/dsh-session-delete-trash?color=blue)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE)
[![CI](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml/badge.svg)](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml)

**English** · [简体中文](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/README.zh-CN.md)

[Install](#install) · [Use](#use) · [Safety](#safety-model) · [Where data lives](#where-data-lives) · [Changelog](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [Contributing](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) · [Security](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/SECURITY.md) · [Privacy](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md)

## Overview

![Session trash page listing moved sessions grouped by project, with Restore and Delete permanently actions](https://raw.githubusercontent.com/afnath-ahamed/dsh-session-delete-trash/main/docs/preview.svg)

DeepSeek Harness ships archive only. This plugin adds a real delete that you can
take back: a session is **moved** into a plugin-owned trash directory rather than
erased, so it can be restored at any time until you explicitly purge it.

## Key Features

- **Move to trash, not delete.** The session directory is moved with an atomic
  rename into `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/entries/`.
  Nothing is erased until you purge.
- **Undo right after moving.** The confirmation dialog offers an **Undo** button
  that restores the whole batch as one operation. The trash page can restore any
  entry, and restore is verified.
- **A dedicated trash page** in the sidebar, pinned by default and reorderable.
  It groups entries by project and supports search by title, session ID or
  project, plus filter chips (**All**, **Today**, **Last 7 days**, **Older than
  30 days**, **Large 1 MB+**).
- **Project-aware restore.** If the session's workspace was deleted while it sat
  in the trash, restore says so instead of reporting a clean success, and offers
  to recreate the project from its recorded folder and attach the session.
  Restore never recreates a workspace on its own.
- **Lineage-aware.** Subagent descendants (`origin: 'subagent'`) move together as
  one family; forks survive untouched.
- **Crash-safe.** Every move is recorded in a durable write-ahead journal and
  replayed on startup, so a crash never leaves a half-moved family.
- **Verified.** After every move the original path is re-checked for absence and
  the trash entry for presence; claimed and actual bytes are reported.

## Status and scope

This is an early release. Core move, restore, undo and purge are implemented and
tested against an isolated `DSH_HOME`, but you should know what is **not** in this
version yet:

- **No selective-scope deletion.** You purge explicit entries or the whole trash
  (`entryIds` or `all`) — there is no rule or policy engine.
- **No attachment garbage collection.** Purging a session removes its session
  directory; attachments that outlive it are not collected.
- **No agent tool.** Deletion is driven by the UI, not by an AI tool call.

## Compatibility

| | Tested | Notes |
|---|---|---|
| DSH | `0.4.0-rc.1` | `engines.dsh` is `^0.4.0-rc.1`. An older DSH refuses to load the plugin rather than failing at runtime. |
| Node | 24 and 26 | `engines.node` is `>=24`. CI runs 24. |
| Windows | Yes | Developed and used here. |
| Linux | CI only | The suite and the real-app boot run on Linux in CI. |
| macOS | Not verified | Nothing is known to break; nobody has run it. |

The automated suite runs against temporary `DSH_HOME` directories it creates
itself. CI additionally boots a real Harness with the plugin installed and calls
its `list` route, because passing tests do not prove the shipped package loads —
a wrong `engines` range or a file missing from `files` fails only in the app. See
[`.github/workflows/ci.yml`](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml).

## Install

```bash
dsh plugin --profile <profile> add dsh-session-delete-trash
```

Or install a local checkout through **Plugins → Add plugin**. Restart DSH after
installing — the client bundle is served at startup, so it does not appear before
the restart.

## Use

1. **Move a session to the trash.** Open the session row's `…` menu and choose
   **Move session to trash…**. The dialog estimates the size, shows the subagent
   family that will move with it, then asks you to confirm.
2. **Take it back.** While that dialog is still open, click **Undo** to restore
   the batch. Later, open **Session trash** in the sidebar and click **Restore**
   on the entry — or **Recreate project & attach** when the project is gone.
3. **Delete forever.** In the trash page, click **Delete permanently** and confirm
   the second prompt. To wipe every entry at once, use **Empty trash**.

## Where data lives

| Path | Contents |
|---|---|
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/manifest.json` | the index of trashed entries, validated and re-reconciled on boot against the directory below |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/entries/<entryId>/` | the moved session directory itself |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/journal/` | write-ahead operation journals, replayed on boot |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/audit/audit.jsonl` | append-only audit trail, capped at 5,000 records |

The trashed sessions are inside `trash/entries/`, not directly in `trash/` — the
`manifest.json` beside it is only an index. **If you want a conversation back
without the app, copy the entry directory back to `$DSH_HOME/sessions/` under its
original name.**

Uninstalling the plugin leaves these directories in place; remove them manually if
you want the space back.

## Safety model

- **Routes are authenticated.** They are registered on the Connection fetch
  channel (`ctx.connection.fetch.register`) under `/api/dsh-session-delete-trash/*`;
  they are not anonymous web routes.
- **Paths are validated.** Session ids are validated and encoded with DSH's own
  path-segment encoding before any filesystem use. The session directory must be
  the encoded session id directly under `$DSH_HOME/sessions`, and is re-checked
  immediately before every rename.
- **Active sessions refuse.** The host's own `workspace/session-activity`
  waterfall refuses the whole family when a session, subagent, job or schedule is
  still active.
- **A refusal writes nothing.** The activity gate is checked before any mutation,
  so a rejected operation leaves no partial state behind.
- **A live session must leave the store first.** Its log is not moved until the
  in-memory store has released it; if that eviction cannot be proven, the
  operation refuses.
- **Verification failures are loud.** After a move, the source path is re-checked
  for absence and the entry for presence. A failed check is an error, not a
  warning.
- **Permanent delete is never the default.** It is irreversible and always sits
  behind a second confirmation; move-to-trash is the default action.
- **Everything is audited.** Each operation appends a record to `audit.jsonl`,
  bounded at 5,000 records and kept within that bound across restarts.

## Project layout

```text
dsh-session-delete-trash/
├── src/
│   ├── index.js        # Host half: service, routes, journal, trash store (one file by design)
│   └── client.js       # Client half: menu entries, confirmation dialog, trash page
├── locale/
│   ├── en.json         # English plugin card and detail document
│   └── zh.json         # Simplified Chinese plugin card and detail document
├── docs/
│   ├── DETAIL.md       # In-app Overview, English
│   ├── DETAIL.zh.md    # In-app Overview, Simplified Chinese
│   ├── TESTING.md      # Manual test checklist
│   ├── preview*.svg    # Trash page screenshot shown above
│   └── history/        # Design reports for past changes
├── test/
│   ├── unit/           # Pure logic and client rendering
│   └── integration/    # Real route handlers and service against a temp DSH_HOME
├── cordis.patch.yml    # Bundle patch applied by `dsh plugin add`
├── package.json        # Package metadata and engines ranges
└── README.md           # This file
```

## Privacy and security

The plugin runs entirely offline. It stores trashed sessions and operation records
under `$DSH_HOME/plugin-data/dsh-session-delete-trash/`, sends no telemetry, and
does not read conversation contents beyond the session header it needs to recover
a project name. See [PRIVACY.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md)
and [SECURITY.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/SECURITY.md).

## Development

```bash
npm test       # unit + integration tests, isolated temp DSH_HOME only
npm run check  # syntax-check host and client entry points
npm run verify # test + check + packaging dry run — run this before a pull request
```

Use a temporary `DSH_HOME` for filesystem tests. No dependency installation
or build step is required.

### Help and contributing

- [Report a bug or request a feature](https://github.com/afnath-ahamed/dsh-session-delete-trash/issues/new/choose).
- [Ask a question in Discussions](https://github.com/afnath-ahamed/dsh-session-delete-trash/discussions).
- [Read the contributor guide](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) for testing and session safety requirements.
- [Report security issues privately](https://github.com/afnath-ahamed/dsh-session-delete-trash/security/policy).

## License

MIT. This is an independent community plugin, not an official DeepSeek project.
