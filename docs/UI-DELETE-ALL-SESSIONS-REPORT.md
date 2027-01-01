# Delete all sessions in a workspace — implementation review

**Status:** implemented in the working tree; not committed, not installed into a profile, and no version bump applied.

**Host contract checked against:** DeepSeek Harness `0.4.0-rc.2` (`workspace` context-menu target and `workspaceRegistry.deleteSession`).

**Scope:** the `dsh-session-delete-trash` plugin. No Harness core files were changed.

---

## 1. Approval summary

The workspace menu now has a red **Delete all sessions** action immediately above the built-in **Delete workspace** action.

Selecting it opens a confirmation dialog. Nothing is deleted until the user presses the dialog's **Delete all sessions** button. The confirmation names the workspace and states that archived and subagent sessions are included, running work will stop, the workspace/settings/project files will remain, and the operation cannot be undone.

After confirmation the Host:

1. Resolves the workspace by ID.
2. Snapshots its accounted session IDs.
3. Reduces subagent and side-conversation children to their creator roots; ordinary forks remain separate roots.
4. Calls Harness's native `workspaceRegistry.deleteSession(rootId)` for each root.
5. Returns deleted IDs, remaining count, and per-root failures.

The plugin never calls `workspaceRegistry.delete`, never calls `setResources`, and never removes a project directory. Native `deleteSession` removes session history and registry references; the workspace registration, environment/settings, and project files remain.

---

## 2. Behavior and safety contract

| Area | Behavior |
| --- | --- |
| Menu target | `target: 'workspace'`; only offered when `workspaceId` is a non-empty string. |
| Placement | Contribution order `290`. Built-in Archive all sessions is `250`; built-in Delete workspace is `300`. |
| Appearance | Localized label, reuse of the plain trash-bin glyph, `danger: true`, `separatorBefore: true`. |
| Confirmation | `openConfirm` requires an explicit second click; Cancel and Escape close without calling the API. |
| Deletion scope | Every session accounted to the selected workspace at request time, including archived sessions and subagent/side descendants. |
| Workspace retention | Workspace record, title, default environment, environment resources, and project directories are untouched. |
| Other workspaces | Sessions accounted to other workspaces are not selected. |
| Running work | Native `deleteSession` dispatches the Host's session-stop lifecycle, waits for release, then reserves/deletes. Refusal or timeout is reported; it is not hidden. |
| Partial failure | Other roots are still attempted. The dialog reports the deleted count and how many sessions remain, so a partial result is never presented as complete. |
| Concurrency | The service uses the plugin's existing operation lock. Native deletion has its own Host serialization. |
| Audit | A `delete-workspace-sessions` record is appended with workspace ID, deleted IDs, and failure count. |
| Host compatibility | Missing registry support fails closed; a Host without permanent session deletion returns `delete-unsupported`. |

### Ownership caveat about the screenshot's divider

The action is above **Delete workspace** by order. The plugin sets `separatorBefore: true` so it starts a new destructive group.

Harness's built-in **Delete workspace** contribution also sets `separatorBefore: true`, and the shared menu renderer does not collapse a separator across an intervening item. The shared menu may therefore draw one hairline before **Delete all sessions** and another before **Delete workspace**. Removing the second hairline would require a Harness core change (or a brittle DOM/CSS override), so this implementation does not hack the shared menu DOM.

---

## 3. Before and after code

### 3.1 Workspace menu registration — `src/client/index.js`

**Before:** the plugin registered only the `session` target. There was no workspace contribution.

**After:** lines 171–186:

```js
ctx.effect(() => menus.register({
  id: 'dsh-session-delete-trash.delete-all-sessions',
  target: 'workspace',
  order: 290,
  resolve: (target) => (target !== null && target !== undefined
    && typeof target.workspaceId === 'string' && target.workspaceId !== '')
    ? [{
      id: 'delete-all-sessions',
      label: t('menuDeleteAllSessions'),
      icon: { key: ICON_KEYS.deleteAllSessions },
      danger: true,
      separatorBefore: true,
      run: () => { openWorkspaceDeleteFlow(target) },
    }]
    : [],
}), 'dsh-session-delete-trash: workspace menu')
```

The icon slot also gained one registration:

```js
// Before
yield slotHost.register({ name: 'contextMenu.icon', key: ICON_KEYS.moveToTrash }, glyph(ICONS.moveToTrash))

// After
yield slotHost.register({ name: 'contextMenu.icon', key: ICON_KEYS.moveToTrash }, glyph(ICONS.moveToTrash))
yield slotHost.register({ name: 'contextMenu.icon', key: ICON_KEYS.deleteAllSessions }, glyph(ICONS.trashPanel))
```

### 3.2 Confirmation and result flow — new file `src/client/workspace-delete-dialog.js` (24 lines)

**Before:** file did not exist.

**After:**

```js
export function createWorkspaceDeleteDialog({ t, openConfirm, callApiWithRetry }) {
  function openWorkspaceDeleteFlow(target) {
    const title = typeof target.displayTitle === 'string' && target.displayTitle !== ''
      ? target.displayTitle
      : (typeof target.path === 'string' && target.path !== '' ? target.path : t('unknownProject'))
    openConfirm({
      title: t('workspaceDeleteTitle'),
      body: t('workspaceDeleteBody', title),
      confirmLabel: t('workspaceDeleteConfirm'),
      run: () => callApiWithRetry('delete-workspace-sessions', { workspaceId: target.workspaceId }),
      onSuccess: (res, modal) => {
        const deleted = typeof res?.deleted === 'number' ? res.deleted : 0
        const remaining = typeof res?.remaining === 'number' ? res.remaining : 0
        const failed = Array.isArray(res?.failed) ? res.failed.length : 0
        const unresolved = remaining > 0 ? remaining : failed
        modal.setBody(t('workspaceDeleteDone', deleted))
        modal.setError(unresolved > 0 ? t('workspaceDeletePartial', unresolved) : '')
        modal.setButtons([{ label: t('close'), primary: true, focus: true, onClick: () => modal.close() }])
      },
    })
  }

  return { openWorkspaceDeleteFlow }
}
```

`openConfirm` already owns the modal, double-click guard, progress state, retry-on-error state, Escape handling, focus trap, and focus return, so the new flow reuses that machinery instead of duplicating it.

### 3.3 Deletion-root selection — `src/host/service.js`

**Before:** no bulk-workspace helper existed.

**After:** lines 77–100:

```js
/**
 * The workspace members that must be passed to `deleteSession`. A subagent or
 * side conversation is removed by its creator's deletion, so calling the
 * registry for it separately would fail after the creator was deleted.
 * Ordinary forks keep their own history and remain deletion roots.
 * @param {object} workspace - the selected workspace entity.
 * @returns {string[]} deletion roots in workspace order, without duplicates.
 */
function workspaceDeletionRoots(workspace) {
  const ids = Array.isArray(workspace?.sessionIds)
    ? [...new Set(workspace.sessionIds.filter(id => typeof id === 'string' && id !== ''))]
    : []
  const members = new Set(ids)
  const headers = typeof workspace?.getSessionHeaders === 'function' ? workspace.getSessionHeaders() : []
  const byId = new Map()
  for (const header of Array.isArray(headers) ? headers : []) {
    if (header !== null && typeof header === 'object' && typeof header.id === 'string') byId.set(header.id, header)
  }
  return ids.filter((id) => {
    const header = byId.get(id)
    if (header === undefined || (header.origin !== 'subagent' && header.origin !== 'side')) return true
    return !(typeof header.parentSession === 'string' && members.has(header.parentSession))
  })
}
```

This avoids calling `deleteSession` on a child that its parent's deletion already removes. It also keeps ordinary forks as independent roots, which matches Harness's deletion-set contract.

### 3.4 Bulk deletion service — `src/host/service.js`

**Before:** the service exposed estimate, trash, restore, undo, purge, and list operations, but no workspace bulk-permanent-delete operation.

**After:** lines 1042–1086:

```js
async function deleteWorkspaceSessions({ workspaceId } = {}) {
  if (typeof workspaceId !== 'string' || workspaceId === '') {
    throw failure('bad-request', 'workspaceId is required')
  }
  return withLock(async () => {
    const registry = registryOf(ctx)
    if (registry === undefined || typeof registry.get !== 'function') {
      throw failure('workspace-unavailable', 'the workspace registry is unavailable')
    }
    const workspace = registry.get(workspaceId)
    if (workspace === undefined || workspace === null) {
      throw failure('workspace-not-found', 'workspace not found', { workspaceId })
    }
    if (typeof registry.deleteSession !== 'function') {
      throw failure('delete-unsupported', 'this host cannot permanently delete sessions')
    }

    const deleted = []
    const failed = []
    for (const rootId of workspaceDeletionRoots(workspace)) {
      try {
        const removed = await registry.deleteSession(rootId)
        if (Array.isArray(removed)) deleted.push(...removed)
        else deleted.push(rootId)
      } catch (error) {
        const publicError = toPublicError(error)
        failed.push({ sessionId: rootId, code: publicError.code, message: publicError.message })
      }
    }

    const deletedSessionIds = [...new Set(deleted)]
    const remaining = Array.isArray(workspace.sessionIds) ? workspace.sessionIds.length : failed.length
    const operationId = newOperationId()
    await audit.append({
      op: operationId,
      action: 'delete-workspace-sessions',
      ok: failed.length === 0,
      workspaceId,
      sessions: deletedSessionIds,
      failed: failed.length,
      actor: 'user',
    })
    return { workspaceId, operationId, deleted: deletedSessionIds.length, remaining, deletedSessionIds, failed }
  })
}
```

The service is exported from the factory as `deleteWorkspaceSessions`. No filesystem removal call was added.

### 3.5 Authenticated route — `src/host/routes.js`

**Before:** route did not exist.

**After:**

```js
'delete-workspace-sessions': async (body) => {
  if (typeof body.workspaceId !== 'string' || body.workspaceId === '') {
    throw toPublicError(Object.assign(new Error('workspaceId is required'), { code: 'bad-request' }))
  }
  const outcome = await service.deleteWorkspaceSessions({ workspaceId: body.workspaceId })
  return { ok: true, ...outcome }
},
```

This stays under the plugin's existing authenticated `/api/dsh-session-delete-trash/` Connection channel and uses the existing JSON envelope.

### 3.6 Error vocabulary and client mapping

Before, neither of these codes existed:

```js
// src/shared/errors.js
'workspace-not-found': 404,
'delete-unsupported': 501,

// src/client/api.js
'workspace-not-found': 'errWorkspaceMissing',
'delete-unsupported': 'errDeleteUnsupported',
```

Existing error codes, messages, and behavior are unchanged. Missing registry support in the new flow is reported with the new `delete-unsupported` code, so no existing reattach or workspace error copy is touched.

### 3.7 Menu icon and localization

```js
// src/client/icons.js
deleteAllSessions: 'dsh-session-delete-trash.deleteAllSessions',
```

English and Simplified Chinese dictionaries gained `menuDeleteAllSessions`, `workspaceDeleteTitle`, `workspaceDeleteBody`, `workspaceDeleteConfirm`, `workspaceDeleteDone`, `workspaceDeletePartial`, `errWorkspaceMissing`, and `errDeleteUnsupported`.

The English confirmation body is:

> Permanently delete every session in “{workspace}”?
>
> This includes archived and subagent sessions. The workspace, its settings, and your project files will be kept. Any running work in these sessions will be stopped. This cannot be undone.

The Chinese translation carries the same scope and retention statements.

---

## 4. Files and line counts

Counts include the report's implementation/test/documentation changes but exclude this report itself. `+`/`−` are added/removed lines in the working-tree diff.

| File | Before | After | Δ | +/- | Purpose |
| --- | ---: | ---: | ---: | ---: | --- |
| `src/client/workspace-delete-dialog.js` | 0 | 24 | +24 | +24 / −0 | New confirmation/result flow. |
| `src/client/index.js` | 178 | 198 | +20 | +20 / −0 | Import dialog, register the second icon, register the workspace action. |
| `src/client/icons.js` | 59 | 60 | +1 | +1 / −0 | Add the action's icon key. |
| `src/client/api.js` | 62 | 64 | +2 | +2 / −0 | Map the two new error codes. |
| `src/client/locale.js` | 291 | 311 | +20 | +20 / −0 | English/Chinese menu, confirmation, result, and new error copy. |
| `src/host/service.js` | 1100 | 1181 | +81 | +81 / −0 | Root selection, native bulk deletion, partial-failure result, audit. |
| `src/host/routes.js` | 165 | 172 | +7 | +7 / −0 | Authenticated route. |
| `src/shared/errors.js` | 114 | 118 | +4 | +4 / −0 | Add the two new error codes; existing messages unchanged. |
| `tests/unit/client-workspace-delete-dialog.test.mjs` | 0 | 134 | +134 | +134 / −0 | New dialog/menu/fetch behavior test. |
| `tests/unit/client-icons.test.mjs` | 149 | 174 | +25 | +31 / −6 | Update icon/menu counts; assert workspace contribution and order. |
| `tests/integration/service.test.mjs` | 897 | 1013 | +116 | +116 / −0 | Preservation, descendants, partial failure, unsupported/missing cases. |
| `tests/integration/routes.test.mjs` | 239 | 265 | +26 | +29 / −3 | Route validation/outcome and new route count. |
| `tests/helpers.mjs` | 227 | 247 | +20 | +22 / −2 | Session headers on fake workspaces; fake native `deleteSession`. |
| `tests/browser/fixture.js` | 54 | 61 | +7 | +11 / −4 | Keep per-target menu registrations in the browser fixture. |
| `README.md` | 172 | 175 | +3 | +5 / −2 | Feature/use/scope/safety notes and current coverage counts. |
| `docs/README.zh-CN.md` | 170 | 173 | +3 | +5 / −2 | Chinese documentation parity and current coverage counts. |
| `CHANGELOG.md` | 213 | 215 | +2 | +2 / −0 | Unreleased entry. |
| `index.js` | 11 | 11 | 0 | +9 / −9 | Generated host bundle; rebuild output only. |
| `client.js` | 197 | 201 | +4 | +8 / −4 | Generated client bundle; rebuild output only. |
| **Total** | **4298** | **4797** | **+499** | **+531 / −32** | 19 files; includes generated bundles and tests. |

The generated bundles were produced by `npm run build`; they were not hand-edited and do not carry reviewable logic beyond the source above.

### Test-only browser fixture adjustment

The fixture previously stored a single `menu` registration. Once the plugin registered both `session` and `workspace` contributions, the second registration overwrote the first, so `window.fixture.menu()` resolved session targets against the workspace contribution and returned `[]`.

The fixture now stores registrations in a `Map` keyed by target and selects by target shape (or an explicit target kind). This restores the existing session tests and lets the same fixture resolve the workspace menu. It is a test-harness correction, not a production behavior change.

---

## 5. Verification performed

| Check | Result |
| --- | --- |
| `npm test` (build + Node regression + Vitest) | **94 Node tests passed; 12 Vitest tests passed.** |
| `npm run test:browser` (Playwright, Chromium + Firefox) | **78 tests passed.** |
| `npm run check` | Passed (`node --check index.js client.js`). |
| `npm run check:files` | Passed (no unreferenced production modules or top-level documentation images). |
| `npm pack --dry-run` | Passed; 11 files, package size ~49.2 kB. |
| `git diff --check` | Passed (no whitespace errors). |

New host coverage asserts:

- A workspace with a root, subagent child, side child, and ordinary fork deletes all four session histories through only two native roots (root + fork).
- The workspace entity remains, its title and environment directory are unchanged, another workspace keeps its session, and a project file and session log are still on disk.
- The plugin never calls `workspaceRegistry.delete`.
- A failed root is reported as a partial result while another root is still deleted, and the remaining session stays accounted.
- Unknown workspace and unsupported Host deletion fail with the intended codes.

New client coverage asserts:

- The workspace action resolves only for a valid workspace target.
- The action order, danger flag, separator flag, icon key, and localized label.
- Opening the dialog sends no request.
- Confirming sends exactly `{ workspaceId }` to `/api/dsh-session-delete-trash/delete-workspace-sessions`.
- The success and partial-result messages.
- Cancel closes without a request.

---

## 6. Review checklist

- [ ] Approval of the wording and destructive UX (confirmation states irreversibility, running-work stop, and retention).
- [ ] Approval of native `workspaceRegistry.deleteSession` as the deletion mechanism (permanent, not staged through the plugin's recoverable trash).
- [ ] Acceptance of the core-owned second divider caveat in section 2.
- [ ] Approval of the test/doc changes and the generated bundle refresh.
- [ ] Decision on commit/PR and release/versioning after review.

No commit, push, profile installation, or version bump was performed.
