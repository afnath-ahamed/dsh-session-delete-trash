# dsh-session-delete-trash

Delete DeepSeek Harness (DSH) sessions safely — recoverable trash, undo, and verified permanent delete.

DSH ships archive only. This plugin adds a real delete with a safety net:

- **Move to trash**, not delete: the session directory is moved (atomic rename) into a plugin-owned trash directory under `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/`. Nothing is erased until you explicitly purge.
- **Undo**: after a move, the confirmation dialog offers Undo, and the trash panel can restore any entry. Restore is verified.
- **Activity-gated**: the host's own `workspace/session-activity` waterfall refuses the whole family when a session, subagent, job, or schedule is still active. Refusals write nothing.
- **Lineage-aware**: subagent descendants (`origin: 'subagent'`) move together; forks survive.
- **Crash-safe**: every move is recorded in a durable write-ahead journal and replayed on startup, so a crash never leaves a half-moved family.
- **Verified**: after every move the original path is re-checked for absence and the trash entry for presence; claimed and actual bytes are reported.

Status: early. Core move/restore/undo/purge and the safety gates are implemented and tested against an isolated `DSH_HOME`; the policy engine, agent tool, selective-scope deletion, and attachment GC from the blueprint are not in this release yet.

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
npm test      # unit + integration tests, isolated temp DSH_HOME only
npm run check # syntax-check host and client entry points
```

Tests never touch a real `$DSH_HOME`: each test creates its own temporary home with fixture sessions.

## License

MIT
