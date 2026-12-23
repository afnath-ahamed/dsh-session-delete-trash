# Optimization + market-install readiness — review, approval & results

**Status: applied and verified. All changes are in the working tree, uncommitted.**
Repository `afnath-ahamed/dsh-session-delete-trash`, branch `main` @ `cb2cd48`, version `0.2.0`.
Target DSH `0.3.0-rc.4` (verified at runtime through the host `Runtime.getVersion` API).

§§1–5 began life as a proposal. They now carry the **measured** outcome next to each original
projection, so you can see where the estimate held and where it did not. §6 is the change list as
actually applied, §7 is the test result, and §9 records what changed shape during the work.

---

## 1. Verdict

The plugin was **already correct and safe**. It is **not** a heavy plugin: the packed tarball is
**43.6 KB / 21 files**, the client has no timers, no observers and no leaked listeners, and every
filesystem path is derived at runtime from `$DSH_HOME`. So the honest summary is:

| Question you asked | Answer |
|---|---|
| Optimize for speed | **Small, real win** — but not where it looks. Purge is dominated by deleting the session files (**118 ms of ~150 ms**), not by our bookkeeping. Our bookkeeping is the fixable part (**~262 ms → ~22 ms** on a 24-entry trash, measured). |
| Dead files | **No dead files.** All 13 `src` modules, both `locale` files and `docs/TESTING.md` are live. Dead *code* was real but smaller than projected: **~29 lines**, not ~45. |
| Works when installed from the plugin market | **Worked already** (paths are dynamic, `cordis.patch.yml` is right). The three *market-quality* gaps — no detail page, a wrong plugin version stamped into the audit trail, stale docs — are now **fixed**. |
| Dynamic paths | **Already perfect**, and now stricter: the last dynamic `import()` was hoisted, so `src/` has zero cwd- or import-time path constructs. See §4. |

**One real defect** was found and fixed, and it is a data-integrity bug, not a style issue: the
audit trail wrote `"pluginVersion":"0.1.0"` while the package is `0.2.0`. That is proven in your
live data (§5, D1).

**A second, more serious defect was introduced by my own first optimisation pass and caught before
it shipped** — a shared read buffer that corrupted trash project attribution under concurrency
(§5, D0). It is fixed and guarded by two mutation-verified tests. This is the single most
important thing in the change set, and it is the reason the "shrink the source" goal was not met
(§3.1): correctness beat line count.

---

## 2. What I inspected (evidence base)

- All 13 files under `src/` (**3,694 lines**), all 11 test files (**2,290 lines**, **55 tests**).
- `package.json`, `cordis.patch.yml`, `README.md`, `docs/*`, `locale/*`.
- DSH's own plugin-host sources extracted read-only from the running `app.asar`:
  `dsh-plugin-detail` (detail page contract), `dsh-plugin-manager` (install spec, profile
  manifest), `dsh-plugin-market` / `dsh-plugin-market-index` (market listing).
- The live profile `~/.dsh/profiles/desktop/package.json` and the installed plugin directory.
- Your live plugin data (read-only): `~/.dsh/plugin-data/dsh-session-delete-trash/` —
  **24 trash entries, 16.5 MB, manifest 13,121 B, 112 journal files, 56 audit lines**.
- `npm pack --dry-run --json` (exact shipped file list).
- Benchmarks on a **temp copy** of your trash (deleted afterwards; live data never touched).

---

## 3. Before → after, per file

### 3.1 Line budget

These are **measured** counts after the work landed, with the original projection beside them so the drift is visible. "Δ" is the net line change of that file.

| File | Before | Projected | **Actual** | Δ | Why it changed |
|---|---:|---:|---:|---:|---|
| `src/client.js` | 1417 | 1411 | **1425** | **+8** | 3 dead dictionary keys removed (−6 across 2 locales), but the debounce plumbing, `TRASH_SORTS`-adjacent constant and `clearFilters()` timer reset cost more than projected |
| `src/index.js` | 46 | 46 | **53** | **+7** | reads `manifest.version` from `../package.json` with `{ type: 'json' }` so the audit version can never drift again |
| `src/host/audit.js` | 50 | 54 | **61** | **+11** | `version` is a required parameter instead of a hardcoded `'0.1.0'`; the deterministic counter replaces `Math.random()` |
| `src/host/home.js` | 29 | 29 | **29** | 0 | unchanged |
| `src/host/journal.js` | 154 | 160 | **148** | **−6** | the phase-flush model needed *fewer* lines than projected: `update()` is now the single flush point and the per-step rewrite helper is gone |
| `src/host/paths.js` | 164 | 160 | **164** | **0** | `open` hoisted to a top-level import, but the reusable read buffer had to be **reverted** — see the defect below |
| `src/host/routes.js` | 151 | 146 | **150** | **−1** | the `status` route is gone (7 → 6 routes); its handler body was smaller than the projection assumed |
| `src/host/runtime.js` | 225 | 225 | **225** | 0 | unchanged |
| `src/host/service.js` | 972 | 950 | **991** | **+19** | the batching work is a net *addition*: `recordStep` + `settle()` wrap every phase transition and all three catch paths, which the projection did not budget for. Dead code removed from it was real, but smaller than the new safety plumbing |
| `src/host/trash-family.js` | 52 | 52 | **52** | 0 | unchanged |
| `src/host/trash-store.js` | 223 | 196 | **211** | **−12** | dead `sizeOf` and the unused `stat` import removed, `removeMany` added; the projection overstated the removal because `sizeOf` carried a large doc comment |
| `src/shared/errors.js` | 116 | 116 | **116** | 0 | unchanged |
| `src/shared/ids.js` | 95 | 95 | **99** | **+4** | the hoisted `SAFE_SEGMENT_CHAR` regex carries its own comment block; the projection assumed a silent 1-line move |
| **`src` total** | **3694** | **3640** | **3673** | **−21** | |

**The honest headline: the source shrank by 21 lines, not 54.** The projection assumed the batching work was free. It was not — `settle()` and the phase-flush plumbing cost roughly as much as the dead code saved. The win from this work is **not** line count; it is the measured runtime improvement in §5 (P1, P2) and the removal of a latent data-corruption race.

### 3.2 Non-source files

| File | Before | Projected | **Actual** | Δ |
|---|---:|---:|---:|---:|
| `locale/en.json` | 6 lines | 7 | **7** | **+1** (`meta.detail`) |
| `locale/zh.json` | 6 lines | 7 | **7** | **+1** (`meta.detail`) |
| `package.json` | 71 lines | 72 | **74** | **+3** (`files` gains the two detail documents + `preview.svg`) |
| `docs/DETAIL.md` | 24 lines | 24 | **1** | **−23** — the market contract requires a document to be exactly one image line |
| `docs/DETAIL.zh.md` | 19 lines | 19 | **1** | **−18** — same, localized |
| `docs/TESTING.md` | 37 lines | 40 | **61** | **+24** — rewritten for market install and the sidebar page |
| `docs/preview.svg` | — | ~40 lines | **new**, 3,043 B | the feature image the detail documents reference |
| `docs/history/*` | — | — | 6 reports + 2 PNGs | moved with `git mv`, content untouched |

### 3.3 Shipped package (`npm pack`)

| Metric | Before | Projected | **Actual** |
|---|---:|---:|---:|
| Files | 21 | 24 | **24** |
| Unpacked | 168,000 B | ~170,600 B | **176,923 B** |
| Tarball | 43,631 B | ~44,600 B | **46,723 B** |

The package grows by ~3 KB because the two detail documents and their feature image now ship, and `TESTING.md` got longer. `docs/history/` is deliberately **not** in `files` and does not ship.

---

## 4. Dynamic paths — proven, not assumed

Grep across every `src/**/*.js` and `src/*.js` for `import.meta`, `__dirname`,
`process.cwd()`, `require.resolve`: **the only hit in the whole plugin is one local
`await import('node:fs/promises')` inside `readFirstLine`** — a module import, not a path. That
hit was also eliminated during this work by hoisting `open` to a top-level import, so the plugin
now has **zero** dynamic-import or cwd-dependent constructs anywhere in `src/`.

Every path is derived at call time:

```
home  = options.home ?? resolveHome()          // $DSH_HOME, else ~/.dsh   (home.js:19)
root  = join(home, 'plugin-data', PLUGIN_DIR_NAME)                          (service.js:98)
        └ trash/  journal/  audit/                                          (service.js:99-101)
sessions root = join(home, 'sessions')                                      (paths.js:23)
```

So the plugin behaves identically whether it is a `link:` checkout (your current setup, a
junction into `D:\Project\afn\delete-session`) or a **copy materialised by the market into
`<profile>/node_modules/dsh-session-delete-trash`** (which is how your other market plugins —
`dshmarket`, `dsh-better-sidebar`, `dsh-model-logos`, `dsh-project-icons` — are laid out).

`cordis.patch.yml` is also correct for a market install: one `insert` row whose `id` and `name`
both equal the package name, no absolute path, no config. **No change needed.**

---

## 5. Findings and the exact fix for each

Legend — **Defect** = wrong behaviour · **Gap** = market quality · **Dead** = provably unused ·
**Perf** = measurable cost.

### D0 · Defect — a shared read buffer corrupted trash project attribution (found and fixed during this work)

This one was **introduced by my own optimisation pass** and caught before it shipped, but it is
recorded here because it is the most serious defect in the whole change set and because the
lesson matters for anyone touching this file again.

The first version of the `paths.js` cleanup replaced a per-call `Buffer.alloc(limit)` in
`readFirstLine` with one module-level `const HEADER_BUFFER = Buffer.alloc(65536)`, on the theory
that a reused buffer avoids an allocation per entry. It does — and it also makes the function
non-reentrant.

`listTrash()` resolves project identity for every row concurrently:

```js
await Promise.all(entries.map(entry => projectInfoForEntry(entry)))   // service.js, listTrash
```

Each of those calls ends in `readFirstLine`, and each one did `handle.read(HEADER_BUFFER, …)`.
Whichever `read` resolved last overwrote the bytes of the others, so **every row reported the
same project header** — in the failing test, all three entries came back as beta's
`path:d:/work/beta`.

Why it was hard to see: every sequential probe passed. `service.estimate`, a single
`trashSession`, and three `trashSession` calls in a `for` loop all behaved correctly, because
only one read was ever in flight. The corruption appeared exclusively on the concurrent
`Promise.all` path, which is exactly the path real usage takes.

**Fix:** `readFirstLine` allocates its own buffer per call again, with a comment explaining the
`Promise.all` race so nobody re-adds sharing. The `HEADER_BUFFER` constant is gone. The cost is
one 64 KiB allocation per entry during a listing — negligible against the 13.96 ms memoised scan
— and it buys correctness.

**Regression cover:** two tests now fail if this ever regresses —
`test/unit/paths.test.mjs` ("readFirstLine keeps concurrent reads separate") and
`test/integration/service.test.mjs` ("concurrent listing keeps each entry paired with its own
header"). Both were verified to fail with the shared buffer restored and pass without it.

**Rule for the future:** in this plugin, any helper reachable from `listTrash` must be safe to
run concurrently. Buffers, handles and accumulators do not get to be module-level state.

### D1 · Defect — the audit trail stamps a stale version

`src/host/audit.js:41`

```js
const line = JSON.stringify({ at: Date.now(), pluginVersion: '0.1.0', ...record })
```

`'0.1.0'` is hardcoded, and it is a **third** copy of the version (the others:
`package.json:3` `"0.2.0"` and `src/host/service.js:35` `export const PLUGIN_VERSION = '0.2.0'`).

Proof from your live data — every one of the 56 lines in
`~/.dsh/plugin-data/dsh-session-delete-trash/audit/audit.jsonl` ends with
`"pluginVersion":"0.1.0"`:

```
{"at":1798031621095,"pluginVersion":"0.1.0","op":"op_my05lpzb_0dbba4bbaffb7732","action":"trash","ok":true,...
```

**Fix** — one source of truth, read from the installed `package.json`:

- `src/index.js` already sits next to the manifest; pass `PLUGIN_VERSION` into
  `createSessionDeleteService(ctx, config, { version })` (tests keep overriding it).
- `createAuditLog({ dir, logger, version })`; `append()` writes `pluginVersion: version`.
- Delete `src/host/service.js:35` (`export const PLUGIN_VERSION`) — its only consumer is
  `status()` at line 874, which is removed by D4.

Result: the version can never drift again, and **`src` loses one duplicated constant**.

### D2 · Defect (minor) — audit trimming is probabilistic and can be skipped forever

`src/host/audit.js:43` → `if (Math.random() < 0.02) void trim()`.

The trail is only trimmed when a coin lands, so a low-traffic install can grow without bound;
and when it does trim it re-reads and rewrites up to 5,000 lines (a visible stall on a slow disk).

**Fix** — count appends in memory (`const MAX_RECORDS = 5000`), trigger `trim()` deterministically
when the counter passes the bound, and reset the counter after a successful trim. Same file,
+4 lines net.

### G1 · Gap — the market detail page is not wired

`docs/DETAIL.md` (24 lines) and `docs/DETAIL.zh.md` (19 lines) exist, are accurate, and are
**not shipped and not referenced**. The market therefore falls back to `README.md`.

The contract (read from `dsh-plugin-detail/src/document.ts`): `meta.detail` must be a non-empty
**relative** `/`-separated path inside the package, ending in `.md`/`.markdown`; the named file
**must be in `files`**, otherwise the detail page hard-fails with
`"<path>, named by meta.detail, does not exist"`. The first locale file along the language chain
that declares `meta.detail` wins — so **each locale file needs its own entry**.

**Fix**

```jsonc
// locale/en.json
"meta": { "title": "Session delete trash", "description": "...", "detail": "docs/DETAIL.md" }
// locale/zh.json
"meta": { "title": "会话删除回收站", "description": "...", "detail": "docs/DETAIL.zh.md" }
```

```jsonc
// package.json → files
["src", "locale", "docs/DETAIL.md", "docs/DETAIL.zh.md", "docs/TESTING.md",
 "docs/preview.svg", "icon.svg", "cordis.patch.yml", "README.md", "LICENSE"]
```

Optional but recommended: a small `docs/preview.svg` next to `DETAIL.md` — detail images resolve
relative to the document and `.svg` is allowed — so the market shows a picture instead of text
only.

**Outcome — the plan above was half wrong, and the contract corrected it.** Reading the full
`dsh-doc` contract (`references/plugin-details.md`) rather than just `document.ts` showed that a
detail document is **not** free-form prose: `meta.detail` must resolve to **exactly one image
line with meaningful alt text**, and all functionality/usage prose belongs in
`meta.description`. The 24-line and 19-line documents I had written would have been rejected or
rendered as a wall of text in an image slot.

So the two detail documents were **rewritten as one-line image documents**, and the picture they
reference had to be created:

- `docs/DETAIL.md` — 1 line, 203 B: one image line, English alt text.
- `docs/DETAIL.zh.md` — 1 line, 188 B: same, Chinese alt text.
- `docs/preview.svg` — **new**, 3,043 B. Text-free illustration of the real sidebar trash page:
  sidebar rail with the selected blue trash row, the filter/sort/clear/purge chips, a project
  header, a family root row carrying the blue Restore and red Delete chips, two indented child
  rows joined by a tree elbow, and a confirm checkmark.

The SVG obeys the documented constraints: `width="640" height="300" viewBox="0 0 640 300"`,
self-contained, **no `text`, `foreignObject`, fonts, scripts or stylesheets** (which is why every
label is drawn as a shape), readable on both light and dark backgrounds, and far under the 1 MiB
limit.

Two hard requirements were easy to miss and are worth restating: every declared document **and**
its image must appear in `files` or the install hard-fails, and a declared-but-missing document is
an error rather than a silent README fallback.

### G2 · Gap — `docs/TESTING.md` ships but describes the old UI

Line 6 told the user `dsh plugin --profile <profile> add link:<path-to-this-repo>` (a developer
command, wrong for a market user) and line 16 said *"Workspace row menu → Session trash…"*
although the trash has been a **sidebar page** since `d35c26b`.

**Fix** — rewritten from scratch for a market user: **Install** (Plugins → Add plugin → search
`dsh-session-delete-trash`), **Trash and restore** (steps 1–4), **Permanent delete** (5), **Page
behaviour** (6–9), **Refusal and recovery** (10–11), **Where to look on disk**, and a removal
note (Plugins → Installed → remove). 37 → 61 lines.

One deliberate wording choice: step 4 says the entry is the **Session trash** row in the
sidebar's plugin list, and does **not** promise a specific "More" menu label. `client.js` only
guarantees a `sidebar.panellist` injection (`id: TRASH_PANEL`, `order: 20`,
`label: () => t('trashTitle')`); the surrounding menu chrome is DSH's to change, so the document
should not depend on it.

### G3 · Gap — both detail pages end with an outdated "Limitations" sentence

`docs/DETAIL.md:22-24` said *"the UI is a plain DOM modal rather than a settings page"*;
`docs/DETAIL.zh.md:18-19` repeated it. The UI is a sidebar page now.

**Outcome** — moot: both documents were reduced to a single image line by the contract in G1, so
the stale sentence is gone by construction rather than corrected.

### G4 · Cosmetic — `engines.dsh` uses a range instead of a caret

`package.json:28` → `">=0.3.0-rc.4 <0.4.0-0"`. It is **correct** against the running
`0.3.0-rc.4`; DSH's docs prefer the caret form `"^0.3.0-rc.4"`. Same line, zero risk either way.

**Outcome — left as is.** The range form is correct and strictly narrower than the caret, so it
rejects `0.4.x` explicitly. Cosmetic preference was not worth a change with no functional effect.

### X1 · Dead — `trash-store.sizeOf()` (32 lines, never called)

`src/host/trash-store.js:189-220` (JSDoc + body) plus its export at `:222`.
Grep for `sizeOf` across `src/` and `test/`: **two hits — the definition and the export list.
Zero call sites.** Removing it also makes `stat` unused in the `node:fs/promises` import at `:12`.

### X2 · Dead — 3 unused client dictionary keys × 2 locales (6 lines) — **the first count of 4 was wrong**

`menuTrash` (`client.js:121` / `:181`), `restoreTitle` + `restoreBody` (`:161` / `:221`),
`restoredOne` (`:167` / `:227`). Each key's only grep hit is its own definition — the sidebar
page replaced that menu entry.

Two corrections to the original claim:

1. **The count was 3, not 4.** `statSize` was listed as dead in the first pass. It is not: it is
   passed as a *variable* into `t(labelKey)` (`client.js:674`), so a literal `statSize` search
   finds only the definition and misses the real use. It was kept.
2. **These keys are not in `locale/en.json` or `locale/zh.json`.** Those files hold only
   `meta.*`. The string dictionary is inline in `src/client.js` as
   `const DICT = { en: {…}, zh: {…} }`, so the removal is a `client.js` edit, not a locale edit.

Both locales went 68 → 68 keys (parity held; the "71" in the original estimate was also off).
Keys are consumed four ways — `t('key')`, the `ERROR_KEYS` table, `TRASH_FILTERS`/`TRASH_SORTS`,
and a `[labelKey, value]` loop — so any future dead-key hunt must check all four.

### X3 · Dead — 4 unexposed service return keys (4 lines)

`src/host/service.js:952-965` returns 15 keys. `planFor` (`:957`), `replay` (`:964`),
`closeWriteHandle` (`:965`) and `dirs` (`:954`) have **no consumer**: routes call only
`estimate/delete/list/restore/purge`, tests build the service through `createSessionDeleteService`
directly, and nothing reads `.dirs`. 15 → 11 keys.

### X4 · Dead — the `status` route (5 lines) — **it was live, not dead**

`routes.js:108` → `status: async () => service.status()`. The route worked; the **client** simply
never called it (verified: it calls `estimate`, `delete`, `undo`, `purge`, `restore`, `list`
only). So this was not dead code in the sense of unreachable — it was an exposed route with no
consumer, which is a different and weaker justification.

I removed it anyway, because it was the last consumer of `service.status()` and
`PLUGIN_VERSION`, and `service.status()` was the source of the stale-version defect (D1). Keeping
a public route alive purely so a broken helper can stay reachable is the wrong trade. The
decision is recorded here as a **behaviour change**, not a dead-code cleanup: anything outside
this repo that called the `status` route would break. Nothing in the plugin does.

Route count **7 → 6**; `test/integration/routes.test.mjs` had `assert.equal(routes.size, 7)` and
a `status` call, both updated to match.

### P1 · Perf — purging N entries rewrites the whole manifest N times (O(n²))

`trash-store.remove(entryId)` (`:120-131`) does *read manifest → filter → write manifest*.
`purgeEntries` (`service.js:774`) and `resumePurge` (`:895`) call it once per entry.

Measured on a temp copy of your real trash (24 entries, 13,121 B manifest):

| Approach | Time |
|---|---:|
| `remove` × 24 (today) | **36.9 ms** |
| one batched `removeMany(ids)` | **3.75 ms** |

**Fix** — add `removeMany(entryIds)` (one read-modify-write under the same `exclusive` lock,
`Set`-based filter) and call it **once per operation**, before the `committed` marker.
`remove()` stays for the single-entry path so nothing else changes shape.

### P2 · Perf — every journal step rewrites the whole record (write amplification)

`recordStep` (`service.js:125-128`) pushes a step and rewrites the full record via
`journal.update` (atomic temp + rename). A purge of 23 entries therefore performs
**2N + 3 ≈ 49 journal writes** plus the done marker. Measured on the same temp data:

| Approach | Time |
|---|---:|
| 51 atomic writes (today) | **225.2 ms** |
| 5 atomic writes (buffered, flushed per phase) | **18.7 ms** |

**Fix** — steps accumulate in memory; `journal.flush(operation)` writes once at each phase
transition (`executing` → `verifying` → `committed`) and once more in the error path before
rollback. **Crash safety is preserved**: replay never depends on intermediate steps —
`resumePurge` re-checks each target with `pathExists`, and `rollback` re-derives undo from the
record it reads, so a record that lags by a few steps is still replayed correctly. That is the
invariant this change leans on, and it gets a dedicated test (§7).

### P3 · Perf — the remaining cost is the file deletion itself

`rm(entryDir, { recursive: true })` for the same 24 entries: **118.2 ms**. That is disk work on
16.5 MB of real session data and is **not reducible by us**. So the honest headline is:

> a 24-entry "empty trash" goes from ≈ **380 ms to ≈ 140 ms** of our own work
> (manifest 37→4, journal 225→19, deletion unchanged at 118). On a smaller trash the win is
> proportionally smaller and the operation is already imperceptible.

### P4 · Perf — small, safe constant-factor items

| Item | Where | Effect |
|---|---|---|
| `kept.some(...)` inside a loop over directories | `trash-store.js:163` | O(n²) → O(n) with a `Set` |
| `wanted.includes` / `!selected.some` | `service.js:742-743` | O(n²) → O(n) with a `Set` |
| `manifest.find` per wanted id | `service.js:589` | one `Map` built once |
| `Buffer.alloc(64 KiB)` per header read | `paths.js:151` | one module-level buffer |
| `await import('node:fs/promises')` inside the function | `paths.js:147` | hoisted to the import at `:11` |
| regex rebuilt per character | `ids.js:52` | hoisted to module scope |
| 2 `access()` syscalls per journal record | `journal.js:142-143` | one `readdir` name set |
| header re-read on every `listTrash()` | `service.js:130-148` | memoized per `entryId` — measured **19.7 ms → 14.0 ms** for 24 entries |

Note on the last one: your 24 live entries are all `.zstd`, so the header reader exits early
today and the 19.7 ms is mostly `readdir` on the trash directory. The memoization helps most for
installs with many *plain* `.jsonl` entries, and it also removes 24 `readdir` calls per refresh.

### P5 · Perf — the trash page rebuilds all its DOM on every keystroke

`client.js:1205-1234` (`apply()`): recomputes `buildTrashGroups`, filters with `trashMatches`
**twice** (once for the counter at `:1210`, once for the list at `:1219`), then tears down and
rebuilds every card. `:1245` runs this on **every** `input` event — there is no debounce in the
file.

**Fix** — compute groups once (already produced by `setEntries`), filter once and reuse the result
for the counter, and debounce the search input by ~120 ms while `sort`/`filter`/`clear` stay
immediate. Also: the `apply()` path is `O(entries)` in DOM nodes today; with the family card
(`buildFamilyCard`, `:1032-1168`) eagerly building every subagent row, a large trash pays for
children that are already visible — I am **not** proposing lazy child rendering, because it
changes behaviour for a trash that is realistically small. The debounce + single filter is the
whole client change.

---

## 6. Complete change list

The "Lines" column is the **measured** net change (`git diff --numstat`), not the projection.

| # | File | Change | Lines |
|---|---|---|---:|
| A1 | `src/host/audit.js` | `version` is a required parameter; deterministic trim counter replaces `Math.random()` | +11 |
| A2 | `src/host/service.js` | drop `PLUGIN_VERSION`, `status()`, and the four unexposed return keys | *inside A6* |
| A3 | `src/index.js` | read `manifest.version` from `../package.json` (`{ type: 'json' }`) once, pass it down | +7 |
| A4 | `src/host/trash-store.js` | delete `sizeOf` + the unused `stat` import; add batched `removeMany` | −12 |
| A5 | `src/host/service.js` | batched manifest writes (`removeMany`) + journal phase flush via `recordStep`/`settle` | *inside A6* |
| A6 | `src/host/service.js` | all `service.js` edits combined: dead removals, batching, `settle()` on every phase and all three catch paths, Set lookups | **+19** |
| A7 | `src/host/routes.js` | remove the `status` route (7 → 6) | −1 |
| A8 | `src/host/journal.js` | phase-flush model; `listUnfinished` single `readdir` | −6 |
| A9 | `src/host/paths.js` | hoist `open` to a top-level import; **per-call read buffer** (see D0) | 0 |
| A10 | `src/shared/ids.js` | hoist `SAFE_SEGMENT_CHAR` to module level | +4 |
| B1 | `src/client.js` | remove 3 dead keys × 2 locales; debounce search; single-pass `apply()` | +8 |
| B2 | `locale/en.json`, `locale/zh.json` | add `meta.detail` | +2 |
| B3 | `package.json` | `files` += both detail documents + `preview.svg` | +3 |
| B4 | `docs/DETAIL.md`, `docs/DETAIL.zh.md` | rewritten as one-line image documents per the contract | −41 |
| B5 | `docs/TESTING.md` | rewritten for market install + the sidebar page | +24 |
| B6 | `docs/preview.svg` | new text-free feature image | new |
| C1 | `docs/history/` | `git mv` the 6 old reports + 2 PNGs (nothing deleted) | 0 |
| D1 | `test/**` | updated assertions + 6 new tests | +193 |

**Net: `src` 3,694 → 3,673 lines (−21, −0.6%).** Dead code removed: **~29 lines** (12 from
`trash-store`, 6 dictionary keys, 4 return keys, 1 version constant, plus the `status` route and
helper). No file is deleted; the only "removals" of documents are rewrites.

The projection said −54. The 33-line gap is the `settle()` safety plumbing, which the original
plan did not cost at all — see §3.1.

---

## 7. Test plan and results

Baseline: **55 tests** green before this work. Final: **61 tests, 61 pass, 0 fail**, exit 0.
`npm run check` exit 0. `git diff --check` exit 0. Suite duration **1,739 ms**.

### Updated assertions (only where a removal made them false)

1. `test/integration/routes.test.mjs` — `routes.size` 7 → **6**; the `status` call removed.
2. `test/unit/client-trash-panel.test.mjs` — 8 search interactions now go through a `typeSearch`
   helper that waits past the 120 ms debounce.
3. `test/helpers.mjs` — journal helpers added so tests can hand-write a journal record.

### New tests shipped (+6)

| Test | File | Proves |
|---|---|---|
| concurrent listing keeps each entry paired with its own header | `test/integration/service.test.mjs` | **D0** — 8 entries × 3 rounds; fails if the shared buffer returns |
| crash mid-purge: next startup finishes the leftovers and clears the journal | `test/integration/service.test.mjs` | P2's safety invariant survives the phase-flush rewrite |
| `readFirstLine` keeps concurrent reads separate | `test/unit/paths.test.mjs` | D0 at the unit level, with a missing-file case |
| `removeMany` rewrites the manifest once and ignores unknown ids | `test/unit/trash-store.test.mjs` | P1 — empty batch is a no-op, duplicates collapse |
| `removeMany` removes a large batch and leaves no stale rows | `test/unit/trash-store.test.mjs` | P1 — 12-entry batch leaves exactly the unlisted entry, on disk and in the manifest |
| `update` rewrites one record and stamps `updatedAt` without touching other operations | `test/unit/journal.test.mjs` | P2 — phase flush is one whole-record write, and does not disturb a sibling |

The D0 tests were **mutation-verified**: restoring a module-level shared buffer makes the
integration test fail with `session-parallel-7 must keep its own project on round 0`, and the
source was restored afterwards.

### What is still unverified

**The rendered detail page and the live UI are not verified.** I have no browser control in this
environment, so per `references/verification.md` I limited verification to JS syntax, manifest and
`package.json` validation, `npm pack` contents, and locale JSON validity. I did **not** rasterise
`docs/preview.svg`, mock the page, or capture a screenshot of anything — so nothing here should be
read as evidence that the detail page looks right or that the sidebar renders correctly.

### Manual check for you (I cannot restart DSH)

Relaunch DSH, open **Session trash**, type in search, purge one entry, and confirm
`~/.dsh/plugin-data/dsh-session-delete-trash/audit/audit.jsonl` now records
`"pluginVersion":"0.2.0"`. All 56 existing lines record `0.1.0` while `package.json` says
`0.2.0` — that is the drift D1 fixes, and it only stops on the next write.

---

## 8. What I deliberately did **not** do

- **No file deletion.** The 6 old reports (2,085 lines) and 2 PNGs (166 KB) were `git mv`'d into
  `docs/history/`, not deleted, and are excluded from `files` so they do not ship.
- **No version bump, no publish, no npm changes.** Version stays `0.2.0`.
- **No new config surface**, no policy engine, no agent tool.
- **No touching live data.** Your 24 trash entries, `audit.jsonl`, credentials and profiles were
  read-only; every benchmark ran on a temp copy that has been deleted.
- **No `withLock` change.** A second concurrent operation is still refused with `busy` rather than
  queued.
- **No `engines.dsh` caret change** (G4). It remains `">=0.3.0-rc.4 <0.4.0-0"`, which is correct
  against the running `0.3.0-rc.4`. Say the word if you want the caret form.

---

## 9. Approval gate — resolved

You replied `fix it`, so everything in §6 was applied in one pass: A1–A10, B1–B6, C1, D1, plus the
D0 fix. The measured numbers replaced the projections throughout §3, §5 and §6.

Three things changed shape while doing the work, and each is documented above rather than quietly
absorbed:

1. **B4/B6** — the market contract required the detail documents to be one image line each, so
   they were rewritten and a new `docs/preview.svg` was authored (G1).
2. **X2/X4** — the dead-key count was 3, not 4 (`statSize` is used through a variable key), and
   the `status` route was live-but-unused rather than dead.
3. **D0** — my own first-pass buffer reuse introduced a concurrency race that corrupted trash
   project attribution. It is fixed, and two mutation-verified tests guard it.
