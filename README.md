# dsh-session-delete-trash

[![npm version](https://img.shields.io/npm/v/dsh-session-delete-trash?color=cb3837)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![npm downloads](https://img.shields.io/npm/dm/dsh-session-delete-trash)](https://www.npmjs.com/package/dsh-session-delete-trash)
[![license](https://img.shields.io/npm/l/dsh-session-delete-trash?color=blue)](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/LICENSE)
[![CI](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml/badge.svg)](https://github.com/afnath-ahamed/dsh-session-delete-trash/actions/workflows/ci.yml)

**English** · [简体中文](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/README.zh-CN.md)

Delete DeepSeek Harness (DSH) sessions safely — recoverable trash, undo, and verified permanent delete.

[Install](#install) · [Use](#use) · [Changelog](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) · [Contributing](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) · [Security](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/SECURITY.md) · [Privacy](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/PRIVACY.md)

DSH ships archive only. This plugin adds a real delete with a safety net:

- **Move to trash**, not delete: the session directory is moved (atomic rename) into a plugin-owned trash directory under `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/`. Nothing is erased until you explicitly purge.
- **Undo**: after a move, the confirmation dialog offers Undo, and the trash panel can restore any entry. Restore is verified.
- **Honest about a deleted project**: if the session's workspace was removed while it sat in the trash, restore says so instead of reporting a clean success, and offers to recreate the project from its recorded folder and attach the session. Restore never recreates a workspace on its own.
- **Activity-gated**: the host's own `workspace/session-activity` waterfall refuses the whole family when a session, subagent, job, or schedule is still active. Refusals write nothing.
- **Lineage-aware**: subagent descendants (`origin: 'subagent'`) move together; forks survive.
- **Crash-safe**: every move is recorded in a durable write-ahead journal and replayed on startup, so a crash never leaves a half-moved family.
- **Verified**: after every move the original path is re-checked for absence and the trash entry for presence; claimed and actual bytes are reported.

Status: early. Core move/restore/undo/purge and the safety gates are implemented and tested against an isolated `DSH_HOME`; the policy engine, agent tool, selective-scope deletion, and attachment GC from the blueprint are not in this release yet.

## Compatibility

| | Tested | Notes |
|---|---|---|
| DSH | `0.4.0-rc.1` | `engines.dsh` is `^0.4.0-rc.1`. An older DSH refuses to load the plugin rather than failing at runtime. |
| Node | 24 and 26 | `engines.node` is `>=24`. CI runs 24. |
| Windows | Yes | Developed and used here. |
| Linux | CI only | The suite and the real-app boot run on Linux in CI. |
| macOS | Not verified | Nothing is known to break; nobody has run it. |

The automated suite runs against temporary `DSH_HOME` directories it creates
itself. CI additionally boots a real Harness with the plugin installed and
calls its `list` route, because passing tests do not prove the shipped package
loads — a wrong `engines` range or a file missing from `files` fails only in the
app. See [`.github/workflows/ci.yml`](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/.github/workflows/ci.yml).

## Install

```bash
dsh plugin --profile <profile> add dsh-session-delete-trash
```

Or install a local checkout through **Plugins → Add plugin**. Restart DSH after installing.

## Use

- Session row `…` menu → **Move session to trash…** — estimates size, shows the subagent family that moves with it, then confirms.
- **Session trash** in the sidebar — a dedicated page (pinned by default, reorderable) lists trashed sessions with search, project sections, size and age filters; restore or delete permanently, or empty the trash.
- While the confirmation dialog is open, **Undo** restores the batch as one operation.

## Where data lives

| Path | Contents |
|---|---|
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/` | moved session directories + `manifest.json` |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/journal/` | write-ahead operation journals (replayed on boot) |
| `$DSH_HOME/plugin-data/dsh-session-delete-trash/audit/audit.jsonl` | append-only audit trail |

Uninstalling the plugin leaves these directories in place; remove them manually if you want the space back.

## Safety model

- Routes are registered on the authenticated Connection fetch channel (`ctx.connection.fetch.register`) under `/api/dsh-session-delete-trash/*`; they are not anonymous web routes.
- Session ids are validated and encoded with DSH's own path-segment encoding before any filesystem use.
- The session directory must be the encoded session id directly under `$DSH_HOME/sessions`, and is re-checked before every rename.
- A live session must leave the in-memory store before its log is moved; if that eviction cannot be proven, the operation refuses.
- Permanent delete is irreversible and always behind a second confirmation; move-to-trash is the default action.

## Development

```bash
npm test       # unit + integration tests, isolated temp DSH_HOME only
npm run check  # syntax-check host and client entry points
npm run verify # test + check + packaging dry run — run this before a pull request
```

Tests never touch a real `$DSH_HOME`: each test creates its own temporary home with fixture sessions.
The package has no runtime dependencies, so there is nothing to install first.

`src/index.js` is a single module on purpose: the plugin is imported before the
window appears, and splitting it into many ES modules added a per-module cost
that dominated its startup work. See [CHANGELOG.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CHANGELOG.md) for the
measurement. [CONTRIBUTING.md](https://github.com/afnath-ahamed/dsh-session-delete-trash/blob/main/CONTRIBUTING.md) covers the safety rules a pull
request must preserve.

## License

MIT. This is an independent community plugin, not an official DeepSeek project.
