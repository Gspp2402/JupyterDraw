# Architecture — JupyterDraw (stato corrente)

## Stack tecnologico
- **Runtime:** JupyterLab 4.6 / Notebook 7 (estensione frontend)
- **Linguaggio:** JavaScript (ES modules), CSS
- **Build:** `jupyter labextension build`, output in `jupyter_draw/labextension/`
- **Dipendenze runtime:** `@jupyterlab/application`, `@jupyterlab/apputils`, `@jupyterlab/notebook`, `@jupyterlab/ui-components`, `@lumino/widgets`
- **Test:** `node --test` su `test/*.test.mjs` (assert/strict)
- **Strumenti:** `scripts/clean-images.mjs` (pulizia immagini non referenziate)

## Moduli e comunità (da graphify-out/GRAPH_REPORT.md)
121 nodi, 303 archi, 13 comunità. Nessun ciclo di import.

| Comunità | Nodi chiave | File |
|---|---|---|
| Package Config | package.json, dipendenze | package.json |
| Drawing Geometry | drawStroke, getContentBounds, selectStrokes, transformStrokes, eraseStrokes, duplicateSelectedStrokes, compactStrokes, normalizeDrawing, createShapePoints, linearizeSpline, zoomScrollPosition, getHistoryShortcut, getClipboardShortcut | lib/drawing.mjs |
| Clean Images Script | findUnusedImages, cleanupUnusedImages, referencesImage, walk | scripts/clean-images.mjs |
| Editor Export & Save | renderPng, createSvg, saveDrawing, saveDrawingImage, insertDrawing, plugin | lib/index.js |
| Editor Core | createEditor, setZoom, updateZoom, ensureHeight, documentPoint, pushSamples, selectTool | lib/index.js |
| Selection & Index | save, indexStroke, rebuildIndex, applySelectionColor, applySelectionProperty, updateSelectedStrokes, compactStrokes | lib/index.js + lib/drawing.mjs |
| Spline & History | remember, undoStack/redoStack, finishSpline, saveShortcut, updateHistoryButtons, getHistoryShortcut, getClipboardShortcut | lib/index.js + lib/drawing.mjs |
| Tile Rendering | renderTile, renderVisible, createTile, updateStageSize, createShapePoints | lib/index.js + lib/drawing.mjs |
| Save State & Preview | flushPreview, onSaveState, onPathChanged, disconnectSaveState, resaveNotebook, removeShortcut | lib/index.js |

## God node
`createEditor()` (52 archi) — ponte tra Editor Core e tutte le altre comunità. Gestisce: toolbar, eventi pointer, selezione, trasformazioni, history, clipboard, salvataggio, chiusura editor.

## Data flow (tipico)
1. Utente clicca "Inserisci cella Draw" → `insertDrawing()` crea cella markdown con metadati `jupyter_draw` (version 2, width A4, strokes: [])
2. `createEditor(cell, panel, contents)` costruisce l'editor DOM (toolbar + viewport + stage con tiles canvas)
3. Eventi pointer → `pushSamples` / `finish` → `remember()` (undo) → `save()` (metadata + deferred save preview PNG/SVG)
4. Salvataggio: `saveDrawing()` scrive immagine in `Images/`, aggiorna metadati e attachment del notebook
5. Riapertura: `normalizeDrawing()` migra/normalizza i metadati salvati

## Zone di impatto per i 12 punti di upgrade.md

| # | Punto (upgrade.md) | Zona di impatto principale | File coinvolti |
|---|---|---|---|
| 1 | Selezione imprecisa a zoom alti | Selection & Index (`selectStrokes`, `getContentBounds`, `pointWidth`) | lib/drawing.mjs, lib/index.js |
| 2 | Spostare selezione sotto il limite sposta l'inquadratura | Editor Core (`ensureHeight`, `setZoom`, `pan` tool) | lib/index.js |
| 3 | Importazione immagini con selezione e ridimensionamento | Editor Export & Save (`saveDrawingImage`, `insertDrawing`) + nuova UI | lib/index.js, style/index.css |
| 4 | Specchiamento selezione (xournal++) | Selection & Index (`transformStrokes`, `duplicateSelectedStrokes`) | lib/drawing.mjs, lib/index.js |
| 5 | Tasto "Scorri" inutile | UI toolbar (rimozione bottone `pan`) | lib/index.js, style/index.css |
| 6 | Tasti annulla/ripeti inutili (gestiti da tastiera) | UI toolbar (rimozione bottoni undo/redo) | lib/index.js, style/index.css |
| 7 | Ctrl+X non funziona sulle selezioni | Spline & History (`saveShortcut`, clipboard) | lib/index.js, lib/drawing.mjs |
| 8 | Ctrl+A seleziona tutto; tasto cancella tutto rimovibile | Selection & Index (nuova selezione "tutto") + UI | lib/index.js |
| 9 | Menù zoom inutile | UI toolbar (rimozione `zoomSelect`) | lib/index.js, style/index.css |
| 10 | Messaggio "File Changed" dopo scrittura prolungata | Save State & Preview (`onSaveState`, `flushPreview`, `resaveNotebook`, `deferredSave`) | lib/index.js |
| 11 | Griglia quadratini al 60% | Tile Rendering / CSS (`gridSize`, background-image) | lib/index.js, style/index.css |
| 12 | Copia/taglia-incolla tra fogli differenti | Spline & History (clipboard locale, nessun cross-notebook) | lib/index.js, lib/drawing.mjs |

## Dipendenze tra zone
- `createEditor()` tocca quasi tutte le comunità: ogni modifica UI o di comportamento passa da qui.
- `selectStrokes()` / `transformStrokes()` / `duplicateSelectedStrokes()` (lib/drawing.mjs) sono usati da selezione, trasformazioni, copia/incolla, specchiamento.
- `save()` / `deferredSave` / `flushPreview` gestiscono il salvataggio periodico e il conflitto "File Changed".
- `gridSize` e lo sfondo griglia sono in `style/index.css` e `lib/index.js` (`updateStageSize`).

## Assunzioni e ambiguità da validare (Fase 4)
- Il punto 10 ("File Changed") potrebbe essere legato al deferred save di 500ms che sovrascrive il file su disco mentre l'utente scrive nel notebook esterno. Da verificare se il conflitto è tra preview del disegno e salvataggio notebook.
- Il punto 12 (copia tra fogli differenti) richiede un clipboard condiviso tra celle/notebook: non esiste attualmente; da definire se usare localStorage o un altro meccanismo.
- Il punto 3 (importazione immagini) richiede un nuovo elemento UI (pulsante import) e logica di inserimento immagine come stroke/oggetto ridimensionabile: da definire il formato di memorizzazione.
