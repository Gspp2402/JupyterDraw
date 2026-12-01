# Drawing Editor Upgrades Implementation Plan

> **For agentic workers:** Implement inline, task by task. Each behavior change follows RED-GREEN verification; do not commit.

**Goal:** Resolve the ten drawing-editor upgrade requests while preserving existing notebooks.

**Architecture:** Keep `lib/index.js` as the JupyterLab/UI integration and `lib/drawing.mjs` as the pure geometry/rendering layer. Preserve schema v2 and make redraws and selection transforms incremental where possible.

**Tech Stack:** JavaScript ES modules, Canvas 2D, JupyterLab 4, Node test runner, local Playwright browser.

**Spec:** `docs/superpowers/specs/2026-11-28-drawing-upgrades-design.md`

## Global Constraints

- Preserve notebook schema v2 and old v1 migration.
- Do not add a dependency or change package licensing.
- Preserve existing keyboard shortcuts and accessibility labels.
- Do not add toolbar controls removed by the user; preserve middle-button pan, Ctrl/Cmd + wheel zoom, and existing shortcuts.
- Do not modify the user's pre-existing changes in package/config/docs.

## Review Focus

- A region boundary crossing or touching visible ink must not select a partially enclosed stroke or image; cover with polygon/rectangle tests.
- Resizing flipped, rotated, and single-point content must not create negative sizes or move the fixed anchor; cover transform helper tests.
- DPR/pixel-budget rounding must still produce non-zero canvases at minimum zoom and capped resolution; cover helper boundary tests.
- Erasing across a tile boundary must match erasing in the tile interior; verify through local browser canvas output.
- Undo/redo after delete and erase must restore the exact visible drawing; verify with local browser interactions.

---

### Task 1: Selection and transforms

**Files:** `lib/drawing.mjs`, `lib/index.js`, `style/index.css`, `test/drawing.test.mjs`

**Interfaces:** Extend pure geometry helpers in `drawing.mjs`; keep `transformStrokes` compatible with all existing callers. UI continues storing only v2 strokes.

- [ ] Add failing tests for fully-contained selection, boundary-crossing rejection, image geometry, resize anchors, and mirror behavior.
- [ ] Run the focused Node tests and confirm they fail for the intended assertions.
- [ ] Implement complete-object containment, eight resize handles, anchored transforms that flip when dragged past the opposite anchor, and preserve shortcuts without adding toolbar buttons.
- [ ] Allow the stage to extend during downward transforms and auto-scroll the viewport near the lower edge.
- [ ] Run the focused tests and verify image import remains selected and resizable in the local notebook.

### Task 2: High-zoom raster quality

**Files:** `lib/drawing.mjs`, `lib/index.js`, `test/drawing.test.mjs`

**Interfaces:** Add a pure resolution/budget helper; canvas drawing continues to use logical document coordinates.

- [ ] Add failing tests for backing resolution at 100%, 400%, and the pixel-budget cap.
- [ ] Implement zoom-aware tile backing resolution without exceeding canvas or memory limits.
- [ ] Run focused tests; verify at 400% that canvas backing pixels track displayed CSS pixels on the available browser.

### Task 3: Delete and history redraws

**Files:** `lib/index.js`, `lib/drawing.mjs`, `test/drawing.test.mjs`

**Interfaces:** Keep undo/redo shortcuts and snapshot semantics; add the smallest invalidation helper needed by save, delete, undo, and redo.

- [ ] Add a failing test for affected-region redraw selection and an undo/redo rendering regression based on the reported line loss.
- [ ] Implement targeted invalidation/culling so deleting a small selection does not replay unrelated offscreen content; preserve paint order for overlaps and eraser strokes.
- [ ] Run focused tests and compare repeated delete/undo/redo at 400% in the temporary JupyterLab notebook.

### Task 4: Standard eraser on shapes

**Files:** `lib/drawing.mjs`, `lib/index.js`, `test/drawing.test.mjs`

**Interfaces:** Keep eraser paths in the current v2 model and keep stroke eraser behavior distinct.

- [ ] Add a failing regression test for the eraser/shape behavior shown in `upgrade/5.mp4` and `upgrade/6.mp4`.
- [ ] Correct the smallest shared rendering or path-handling cause while keeping standard erasing reversible.
- [ ] Verify shape erasing and undo/redo at normal zoom and across a tile boundary.

### Task 5: Existing toolbar and final verification

**Files:** `lib/index.js`, `style/index.css`, `README.md` if controls change.

**Interfaces:** Reuse JupyterLab icon exports or original equivalent symbols; do not import Xournal++ GPL assets.

- [ ] Preserve the toolbar as defined by the source, use the bundled Xournal++ Lucide-light icons with ISC attribution, and do not add pan/history/zoom/flip buttons.
- [ ] Run `npm test`, `npm run build`, and the local browser acceptance pass for all ten requests.
- [ ] Review the final diff without reverting any pre-existing user changes.