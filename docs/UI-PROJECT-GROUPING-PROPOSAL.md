# Trash grouped by project — implementation report

**Status:** implemented and verified. The approved prototype was applied to the working tree.
**Baseline:** `HEAD` `06b5b6a` plus the already-approved trash ID-footer patch
(`src/client.js`, `test/unit/client-trash-panel.test.mjs`). Counts below are against that
pre-implementation baseline, not clean `HEAD`.
**Rollback copy:** `analysis/project-trash-redesign/backup-before-implementation/`.
**Prototype:** `analysis/project-trash-redesign/verify/` (the verified reference copy).
**Preview:** `analysis/project-trash-redesign/comparison.png`
**Patch files:** `client.patch`, `service.patch`, `client-test.patch`, `service-test.patch` in the same folder.

---

## 1. The problem

The trash is one flat list of session families. A family is a root session plus its
subagent sessions, but nothing tells the user which project a family belongs to.
With several projects in the trash, entries from different projects are interleaved
by deletion time and cannot be identified at a glance.

The fix should:

- separate families by project;
- show a recognizable project name and path;
- keep the existing family/subagent structure, sorting, filtering and search;
- work for entries whose project no longer exists;
- not migrate or rewrite the trash manifest.

---

## 2. What the existing data already gives us

No new persistence is required.

- When a session is trashed, `src/host/service.js` already stores `projectDir` and
  `workspaceId` in the trash manifest entry.
- The workspace registry already stores each project's `path`, editable `title` and
  `sessionIds`.
- A trashed session's moved log still contains its original `cwd` header, which is
  the authoritative fallback when the workspace record is gone.

Why the client cannot group today: `listTrash()` deliberately returns a narrow row
shape and drops `projectDir` and `workspaceId`. The client never receives project
identity, so this is a host-contract change plus a client presentation change.

### Evidence from the real local trash (aggregate only)

| Measure | Value |
| --- | --- |
| Manifest entries | 29 |
| Root sessions | 20 |
| Subagent sessions | 9 |
| Distinct projects | 2 |
| Roots with a workspace id | 20 / 20 |
| Workspace ids that still resolve | 20 / 20 |
| `delete-session` project | 9 roots, 9 sessions |
| `default-workspace` project | 11 roots, 20 sessions |

All roots currently resolve, so the normal path is cheap. The fallback matters for
older trash, deleted workspaces, and adopted orphan entries.

---

## 3. UI before / after

![Before and after comparison](../analysis/project-trash-redesign/comparison.png)

### Before

```
Session trash
4 groups · 5 sessions · 1.3 MB
[search] [sort]
[family card]  [family card]  [family card]  [family card]
```

Every family is a peer. There is no project boundary, name, path, or per-project count.

### After

```
Session trash
2 projects · 4 groups · 5 sessions · 1.3 MB
[search: title, session ID, or project] [sort]

📁 delete-session                        3 sessions
   D:\Project\afn\delete-session
   [family card]
   [family card]

📁 default-workspace                     2 sessions
   C:\Users\...\default-workspace
   [family card]
   [family card]
```

Design details:

- **Folder icon** at 16 px, muted, decorative (`aria-hidden`).
- **Project name** at 13 px/600 weight, single line with ellipsis and a full tooltip.
- **Path** at 10 px monospace, muted, single line with ellipsis and a full tooltip.
  It is omitted when no authoritative path is known.
- **Session count** right-aligned, tabular numerals, 11 px. It counts visible
  sessions in that project, including subagent sessions.
- **8 px** between the header and its cards; **16 px** between project sections.
- Existing family cards are unchanged, including the approved ID footer.

The preview is rendered from the real CSS in the working tree (before) and the
prototype CSS (after), at 646 px wide. Sample titles and sizes are illustrative.

---

## 4. Behavior specification

### Grouping key

1. Resolve the root entry's live workspace by `workspaceId`.
2. If the workspace exists, use its `path` as the identity and its `title` as the
   display name. Empty title falls back to the path basename.
3. If there is no workspace or no path, read the moved session header and use `cwd`.
4. If neither exists, fall back to an "unassigned" key based on `projectDir`, with a
   best-effort readable slug or an empty name.

`projectDir` is never decoded into a path. It is a lossy storage slug (separators
become `-`, unsafe characters become `~XXXX`, long values are truncated), so treating
it as a path would produce wrong projects.

Path keys normalize separators, strip trailing separators, and lowercase only
Windows-style paths. This groups entries from the same project even if the workspace
was deleted and recreated, and keeps two projects with the same basename separate.

### Sorting

The existing sort still orders families inside each project. Project sections are
ordered by the selected metric over the *visible* members:

| Sort | Project order | Families inside |
| --- | --- | --- |
| Newest | latest visible deletion, descending | newest first |
| Oldest | earliest visible deletion, ascending | oldest first |
| Largest | total visible bytes, descending | largest first |
| Smallest | total visible bytes, ascending | smallest first |
| Title A–Z | project name, then path | title A–Z |

Ties break on name, then path, then latest deletion. The unknown project is always last.

### Search and filters

- Search matches the existing title/session ID behavior **plus** project name and
  project path. Searching a project returns all of its matching families.
- Filters and search are still applied per family first. A project with no visible
  families disappears, and counts are recomputed from what remains.
- The summary counts distinct visible projects, visible family groups, visible
  sessions, and their bytes.
- The search placeholder becomes "Search by title, session ID, or project…".

### Unknown / legacy entries

If a project cannot be identified, the section is named **Unknown project** /
**未知项目**, has no path line, and groups all unassigned entries together. It sorts last.

---

## 5. Code design

### 5.1 Host (`src/host/service.js`)

Before, `listTrash()` returned only entry/session metadata:

```js
return entries.map(entry => ({
  entryId: entry.entryId,
  sessionId: entry.sessionId,
  title: entry.title ?? '',
  deletedAt: entry.deletedAt,
  sizeBytes: entry.sizeBytes,
  origin: entry.origin ?? 'user',
  parentSessionId: entry.parentSessionId ?? null,
  unreadable: entry.unreadable === true,
}))
```

After, each entry is enriched:

```js
async function projectInfoForEntry(entry) {
  let workspace
  if (typeof entry.workspaceId === 'string' && entry.workspaceId !== '') {
    try { workspace = workspaceById(ctx, entry.workspaceId) } catch {}
  }
  let path = typeof workspace?.path === 'string' ? workspace.path : ''
  const title = typeof workspace?.title === 'string' && workspace.title.trim() !== '' ? workspace.title : ''
  if (path === '') {
    const header = await readHeaderFromEntry(entry.entryId)
    if (typeof header?.cwd === 'string' && header.cwd !== '') path = header.cwd
  }
  if (path !== '') return {
    projectKey: projectKeyForPath(path),
    projectName: title || projectTitleFromPath(path),
    projectPath: path,
  }
  return {
    projectKey: projectKeyWithoutPath(entry.projectDir),
    projectName: projectTitleWithoutPath(entry.projectDir),
    projectPath: '',
  }
}

// listTrash()
return Promise.all(entries.map(async entry => {
  const project = await projectInfoForEntry(entry)
  return { /* existing fields */ ...project, unreadable: entry.unreadable === true }
}))
```

The header is read **only** when the workspace path is unavailable, so a normal
listing performs no extra header I/O. There is no manifest schema change and no
migration. Restore, purge, audit and family logic are untouched.

### 5.2 Client (`src/client.js`)

Before, `apply()` appended families directly:

```js
for (const group of visible) listHost.appendChild(buildFamilyCard(group))
```

After, visible families are bucketed by project:

```js
const UNKNOWN_PROJECT = '\u0000unknown'

function projectOf(root) {
  const key = typeof root.projectKey === 'string' && root.projectKey !== '' ? root.projectKey : UNKNOWN_PROJECT
  const name = typeof root.projectName === 'string' && root.projectName.trim() !== '' ? root.projectName : t('unknownProject')
  const path = typeof root.projectPath === 'string' ? root.projectPath : ''
  return { key, name, path }
}

function buildProjectSections(groups, mode) {
  // Map key -> { ...project, groups, totalSessions, totalBytes, latest, earliest }
  // Sort by the metric in the table above; unknown last.
}

for (const section of buildProjectSections(visible, state.sort)) {
  listHost.appendChild(buildProjectSection(section))
}
```

`buildProjectSection()` creates:

```html
<section class="sesdel-trash-project" aria-label="delete-session">
  <div class="sesdel-trash-project-header">
    <span class="sesdel-trash-project-icon" aria-hidden="true"><svg …/></span>
    <div class="sesdel-trash-project-identity">
      <h3 class="sesdel-trash-project-name" title="delete-session">delete-session</h3>
      <div class="sesdel-trash-project-path" title="D:\Project\afn\delete-session">
        D:\Project\afn\delete-session
      </div>
    </div>
    <span class="sesdel-trash-project-count">3 sessions</span>
  </div>
  <!-- existing family cards -->
</section>
```

Search matching and the summary count also use `projectOf()`, so grouping, search,
and totals share one definition.

### 5.3 Copy (EN / ZH)

| Key | English | Chinese |
| --- | --- | --- |
| Summary | `N projects · M groups · S sessions · B` | `N 个项目 · M 组 · S 个会话 · B` |
| Unknown project | `Unknown project` | `未知项目` |
| Project count | `N session(s)` | `N 个会话` |
| Search placeholder | `Search by title, session ID, or project…` | `按标题、会话 ID 或项目搜索…` |

The summary keeps the shorter form when every family is a single session:
`2 projects · 4 sessions · 1.3 MB`.

### 5.4 Accessibility

- Each project is a `<section>` with `aria-label` equal to the project name.
- The project name is a real `h3` heading.
- The folder icon is decorative and hidden from assistive technology.
- The path and count are text, not tooltips only. Long values are visually truncated
  but expose the full value through `title` and remain searchable.
- Family cards keep their existing accessible labels and actions.

---

## 6. Exact files and line counts

Counts compare each proposed file with its current working-tree version.

| File | Before | Implemented | Added | Removed | Net |
| --- | ---: | ---: | ---: | ---: | ---: |
| `src/client.js` | 1,144 | 1,236 | 102 | 10 | +92 |
| `src/host/service.js` | 901 | 961 | 69 | 9 | +60 |
| **Production total** | **2,045** | **2,197** | **171** | **19** | **+152** |
| `test/unit/client-trash-panel.test.mjs` | 468 | 586 | 120 | 2 | +118 |
| `test/integration/service.test.mjs` | 531 | 564 | 33 | 0 | +33 |
| **Test total** | **999** | **1,150** | **153** | **2** | **+151** |
| **All application files** | **3,044** | **3,347** | **324** | **21** | **+303** |

No helper, client icon test, trash store, manifest schema or runtime file changes.
The prototype's `package.json` is a copy for isolated execution and is not a
proposed change.

The four patch files are the exact proposed diffs:

- `analysis/project-trash-redesign/client.patch` (9 hunks)
- `analysis/project-trash-redesign/service.patch` (3 hunks)
- `analysis/project-trash-redesign/client-test.patch` (3 hunks)
- `analysis/project-trash-redesign/service-test.patch` (1 hunk)

---

## 7. Test design

### Client unit tests (`client-trash-panel.test.mjs`)

Added one end-to-end panel test covering:

- two projects with the same display name but different paths remain separate;
- project name, path, and per-project visible session count;
- family with a subagent nested under the correct project;
- project name and project path search;
- filtering hides empty projects and updates counts;
- newest/oldest/largest ordering for both projects and families inside a project;
- summary shows project, group, session and byte counts;
- heading level and `aria-label` for the project section.

Existing assertions were updated for the new summary and placeholder copy, and the
first panel test now also asserts the unknown fallback ("Unknown project", no path
element) for fixtures without project fields.

### Host integration test (`service.test.mjs`)

Added one test covering:

- one live workspace, a second session whose workspace is absent, and one session
  without a cwd;
- trashed rows return normalized `projectKey`, workspace `projectName` and `projectPath`;
- a workspace that no longer resolves falls back to the moved log cwd and basename;
- a no-cwd entry returns an `unassigned:` key with empty name/path;
- renaming a workspace changes the next listing without moving trash.

### Verification result

Run against the implemented working tree:

```
node --check src/client.js
node --check src/host/service.js
npm run check
npm test

ℹ tests 51
ℹ pass 51
ℹ fail 0
```

The existing suite was 49 tests; this adds 2 tests and updates the copy assertions.

---

## 8. Risks, limits and mitigations

| Risk | Impact | Mitigation / decision |
| --- | --- | --- |
| Workspace title is user-editable | The displayed name can change later | Title is read live; identity uses the stable path, so renaming does not split the group |
| Workspace deleted | Title/path unavailable | Fall back to the moved session header `cwd` |
| Log compressed or unreadable | Header fallback fails | Show the decoded `projectDir` slug when meaningful, else "Unknown project"; never invent a path |
| Extra header reads | Slow listing for many orphan entries | Read only when the workspace path is missing; header read already has failure handling. Can be made sequential if profiling shows a spike |
| Path aliases / junctions / case | Same directory through different spellings could split; Windows casing is normalized | Normalize separators/trailing slash and lowercase Windows paths. Short names or junctions remain separate; acceptable and documented |
| Same basename in different folders | Could look like one project | Key is the full path, and both name and path are shown |
| Long path in the header | Ellipsis hides detail | Full `title` tooltip, path is searchable, count stays visible |
| Taller list | More vertical scrolling on large trash | Sections are compact (one two-line header each). Collapsing is deliberately out of scope |
| Path privacy | A screenshot exposes local paths | Paths are user data already present in the workspace; can be hidden behind a setting later if requested |
| Copy changes | Existing tests and muscle memory | Summary and placeholder are explicit in the proposal and covered by updated tests |

### Alternatives considered

- **Group only by `workspaceId`:** cannot group entries whose workspace was deleted
  or recreated, and adopted orphans have no workspace.
- **Group by `projectDir`:** lossy and ambiguous; two different paths can share a slug.
- **Persist `projectPath` in the manifest:** would require a schema migration, would
  not fix existing entries, and duplicates data the workspace/log already contains.
- **Chosen:** normalized path identity, live workspace title, header fallback.

No restore, purge, audit, family, sorting API, or storage format changes.

---

## 9. Implementation record

The user approved the proposal. The verified prototype was copied over the four
application files listed in section 6, after backing up their previous contents.

- Syntax checks pass for both production files.
- `npm run check` passes.
- `npm test` passes 51/51 with no failures, cancellations or skips.
- The applied files are byte-identical to the verified prototype.
- No manifest, runtime, helper, package or storage file changed.

The live DSH process was not restarted or modified. Reloading the plugin in DSH is
the remaining step if the running application should pick up the new client bundle.
