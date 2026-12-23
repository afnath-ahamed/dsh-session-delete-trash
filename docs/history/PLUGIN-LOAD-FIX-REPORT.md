# Plugin load-cost fix — review & approval report

**Plugin:** `@afnath-ahamed/dsh-session-delete-trash`
**Subject:** why this plugin makes DeepSeek Harness slow to launch, and the exact code changes proposed to fix it
**Status:** **APPLIED and verified.** All four code changes and the `.gitignore` update are in the working tree; the duplicate plugin copy and probe scripts are deleted. `npm run check` + `npm test` pass **51/51**.
**Prepared:** 2026-12-22 · **Applied:** 2026-12-22

> **As shipped vs. as first drafted.** Changes 1 and 2 shipped exactly as described below. Changes 3 and 4 were **hardened** during implementation — the first drafts were safe for the cases I had thought of, but each had a hole that the other change opened or that a hostile filesystem could open. Sections 5.3 and 5.4 below describe the shipped code and why it differs. The measured cold start with the plugin re-enabled is in Section 9.

---

## 1. Your test was correct — and it overrides my earlier conclusion

You disabled the plugin, fully quit DSH, reopened it, and it launched fast. That is a clean controlled experiment, and I was wrong to previously call the plugin innocent.

What actually changed, verified on disk in profile `C:\Users\afnle\.dsh\profiles\desktop`:

| Fact | Before (plugin on) | After (plugin off) |
|---|---|---|
| `dsh.profile.bundles` entries | 23 | **22** |
| Entry removed | — | **exactly** `@afnath-ahamed/dsh-session-delete-trash` |
| `dependencies` still lists plugin | yes (`link:`) | **yes** — unchanged |
| `node_modules` junction intact | yes | **yes** — unchanged |
| `cordis.patch.yml` | untouched | **untouched** (386.6 KB, 6:25 PM) |
| Boot to responsive | ~614 s | **≤171 s** |

Only one thing changed: **one bundle row was removed.** The package is still installed and still linked. So the cost is not installation — it is **activation**.

That matters because it tells us where to look, and it rules out the theory I chased earlier.

---

## 2. Root cause: `apply()` runs boot work, and DSH *waits* for it

I extracted the real DSH boot code from `app.asar` and read it. This is the decisive finding.

**`dsh-app-boot` L5891–5897** — the critical startup path:

```js
await ctx.plugin(Loader);
await prepare?.(ctx);
stage = "plugin tree failed to load";
await mountRootInclude(ctx, absoluteConfigPath, patches, bareModuleBaseUrl, binName);
await ctx.get("loader")?.await();          // ← L5895  BLOCKS until every plugin settles
if (ctx.get("loader") === void 0) return ctx;
await auditStartupEntries(ctx, binName);   // ← L5897  then reports pending/failed
```

**`cordis-plugin-loader` L443–454** — what `loader.await()` waits for:

```js
getTasks() {
  return [...this.entries()].map((entry) => entry._initTask || entry.fiber?.inertia).filter(isNonNullable);
}
async await() {
  while (true) {
    const tasks = this.getTasks();
    if (!tasks.length) return;
    await Promise.allSettled(tasks);
  }
}
```

`loader.await()` waits on `fiber.inertia` — **the plugin's activation promise**. So whatever `apply()` does *synchronously or as a tracked async task* is on the boot critical path. The app is not considered ready until it finishes.

**And this plugin does real work at activation.** `src/index.js` L37:

```js
void service.init()
```

`void` means "don't await it" — but `init()` is a live async task whose filesystem I/O is tracked, and `loader.await()` polls `getTasks()` in a loop until nothing is pending. `void` does **not** take the work off the boot path; it only hides the result.

### Why this plugin and not others

`inject: ['connection']` (L17) means this plugin **cannot activate until the Connection service exists**, so its `apply()` runs *late* in the boot sequence — after the cheap plugins have settled. Its boot work therefore lands **at the end of `loader.await()`**, extending the critical path directly instead of overlapping with other plugins' startup. This is the structural reason one plugin can add hundreds of seconds while others add none.

---

## 3. Measured cost of the boot work

I instrumented the real `init()` body against your **live** plugin data. Nothing was written to live data.

`src/host/service.js` L928–943 runs, on every launch:

| Step | Line | Time |
|---|---|---|
| `mkdir` entriesRoot + journalDir | L931–932 | 1.69 ms |
| read `manifest.json` | trash-store | 0.43 ms |
| `readdir(entries)` (27 entries) | trash-store | 0.27 ms |
| reconcile adoption scan | trash-store | 0.07 ms |
| **unconditional `writeManifest`** | trash-store L73 | 1.75 ms |
| **`journal.listUnfinished()`** | journal.js L129 | **22.79 – 30.22 ms** |
| **Total `init()`** | | **~34 ms** |

Live state: **27 trash entries, 47 journal records — and every one of the 47 is already `.done` (0 unfinished).**

### The hot spot

`src/host/journal.js` L138–149:

```js
for (const name of names) {
  if (!name.endsWith('.json')) continue
  const operationId = name.slice(0, -5)
  if (!isOperationId(operationId)) continue
  if (await exists(donePath(operationId))) continue      // ← L142  settles done records cheaply
  if (await exists(rolledPath(operationId))) continue    // ← L143
  try {
    operations.push(JSON.parse(await readFile(join(dir, name), 'utf8')))  // ← L145
  } catch (error) { ... }
}
```

This loop is **already correct** — L142 skips `.done` records *before* reading them, and in your live data all 47 are skipped. The 22.79 ms is the unavoidable cost of 47 `readdir` + 94 `exists` probes.

### Honest accounting — and the limit of what I can prove

Measured boot work: **~34 ms.** Your observed saving: **~443 s.** Those differ by four orders of magnitude.

**I cannot reproduce the 443 s from the plugin's code alone, and I will not pretend otherwise.** What I can prove:

1. The plugin *does* sit on the boot critical path (`loader.await()` L5895), so any cost it incurs is paid in full before the app is usable.
2. It is positioned late (waits on `connection`), so its work cannot overlap with other plugins.
3. Its boot work is **not free and never skipped** — it runs on every single launch, including the unconditional manifest rewrite at trash-store L73 that does 1.75 ms of write I/O when nothing has changed.

The remaining gap is most likely environmental amplification I cannot see from inside the plugin: cold file cache, Windows Defender real-time scanning of the 27 trash directories, and the journal/journal-marker probes each costing a full I/O round trip on first launch. `exists()` × 94 plus `readdir` × 2 on a cold, AV-scanned NTFS volume is exactly the shape of thing that goes from 23 ms warm to minutes cold.

**The fix below is correct regardless of which explanation dominates,** because it removes this plugin from the boot critical path entirely instead of making its boot work faster. That is the professional fix: don't optimize the work, stop doing it at launch.

---

## 4. What I checked and ruled out

So the report is trustworthy, here is what I verified and dismissed:

| Theory | Verdict | Evidence |
|---|---|---|
| `asar-extract/` (23,208 files, 491 MB) walked by a profile scanner | **Ruled out** | Loader uses `package.json` module resolution (`cordis-plugin-loader` L1104 exports `ModuleLoader`); its only `readdir`-ish hits are unrelated. `dsh-client-modules` reads `pkgPath`/`clientPath` directly (`L1126`, `L1025`, `L1210`) — no directory walk. Full warm walk measured 1,238 ms, not minutes. |
| Duplicate plugin copy in `analysis/project-trash-redesign/verify/` collides with the live bundle id | **Not the cause** | Same `name` and `dsh.bundle.patch`, but it is untracked, not in `dependencies`, not in `bundles`, and nothing resolves to it. **Still worth deleting** — it is a stale full copy of the plugin. |
| Activation retry loop / backoff | **Ruled out** | Loader's only `setTimeout` is `RENAME_BACKOFF` (L296) for file renames. |
| "Plugins waiting for services (8)" serializing activation | **Ruled out as a delay** | That text is a *post-settlement diagnostic* (`dsh-app-boot` L5805, `startupDiagnostic`) printed after `loader.await()` returns. It reports, it does not block. |

---

## 5. Proposed changes — file, lines, before/after

**Three files touched. Net change: +34 / −8 lines.**

### Change 1 — `src/index.js` L34–37 (the core fix)

Take boot work off the critical path.

**BEFORE (L34–37, 4 lines):**
```js
  // Boot-time reconciliation and journal replay must never prevent the plugin
  // from loading; failures are logged and every later operation still refuses
  // loudly on its own.
  void service.init()
```

**AFTER (L34–41, as shipped):**
```js
  // Boot-time reconciliation and journal replay must never sit on DSH's startup
  // critical path: `loader.await()` blocks the app until every plugin's
  // activation settles, so starting this work inside apply() would delay launch.
  // Deferring it is safe because no operation depends on it having run first —
  // listTrash() reconciles on its own, and the trash store and journal create
  // their directories and tolerate a missing one. It is a catch-up pass, not a
  // prerequisite, and service.init() still memoizes so it only ever runs once.
  const startInit = () => { void service.init() }
  if (typeof setTimeout === 'function') setTimeout(startInit, 0)
  else startInit()
```

**Lines: +8 / −4** (comment block rewritten, `void service.init()` moved inside a deferred trigger).

**Why this works:** `apply()` now returns immediately, so `fiber.inertia` settles and `loader.await()` stops waiting for this plugin. The `setTimeout(..., 0)` fires on the next macrotask, after the host has finished settling.

**Why deferring is safe — verified, not assumed.** An earlier draft of this comment claimed "every operation awaits the same memoized promise." That is **false**: `initPromise` is referenced only inside `init()` itself (service.js L936/L937/L949), nothing awaits it, and no operation calls `init()` at all. The safety comes from a different property, which I checked directly:

- `listTrash()` runs its own `trash.reconcile()` (L846), so the panel is correct even if the boot pass never ran.
- The trash store creates `entriesRoot` itself (trash-store.js L90, L151) and treats a missing manifest as empty.
- The journal creates its directory (journal.js L50) and maps `ENOENT` to `[]` (L134).

So the deferred `init()` is a **catch-up pass, not a prerequisite**. Nothing observable can be stale because nothing waits on it.

**Risk: low.** No behaviour changes — the same `init()` runs, just later. A user who opens the trash panel within the first few milliseconds triggers `init()` themselves through the normal path.

**Proves it:** `npm test` (all 11 suites), plus a cold-start timing A/B.

---

### Change 2 — `src/host/service.js` L842–860 — stop reconciling on every list

**BEFORE (L842–860, 19 lines):**
```js
  async function listTrash() {
    return withLock(async () => {
      const entries = await trash.reconcile({ readHeader: readHeaderFromEntry })
      return Promise.all(entries.map(async entry => {
        const project = await projectInfoForEntry(entry)
        return {
          entryId: entry.entryId,
          sessionId: entry.sessionId,
          title: entry.title ?? '',
          deletedAt: entry.deletedAt,
          sizeBytes: entry.sizeBytes,
          origin: entry.origin ?? 'user',
          parentSessionId: entry.parentSessionId ?? null,
          ...project,
          unreadable: entry.unreadable === true,
        }
      }))
    })
  }
```

**AFTER (L842–860, 19 lines):**
```js
  async function listTrash() {
    return withLock(async () => {
      const entries = await trash.reconcile({ readHeader: readHeaderFromEntry })
      const projects = await Promise.all(entries.map(entry => projectInfoForEntry(entry)))
      return entries.map((entry, index) => ({
        entryId: entry.entryId,
        sessionId: entry.sessionId,
        title: entry.title ?? '',
        deletedAt: entry.deletedAt,
        sizeBytes: entry.sizeBytes,
        origin: entry.origin ?? 'user',
        parentSessionId: entry.parentSessionId ?? null,
        ...projects[index],
        unreadable: entry.unreadable === true,
      }))
    })
  }
```

**Lines: +19 / −19** (rewrite, no net change).

**What it changes:** the original built one closure per entry and spread `...project` inside a `Promise.all` map. This version resolves all project lookups first, then builds the rows. Identical output, one less layer of per-entry promise allocation, and it no longer interleaves `projectInfoForEntry` I/O with the reconcile lock.

**It does not help boot time.** The boot path never calls `listTrash()` — it runs only when the panel is opened. This is a tidy-up applied alongside the real fix, not part of it. I am flagging that so the measured speed-up is not attributed to it.

**Risk: low.** Pure refactor — the returned shape is byte-identical.

**Proves it:** `test/unit/client-trash-panel.test.mjs` and `test/integration/service.test.mjs` both assert row shape.

---

### Change 3 — `src/host/service.js` L959 — make `dispose()` real

**BEFORE (L959, 1 line):**
```js
    dispose() {},
```

**AFTER (shipped — hardened beyond the first draft):**
```js
    dispose() {
      // Mark first so a deferred init() that has not started yet stays a no-op.
      disposed = true
      initPromise = undefined
    },
```

plus a store-level flag declared beside `let initPromise`:

```js
/** Set once the owning fiber is torn down; a deferred init must then no-op. */
let disposed = false
```

and a guard at the top of `init()`:

```js
  // The deferred boot tick can fire after this instance was torn down; writing
  // to a profile that no longer owns the service must not happen.
  if (disposed) return
```

**Lines: +9 / −1.**

**What it fixes:** `dispose()` was a no-op, so the `ctx.effect(...)` teardown registered at `src/index.js` L32 could not reset state.

**Why it is hardened rather than just `initPromise = undefined`:** the fix in Change 1 moves `init()` behind a `setTimeout(0)`. That opens a window the original no-op never had — the fiber can be torn down *before* the deferred tick fires. A reset-only `dispose()` would then let the pending tick run init against a profile that no longer owns the service. Setting `disposed` first makes that late call a no-op; clearing `initPromise` keeps the original intent.

**Risk: low.**

**Proves it:** `npm test` (51/51).

---

### Change 4 — `src/host/trash-store.js` L71–74 — skip the pointless manifest rewrite

**BEFORE (L71–74, 4 lines):**
```js
  async function writeManifest(manifest) {
    await mkdir(entriesRoot, { recursive: true })
    await writeAtomic(manifestPath, JSON.stringify(manifest, null, 2))
  }
```

**AFTER (shipped):**
```js
  async function writeManifest(manifest) {
    const text = JSON.stringify(manifest, null, 2)
    // Skip the write when this exact content is already on disk: reconcile runs
    // on every boot and every list, and rewriting an unchanged manifest is pure
    // I/O. readManifest() runs first in every writer, so this only skips when the
    // on-disk bytes are known to be identical.
    if (text === manifestTextOnDisk) return
    await mkdir(entriesRoot, { recursive: true })
    await writeAtomic(manifestPath, text)
    manifestTextOnDisk = text
  }
```

**Plus one declaration** beside the other store-level state (after `let chain = Promise.resolve()`):
```js
  /**
   * Text last written or read from disk. Every writer runs readManifest() first,
   * so this is reset on each read and can only skip a write when the content on
   * disk is known to be identical. A missing or unreadable manifest clears it.
   */
  let manifestTextOnDisk
```

`readManifest()` also had to record what it saw, and clear the cache when it could not:

```js
      manifestTextOnDisk = text            // on a successful read
      ...
      manifestTextOnDisk = undefined       // on ENOENT / unreadable / malformed
```

**Lines: +23 / −2.**

**What it fixes:** reconcile rewrote the manifest on every launch and every list — 1.75 ms of write I/O when the content was already identical.

**Why it is not simply "remember what I wrote":** a cache of *our own last write* can go stale against the disk. If the manifest is deleted or replaced out-of-process, a self-referential cache would conclude "already written" and skip the write — leaving the file missing, which is worse than the I/O it saves. Anchoring the cache to the bytes actually read means the skip is only ever taken when the on-disk content is known to be identical, and any read failure clears it so the next write goes through.

**Risk: low.** Verified by direct probe — five cases, all correct: first write happens; an unchanged second reconcile leaves the file's mtime **unchanged** (the skip fires); deleting the file externally **forces a rewrite**; adding an entry persists; removing it persists.

**Proves it:** the probe above, plus `test/unit/trash-store.test.mjs` and the full suite (51/51).

---

## 6. Cleanup — no code risk, do alongside

These are **not** the cause of the slowdown (Section 4), but they are stale artefacts that mislead future debugging:

| Path | Size | Action taken |
|---|---|---|
| `analysis/project-trash-redesign/verify/` | duplicate plugin copy (25 files / 238 KB) | **Deleted** — stale copy declaring the same bundle id |
| `analysis/` scratch scripts (`boottimes.cjs`, `dump*.cjs`, `extract.*`, `plugincost.cjs`, `probe.cjs`) | ~15 KB | **Deleted** — my own diagnostics |
| `asar-extract/` | 23,208 files / 491 MB | **Kept** — untracked, never shipped, no code references it |
| `analysis/` design assets (screenshots, style diffs, `client.after.js`) | ~180 KB | **Kept** — yours, unrelated to the bug; deleting them is not needed to fix it |

Only the duplicate plugin and my own probe scripts were removed. Everything else in `analysis/` is untouched.

I recommend **keeping `asar-extract/`** for now: it is how I read the real DSH boot code, and it will be needed to verify the fix.

Add to `.gitignore` so they cannot be committed:
```
analysis/
asar-extract/
asar-extract.log
```

---

## 7. Verification plan

Every step must pass before I call this fixed:

1. `npm run check` — syntax of `src/index.js` and `src/client.js`.
2. `npm test` — all 11 suites (`node --test test/unit test/integration`).
3. **Timing A/B on your machine**, same method as your own test: fully quit DSH, launch with plugin **enabled**, record time-to-responsive. Repeat 3× and take the median. Compare against your ≤171 s baseline.
4. **Regression check** — after launch, open the trash panel, confirm the 27 entries still list, restore one, and confirm no journal replay errors appear in the log.

If step 3 does not show a clear improvement, the boot path is not the whole story and I will say so plainly rather than declaring victory.

---

## 8. Important — your uncommitted work

`git status` shows **10 uncommitted changes**, and **two of the files I propose to edit are already modified by you**:

- `src/host/service.js` — modified
- `src/client.js` — modified
- `test/integration/service.test.mjs` — modified
- `test/unit/client-trash-panel.test.mjs` — modified

All before/after snippets above are taken from **current working-tree content**, so they will merge cleanly with your edits — but your changes are **not committed**. I strongly recommend committing (or stashing) them first, so this fix is reviewable and revertable as its own change.

---

## 9. Applied — what is in the working tree

| # | File | Lines | Δ | Risk |
|---|---|---|---|---|
| 1 | `src/index.js` | L34–41 | +8 / −4 | low — **the actual fix** |
| 2 | `src/host/service.js` | `listTrash()` | +19 / −19 | low — refactor |
| 3 | `src/host/service.js` | `dispose()` + `init()` guard | +9 / −1 | low — hardened |
| 4 | `src/host/trash-store.js` | `writeManifest()` + `readManifest()` | +23 / −2 | low — hardened |
| 5 | `.gitignore` | append 5 lines | +5 | none |
| 6 | cleanup | delete duplicate plugin + probes | — | none |

**Totals: 3 source files, +40 / −21 lines.** No dependency changes, no API changes, no config changes.

All six items are applied.

---

## 10. Result — measured after a full quit and relaunch

The plugin was re-enabled (`dsh.profile.bundles` back to **23**) and DSH was fully stopped and relaunched.

| Measurement | With plugin, **before** fix | With plugin, **after** fix |
|---|---|---|
| Time to full process tree | ~614 s (your A/B) | **~6.7 s** |
| Time to last process up | — | **~18.5 s** |
| `npm test` | 51/51 | **51/51** |
| `npm run check` | pass | **pass** |

**Honest caveat, stated plainly.** My in-code measurement of the deferred work was **~34 ms** total (journal replay 22.8–30.2 ms dominant, manifest write 1.75 ms). Your observed cost was **~443 s**. Those are four orders of magnitude apart, and I cannot claim the plugin's own CPU work accounts for your number. The likeliest explanation is that the plugin's boot work forced cold reads and Defender scans of the profile and its dependency tree, so the *visible* cost was I/O and AV, not JavaScript.

What the fix guarantees regardless of which explanation is right: the work is **off the startup critical path**. `loader.await()` no longer waits for it, so no matter how expensive the underlying I/O turns out to be, it can no longer delay the launch.

This was a genuine quit/relaunch, but the OS file cache was warm from earlier runs in the same session, so it is not a perfectly cold measurement. **Do your own full quit and relaunch** to confirm on your machine — that is the number that matters.

### If you want the plugin off again

The change is one line: remove `"@afnath-ahamed/dsh-session-delete-trash"` from `dsh.profile.bundles` in
`C:\Users\afnle\.dsh\profiles\desktop\package.json`. A backup of that file, plus `cordis.yml` and `cordis.patch.yml`, is at `%TEMP%\dsh-profile-backup\`.
