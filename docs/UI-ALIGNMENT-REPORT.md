# UI alignment review - session trash family card

**Status:** proposal only. No source file has been changed.
**Review target:** the family card in the Session trash panel, plus the circled `1 SUBAGENT` chip.
**Baseline:** `9be546d` (HEAD).
**Evidence:** current code, the attached 577x160 capture, a headless-Chrome render of the before/after preview, and the full test suite.

---

## 0. Short version

| Item | Value |
| --- | --- |
| Files changed by the core fix | **1** - `src/client.js` |
| Lines changed | **+15 / -16** (net **-1**) |
| File size | **1145 -> 1144 lines** |
| Line range | `src/client.js` **32-53 -> 32-52** |
| DOM changes | **0** |
| CSS class-name changes | **0** |
| Test-file changes | **0** |
| Baseline test result | **49/49 pass** |
| Test result with the proposed CSS applied to a copy | **49/49 pass** |
| Chip-vs-title baseline offset (rendered) | **2px -> 0px** |

The core fix is CSS-only. It changes how the existing elements are measured and aligned, not what they are.

A visual preview is generated at `analysis/preview/index.html` (open it in a browser to compare before and after side by side). The `analysis/` folder is scratch output and is not part of the patch.

---

## 1. What the capture shows

The circled chip is the subagent count on the family root row. Measured on the capture:

| Observation | Value | Why |
| --- | --- | --- |
| Chip box height | **19px** | inherits `line-height:17px` from the row info and adds `1px` top + `1px` bottom padding |
| Title line box | **17px** | `.sesdel-trash-row-info` line 34 |
| Chip font size | **10px** | line 43 |
| Child chip font size | **9px** | line 49 |
| Root chip minimum width | **76px** | line 43 |
| Child chip width | **64px** | line 49 |
| Action grid width | **234px** (88 + 6 + 140) | line 40 |

The chip is taller than the line it lives in and its text is vertically centered, not baseline aligned. The 10px uppercase text therefore sits at a different baseline than the 13px title next to it. The eye reads this as "the badge is floating", which is what the purple circle marks.

Measured in a headless-Chrome render of the exact before/after CSS: the chip text baseline is **2px above** the title baseline before the fix (chip ink ends at y=270, title baseline about y=272) and **exactly on** the title baseline after the fix (both at y=271).

The same chip and the child `SUBAGENT` chip also use different metrics (10px vs 9px font, 76px vs 64px width, `1px 7px` vs `1px 0` padding, two different amber backgrounds). They are the same kind of information but do not look like one system.

> Note: the capture shows the chip trailing the title. At HEAD, commit `6259ab5` already pushes it to the right edge of the info column. The vertical and width problems below still exist at HEAD. If the capture comes from an older installed build, the patch also covers that case.

---

## 2. Problems found

Severity: **P1** = layout breaks, **P2** = visible misalignment, **P3** = consistency / maintainability.

### P1 - the row collapses at the modal minimum width

`.sesdel-trash-row-actions` is a fixed `88px 140px` grid (line 40). Together with the icon and gaps it takes **234 + 32 + 24 = 290px** of the row.

At the modal's `min-width:360px` (line 18), the info column gets:

- **44px** if the modal is content-box (`360 - 2 border - 24 row padding - 32 icon - 24 gaps - 234 actions`)
- **2px** if DSH applies a global `box-sizing:border-box`

The chip alone has `min-width:76px`, so it overflows into the Restore button. This is not a cosmetic issue; the card cannot render correctly at the width the modal itself allows.

### P2 - the chip is not baseline aligned (the circled problem)

`.sesdel-trash-titleline` uses `align-items:center` (line 42). The chip is a 19px box centered in a 17px line, and its 10px text is centered inside its own 17px line box. The result is a baseline that is roughly 2px higher than the title's baseline. Uppercase text has no descender, which makes the offset look larger than it is.

The child row has the same pattern: `align-items:center` (line 46), with a 9px tag whose text is centered in a 17px line.

### P3 - the two amber chips are not one system

| Property | Root chip (line 43) | Child chip (line 49) |
| --- | --- | --- |
| Font size | 10px | 9px |
| Letter spacing | `.04em` | `.05em` |
| Width | `min-width:76px` | `width:64px` |
| Padding | `1px 7px` | `1px 0` |
| Background | `rgba(245,158,11,.14)` | `rgba(245,158,11,.12)` |
| Color | `#f59e0b` | `#f59e0b` |
| Text alignment | `text-align:center` | `text-align:center` |

Same role, two definitions. Any future change has to be made twice.

### P3 - fixed English button widths

`grid-template-columns:88px 140px` (line 40) plus `white-space:nowrap` and no overflow handling (line 41) means:

- `Restore all` has about 76px of usable text width in an 88px cell. It barely fits.
- A longer translation, a larger system font, or browser zoom clips the label with no ellipsis.
- `Delete permanently` gets 140px even when its label is shorter.

### P3 - two ID type scales and conflicting wrapping

| Rule | Root (lines 37-39) | Child (lines 51-53) |
| --- | --- | --- |
| Line font size | 10px | 9px |
| Value font size | 11px | 10px |
| Gap | 6px | 4px |
| Container white-space | `nowrap` | `nowrap` |
| Value white-space | `normal` | `normal` |

The container says "never wrap" while the value says "wrap anywhere". The label stays on the first line and the value can wrap under itself. Root and child IDs are the same kind of data but render at different sizes.

---

## 3. Design principles for the fix

1. **Baseline, not center, for text chips.** A chip that sits next to text should share the text baseline.
2. **One chip token.** Root count and child tag use the same height, font, padding, radius and color tokens.
3. **Content-sized actions, wrapping row.** Buttons size to their label; when the row is narrow, actions move to a second line instead of squeezing the title.
4. **One ID scale.** Root and child ID strips share one set of rules.
5. **Use DSH tokens with fallbacks.** The plugin already uses `--dsw-alias-*`; the amber and red values should use them too.

---

## 4. Before / after code design

All line numbers are in `src/client.js` at HEAD.

Rules are grouped by concern for readability. The actual patch keeps the original file order, so only the `STYLE` block between lines 32 and 53 changes.

### 4.1 Root row and info

**Before (lines 32-36, 42-43):**

```css
.sesdel-trash-row{display:flex;align-items:center;gap:12px;padding:10px 12px;}
.sesdel-trash-row-info{flex:1 1 auto;min-width:0;font-size:12px;line-height:17px;}
.sesdel-trash-row-title{flex:1 1 auto;min-width:0;font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sesdel-trash-row-meta{color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sesdel-trash-titleline{display:flex;align-items:center;gap:8px;min-width:0;}
.sesdel-trash-family-count{flex:0 0 auto;min-width:76px;box-sizing:border-box;text-align:center;font-size:10px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;border-radius:999px;padding:1px 7px;background:rgba(245,158,11,.14);color:#f59e0b;white-space:nowrap;}
```

**After:**

```css
.sesdel-trash-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 12px;}
.sesdel-trash-row-info{flex:1 1 180px;min-width:0;font-size:12px;line-height:17px;}
.sesdel-trash-row-title{flex:1 1 auto;min-width:0;font-weight:600;font-size:13px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sesdel-trash-row-meta{line-height:16px;color:var(--dsw-alias-label-secondary,#666);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sesdel-trash-titleline{display:flex;align-items:baseline;gap:8px;min-width:0;}
.sesdel-trash-family-count{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:64px;height:16px;padding:0 7px;border-radius:999px;font-size:9px;line-height:16px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;background:var(--dsw-alias-state-warn-tertiary,rgba(245,158,11,.14));color:var(--dsw-alias-state-warn-primary,#f59e0b);}
```

What each change does:

| Line | Change | Reason |
| --- | --- | --- |
| 32 | `flex-wrap:wrap`, `gap:8px 12px` | lets the action block move to a second line on narrow rows |
| 34 | `flex:1 1 180px` | keeps a readable minimum for the title before actions wrap |
| 35 | `line-height:18px` | gives the 16px chip room inside the title line |
| 36 | `line-height:16px` | keeps the info block at 18 + 16 = 34px, same total height as before |
| 42 | `align-items:baseline` | puts chip text on the title baseline |
| 43 | 16px box, 9px font, 16px line-height, shared tokens | one chip token, no inherited 17px line box |

### 4.2 Child row

**Before (lines 46, 49):**

```css
.sesdel-trash-child{display:flex;align-items:center;gap:7px;min-width:0;font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary,#999);}
.sesdel-trash-child-tag{flex:0 0 64px;width:64px;box-sizing:border-box;text-align:center;white-space:nowrap;overflow:hidden;font-size:9px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;border-radius:999px;padding:1px 0;background:rgba(245,158,11,.12);color:#f59e0b;}
```

**After:**

```css
.sesdel-trash-child{display:flex;align-items:baseline;gap:7px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#999);}
.sesdel-trash-child-tag{flex:0 0 64px;width:64px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:16px;padding:0;border-radius:999px;font-size:9px;line-height:16px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;overflow:hidden;background:var(--dsw-alias-state-warn-tertiary,rgba(245,158,11,.12));color:var(--dsw-alias-state-warn-primary,#f59e0b);}
```

The branch glyph, title, tag and size now share one baseline. The tag keeps its fixed 64px column, so the size column does not move.

### 4.3 Actions

**Before (lines 40-41):**

```css
.sesdel-trash-row-actions{display:grid;grid-template-columns:88px 140px;gap:6px;flex:0 0 auto;}
.sesdel-trash-row-actions .sesdel-trash-btn{box-sizing:border-box;min-width:0;width:100%;padding:0 6px;white-space:nowrap;}
```

**After:**

```css
.sesdel-trash-row-actions{display:grid;grid-template-columns:max-content max-content;justify-content:end;gap:6px;flex:0 0 auto;margin-left:auto;}
.sesdel-trash-row-actions .sesdel-trash-btn{box-sizing:border-box;min-width:88px;width:auto;padding:0 14px;white-space:nowrap;}
```

- `max-content` columns size to the longest label, so no label is clipped in any language.
- `margin-left:auto` keeps the actions right-aligned both on the first line and after wrapping.
- `min-width:88px` keeps the two buttons visually balanced when a label is short.

At the 360px modal minimum, the row now wraps: icon + info on line 1 (info gets the full remaining width), actions on line 2. The chip can no longer overlap a button.

### 4.4 ID strips

**Before (lines 37-39 and 51-53):**

```css
.sesdel-trash-idline{display:flex;align-items:baseline;gap:6px;min-width:0;padding:0 12px 10px 56px;font-size:10px;line-height:15px;white-space:nowrap;}
.sesdel-trash-idline-label{flex:0 0 auto;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#777);}
.sesdel-trash-idline-value{flex:0 1 auto;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:11px;letter-spacing:.02em;color:var(--dsw-alias-label-primary,#bbb);white-space:normal;overflow-wrap:anywhere;}
.sesdel-trash-child-id{display:flex;align-items:baseline;gap:4px;min-width:0;font-size:9px;line-height:14px;white-space:nowrap;}
.sesdel-trash-child-id-label{flex:0 0 auto;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#777);}
.sesdel-trash-child-id-value{flex:0 1 auto;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10px;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#aaa);white-space:normal;overflow-wrap:anywhere;}
```

**After (5 shared rules replace 6 rules):**

```css
.sesdel-trash-idline,.sesdel-trash-child-id{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:9px;line-height:14px;}
.sesdel-trash-idline{padding:0 12px 10px 56px;}
.sesdel-trash-child-id{margin-left:17px;}
.sesdel-trash-idline-label,.sesdel-trash-child-id-label{flex:0 0 auto;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#777);}
.sesdel-trash-idline-value,.sesdel-trash-child-id-value{flex:1 1 auto;min-width:0;font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;font-size:10px;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#aaa);white-space:normal;overflow-wrap:anywhere;}
```

The `nowrap` conflict is gone: only the value controls wrapping, and `overflow-wrap:anywhere` keeps long IDs inside the card. `flex:1 1 auto` gives the value the exact remaining width, so wrapped lines start at the value column.

---

## 5. Exact patch size

The whole core change is one contiguous block in the `STYLE` array.

| Metric | Value |
| --- | --- |
| Original block | `src/client.js` lines 32-53 (22 rules) |
| Proposed block | `src/client.js` lines 32-52 (21 rules) |
| Added | 15 lines |
| Removed | 16 lines |
| Net | -1 line |
| File total | 1145 -> 1144 |
| Files touched | 1 |

Rule-level breakdown:

| Group | Rules before | Rules after |
| --- | --- | --- |
| Row / info / title / meta | 4 | 4 |
| Title line + count chip | 2 | 2 |
| Child row + tag | 2 | 2 |
| Actions | 2 | 2 |
| ID strips | 6 | 5 |
| Unchanged in the block | 6 | 6 |

---

## 6. What does not change

- DOM structure and element order.
- Every CSS class name used by the code and tests.
- English and Chinese strings.
- Button labels and confirmation flows.
- The child tag and size columns' 64px / 62px widths.
- Behavior of search, filters, sort, restore and purge.

---

## 7. Verification

Already done:

- Baseline suite on HEAD: **49/49 pass** (`node --test "test/**/*.test.mjs"`).
- The proposed CSS block was applied to a temporary copy of the repo: **49/49 pass**.
- The proposed block is syntactically balanced: 21 rules, 21 `{` / 21 `}`, 16 `(` / 16 `)`, no stray single quote.
- The exact before/after CSS was rendered in headless Chrome at a narrow (400px) and a wide (640px) viewport:
  - before: the chip overlaps the Restore button at 400px, the title is clipped to nothing, and the chip baseline is 2px above the title;
  - after: actions wrap to a second line, the title and meta stay readable, and the chip baseline matches the title.

Still needed after approval (manual, in the running app):

1. Open Session trash at a wide window (>= 560px modal) and a narrow one (360px).
2. Check English and Chinese.
3. Check a family with 1 child and one with 8+ children.
4. Check a very long title and a long session ID.
5. Confirm the count chip and child tag share a baseline and height.
6. Confirm actions wrap to a second line instead of overlapping at 360px.

---

## 8. Optional follow-ups (not in the core patch)

These are separate decisions. Each can be approved independently.

| # | Change | File / lines | Delta | Benefit | Risk |
| --- | --- | --- | --- | --- | --- |
| A | Compact deletion date (`Dec 20, 11:01 AM` instead of `12/20/2026, 11:01:08 AM`) | `src/client.js` 254-260 | +4 / -1 | frees ~70px on the meta line, stops truncation at max modal width | low; tests only assert the size part |
| B | Remove the per-child `SUBAGENT` tag (every child of a family is a subagent; the root already says "N subagents") | `src/client.js` 956-958, 964 and CSS 49; tests 322, 395 | about -5 source lines, -2 test lines | +71px for child titles, less repetition | product decision; loses the explicit role label |
| C | Name the depth constants (`CHILD_INDENT_STEP = 14`, `CHILD_BRANCH_GAP = 17`) | `src/client.js` 947, 972 | +2 / -2 | removes duplicated magic numbers | none; no behavior change |
| D | Add `aria-labelledby` / `aria-describedby` to the dialog | `src/client.js` 406-418 | +4 | better screen-reader announcement | low |
| E | Fix the test script for Node 24: `node --test "test/**/*.test.mjs"` | `package.json` 40 | 1 line | `npm test` currently fails with `MODULE_NOT_FOUND` because Node 24 treats the directory arguments as modules | none |

---

## 9. Approval

Reply with one of:

- **`approve core`** - apply only the CSS change in section 4 (+15 / -16, one file), rerun the suite, and show the final diff.
- **`approve core + A`** (or `+ A, E`) - apply the core change plus the listed optional items.
- **`change <item>`** - tell me what to redesign and I will update this report before touching the code.

No file will be modified until you approve.
