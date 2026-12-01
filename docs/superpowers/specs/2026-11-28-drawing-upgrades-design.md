# Drawing Editor Upgrades

## Intent

Bring the Jupyter Draw editing experience closer to the Xournal++ behaviors shown in `upgrade/`, especially for selection, transforms, erasing, and high-zoom work.

## Goals

- Keep selected content visible while moving it down the expandable sheet.
- Import images as selected objects and provide predictable resize, rotate, and mirror controls.
- Select only objects fully enclosed by the selection region, including their visible stroke width.
- Keep drawing crisp at 400% and make delete/undo/redo redraws responsive and complete.
- Match the demonstrated standard-eraser behavior on shapes.
- Use the Xournal++ Lucide-light icons with their ISC notice; avoid the GPL and CC-BY-SA icon sets.
- Do not add toolbar controls that the user removed; keep pan on the middle mouse button, zoom on Ctrl/Cmd + wheel, and mirror on selection handles/shortcuts.

## Non-goals

- Replacing the Canvas renderer or changing the notebook metadata schema.
- Changing the existing drawing coordinate system, image MIME support, or preview storage format.
- Re-licensing the project as part of a UI change.

## Constraints

- Preserve schema v2 drawings and existing keyboard shortcuts.
- Keep A4 logical width, pointer/touch input, undo history, and JupyterLab integration.
- Retain validation and serialization for embedded images.
- Avoid adding dependencies; use the bundled Xournal++ Lucide-light SVGs and retain their ISC attribution.

## Approaches

- **Retain Canvas and schema v2 (selected):** fix geometry, interaction, and targeted redraws at the existing boundaries. This minimizes notebook compatibility risk and keeps the existing renderer.
- **Replace the drawing engine with Xournal++ internals or another editor:** could improve behavioral parity, but requires a renderer/data migration and introduces substantial licensing and integration risk; it is disproportionate for these defects.

## Design Decisions

- Resizing uses explicit edge and corner handles with the opposite edge/corner as anchor; dragging past that anchor flips the selection, and rotation remains separate. Keep existing shortcuts.
- Freeform and rectangular selection require the complete visible object to lie inside the region.
- The sheet may grow during a downward transform, and the viewport follows the active drag near its lower edge.
- Canvas backing resolution follows zoom within a bounded pixel budget so the 400% view does not stretch a 2x bitmap across 4x geometry.
- Standard erasing remains reversible and must erase the visible portions of shapes; undo/redo must repaint the same result as a fresh render.
- Only Xournal++'s Lucide-light SVGs are included; their ISC attribution is in `LICENSES/LUCIDE-ISC.txt`. Do not include GPL-3+ color icons or CC-BY-SA geometry icons.

## Acceptance

Focused unit tests cover selection containment, transforms, mirroring, zoom resolution, erasing, and history helpers. A local JupyterLab browser pass covers image import/resize, downward auto-scroll, 400% drawing/deletion, and undo/redo. `npm test` and the JupyterLab extension build must pass.