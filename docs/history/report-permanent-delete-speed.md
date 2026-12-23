# Change report — permanent delete looks slow because the confirmation never leaves “Working…”

**Status:** approved and implemented on `main`; awaiting visual confirmation after a DSH relaunch.
**Base:** `9d99e40` on `main` before this fix.
**Scope:** Session trash → **Delete permanently** (row/family) and **Empty trash…**.

---

## 1. Verdict

**The deletion is not slow. Its completion is never shown.**

On this machine, with a copy of the live trash (23 entries, 16.5 MB):

| Operation | Entries removed | Wall time |
|---|---:|---:|
| Purge everything (`all: true`) | 23 | **129 ms, 117 ms, 121 ms** across three fresh copies |
| Purge the largest family | 9 | **46 ms** |
| List trash, cold / warm | — | **2 ms / 2 ms** |

The backend finishes and the list behind the dialog already refreshes. What stays on screen is the
confirmation dialog with one disabled button reading **“Working…”** — forever. Closing it requires
Escape or clicking the backdrop; there is no completion message and no enabled action.

The defect is in the client confirmation flow:

- `openConfirm()` puts the dialog into a busy state (`Working…`, disabled) **before** awaiting the
  API: `src/client.js` **L597**.
- After a successful await it sets `busy = false` (**L600**) and calls `onSuccess(res, modal)`
  (**L609**) — but it never changes the dialog again.
- Both purge callers pass a success callback that only clears the cache and refreshes the list:
  Empty trash **L1016**, row/family purge **L1083–L1086**. Neither touches the dialog.
- The completion copy already exists, in both languages — `purgeDone` at **L166** (en) and
  **L226** (zh) — and is **unused**.

So a successful purge is visually indistinguishable from a purge that is still running.

---

## 2. Evidence

### 2.1 What the user sees

| Step | What the code does | What the user sees |
|---|---|---|
| Click **Delete permanently** on a row | `openConfirm(...)` at L1078 | Question dialog: Cancel / Delete permanently |
| Click the confirm button | `openConfirm.run()` L594–599 | Single disabled **Working…** button |
| Backend purges and responds `{ ok: true, purged: n, … }` | `busy = false` L600 → `onSuccess` L609 | Still the same **Working…** button |
| `onSuccess` runs | `trashCache = null; refresh()` | The list behind the dialog is updated; the dialog is not touched |

The same happens for **Empty trash…**: its callback is the one-liner at L1016.

### 2.2 Backend is not the bottleneck

Measured on a **temporary copy** of the live trash directory; the live trash was only read, never
modified. Node v26.13.1, same Windows machine. Each run used a fresh copy in an isolated
`DSH_HOME`, with the unmodified service and stores.

```
live entries 23   (23 files, 16,515,470 bytes)
purge all run 1: 129 ms, purged 23, freed 16515331
purge all run 2: 117 ms, purged 23, freed 16515331
purge all run 3: 121 ms, purged 23, freed 16515331
purge single largest (9-entry family, 4.68 MB root): 46 ms, purged 9
listTrash cold: 2 ms, 23 entries
listTrash warm: 2 ms
```

These are representative timings for the actual live data shape, not synthetic files. Absolute
numbers will differ with hardware and antivirus, but the order of magnitude is clear: the host work
is visible only for tens to a few hundred milliseconds.

### 2.3 Client probe: the dialog really stays busy after success

I drove the real `src/client.js` with the repository's test DOM (`MiniElement`) and a deliberately
**instant** fake API: `list` returns the fixture entries; `purge` returns success immediately.
That removes every backend cost from the experiment.

After the confirm button was clicked and the API had succeeded:

```
purge requests: 1
list requests after purge: 2       (initial mount + refresh)
rows remaining after refresh: 0     (the list already updated correctly)
overlay still mounted: true
overlay title/body: [ 'Delete permanently' ]
overlay buttons after success: [{"text":"Working…","disabled":true}]
overlay text after success: Delete permanently\nPermanently delete “Probe session” from the trash?\n\nThis cannot be undone.Working…
```

The same probe against **Empty trash…** produced the same stuck dialog. No backend latency is
involved in this result: it is a client state bug.

### 2.4 Why the existing tests pass

`test/unit/client-trash-panel.test.mjs` covers the confirmation wording for a family at L481–L486,
but no test clicks the confirm button and lets the purge API succeed. Existing tests therefore never
enter the missing transition. Baseline here is **54/54 pass**; the defect is simply not asserted.

---

## 3. Proposed fix

### 3.1 Design

Keep `openConfirm()` generic and unchanged. Add one small `finishPurge(result, modal)` helper inside
`mountTrashView`, beside the two call sites, and use it as `onSuccess` for both purge paths.

On a successful purge it will:

1. clear `trashCache` and refresh the list behind the dialog — the behavior that already works;
2. replace the question body with the existing localized **`purgeDone`** copy and the real count
   from `result.purged` (for a family this is every removed member, not just the root);
3. clear any error text;
4. replace the dead **Working…** button with one enabled, focused **Close** button.

The dialog remains open as the completion acknowledgement until the user clicks **Close**. This is
the same modal-result pattern the existing move-to-trash flow uses (`delDone` → Close at L753–L758),
and it gives an irreversible action an explicit final state instead of making the dialog vanish
silently. Failure behavior is untouched: the existing error + Cancel/Try again path still runs.

### 3.2 Before — the two callers (current code)

Empty trash, `src/client.js` L1011–L1017:

```js
openConfirm({
  title: t('purgeTitle'),
  body: t('purgeAllBody'),
  confirmLabel: t('emptyTrash'),
  run: () => callApi('purge', { all: true }),
  onSuccess: () => { trashCache = null; refresh() },
})
```

Row / family purge, `src/client.js` L1078–L1087:

```js
openConfirm({
  title: t('purgeTitle'),
  body: hasChildren ? t('purgeFamilyBody', rootTitle, group.children.length) : t('purgeBody', rootTitle),
  confirmLabel: t('deleteForever'),
  run: () => callApi('purge', { entryIds: [entry.entryId] }),
  onSuccess: () => {
    trashCache = null
    refresh()
  },
})
```

The relevant generic path in `openConfirm`, L599–L609:

```js
const res = await cfg.run()
busy = false
if (!res || !res.ok) {
  modal.setError(messageFor(res))
  modal.setButtons([/* Cancel, Try again */])
  return
}
if (typeof cfg.onSuccess === 'function') cfg.onSuccess(res, modal)
```

### 3.3 After — add the helper and pass it to both callers

Inserted after L1002 (before the Empty trash button):

```js
// A purge is irreversible, so its confirmation is also where the result is reported.
// Replace the busy state with the outcome and a single Close action; the list refreshes
// behind the dialog. Purging a family counts every removed member in `result.purged`.
function finishPurge(result, modal) {
  trashCache = null
  refresh()
  modal.setBody(t('purgeDone', result.purged))
  modal.setError('')
  modal.setButtons([{ label: t('close'), primary: true, onClick: () => modal.close(), focus: true }])
}
```

Then both callers become the same one-line callback:

```js
// Empty trash (was L1016)
onSuccess: finishPurge,

// Row / family purge (was L1083–L1086)
onSuccess: finishPurge,
```

`t('purgeDone', result.purged)` produces:

- en: `Permanently deleted 1 session(s).`
- zh: `已永久删除 1 个会话。`

No new locale key is needed. The existing copy's “(s)” style is kept; changing wording is not part
of this fix.

### 3.4 Resulting behavior

- Confirm → **Working…** only while the request is actually in flight.
- Success → title stays **Delete permanently**; body becomes **Permanently deleted N session(s).**;
  the only button is an enabled, focused **Close**.
- The list/cards behind the dialog have already refreshed. With the last entry removed, the page
  shows its empty state.
- API failure → unchanged error message with Cancel / Try again.
- Escape, backdrop click and Close still dismiss the dialog normally.

---

## 4. Exact change budget

Measured from the applied diff.

| File | Lines before | Lines after | Added | Removed | Net |
|---|---:|---:|---:|---:|---:|
| `src/client.js` | 1,409 | 1,417 | 13 | 5 | **+8** |
| `test/unit/client-trash-panel.test.mjs` | 775 | 850 | 76 | 1 | **+75** |
| **Code total (2 files)** | | | **89** | **6** | **+83** |

`src/client.js` after the change: helper at **L1007–L1013**, call sites at **L1027** and **L1094**.
The new test is at **L777–L850** in the test file. The file delta is +76/−1 rather than +74: besides
the 74-line test it gains a separating blank line, and its previously missing final newline.

No other code file changes:

- `src/host/service.js`, `trash-store.js`, `journal.js`, `routes.js` — untouched.
- Dictionaries: `purgeDone` already exists; locale JSON files unchanged.
- Schema, API payloads, journal phases and audit format — unchanged.
- Version stays `0.2.0` unless you separately approve a bump; nothing is published by this change.

Commit message: `fix: show purge completion instead of a stuck busy dialog`.

---

## 5. Regression test

One new test in `test/unit/client-trash-panel.test.mjs`:

**`purge confirms completion instead of staying on Working for a row and for Empty trash`** (74 lines)

It mounts the real client through the existing `mountTrashPage` harness with two entries and a
stateful fake API that removes matching entries on `purge`. It then exercises both entry points:

1. **One row** — click Delete permanently → click the dialog's confirm → while awaiting, the button
   is Working…; after success assert the dialog body is `Permanently deleted 1 session(s).`, there
   is no **Working…** text, the only dialog button is an enabled **Close**, the purge request named
   that row's `entryId`, the list behind now shows only the other entry, and clicking Close removes
   the overlay.
2. **Empty trash** — click Empty trash… → confirm with `all: true` → the same completion state, the
   request had `all: true`, the page behind refreshed to the empty state, and Close dismisses it.

Test proof:

- **Unmodified client + new test:** fails with
  `completion copy missing: Delete permanently…Working…` (exit 1) — it catches the exact defect.
- **Applied fix + full suite:** **55/55 pass**, 0 fail; `npm run check` exit 0.
- Baseline suite before any change: **54/54 pass**, `npm run check` exit 0.

---

## 6. Alternatives considered

| Option | Change size | Verdict |
|---|---|---|
| **Recommended:** replace busy state with `purgeDone` + Close via shared `finishPurge` | client +8 net; test +74 | Clear, confirms the irreversible result, reuses existing localized copy and the established modal-result pattern. |
| Add `modal.close()` on the generic success path only | Client ~1 line; minimal test | Removes the stuck state but gives no acknowledgement; `purgeDone` stays dead code; a failure would still show while success silently disappears. Rejected as the main fix. |
| Page-level toast/banner after auto-closing | New status node, CSS, timer/cleanup, more test surface | More moving parts for the same message. Possible future polish; not justified for this defect. |
| Rewrite host purge to batch manifest/journal writes | Dozens of lines in `service.js` + integration tests | Not the cause. Backend is already ~120 ms for the whole live trash. Touching crash-recovery semantics for a UI-state bug is unnecessary risk. |

### Secondary observation — not this bug, not proposed here

`purgeEntries()` (service L763–L780) removes entries one at a time. Each iteration awaits the
directory `rm`, then `trash.remove()` (a full manifest read + rewrite under the store lock), and two
`journal.update()` calls; because the manifest is rewritten once per entry, manifest I/O is
O(n²) in the number of entries. On today's 23-entry trash this costs only ~120 ms total.

If the trash is expected to grow to hundreds/thousands of entries, a separate change should batch
manifest removal and journal checkpoints while preserving crash replay. **It is deliberately not
bundled here.** Likewise, actual `rm` time can be dominated by very large session directories or
antivirus scanning; that is independent of this UI defect and was not observed on the live data.

---

## 7. Safety and rollback

- No deletion logic, validation, family expansion, path containment, journaling or audit changes.
- No data migration; existing trash, manifest, journal and sessions are untouched by this proposal.
- The fix runs only after the API already returned `{ ok: true }`; failure and retry paths are
  untouched.
- Change is confined to rendering the completion state in the existing modal plus a regression test.
- Rollback is one `git revert` of this client/test commit.
- After implementation and commit, the user must relaunch DSH to load the rebuilt client bundle and
  verify: open Session trash, choose a **disposable** entry (or a copy fixture), confirm permanent
  delete, and check that the dialog switches to **Permanently deleted N session(s).** with an enabled
  **Close** while the list updates. Then repeat with **Empty trash…** on a test fixture.

---

## 8. Approval and implementation record

The design in this report was approved by the user ("fix it"). `finishPurge` is now in
`src/client.js`, both purge callers use it, and the regression test is in the trash-panel test file.
The report and the code/test changes are committed together on `main`.

Verification completed in the real working tree: `npm test` → **55/55 pass**, 0 fail;
`npm run check` → exit 0. Baseline before the fix was 54/54.

Remaining: relaunch DSH to load the new client bundle, then perform the manual check in section 7
on a disposable entry or test fixture.
