# Session Trash

Move sessions to Trash instead of deleting them, restore them later, or use **Undo**
right after moving. Permanent deletion asks for a second confirmation. Active sessions
can't be moved, and interrupted operations recover on restart.

![Trash page listing moved sessions with Restore and Delete permanently actions](preview.svg)

## Where your sessions go

A trashed session is moved into
`$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/entries/` — not directly into
`trash/`, where `manifest.json` is only the index. To recover a conversation without
the app, copy its entry directory back to `$DSH_HOME/sessions/` under its original name.

Uninstalling the plugin leaves that directory in place. Delete it by hand to reclaim
the space.

## Trash page

Entries are grouped by project. Search by title, session ID or project, and filter
with **All**, **Today**, **Last 7 days**, **Older than 30 days** and **Large 1 MB+**.
Restore an entry, or delete it permanently and confirm the second prompt.

## Not in this version

There is no selective-scope or policy-based deletion, no attachment garbage
collection, and no agent tool. See the full guide in `README.md`.
