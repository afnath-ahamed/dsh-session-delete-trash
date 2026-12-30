# Testing

Run `npm ci` and `npx playwright install chromium firefox` once per checkout.
Use `npm run verify` for the Node regression suite, Vitest with jsdom,
Chromium and Firefox workflows, syntax checks and package inspection.

With DeepSeek Harness 0.4.0-rc.2 and pnpm 10 installed, run
`npm run test:harness`. The script installs the packed plugin in a temporary
profile, checks the authenticated list route and drives the web UI in Chromium.
The synthetic conversation includes a completed turn because Harness hides
blank sessions. The test reloads the page, restarts the host before and after
Restore, then simulates interruption by removing the completion marker and
setting the last move back to the executing phase while the host is stopped.
It checks the original log bytes and sidebar row after recovery. External
requests are blocked. The English Overview uses the local banner and GIF
as fixtures, and the Chinese Overview is checked with images unavailable.

CI pins both `0.4.0-rc.2` (primary) and `0.4.0-rc.1` (compatibility) in
independent jobs. Each sets `SDT_EXPECT_HARNESS_VERSION`, so resolving a
different CLI version fails the check. To reproduce the primary job:

```sh
npm install -g @deepseek-ai/dsh@0.4.0-rc.2 pnpm@10
npm run test:harness
```

On 30 December 2026, npm's `latest` channel pointed to `0.4.0-rc.2` and
`alpha` pointed to `0.4.1-alpha.1`; neither is a stable release. The alpha
is not covered by this matrix. Review upstream releases before changing the
pins, run the same target on web and desktop, and retain the older job while
claiming its compatibility. Do not silently follow a moving dist-tag in CI.

## Windows desktop

Run `npm run test:desktop` with the standard per-user Windows installation
of DeepSeek Harness. Two temporary app windows may briefly appear. The test
creates a fresh desktop profile and Electron data directory, installs the
packed plugin there using the bundled CLI, and launches the real application
with a simulated interrupted move. It verifies rollback, byte preservation
and the empty trash manifest. It does not sign in or use the personal profile.
The test logs the installed runtime's `desktopVersion`. Set
`SDT_EXPECT_HARNESS_VERSION=0.4.0-rc.2` to require the primary target.

To check signed-in desktop UI behavior, use a dedicated test account and a
disposable profile. Follow the checklist below, including restarting the app
with an entry in trash and once more after restoring it. Verify the session
is under the original project and opens with its original messages.

## Manual test checklist

These tests use only sessions you create yourself. Do **not** pick an existing
conversation for the first run.

### Install

Market install: open the plugin's details page in the DSH plugin manager and
choose **Install**. The details page should show the plugin Overview from
`README.md` (English UI) or `docs/README.zh-CN.md` (Chinese UI); if only the title
and short description appear, the locale `meta.detail` entries or the README
files did not ship.

For a local checkout, run `npm ci` and `npm run build`. Use
`dsh plugin --profile <profile> add link:<path-to-this-repo>`, then restart DSH.

Both paths need a DSH restart before the client bundle is served.

### Trash and restore

1. Create a fresh throwaway conversation and send one short message. Note its title.
2. Session row `…` menu → **Move session to trash…**
   - The dialog shows the title, size, session count and file count.
   - Confirm **Move to trash**. The row disappears from the sidebar.
   - The dialog offers **Undo**; clicking it brings the row and conversation back.
3. Move the session to trash again and close the dialog with **Close**.
4. Open the trash page from its **Session trash** row in the sidebar's plugin
   list. It opens in the main panel, not as a dialog.
   - The session is listed under its project section with title, deletion time
     and size.
   - **Restore** returns it; the sidebar row reappears.

### Permanent delete

5. Move the session to trash once more, open the trash page and click
   **Delete permanently**. Confirm the second prompt.
   - The entry disappears and the trash size shrinks.
   - The session must not come back after a page refresh or a DSH restart.

### Page behaviour

6. Type in the search box. The list updates shortly after you stop typing
   (a short debounce), and the count line reads `<n> of <m> shown`.
7. Use the filter chips (**All**, **Today**, **Last 7 days**, **Older than
   30 days**, **Large 1 MB+**); **Clear filters** resets search and filter at
   once. There is no sort selector: entries are always listed newest first.
8. Search that matches nothing shows "No matching sessions", never "Trash is
   empty".
9. Family grouping: delete a session that has children. The family appears once,
   children indented and read-only, and the actions apply to the whole family.

### Refusal and recovery

10. Refusal test: start a prompt in a throwaway session so it is actively
    running, then try **Move session to trash…** from its row menu.
    - The dialog says the session is still running; the row stays and nothing
      moves to the trash.
11. Startup recovery: hard to trigger by hand; the automated suite covers it with
    a simulated crash mid-purge. No manual step is required.

### Where to look on disk

- `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/manifest.json`
- `$DSH_HOME/plugin-data/dsh-session-delete-trash/trash/entries/`
- `$DSH_HOME/plugin-data/dsh-session-delete-trash/journal/`
- `$DSH_HOME/plugin-data/dsh-session-delete-trash/audit/audit.jsonl`

Remove the plugin with `dsh plugin --profile <profile> remove dsh-session-delete-trash`.
Plugin data stays in the directory above; delete it by hand to reclaim the space.
