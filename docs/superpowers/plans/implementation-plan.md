# Implementation Plan — JupyterDraw upgrade

Task atomici con ID univoci (T-01 … T-16). Ogni task ha: descrizione, requisiti coperti, file modificati, acceptance criteria, test.

## Task list

| ID | Task | Requisiti | File modificati | Acceptance criteria | Test |
|---|---|---|---|---|---|
| T-01 | Rimuovere bottone "Scorri" (pan) dalla toolbar | R5 | lib/index.js, style/index.css | Bottone `pan` assente; `selectTool('pan')` non più richiamato dalla UI | Test esistenti passano; ispezione visiva toolbar |
| T-02 | Rimuovere bottoni Annulla/Ripeti dalla toolbar | R6 | lib/index.js, style/index.css | Bottoni `undo`/`redo` assenti; scorciatoie Ctrl+Z/Ctrl+Shift+Z ancora attive | Test esistenti passano; ispezione visiva toolbar |
| T-03 | Rimuovere menù zoom dalla toolbar | R9 | lib/index.js, style/index.css | `zoomSelect` assente; `setZoom` via Ctrl+rotella ancora funzionante | Test esistenti passano; ispezione visiva toolbar |
| T-04 | Rimuovere bottone "Cancella tutto" dalla toolbar | R8 | lib/index.js, style/index.css | Bottone `clear` assente; `clear.onclick` disconnesso | Test esistenti passano; ispezione visiva toolbar |
| T-05 | Aggiungere Ctrl+A "seleziona tutto" | R8 | lib/index.js | Ctrl+A con stage focus e nessun tool attivo imposta selection su tutti gli indici | Nuovo test unitario su saveShortcut / keydown |
| T-06 | Aggiungere Ctrl+X taglia selezione | R7 | lib/index.js | Ctrl+X con selezione attiva copia negli appunti e rimuove i tratti selezionati | Nuovo test unitario su saveShortcut / keydown |
| T-07 | Aggiungere specchiamento orizzontale/verticale selezione | R4 | lib/index.js, lib/drawing.mjs | Due nuovi comandi applicano transformStrokes con scale=-1 su X o Y; limitato ad A4 | Nuovo test su transformStrokes mirror |
| T-08 | Ridurre griglia al 60% (5 mm → 3 mm) | R11 | lib/index.js, style/index.css | `gridSize` = 60% del valore attuale; sfondo stage aggiornato | Test esistenti passano; verifica CSS --jd-grid-size |
| T-09 | Risolvere conflitto "File Changed" (deferred save) | R10 | lib/index.js | Deferred save e resaveNotebook non generano conflitti di revisione durante editing attivo | Test esistenti passano; verifica logica onSaveState/flushPreview |
| T-10 | Aggiungere importazione immagini con selezione e ridimensionamento | R3 | lib/index.js, lib/drawing.mjs, style/index.css | Pulsante "Importa immagine"; immagine inserita come oggetto selezionabile con maniglie di resize | Nuovo test su insertDrawing / import immagine |
| T-11 | Aggiungere clipboard persistente cross-notebook (copia/incolla tra fogli) | R12 | lib/index.js, lib/drawing.mjs | Clipboard sopravvive alla chiusura dell'editor; incolla in altra cella Draw funziona | Nuovo test su clipboard persistente |
| T-12 | Migliorare precisione selezione a zoom alti | R1 | lib/drawing.mjs | selectStrokes usa coordinate logiche indipendenti dallo zoom; stessi indici a ogni zoom | Nuovo test su selectStrokes con zoom simulato |
| T-13 | Impedire espansione stage durante drag selezione | R2 | lib/index.js | ensureHeight non chiamato durante current.tool === 'move'/'resize'/'rotate' | Nuovo test su finish/move senza ensureHeight |
| T-14 | Eseguire test suite e verificare regressioni | Tutti | test/ | `npm test` passa; nessun test esistente rotto | Test suite completa |
| T-15 | Aggiornare README con le modifiche UI | Tutti | README.md | README riflette toolbar aggiornata e nuove scorciatoie | Revisione manuale |
| T-16 | Build labextension e verifica build | Tutti | jupyter_draw/labextension/ | `npm run build` completa senza errori | Build riuscita |

## Dipendenze tra task (DAG)

```
T-01  (rimuovi pan)        → nessuna
T-02  (rimuovi undo/redo)  → nessuna
T-03  (rimuovi zoom)       → nessuna
T-04  (rimuovi cancella)   → nessuna
T-05  (Ctrl+A)             → T-04 (cancella rimosso prima)
T-06  (Ctrl+X)             → nessuna
T-07  (specchiamento)      → nessuna
T-08  (griglia 60%)        → nessuna
T-09  (file changed)       → nessuna
T-10  (import immagini)    → nessuna
T-11  (clipboard cross)    → T-06 (Ctrl+X riusa clipboard)
T-12  (selezione zoom)     → nessuna
T-13  (no ensureHeight)    → nessuna
T-14  (test suite)         → T-01..T-13
T-15  (README)             → T-01..T-13
T-16  (build)              → T-01..T-13
```

## Workstream paralleli

**Workstream A — UI cleanup (rimozioni):** T-01, T-02, T-03, T-04 (indipendenti, eseguibili in parallelo)
**Workstream B — Nuove scorciatoie:** T-05, T-06 (dipendono da T-04 per T-05)
**Workstream C — Funzionalità selezione:** T-07, T-12, T-13 (indipendenti)
**Workstream D — Layout:** T-08 (indipendente)
**Workstream E — Salvataggio:** T-09 (indipendente)
**Workstream E — Nuove feature:** T-10, T-11 (indipendenti tra loro)
**Workstream F — Validazione:** T-14, T-15, T-16 (dipendono da tutti i precedenti)

## Test strategy

- **Test esistenti:** `test/drawing.test.mjs` e `test/cleanup-images.test.mjs` devono continuare a passare (nessuna modifica alle funzioni testate: drawing.mjs exportati invariati salvo T-07/T-10/T-11 che aggiungono, non modificano).
- **Nuovi test:** uno per ciascuna nuova funzionalità (T-05, T-06, T-07, T-10, T-11, T-12, T-13) in `test/drawing.test.mjs` o nuovo file `test/upgrade.test.mjs`.
- **Test di regressione:** eseguire `npm test` dopo ogni workstream.

## Stime (indicative, in ore)

| Task | Stima |
|---|---|
| T-01 | 0.5 |
| T-02 | 0.5 |
| T-03 | 0.5 |
| T-04 | 0.5 |
| T-05 | 1.0 |
| T-06 | 1.0 |
| T-07 | 2.0 |
| T-08 | 0.5 |
| T-09 | 2.0 |
| T-10 | 4.0 |
| T-11 | 2.0 |
| T-12 | 1.5 |
| T-13 | 1.0 |
| T-14 | 1.0 |
| T-15 | 0.5 |
| T-16 | 0.5 |
| **Totale** | **~18 ore** |
