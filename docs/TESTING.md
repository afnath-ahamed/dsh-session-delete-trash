# Manual test checklist

These tests use only sessions you create yourself. Do **not** pick an existing
conversation for the first run.

1. Install the plugin (local checkout is fine):
   `dsh plugin --profile <profile> add link:<path-to-this-repo>` then restart DSH.
2. Create a fresh throwaway conversation and send one short message. Note its title.
3. Session row `…` menu → **Move session to trash…**
   - The dialog should show the title, size, session count and file count.
   - Confirm **Move to trash**.
   - The row should disappear from the sidebar.
   - The dialog should offer **Undo**.
4. Click **Undo**. The row and the conversation should come back.
5. Move the same session to trash again. This time close the dialog with **Close**.
6. Workspace row menu → **Session trash…**
   - The entry should be listed with its title, deletion time and size.
   - Click **Restore**; the session should return.
7. Move the session to trash once more, open the trash panel, click **Delete permanently**.
   - Confirm the purge. The entry should disappear from the list.
   - The session must not come back after a page refresh.
8. Refusal test: start a prompt in a throwaway session so it is actively running,
   and while it runs try **Move session to trash…** from its row menu.
   - The dialog should say the session is still running; the row must stay and
     nothing may move to the trash.
9. Startup recovery: this is hard to trigger by hand; the automated suite covers
   it with a simulated crash. No manual step is required.

Where to look on disk:

- `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/manifest.json`
- `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/entries/`
- `$DSH_HOME/plugin-data/dsh-session-delete-trash/journal/`
- `$DSH_HOME/plugin-data/dsh-session-delete-trash/audit/audit.jsonl`

Remove the plugin with `dsh plugin --profile <profile> remove @afnath-ahamed/dsh-session-delete-trash`.
Plugin data stays in the directory above; delete it by hand to reclaim the space.
