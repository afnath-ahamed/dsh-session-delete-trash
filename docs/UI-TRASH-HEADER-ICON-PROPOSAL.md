# Proposal — restore the trash header icon and make the header logical

**Status: proposal only. No source file has been edited.**
Plugin `dsh-session-delete-trash` @ `0.4.8`, workspace `D:\Project\afn\DSH\dsh-session-delete-trash`.

---

## 0. The picture

![Before: the trash page header is a bare title. After: a branded icon tile sits beside the title, aligned with the title text and the Empty trash… button.](img/trash-header-icon-before-after.png)

---

## 1. Answer first — what is the actual issue

You reported "the icon is missing here". **You are right, and the cause is not a broken image.** The trash *page header* was never given an icon at all. It is built from a heading and nothing else:

```js
// src/client/trash-panel.js L457–476
function createTrashPageHost() {
  ...
  const heading = document.createElement('h2')
  heading.className = 'sesdel-trash-title'
  heading.textContent = t('trashTitle')      // <-- text only, no glyph
  head.appendChild(heading)                  // <-- head = [ heading, actions ]
```

I rendered that exact markup with the plugin's own `styles.css` in headless Chrome and counted the SVG elements inside the header:

| Measured in DOM | Value |
|---|---|
| `h2.sesdel-trash-title` children | **1 text node, 0 elements** |
| SVG elements inside `.sesdel-trash-pagehead` | **0** |
| Icon tile / glyph container in header | **does not exist** |

So the header has **zero** icon nodes. This is not a rendering bug, a CSP block, a missing asset, or a theme problem — there is simply no element to draw.

### Why it *feels* like the icon went missing

Three things combine, and only together do they read as "something is broken":

1. **The page is reachable from a row that *does* have a bin icon.** The sidebar row is drawn by the host using `TrashPanelIcon` (`src/client/index.js` L136–150 ← `ICONS.trashPanel`, `src/client/icons.js` L34–40). The eye follows the bin in the sidebar, clicks it, and lands on a page whose header has no bin. The identity is dropped at the exact moment it matters.
2. **The header is text-only while every sibling element around it is not.** "Empty trash…" is a filled red button on the right; the left side is a lone 17px word. The header reads as an unfinished region rather than a deliberate one.
3. **The two sub-lines start at the same x as the title and are visually louder.** Summary and hint (`12px`, secondary) sit directly under a `17px` bold title with no icon to anchor the block, so the eye has no first fixation point and the header looks bottom-heavy.

That is the *whole* issue. The header is not broken — it is **under-designed**, and the missing icon is the visible symptom of it.

---

## 2. Answer second — why it is not "professional and logical"

Judged against the rest of the page, the header breaks four conventions the plugin already follows elsewhere in the same file:

| # | Convention already used in the plugin | Header today | Why it matters |
|---|---|---|---|
| 1 | **Icon + label is the house pattern.** Every one of the four page surfaces pairs a glyph with its meaning: sidebar row (`trashPanel`), row icon (`trashRow`), empty state (`trashEmpty`), project (`project`). | Header is the **only** icon-less surface (4 of 5 have one) | Inconsistent by the plugin's own standard, not by taste |
| 2 | **The header exists to identify the destination.** Restore-from-trash is a high-trust, destructive neighbourhood; the user must be certain *which* page they are on. | A text label alone carries the identity | High-risk screens should be the *most* strongly identified, not the least |
| 3 | **The title area should have the same left inset as the content below it.** The header's whole job is to align the top of the column. | Title starts at x = **24px**, summary starts at x = **24px** — aligned only *because* no icon is present | The moment an icon is added naively, this alignment breaks (see §3) |
| 4 | **A page header may be worth distinguishing from a section heading.** `.sesdel-trash-title` (`styles.css` L9) is a generic `16px/600` text rule shared with dialogs. | The page header reuses it and relies on one override at L6 | Sharing a dialog-heading class with a full page is why the header has no identity styling to extend |

**The logical framing:** a page whose sidebar entry is "bin" but whose header is "Session trash, no bin" forces the user to re-derive the context. A professional header states the identity **once, strongly, at the top-left**, and this page currently does not.

> Note: the icon *is* present in the sidebar (`docs/trash.png`, the shipped demo capture, shows the bin in the left rail). Nothing regressed. The page header was never built with one — it was simply never finished to the same standard as the rest of the screen.

---

## 3. The trap — do not just "add an icon"

This is the part that decides *how* it must be fixed rather than *whether*. Two naive fixes both look correct in a screenshot and are quietly wrong:

**Trap A — append the glyph into the `h2`.**
```js
heading.appendChild(domGlyph(ICONS.trashPanel))   // WRONG
```
The `h2` is `flex: 1 1 auto` at `styles.css` L6. The glyph becomes an inline child of a text heading, so the accessible name of the heading silently becomes "Session trash" *plus* an SVG, the baseline shifts, and the heading's `textContent` — which `tests/unit/client-trash-panel.test.mjs` L269 asserts is exactly `'Session trash'` — changes shape.

**Trap B — insert a sibling before the `h2` in the pagehead.**
```js
head.insertBefore(tile, heading)   // WRONG
```
`.sesdel-trash-pagehead` is `display:flex` with `gap:12px` (L5). A third child inserts a **12px gap** and the `h2` keeps `flex:1 1 auto`, so the title drifts right by `28 + 12 = 40px` while summary/hint stay at `24px`. The header column visibly detaches from the body — exactly the misalignment the current design accidentally avoids.

**The correct shape:** wrap the icon and the title in **one** flex group that becomes the flex child, and let the body keep its own inset. Confirmed by measurement (§5): title text lands at `x = 62px`, tile at `x = 24px`, summary at `x = 24px`, no drift.

---

## 4. Proposed change — file, lines, and line counts

**Total: 2 source files, 1 test file, 3 named edits, `src/` goes 4 lines out → 23 lines in (+19 net).** No new files in `src/`. No behaviour, data, API, route, host, or locale change. Nothing is deleted.

### 4.1 `src/client/trash-panel.js` — **+14 / −2 (= +12 net)**

| Region | Lines − | Lines + | Change |
|---|---|---|---|
| L457–465, inside `createTrashPageHost()` | 2 | 12 | Replace the bare `head.appendChild(heading)` with a `heading` wrapper group that holds the icon tile **and** the `h2`. `t('trashTitle')` and the `h2` element itself are untouched. |
| L464 (adjacent) | 0 | 2 | Reference the already-imported `ICONS` and `domGlyph` (L1, L28, L171, L325 all already do this) to draw `ICONS.trashPanel` — **reusing the identical sidebar glyph**, so the page and the row that opened it finally match. |

Exact proposal (13 lines replacing 2):

```js
const headingGroup = document.createElement('div')
headingGroup.className = 'sesdel-trash-heading'
const tile = document.createElement('span')
tile.className = 'sesdel-trash-titletile'
tile.setAttribute('aria-hidden', 'true')
tile.appendChild(domGlyph(ICONS.trashPanel))
const heading = document.createElement('h2')
heading.className = 'sesdel-trash-title'
heading.textContent = t('trashTitle')
headingGroup.appendChild(tile)
headingGroup.appendChild(heading)
head.appendChild(headingGroup)
```

*Reuse, not new art:* `ICONS.trashPanel` already exists (`icons.js` L34–40) and is already the sidebar glyph. No new icon path is introduced.

### 4.2 `src/client/styles.css` — **+9 / −2 (= +7 net)**

| Region | Lines − | Lines + | Change |
|---|---|---|---|
| L6 | 1 | 1 | `flex: 1 1 auto` → `flex: 0 1 auto` on `.sesdel-trash-pagehead .sesdel-trash-title`, so the **group** owns the free space, not the heading. |
| after L7 | 0 | 7 | Three new rules: `.sesdel-trash-heading` (flex row, `gap:10px`, `align-items:center`, `flex:1 1 auto`, `min-width:0`), `.sesdel-trash-titletile` (28×28, `border-radius:8px`, `flex:0 0 28px`, centred), and the tile's brand colour using the **already-used** `--dsw-alias-brand-primary` token (present at L68/73/79) — no colour is invented. |

Proposed rules:

```css
.sesdel-trash-heading{display:flex;align-items:center;gap:10px;flex:1 1 auto;min-width:0;margin:0;}
.sesdel-trash-titletile{flex:0 0 28px;width:28px;height:28px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-brand-primary-ghost,rgba(47,111,237,.16));color:var(--dsw-alias-brand-primary,#2f6fed);}
```

> Sizing rationale: `28px` tile + `10px` gap lands the title at `62px`, which keeps the icon optically centred against the `24px` line-height title **and** the `30px` "Empty trash…" button (`20px` vs `21px` top edge — a 1px difference, measured in §5).

### 4.3 `tests/unit/client-trash-panel.test.mjs` — **+4 / 0**

| Region | Lines − | Lines + | Change |
|---|---|---|---|
| after L269 | 0 | 4 | Guard the fix so it cannot silently regress: assert `.sesdel-trash-heading` exists, that it contains exactly one `svg`, that the `svg` is `aria-hidden="true"`, and that the `h2` text is still exactly `'Session trash'`. |

The existing assertion at L269 (`byClass(body,'sesdel-trash-title')[0]._text === 'Session trash'`) **keeps passing unchanged** — the fix deliberately does not touch the `h2`'s text.

### 4.4 Reconciliation

| File | − | + | Net |
|---|---|---|---|
| `src/client/trash-panel.js` | 2 | 14 | **+12** |
| `src/client/styles.css` | 2 | 9 | **+7** |
| `src/client/icons.js` | 0 | 0 | 0 (reused) |
| `src/client/index.js` | 0 | 0 | 0 |
| **src total** | **4** | **23** | **+19** |
| `tests/unit/client-trash-panel.test.mjs` | 0 | 4 | +4 |

Not touched: `src/host/*`, `src/client/api.js`, `model.js`, `format.js`, `locale.js`, `dialogs.js`, `delete-dialog.js`, `services.js`, `index.js`, `package.json`, `cordis.patch.yml`. All 24 locale strings and every translation stay as they are.

---

## 5. Measured proof (headless Chrome 161, real `styles.css`)

| Element | Before | After | Verdict |
|---|---|---|---|
| SVG nodes in page header | **0** | **1** | issue fixed |
| Tile / icon | absent | `x=24, y=21, 28×28` | aligned to page inset |
| Title text | `x=24, y=23` | `x=62, y=23` | unchanged vertically |
| Summary line | `x=24` | `x=24` | **column still aligned** |
| Hint line | `x=24` | `x=24` | **column still aligned** |
| "Empty trash…" | `x=1275.6, y=20` | `x=1275.6, y=20` | **pixel-identical** |
| Header height | 30px | 30px | **no layout shift** |

The only pixels that move are the title text (shifted right by the tile + gap) and the new tile itself. No body content moves; the header row does not grow.

---

## 6. What the user gets

- The page header finally carries the **same bin** as the sidebar row that opens it — identity is stated once, strongly, top-left.
- The header becomes the **fifth** surface following the icon+label rule instead of the exception.
- The destructive red action stays where it is; the header now has a proper left-hand anchor to balance it.
- Zero risk to delete/restore/purge: no host code, no API, no route, no locale touched.

---

## 7. Optional follow-ups (NOT in this change — say yes/no)

| # | Idea | Cost | Why I am holding it back |
|---|---|---|---|
| A | Make the summary line read as data (`tabular-nums`, slightly stronger weight) so "3 projects · 3 sessions · 72.1 KB" stops competing with the hint sentence | ~2 CSS lines | Cosmetic; wants your eye on it first |
| B | Trim the hint to one sentence or move it behind an ⓘ tooltip | ~3 lines + 1 locale | Changes copy that is translated in **both** `en` and `zh` |
| C | Rename `.sesdel-trash-title` on the page to a page-specific class so it stops sharing a dialog rule | ~4 lines | Safe but touches the test at L269 for no visual gain |

---

## 8. Approval

Approve **§4.1 + §4.2 + §4.3** and I will make exactly those three edits, run `npm run build`, `npm run test:regression` and `vitest run`, and capture a real screenshot of the shipped header to confirm the measurements above hold in the built bundle.

Nothing in this repository has been modified by this report. The two `.tmp-*.png` / `.tmp-*.cjs` files used for measurement are scratch only and will be removed on approval.
