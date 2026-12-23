# Change report — Session trash becomes a real sidebar page

**Status: proposal only. Nothing has been edited.**
Repository `afnath-ahamed/dsh-session-delete-trash`, baseline `main` @ `0f55c9d`, version `0.2.0`.

---

## 0. The two pictures

### 0.1 Before → after

![Before: trash is a modal reached only from the workspace right-click menu. After: trash is a sidebar row beside Automation tasks, opening a full-width page.](img/trash-before-after.png)

Left rail, top to bottom, is the host's panel list. **Before**, there is no trash row anywhere — the only door is a workspace right-click, and what it opens is a 560px dialog floating over a scrimmed app, dismissed with a **Close** button. **After**, `Session trash` sits between `Automation tasks` and `Code review` as a first-class row, and the trash view is the main panel: full width, its own scroll, header actions instead of footer buttons.

### 0.2 Which lines move

![Line map of src/client.js: 12 untouched ranges, 7 modified, 2 new, 1 deleted.](img/trash-code-map.png)

Every row is a verified range of the 1,236-line file. **Twelve are untouched**, including the entire delete-and-restore flow, the dictionary, the API layer and the session context menu. **Seven change**, two of them by insertion only, and **one 14-line block is deleted**. The 359 lines of trash view logic are reused — the container around them is what changes.

---

## 1. Verdict

Your seat is correct, and the current mechanism cannot deliver it.

The trash list today lives in a **modal dialog** opened from the workspace context menu. A modal can only be opened by JavaScript that you click. A row in the sidebar's own panel list is not a button you own — the host draws it and, on click, calls `selectPanel(id)` unconditionally. There is no interceptor. So a `sidebar.panellist` entry **cannot** open a modal. It can only switch to a registered **main panel**.

Therefore this is not a move of a menu item. It is a conversion of the trash view from a dialog into a page, plus a sidebar row that switches to it.

The upside is larger than the cost: because the host draws the row, padding, hover, active state, tooltip, collapsed-rail behaviour and icon size all match `Automation tasks` by construction — not by CSS we hand-tune. And because `panellist` entries are pin-able, **one registration covers both placements**: pinned → row in the list; unpinned → the row drops into the **More** menu automatically. You get both seats for one price.

**Recommendation: approve.** Cost is one source file. Risk is low and has a defined fallback.

---

## 2. Before — what exists today

### 2.1 Entry point

| # | File | Lines | What |
|---|---|---|---|
| 1 | `src/client.js` | **1212–1225** | Workspace context-menu registration. `target: 'workspace'`, `order: 900`, `danger: true`, `separatorBefore: true`, label `t('menuTrash')` → "Session trash…". `run` calls `openTrashPanel()`. **14 lines.** |
| 2 | `src/client.js` | **1159–1194** | `async function openTrashPanel()`. Creates a modal via `openModal({ title: t('trashTitle') })` (L1160), defines `refresh()` (L1164–1181) which calls `callApi('list', {})`, then paints one of three states. **36 lines.** |
| 3 | `src/client.js` | **793–811** | `renderTrashEmpty(modal)` — icon, "Trash is empty", body copy, a **Close** button. **19 lines.** |
| 4 | `src/client.js` | **813–1133** | `mountTrashView(modal, refresh)` — the entire real view: search, sort, filter chips, project sections, family cards, subagent rows, restore / delete-permanently / restore-all, the summary line, and an **Empty trash…** + **Close** footer. **321 lines.** |
| 5 | `src/client.js` | **1135–1157** | `renderTrashPending(modal)` — skeleton. **23 lines.** |

### 2.2 Shared modal machinery (still needed)

| File | Lines | What |
|---|---|---|
| `src/client.js` | **411–412** | `let currentClose = null`, `let trashCache = null` |
| `src/client.js` | **414–475** | `openModal(cfg)` — overlay, dialog role, title/body/error/footer, Escape, backdrop click, `setTitle/setBody/setError/setButtons`. **62 lines.** |
| `src/client.js` | **477–502** | `openConfirm(cfg)` — 26 lines |
| `src/client.js` | **504–603** | delete flow — pending/overview renderers |
| `src/client.js` | **603–~780** | `openDeleteFlow(target)` |
| `src/client.js` | **1–108** | `STYLE` — inline CSS array |
| `src/client.js` | **326–348** | `ICON_KEYS` + `ICONS` (`moveToTrash`, `trashPanel` 5-path glyphs, unused `project`) |
| `src/client.js` | **1196–1210** | Session context-menu registration ("Move session to trash") — **unchanged by this work** |

### 2.3 Totals today

`src/client.js` = **1,236 lines**. The trash *page content* is L793–1133 + L1135–1157 = **359 lines**, all of which is reused. Only its **container** changes.

---

## 3. After — what it becomes

### 3.1 Two slot registrations, same id

```js
const TRASH_PANEL = 'sessions-trash'

// (a) the page
yield slots.inject('main', () => slots.register({
  name: 'main', key: TRASH_PANEL, locale: NS,
  inject: () => ({ ... }),           // the services the page needs
}, TrashPage))

// (b) the sidebar row that switches to it
yield slots.inject('sidebar.panellist', () => slots.register({
  name: 'sidebar.panellist', id: TRASH_PANEL, order: 20, locale: NS,
  label: () => t('trashTitle'),
}, TrashPanelIcon))
```

Note the asymmetry: the **main** slot uses `key`, the **panellist** slot uses `id`, and the two must match. This is exactly what the official `dsh-client-ui-schedule` plugin does (`.probe\schedule-index.ts` L196–255) and what `plugin-manager` does. Two independent references.

The host then renders `renderSlot('main', {}, { entryKey: panelId })`, and `PanelRow.onClick` → `selectPanel(id)` resolves it. Label comes from the panellist entry's `label()`; icon component receives `{ id, size, active }` at `size: wide ? 16 : 18`.

### 3.2 What the page reuses, unchanged in substance

- `renderTrashEmpty`, `mountTrashView`, `renderTrashPending` — all 359 lines.
- Their `modal.body` / `modal.setError` / `modal.close` calls are replaced by the page container's equivalents. **Rename only.**
- `callApi('list' | 'restore' | 'purge' | 'undo')` — untouched.
- `trashCache`, `buildTrashGroups`, `projectOf`, formatting, locale strings — untouched.

### 3.3 What is retired

- The workspace context-menu entry (L1212–1225, **−14**).
- The modal wrapper around the trash view — replaced by a page container (**−24 / +55**, §4.1).
- The **Close** footer button on the trash view (**−2**). A page has no Close; you navigate away.
- The **Empty trash…** button leaves the footer and becomes a header action (**moved**, net 0).

The delete-confirmation dialog, the undo dialog and the delete flow keep using `openModal`/`openConfirm` untouched. `openModal` stays.

---

## 4. Exact diff plan

### 4.1 `src/client.js` — 1,236 → 1,377 lines (**+141 net**)

| Step | Region (before) | Lines − | Lines + | What changes |
|---|---|---|---|---|
| 1 | L411–412 | 2 | 3 | `currentClose`/`trashCache` block gains the page-container state holder |
| 2 | L414–415 | 0 | 2 | `openModal` must no longer close the trash page when it opens a confirm dialog (guard) |
| 3 | L793–811 | 19 | 22 | `renderTrashEmpty(host)` — `modal.body` → `host.body`; Close button → host action |
| 4 | L813–1133 | 321 | 330 | `mountTrashView(host, refresh)` — 9 `modal.*` call sites re-pointed to `host.*`; footer buttons → host actions |
| 5 | L880–885 † | 6 | 6 | append targets re-pointed (no line change) |
| 6 | L887–901 † | 15 | 17 | footer `Close` + `Empty trash…` → host header actions |
| 7 | L947–950 † | 4 | 4 | `modal.setError` → `host.setError` (no line change) |
| 8 | L1135–1157 | 23 | 23 | `renderTrashPending(host)` re-point (no line change) |
| 9 | L1159–1194 | 36 | 36 | `openTrashPanel()` → `mountTrashPage(host)` — same body, new container |
| 10 | **new**, after L1194 | 0 | **52** | `TrashPage` component + `TrashPanelIcon` component + page container factory |
| 11 | **new**, before L1196 | 0 | **12** | the two `slots.inject` / `slots.register` calls |
| 12 | L1212–1225 | **14** | 0 | workspace context-menu registration **deleted** |
| 13 | L16–108 (`STYLE`) | 2 | 6 | drop `.sesdel-trash-overlay` / `.sesdel-trash-modal` page usage; add `.sesdel-trash-page` (full-height, own scroll), `.sesdel-trash-pagehead`, `.sesdel-trash-pageactions` |

† **Rows 5, 6 and 7 are *inside* row 4's range (L813–1133).** They are listed because they are the fiddly edits worth reviewing separately, but they must **not** be counted again — row 4's `321 → 330` already includes them. Counting them twice is how an earlier draft of this section reached 1,334.

**Reconciliation, counting each line once:**

| Row | Delta |
|---|---|
| 1 — page state holder | +1 |
| 2 — `openModal` guard | +2 |
| 3 — `renderTrashEmpty` | +3 |
| 4 — `mountTrashView` (absorbs rows 5–7) | +9 |
| 8 — `renderTrashPending` | 0 |
| 9 — `openTrashPanel` → `mountTrashPage` | 0 |
| 10 — new page + icon + container | +52 |
| 11 — two slot registrations | +12 |
| 12 — workspace menu deleted | −14 |
| 13 — `STYLE` block | +4 |
| **Planned net** | **+69** |
| 14 — `readService()` helper + 4 call sites | +22 |
| 15 — `openModal` re-entrancy guard | +5 |
| 16 — `page.refresh` re-read handle | +3 |
| **Actual net** | **+141** |

1,236 + 141 = **1,377 lines** — the shipped figure, measured, not estimated.

> The plan predicted **1,305 ± 10**. The actual is **1,377**, and the +72 overrun is entirely rows 14–16, which were not in the plan: reviewing the code before editing turned up two real defects that had to be fixed in the same change.
>
> - **Row 14** — `ctx.get('locale')` can throw. In the previous client a throwing service lookup aborted `apply()` and killed *both* contributions, menu included. `readService()` guards every lookup.
> - **Row 15** — the old `openModal` overwrote its close handle. Opening the delete confirmation from inside the trash page tore down the wrong thing; the guard makes teardown re-entrant-safe.
> - **Row 16** — the page had no way to force a re-read, so the tests could not reach the empty state. It now exposes `refresh` on the host and the DOM root.
>
> I would rather ship the guard and pay three rows than ship a known crash path to hit a line-count prediction.

### 4.2 `test/unit/client-trash-panel.test.mjs` — 586 → **~586** lines

This is the important finding: **all four tests in this file open the trash view through the workspace context menu.** That entry is being deleted, so the tests would fail — not because the feature broke, but because their *entry point* is gone.

| Test | Lines | Opens via | Fix |
|---|---|---|---|
| `trash panel renders summary, rows, actions, search, filters, sort, clear and empty states` | 59–265 | **L100–101** | swap to the panellist/main slot harness |
| `session ID is always shown once…` | 267–~340 | **L305–306** | same |
| `trash separates families into project sections…` | 472–~560 | **L513–514** | same |
| (4th block) | — | **L385–386** | same |

Four 2-line changes, plus one **~25-line shared harness helper** at the top of the file that registers the fake `slots` service and invokes the main-slot component. **Net ≈ +15 → ~601 lines.**

The harness change is mechanical: instead of

```js
const workspace = menuRegistrations.find(entry => entry.target === 'workspace')
workspace.resolve({ workspaceId: 'ws-1' })[0].run()
```

the tests call

```js
mountTrashPage(body)   // helper: pulls the main-slot component, renders it into a MiniElement
```

**All assertions inside the tests stay identical** — row counts, titles, IDs, sizes, sort order, family grouping, restore payloads, confirm copy. The only assertion that must change is `L105–106` (`overlay must be mounted`), because there is no overlay anymore.

Two smaller edits in the same file:
- **L145–146** — `Close` button assertion → assert **no** Close button, and assert the header carries **Empty trash…**.
- **L462** — `byClass(body, 'sesdel-trash-body')` for the confirm dialog still resolves, because the confirm dialog still uses `openModal`. **No change.**

### 4.3 `test/unit/client-icons.test.mjs` — 108 → **~120** lines (**+12**)

| Line | Current assertion | Change |
|---|---|---|
| L32 | `deepEqual(client.inject, ['contextMenus', 'slots'])` | **unchanged** — `slots` was already injected |
| L37–40 | `inject(name, generator)` asserts `name === 'contextMenu.icon'` | needs a branch: accept `'sidebar.panellist'` and `'main'` too |
| L48 | `slotRegistrations.length === 2` | → **4** (2 icons + 1 panellist + 1 main) |
| L49–52 | deepEqual of both `contextMenu.icon` defs | **unchanged**, still the first two |
| L53–66 | each icon: `svg`, width 16, `aria-hidden`, **exactly 5 paths**, `fill: none`, `stroke: currentColor`, `strokeWidth: 1.3` | **unchanged for the two contextMenu icons.** The panellist icon is a *separate* component and gets its own assertions at the host's size (16 / 18) |
| L68–75 | `workspaceMenu.resolve(...)` → icon key + `danger: true` | **deleted** — the entry no longer exists; replaced by an assertion that the panellist entry has `id === key === 'sessions-trash'` and a `label` function |
| L101 | `menuRegistrations.length === 2` | → **1** |

**Hard constraint preserved:** the `trashPanel` glyph stays at **exactly 5 paths**. No sixth path.

### 4.4 Files **not** changed

| File | Why |
|---|---|
| `package.json` | `dsh.client.inject` already contains the slots module; no new module is required if we reuse the in-file glyph. Version bump is yours to approve (§7). |
| `locale/en.json`, `locale/zh.json` | 219 B / 214 B, contain only `meta.title`/`meta.description`. All trash copy lives in `DICT` inside `client.js` (L109–231). **Zero edits.** |
| `src/index.js` | Server side untouched. |
| `README.md` | Mentions the workspace menu entry; **one paragraph** should be updated. I am counting it as documentation, not code. |
| `cordis.patch.yml` | Untouched. |

### 4.5 Summary table

| File | Before | After | Δ |
|---|---|---|---|
| `src/client.js` | 1,236 | **1,377** | **+141** |
| `test/unit/client-trash-panel.test.mjs` | 586 | **588** | **+2** |
| `test/unit/client-icons.test.mjs` | 108 | **141** | **+33** |
| `README.md` | — | — | ~6 lines rewritten |
| **Files with code changes** | | **3** | |

---

## 5. Behaviour change — read this before approving

| # | Before | After |
|---|---|---|
| 1 | Trash opens as a **modal dialog** over the app | Trash is a **page** in the main area |
| 2 | Reached from **workspace right-click → Session trash…** | Reached from a **row in the sidebar panel list**; **the workspace menu entry disappears** |
| 3 | Fixed `max-width: 560px` | Full main-panel width; the layout was already responsive |
| 4 | Closed with **Close** or Escape | Navigate away with the normal sidebar/conversation switch |
| 5 | Not pin-able | **Pin-able.** Pinned → row in the list. Unpinned → row falls into the **More** menu |
| 6 | Not reorderable | Reorderable via `order: 20` alongside other panellist entries |
| 7 | Hidden while in trash | **Visible in the sidebar at all times**, even when empty |
| 8 | Escape closed the page | Escape closes only the delete-confirmation dialog now |

Items 2 and 7 are the two you should consciously accept. Item 2 removes a discoverable path that existing users know. Item 7 means the sidebar gains a permanent row for a screen most people visit rarely — mitigated by the fact that it can be unpinned into **More**, which is exactly what you asked for.

---

## 6. Risk and fallback

| Risk | Likelihood | Mitigation |
|---|---|---|
| `IconTrashOutlineRegular` not resolvable from a third-party client plugin | Medium | **Fallback: reuse the existing 5-path glyph** at L338–344 of `client.js`, parameterised to the `size` the host passes. Same silhouette either way. This is the default plan — I will only switch to the official icon if the import resolves cleanly under `npm test` |
| `sidebar.panellist` slot not present in the user's DSH build | Low | Wrapped in the same `try/catch` as the existing icon registration (L350–382); failure logs and leaves the session menu intact. **But**: if the slot is missing, trash becomes unreachable, so the workspace menu entry should only be deleted **after** the row is confirmed rendering |
| Page content assumes modal geometry | Medium | `.sesdel-trash-modal` had `max-height: 80vh; overflow: auto`. The page container must own its scroll. Already accounted for in step 13 |
| `openModal` closes the trash page when a confirm opens | High if unguarded | `currentClose` currently holds *any* open modal. Step 2 adds a guard so opening a confirm does not tear down the page. **This is the single most likely bug and it is explicitly handled** |
| Tests fail because entry point moved | Certain | §4.2 — four 2-line changes plus one shared helper |

Rollback is `git revert` of one commit. No data migration. The trash directory format, journal and manifest are untouched — **no risk to existing trashed sessions.**

---

## 7. Version

**`0.3.0`**, not `0.2.1`.

Reason: the trash view changes medium (modal → page), gains a new location, gains pin/reorder, and **removes** the workspace context-menu entry. That is a feature change and a removal, not a fix. Semver minor.

`package.json` line 3 `"version": "0.2.0"` → `"0.3.0"`, plus a `CHANGELOG`/release note. I will not touch the version unless you say so, because `npm publish` is yours.

---

## 8. What happens on approval

1. Apply §4.1 (one file).
2. Apply §4.2, §4.3 (tests) and the README paragraph.
3. `npm run check` → must exit 0.
4. `npm test` → must be **52/52**, same count, no skips.
5. `npm pack --dry-run` → must still be **21 files** (`.probe/` must not leak).
6. Delete `.probe/`, `analysis/`, `asar-extract/`, `asar-extract.log`.
7. Relaunch DSH; visually confirm the sidebar row, the page, and that the workspace entry is gone.
8. Commit. Version bump and `npm publish` stay with you.

**Nothing has been applied. Say `apply` to start, or tell me what to change in the report first.**

---

## 9. Post-ship fix — the page crashed on first paint

The feature shipped as commit `d35c26b`, but opening the page showed the heading and footer with
`TypeError: text.replace is not a function` between them. Root cause, verified against the real
locale service:

- `locale.bind(ns)(key)` returns the **raw registered value**; it does not coerce to a string.
- 12 of the keys in each dictionary are **functions** — the count-aware copy such as
  `subagentCount(n)`, `familyTitle(n)` and `trashSummary(...)`. `t()` called `.replace()` on the
  result, which throws on a function.
- The old test stub returned the key for every lookup, so it never exercised a function value.

What changed:

| Area | Fix |
|---|---|
| Registry | Only plain strings are published to `locale.register`. Function-valued copy stays in the bundle and resolves locally for the active locale. |
| `t()` | A function value is invoked in both paths; bound translator output is type-checked and a failing lookup falls back instead of throwing. Positional arguments reach the bound API as `{ "0": … }` params. |
| Entry fields | New `entryText()` helper: only a string is a title. `null`, numeric and object titles fall back to **Untitled session** instead of rendering `[object Object]`. `sessionId` and `projectPath` uses were audited and were already guarded. |

Verification:

- Same probe, old vs. fixed code: old page text contains `TypeError: text.replace is not a function`;
  fixed page text contains `1 project · 1 session · 1.0 KB`, with no error.
- `test/unit/client-trash-panel.test.mjs`: 588 → **767 lines**, 4 → **6 tests**. The new
  locale-contract test uses a `bind` that returns raw registered values; against the reverted old
  `t()` it fails. A malformed-entry test covers `null`, `42` and object titles.
- The registered dictionary scan reports **0** non-string values after the fix (24 before:
  12 keys × 2 locales).
- `npm test` → **54/54 pass**, `npm run check` → exit 0, `node --check src/client.js` → exit 0.

`src/client.js` is **1,409 lines** after the fix (+32 on the 1,377 shipped in `d35c26b`). This is a
separate `fix:` commit on top; version, data format and package files are unchanged.
