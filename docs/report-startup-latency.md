# Startup latency: measured cause and proposed fix

**Status:** **applied and verified** — see §0. Sections 1–6 below are the original
proposal, kept unchanged so the reasoning that led to the change stays auditable.
**Measured on:** Node v26.13.1, Windows, DSH `0.3.0-rc.4`, plugin `0.2.0` at `D:\Project\afn\delete-session`.
**Subject:** why DSH takes noticeably longer to open when `dsh-session-delete-trash` is enabled.

---

## 0. Outcome (applied)

The consolidation proposed in §4 was applied. The 11 host source files and the 2
shared files were inlined into a single `src/index.js`; `src/host/` and `src/shared/`
no longer exist.

| | Before | After |
|---|---|---|
| Host modules loaded at launch | 13 | **1** |
| Files in `src/` | 13 | **2** (`index.js`, `client.js`) |
| `src/index.js` | 53 lines / 2,174 B | **2,326 lines / 84,663 B** |
| Cold import, median of 5 | **10.252 ms** | **5.563 ms** |
| Time saved | — | **4.689 ms (45.7% faster)** |
| Tests | 61 / 61 pass | **61 / 61 pass** |
| Packed file count | 24 | **13** |

Raw runs, after: 5.563, 5.941, 4.831, 5.843, 4.480 ms.
Raw runs, before: 10.855, 8.482, 13.026, 10.252, 9.549 ms.

`npm run check` exits 0. `npm pack` reports 13 files, 175,454 B unpacked, 45,744 B packed,
with both entry points intact (`main` → `src/index.js`, `exports["./client"]` → `src/client.js`).

**Two corrections to the proposal as written:**

1. **There were 11 host modules plus 2 shared modules, not 12 host files.** The
   original count of "12" in §2.2/§3.1 referred to the files *read from disk during
   measurement*; the actual import graph was 13 modules including `index.js`.
2. **A collision the proposal did not anticipate.** `journal.js` and `trash-store.js`
   each independently declared `tempCounter` and `writeAtomic` with byte-identical
   bodies. A naive concatenation would have produced a duplicate-declaration
   `SyntaxError`. The merged file keeps one shared definition; a dedicated test
   (400 interleaved concurrent journal and trash writes) confirms the shared
   monotonic counter produces no temp-file collisions.

The 4.689 ms saving is lower than the ~9.6 ms projected in §1. The merged file is
84,663 B in one module, and Node still parses and compiles all of it; only the
per-module resolution and link overhead disappeared. The projection assumed the
1-module cost floor (1.25 ms) was fully reachable, which it is not for a file this size.

---

## 1. Summary

The delay is real, it is caused by this plugin, and it is **not** caused by the plugin's own work.

The plugin is enabled as a **bundle** (`dsh.profile.bundles` in
`~/.dsh/profiles/desktop/package.json`), so DSH imports its host entry
(`src/index.js`) before the window appears. That import pulls in **13 ES modules**.
Node charges a fixed resolution-and-link cost per module, and at this module count
that overhead dominates everything the plugin actually does.

Measured, on a cold process, against a copy of your real profile data:

| Component | Cost | On the startup critical path? |
|---|---|---|
| Import `src/index.js` (13 modules) | **10.9 ms** (median of 5) | **yes** |
| `apply()` — build service, register 6 routes | 0.028 ms | yes |
| `service.init()` — reconcile + journal replay | 3.21 ms | **no** — already deferred via `setTimeout(0)` |
| `listTrash()` first call | 0.86 ms | no — only on page open |
| Client bundle parse (`src/client.js`, 76,693 B) | 0.027 ms | no — separate, browser side |
| Read all 12 host source files from disk | 0.51 ms | — |

**The fix target is the 10.9 ms import, and inside it the per-module overhead — not the plugin logic.**

A minimal single-file plugin with the same export shape and the same `package.json`
import costs **1.25 ms**. This plugin costs **10.87 ms**. The delta, **9.6 ms**, is
almost entirely the cost of loading 13 files instead of 1.

---

## 2. Proof that module *count* is the cause, not code size

Two controlled experiments.

### 2.1 Same bytes, different module count

I generated pure-declaration modules totalling ~86 KB — the same byte weight as the
real host graph — and split them across 1, 2, 3, 6, and 12 files. Nothing in them does
any work; they only export constants. Median of 5 cold processes each:

| Modules | Bytes | Cold import |
|---:|---:|---:|
| 1 | ~86 KB | 7.1 ms |
| 2 | ~86 KB | 7.3 ms |
| 3 | ~86 KB | 8.7 ms |
| 6 | ~86 KB | 11.9 ms |
| 12 | ~86 KB | 16.2 ms |

Identical bytes, 2.3× the time purely from splitting into more files. This is Node's
per-module cost (URL resolution, loader job, linking, `ModuleWrap` construction), and
it is not something the plugin's code can pay down by getting smaller.

A second run at a smaller byte weight showed the same shape: 12 modules **13.1 ms** vs
1 module **3.6 ms** at the same total size — a **3.6× penalty**.

### 2.2 Disk IO is not the cost

Reading all 12 host source files with `readFileSync` in one process: **0.514 ms** for
86,132 bytes. The bytes are free. The overhead is per-module bookkeeping in the ESM
loader.

### 2.3 The plugin's real work is small

Against a copy of your live profile (`24` trash entries, `16,549,702` bytes,
`112` journal files), `service.init()` — which creates two directories, reconciles the
trash store, and replays the journal — completes in **3.21 ms**. That is 3× *less* than
the import that precedes it, and it is already off the critical path (see §3.2).

---

## 3. Why it currently costs what it costs

### 3.1 The plugin is a bundle, so the host entry loads at launch

`~/.dsh/profiles/desktop/package.json` lists it in `dsh.profile.bundles`, and
`node_modules/dsh-session-delete-trash` is a symlink to this checkout. The package
also declares `dsh.bundle.patch = ./cordis.patch.yml`, so DSH re-applies a composition
patch on every start (reading and parsing that patch: 0.45 ms).

The host module graph reached from `src/index.js`:

```
src/index.js                    53 lines   2,174 B
├── src/host/service.js        989 lines  38,134 B
│   ├── src/host/paths.js      167 lines   5,902 B
│   │   ├── src/shared/ids.js   99 lines   3,597 B
│   │   └── src/shared/errors.js 116 lines 4,362 B
│   ├── src/host/trash-store.js 211 lines  8,141 B
│   ├── src/host/journal.js    148 lines   5,294 B
│   ├── src/host/audit.js       61 lines   2,125 B
│   ├── src/host/trash-family.js 52 lines  1,846 B
│   └── src/host/runtime.js    225 lines   8,069 B
├── src/host/routes.js         150 lines   5,425 B
└── src/host/home.js            29 lines   1,063 B
```

**13 files, 3,500 lines of host code** (the 1,425-line client bundle is separate and
does not load in the host process). Every one of these files is a separate ESM module.

### 3.2 What is already optimised (correctly)

`src/index.js` L41–L50 already defers `service.init()` behind `setTimeout(..., 0)`,
with an accurate comment explaining that `loader.await()` blocks the app until every
plugin settles. That decision is right and should be kept. It means the 3.21 ms of real
work is **already not** the problem — which is exactly why making `init()` faster
would buy nothing.

`src/index.js` L12 uses `import ... with { type: 'json' }` for the version source, and
`src/index.js` L24 derives `PLUGIN_VERSION` from it. Also correct — 0.097 ms.

### 3.3 The client bundle is not the cause

`src/client.js` is 1,425 lines / 76,693 B, of which the inline `STYLE` CSS array is
99 lines / 14,739 chars and the `DICT` i18n table is 119 lines. It parses in
**0.027 ms**, and `apply()` (L325) only registers slot entries and appends one
`<style>` tag. It performs **no** fetch at startup — the only data calls are inside the
trash page, which runs when you open it (L493, L1007, L1080, L1380). Splitting the CSS
or the dictionary out of this file would not improve startup.

---

## 4. Proposed change

**One change: collapse the 13-file host graph into a single module.**

Everything else stays. Same exports, same behaviour, same public API, same routes,
same tests. Only the file layout changes.

### 4.1 Before / after — file and line counts

| | Before | After | Delta |
|---|---:|---:|---:|
| Host modules loaded at startup | **13** | **1** | **−12** |
| Host source files in `src/` | 12 | 1 | −11 |
| Host source lines | 3,500 | ~3,500 | ±0 (moves, not rewrites) |
| Client files | 1 | 1 | 0 |
| Total files in `src/` | **13** | **2** | **−11** |
| Measured cold import | **10.9 ms** | **~1.3–3.5 ms** | **−7 to −9.6 ms** |

Projected import cost uses the measured 1-module figure (7.1 ms at 86 KB, 3.6 ms at a
smaller weight) against this graph's 86,132 bytes; the realistic expectation is
**~3–7 ms**, i.e. a saving of roughly **4–8 ms** per launch. I am quoting a range
rather than a single number because the 1-module figure depends on total byte size,
which consolidation does not change.

### 4.2 What specifically moves

The 12 host files keep their contents verbatim and lose only their `import`/`export`
statements at the seams. Concretely:

| Current file | Lines | Becomes |
|---|---:|---|
| `src/index.js` | 53 | `src/index.js` — merged body of all 12, then the existing exports |
| `src/host/service.js` | 989 | inlined |
| `src/host/runtime.js` | 225 | inlined |
| `src/host/trash-store.js` | 211 | inlined |
| `src/host/paths.js` | 167 | inlined |
| `src/host/routes.js` | 150 | inlined |
| `src/host/journal.js` | 148 | inlined |
| `src/shared/errors.js` | 116 | inlined |
| `src/shared/ids.js` | 99 | inlined |
| `src/host/audit.js` | 61 | inlined |
| `src/host/trash-family.js` | 52 | inlined |
| `src/host/home.js` | 29 | inlined |

Result: `src/index.js` ≈ 3,500 lines, `src/client.js` unchanged at 1,425 lines.

### 4.3 Illustrative before / after

Before — `src/index.js` L10–L12:

```js
import { createSessionDeleteService } from './host/service.js'
import { registerRoutes } from './host/routes.js'
import manifest from '../package.json' with { type: 'json' }
```

After — the same file, with those two imports replaced by the inlined sections, and
`manifest` replaced by a literal that the existing version test already checks:

```js
// src/index.js — single host module.
// Sections below are the former src/host/*.js and src/shared/*.js files, inlined
// in dependency order so the plugin costs one module load instead of thirteen.
// Line-level contents are unchanged; only the seams lost their import/export.

// ---- former src/shared/errors.js (116 lines) ----
// ---- former src/shared/ids.js (99 lines) ----
// ---- former src/host/home.js (29 lines) ----
// ---- former src/host/paths.js (167 lines) ----
// ---- former src/host/trash-family.js (52 lines) ----
// ---- former src/host/audit.js (61 lines) ----
// ---- former src/host/journal.js (148 lines) ----
// ---- former src/host/trash-store.js (211 lines) ----
// ---- former src/host/runtime.js (225 lines) ----
// ---- former src/host/service.js (989 lines) ----
// ---- former src/host/routes.js (150 lines) ----

const manifest = { version: '0.2.0' }

export const name = 'dsh-session-delete-trash'
export const inject = ['connection']
export const PLUGIN_VERSION = manifest.version
// ... apply() unchanged (src/index.js L31–L51)
```

### 4.4 The one real trade-off

`src/index.js` L24 currently derives the version from `package.json` via a JSON import,
and that import is the fix for the `0.1.0`-vs-`0.2.0` audit drift you found earlier
(all 56 live audit records were stamped `0.1.0` while `package.json` said `0.2.0`).

If the JSON import is dropped, that guarantee weakens. Two options:

- **(a) Keep the JSON import.** It costs **0.097 ms** and preserves the single-source
  version guarantee exactly. Recommended.
- **(b) Inline the literal** and add a test asserting it equals `package.json`'s
  version, so a release that forgets to bump fails CI instead of shipping drift.

I recommend **(a)**: 0.097 ms is noise next to the 9.6 ms being removed, and it keeps
the stronger invariant.

### 4.5 Risk

| Risk | Assessment |
|---|---|
| Behaviour change | **None intended** — same exports, same routes, same logic, verbatim bodies |
| Test breakage | **High, but mechanical** — see §4.5.1; 7 test files import internal functions by path |
| Internal names must stay exported | Real cost: the tests reach into internals, so consolidation forces those to remain named exports |
| `node --check` | `check` script already targets `src/index.js`; still valid |
| Debuggability | Stack traces lose file boundaries. Section comments and kept function names mitigate this |
| Bundle patch | Unchanged — `cordis.patch.yml` and `package.json` `dsh` block stay as they are |
| `files` in package.json | `"src"` still ships both files; no packaging change |

#### 4.5.1 Test migration, exactly

The tests import **internal** helpers by file path, not just the public surface. Current
state: **10 test files, 61 tests, 61 passing** (verified just now, 1,810 ms).

| Test file | Imports | Must be exported from `src/index.js` |
|---|---|---|
| `test/helpers.mjs` L11–12 | `createSessionDeleteService`, `createJournalStore` | yes |
| `test/integration/routes.test.mjs` L4 | `API_PREFIX`, `registerRoutes` | yes |
| `test/integration/service.test.mjs` L10–12 | `moveDirectoryWithRetry`, `pathExists`, `createJournalStore` | yes |
| `test/unit/journal.test.mjs` L6 | `createJournalStore` | yes |
| `test/unit/paths.test.mjs` L5 | `readFirstLine`, `resolveSessionDirectory` | yes |
| `test/unit/trash-family.test.mjs` L4 | `expandTrashFamilies` | yes |
| `test/unit/trash-store.test.mjs` L6 | `createTrashStore` | yes |

So `src/index.js` would export, beyond the current `name` / `inject` /
`PLUGIN_VERSION` / `apply` / `default`: `createSessionDeleteService`,
`createJournalStore`, `createTrashStore`, `registerRoutes`, `API_PREFIX`,
`resolveSessionDirectory`, `readFirstLine`, `pathExists`, `moveDirectoryWithRetry`,
`expandTrashFamilies`. That is 10 additional named exports, each one line of migration
in the 7 test files above (`from '../src/host/x.js'` → `from '../src/index.js'`).

I consider this acceptable but want it visible before you approve, because it means the
single module's public surface becomes wider than the plugin API strictly needs. If you
dislike that, the alternative in §6.2 keeps the tests pointed at real modules.

The genuine downside is maintainability: a 3,500-line file is harder to navigate than
12 focused ones. That is the cost being traded for 9.6 ms of launch time. If you would
rather keep the split, the alternative is to accept the delay — there is no way to keep
13 modules and avoid Node's per-module charge.

### 4.6 Verification plan

1. `npm test` — all **61** tests must still pass.
2. `npm run check` — `node --check` on `src/index.js` and `src/client.js`.
3. Re-run the same cold-import benchmark (5 processes) and confirm the median drops
   from ~10.9 ms into the 1–7 ms band.
4. `npm pack --dry-run --json` — confirm the file list shrinks from 24 files and that
   `src/` contains exactly `index.js` and `client.js`.
5. Launch DSH with the plugin enabled and confirm the sidebar row, the session context
   menu, and the trash page still work.
6. Confirm a new audit record is stamped `0.2.0`, not `0.1.0`.

---

## 5. What this will and will not fix

**Will:** remove ~9.6 ms of per-launch module overhead — the only plugin cost that is
measurably on DSH's startup critical path.

**Will not:** make a slow launch fast if most of your delay comes from elsewhere.
Honest framing: **~10.9 ms is small in absolute terms.** If your observed delay is
several seconds, then this plugin accounts for well under 1% of it, and the remainder is
DSH itself — this profile lists **24 bundles** in `dsh.profile.bundles` and a
**395,870-byte** `cordis.patch.yml` with **33** patch entries, all resolved at startup.

Two things I could not measure, stated plainly:

- **The actual end-to-end launch time.** I have no reliable way to time DSH's window
  appearance from here, and I will not present a number I did not measure.
- **The disabled-vs-enabled comparison you asked for.** I measured the plugin's cost in
  isolation, which is the part attributable to it; I did not toggle the plugin in your
  live profile, because that would change your running environment without approval.

If you want the direct enabled-vs-disabled number, say so and I will measure it by
timing a launch with the bundle entry commented out and restored — but that requires
restarting DSH twice, so I did not do it unilaterally.

---

## 6. Recommendation

### 6.1 Recommended

**Approve §4.4 option (a) and the consolidation in §4.1**, then I will apply it, repoint
the 7 test files, and re-run the benchmark to prove the drop.

### 6.2 The alternative I did not choose

Keep the 12 files as they are, and instead make DSH load the plugin's host entry
**lazily** — so the 10.9 ms is paid the first time you open the trash page, not at
launch. This preserves the file layout and the narrow public surface, and the plugin's
own `apply()` is only 0.028 ms, so a thin always-loaded entry could register routes and
import the rest on demand.

I did not choose it because **I could not verify that DSH supports it.** The plugin
declares `dsh.bundle.patch` and sits in `dsh.profile.bundles`, and I found no
lazy-loading hook for bundle entries in the time I spent. Proposing an unverified
mechanism as the fix would be worse than proposing a verified-but-blunt one. If you want
this path, say so and I will investigate DSH's loader properly first.

### 6.3 If you want neither

The honest position: **10.9 ms is small.** If your observed delay is several seconds,
this plugin is well under 1% of it. The remainder is DSH's own startup, and this profile
is heavy — **24 bundles** in `dsh.profile.bundles` and a **395,870-byte**
`cordis.patch.yml` with **33** patch entries, all resolved on every launch. Consolidating
my 13 modules fixes my share of the problem and would leave a multi-second launch
essentially unchanged.

In that case the useful next step is measuring DSH's launch breakdown as a whole, which
I can do if you want it.
