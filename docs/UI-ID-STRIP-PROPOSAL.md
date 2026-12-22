# Session trash card — ID footer spacing fix

**Status:** approved and implemented in the working tree. Automated checks pass. The live DSH panel was not recaptured because its window was in use; the preview below renders the patched source.
**Baseline:** `06b5b6a` (`main`).
**Review target:** the root session ID strip in the Session trash panel.
**Preview:** [before/after review sheet](../analysis/id-footer-redesign/comparison-2x.png).

## 1. Implemented change

Treat the session ID strip as an intentional **footer band** rather than as trailing text under the main row. Give that footer its own divider, top padding, and line height. Keep the icon, title, date/size, buttons, ID text, DOM, and behavior exactly as they are.

The fix is CSS-only and changes **one production line**.

| Applied implementation | Value |
| --- | --- |
| Production files | **1** — `src/client.js` |
| Production diff | **+1 / −1**, net **0** lines |
| Production file size | **1144 → 1144** lines |
| CSS rule changed | `src/client.js:38`, `.sesdel-trash-idline` |
| Regression assertions | **1** existing file, **+6 / −0** lines |
| Total applied diff | **2 files, +7 / −1**, net **+6** lines |
| DOM / class names / event handlers | **No changes** |
| API, storage, permissions, locale copy | **No changes** |
| Baseline tests | **49/49 pass** |
| Applied patch | **49/49 pass** |

The only visible trade-off is a slightly taller card: **+11px** in the controlled render below. Heights are content-driven, so there is no clipped or fixed-height container.

## 2. What the capture shows

The supplied image is a 562 × 97px light-theme capture of one trashed session titled “hi”.

| Observation in the capture | Pixel measurement |
| --- | --- |
| Separator above the ID | Row `y=67` |
| First ID glyph pixels | Row `y=72` |
| Last ID glyph pixels | Row `y=78` |
| Clear space between separator and ID ink | **4px** |
| Clear space below ID ink to card edge | **≈14px** |
| Difference between the two gaps | **≈10px** |

The ID is aligned to the same left column as the title (the `56px` inset), and the buttons are aligned in the main row. Those parts should stay unchanged. The defect is vertical: the footer has bottom padding but no reserved top space, so its text reads as pressed against the rule above it.

### Divider ownership discrepancy

The attached capture shows a horizontal separator under the main row. The clean checkout at `06b5b6a` declares **no border on `.sesdel-trash-row` or `.sesdel-trash-idline`**; its current CSS is only:

```css
.sesdel-trash-idline{padding:0 12px 10px 56px;}
```

That means the captured rule likely comes from a previous in-memory build, a cached client bundle, or a host override. The static repository alone cannot identify which one. The fix therefore makes the divider an explicit part of the footer rule. After approval, reload the plugin and confirm there is exactly one rule, not two stacked rules from a stale bundle and the new CSS.

The preview models the capture faithfully: current HEAD rules plus the visible separator reproduced at the top of the ID strip. The before render measures the same **4px** top clearance and **14px** bottom clearance as the supplied image.

## 3. Before / after design

### Before

```text
┌─────────────────────────────────────────────────────────────┐
│ [trash]  hi                       [ Restore ]  Delete perm. │
│          12/21/2026, 12:11:52 AM · 34.3 KB                  │
├─────────────────────────────────────────────────────────────┤ ← immediate
│          ID  session-f756c868-3f2b-4bf7-a81b-dda81a4de73b   │
│          ↑ 4px clear above, 14px below                      │
└─────────────────────────────────────────────────────────────┘
```

### After

```text
┌─────────────────────────────────────────────────────────────┐
│ [trash]  hi                       [ Restore ]  Delete perm. │
│          12/21/2026, 12:11:52 AM · 34.3 KB                  │
├─────────────────────────────────────────────────────────────┤ ← owned by footer
│                                                             │
│          ID  session-f756c868-3f2b-4bf7-a81b-dda81a4de73b   │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

The lower band now reads as deliberate secondary information: clearly separated from the action row, but still attached to the card and aligned with its title.

### Exact change in `src/client.js`

All line numbers are for `06b5b6a`.

**Before — line 38:**

```js
      '.sesdel-trash-idline{padding:0 12px 10px 56px;}',
```

**After — line 38:**

```js
      '.sesdel-trash-idline{padding:9px 12px 10px 56px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));line-height:16px;}',
```

Context (lines 37–41 after the change):

```js
      '.sesdel-trash-idline,.sesdel-trash-child-id{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:9px;line-height:14px;}',
      '.sesdel-trash-idline{padding:9px 12px 10px 56px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));line-height:16px;}',
      '.sesdel-trash-child-id{margin-left:17px;}',
      '.sesdel-trash-idline-label,.sesdel-trash-child-id-label{flex:0 0 auto;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#777);}',
      '.sesdel-trash-idline-value,.sesdel-trash-child-id-value{flex:1 1 auto;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10px;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#aaa);white-space:normal;overflow-wrap:anywhere;}',
```

Lines 37, 39, 40, and 41 are unchanged. The root strip inherits the shared flex/baseline structure; its later rule overrides line height and supplies its own spacing and divider. Child ID lines keep their existing `14px` line height and no border.

### Why each declaration belongs there

| Declaration | Purpose |
| --- | --- |
| `padding:9px 12px 10px 56px` | Replaces the old four-value padding. Top `9px` creates room below the rule; right `12px` keeps the right gap. Bottom stays `10px`. Left stays `56px` = `12px` row padding + `32px` icon + `12px` gap, so the ID remains on the title column. |
| `border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22))` | Makes the footer own exactly one separator. It reuses the same token and fallback already used by the child-section separator at line 46, so light/dark theming stays consistent. |
| `line-height:16px` | Gives a `10px` monospace ID enough leading inside its own line. Previously the footer inherited the shared `14px` line height. Font sizes, weight, color, letter spacing, and wrapping stay unchanged. |

### Why this is the logical fix

1. **One owner for the boundaries.** The separator and the spacing it needs live in the same rule. Future changes to footer spacing cannot leave the rule behind.
2. **Padding belongs to the footer.** Unlike margin, it cannot collapse with a sibling, and the space is guaranteed to sit on the footer’s own side of the divider.
3. **Optical balance, not accidental symmetry.** In the controlled render, `9px` of top padding plus the line box’s internal leading produces **14px** of clear space above the glyphs. The `10px` bottom padding leaves **15px** below them. The old gap difference was **10px**; the new difference is **1px**.
4. **Consistent visual language.** The footer divider uses the same semantic border token as the subagent section already in the card. No new color is introduced.
5. **Smallest safe surface.** No DOM or behavior changes are needed because the root ID strip is already a full-width sibling below the main row (`src/client.js:922–934`).

## 4. Measured result

The applied rule was rendered from the actual patched plugin style array in headless Chrome at the same 562px width, light tokens, using the supplied title and ID. The before case was matched to the capture as described in section 2.

| Measurement | Before | After |
| --- | ---: | ---: |
| Clear space: separator → first ID ink | **4px** | **14px** |
| Clear space: last ID ink → card bottom border | **14px** | **15px** |
| Difference between top and bottom clearance | **10px** | **1px** |
| ID line height | 14px | 16px |
| Footer top padding | 0 | 9px |
| Footer bottom padding | 10px | 10px |
| Card height in the controlled render | 82px | 93px (**+11px**) |

![Supplied capture above the patched ID footer render](../analysis/id-footer-redesign/comparison-2x.png)

The top image is the supplied capture, enlarged 2× with no retouching. The lower image is a CSS reconstruction using the applied rule, not a claim of a live post-change capture. Raw outputs are in `analysis/id-footer-redesign/`.

## 5. Deliberately unchanged

- **Main row geometry:** icon size, title/meta typography, row padding, wrap behavior, button sizes, and button order stay the same.
- **ID left alignment:** the `56px` inset is retained exactly. The label and value already share a baseline through the existing `align-items:baseline`.
- **ID content:** the full identifier stays visible and selectable, with the same wrapping for long IDs.
- **Subagent rows:** child tags, sizes, indentation, and shared child ID rules are unaffected.
- **Actions:** Restore, Restore all, Delete permanently, confirmation dialogs, and API calls are untouched.
- **Layout modes:** this is not a new layout system or a redesign of the dialog. It is a local spacing correction on a card component.

## 6. Applied test addition

Inserted after `src/client.js` styles are mounted in the first existing test, `test/unit/client-trash-panel.test.mjs` after line 92. The applied production diff is below as a unified diff.

```diff
--- a/src/client.js
+++ b/src/client.js
@@ -35,7 +35,7 @@
       '.sesdel-trash-row-title{flex:1 1 auto;min-width:0;font-weight:600;font-size:13px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
       '.sesdel-trash-row-meta{line-height:16px;color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
       '.sesdel-trash-idline,.sesdel-trash-child-id{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:9px;line-height:14px;}',
-      '.sesdel-trash-idline{padding:0 12px 10px 56px;}',
+      '.sesdel-trash-idline{padding:9px 12px 10px 56px;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));line-height:16px;}',
       '.sesdel-trash-child-id{margin-left:17px;}',
       '.sesdel-trash-idline-label,.sesdel-trash-child-id-label{flex:0 0 auto;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#777);}',
       '.sesdel-trash-idline-value,.sesdel-trash-child-id-value{flex:1 1 auto;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10px;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#aaa);white-space:normal;overflow-wrap:anywhere;}',
--- a/test/unit/client-trash-panel.test.mjs
+++ b/test/unit/client-trash-panel.test.mjs
@@ -90,6 +90,12 @@
       get(name) { return name === 'locale' ? { getLocale: () => 'en' } : undefined },
       effect(fn) { return fn() },
     })
+    const style = head.children.find(el => el.attributes['data-plugin'] === 'dsh-session-delete-trash')
+    const footerRule = style.textContent.match(/^\.sesdel-trash-idline\{([^}]*)\}/m)?.[1] ?? ''
+    assert.match(footerRule, /(?:^|;)padding:9px 12px 10px 56px(?:;|$)/)
+    assert.match(footerRule, /(?:^|;)border-top:1px solid var\(--dsw-alias-border-l1,/)
+    assert.match(footerRule, /(?:^|;)line-height:16px(?:;|$)/)
+
 
     const workspace = menuRegistrations.find(entry => entry.target === 'workspace')
     workspace.resolve({ workspaceId: 'ws-1' })[0].run()
```

These assertions protect the three intentional properties of the root footer: its spacing, explicit separator, and leading. They do not assert pixels; the visual measurements above are the complementary browser check.

### Exact file accounting

| File | Added | Removed | Net | After approval |
| --- | ---: | ---: | ---: | ---: |
| `src/client.js` | 1 | 1 | 0 | 1144 lines |
| `test/unit/client-trash-panel.test.mjs` | 6 | 0 | +6 | 468 lines |
| **Applied patch total** | **7** | **1** | **+6** | **2 files** |

This documentation file and the preview files under `analysis/id-footer-redesign/` are review artifacts, not part of the application patch.

## 7. Verification and approval

Checked after approval:

- Baseline before editing: `npm test` → **49/49 pass**.
- Applied working-tree diff: `git diff --numstat` confirms **1/1** lines in `src/client.js` and **6/0** in the regression test file; `git diff --check` reports no errors.
- `npm run check` passes.
- `npm test` → **49/49 pass**, including the new footer assertions.
- Headless render from the actual patched `src/client.js` at 562px: ID ink has **14px** clearance above and **15px** below, a **1px** optical difference.

Remaining live check:

- The DSH window was in use and contained the conversation rather than the trash panel, so it was inspected read-only and no Reload, keyboard input, or navigation was sent. When the Session trash panel is next opened with the updated bundle, confirm there is one separator (not a stale duplicate), balanced ID spacing in light/dark themes, and the same layout for family cards and narrow modals.
