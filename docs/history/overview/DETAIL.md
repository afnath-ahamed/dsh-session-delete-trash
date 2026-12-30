# Session Trash

Choose **Move session to trash…** from a session’s menu. Review the size and
included subagents, then confirm. Active sessions cannot be moved. Select
**Undo** before closing the dialog to bring the whole group back.

![Illustration of the Session trash page](preview.svg)

## Find and restore sessions

Open **Session trash** in the sidebar. Search by title, session ID, or project.
Filter by age or size, then choose **Restore** for one session or **Restore all**
for a group. If the original project was removed, look under **Ungrouped**.
When the folder still exists, you may see **Recreate project & attach**.

## Where your sessions go

Under `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/`, each session has
a directory in `entries/`. The index in `manifest.json` records original locations.
Uninstalling the plugin leaves these files in place.

On startup, the plugin attempts to recover interrupted operations. If restoration
fails, keep the entries and index together. Copying a session directly into
`$DSH_HOME/sessions/` skips the project directory.

## Permanent deletion

**Delete permanently** asks for confirmation. Check whether the prompt includes
subagents. **Empty trash…** removes every session in trash, including those hidden
by search or filters. Neither action can be undone.
