# Privacy

Short version: **this plugin collects nothing and sends nothing.** Everything
it does happens on your machine, on data that was already there.

## No network activity

The plugin makes no outbound connections. It has no telemetry, no analytics, no
crash reporting, no update check, and no usage counters. Nothing about your
sessions, your projects, your machine or your usage of the plugin leaves your
computer through it.

The only network surface it adds is **inbound**: routes on DSH's own
authenticated Connection channel under `/api/dsh-session-delete-trash/*`, which
your local DSH UI calls. Those routes answer your browser and nothing else.

## Documentation images

The plugin Overview uses the README. A viewer that loads remote images may
contact GitHub and Shields.io for screenshots, the demo and badges. These
requests use fixed public URLs. They do not include session content or project
paths. The instructions remain readable when remote images are blocked.

## What it reads

To show a size estimate and to move a session, the plugin reads:

- The session directory under `$DSH_HOME/sessions/<encoded-id>/` — its name,
  its file list, and file sizes.
- Session metadata that DSH already holds in memory, such as the title and
  whether the session is a subagent descendant.

It **does not** read the contents of your messages, prompts, completions, tool
outputs or attachments. Sizes come from file metadata, not from opening files.
The session title is used only to label a row in the trash UI.

## What it writes

All writes stay under `$DSH_HOME/plugin-data/dsh-session-delete-trash/`:

| Path | Contents |
|---|---|
| `trash/entries/` | The session directories you moved, renamed into place |
| `trash/manifest.json` | Bookkeeping: ids, sizes, timestamps |
| `journal/` | Write-ahead records of in-flight operations, replayed on startup |
| `audit/audit.jsonl` | Append-only record of what the plugin did, including the plugin version |

Moving a session to trash is a **rename**, so the data is not copied, uploaded
or transmitted — it changes location on the same disk.

The audit trail records operation names, session ids, sizes and timestamps. It
does not record message contents. It is a local file you can read, and delete.

## Nothing is deleted without you

- Moving a session to trash removes nothing.
- Trash entries stay until you purge them, or delete the trash directory.
- Purging is always behind a second confirmation.
- **Uninstalling the plugin leaves all of the above in place.** Removing the
  plugin does not remove your trashed sessions; delete the directory by hand if
  you want the space back.

## Third parties

There are none. The package has no runtime dependencies, so no third-party code
runs as part of it, and no third party receives data from it.

## Questions

Open an issue, or for anything sensitive follow [SECURITY.md](SECURITY.md).
