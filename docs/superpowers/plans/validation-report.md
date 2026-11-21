# Validation Report — JupyterDraw upgrade

## 1. Architettural consistency check
Tutti i task mappati su zone di impatto già identificate in `architecture.md`. Nessun task tocca moduli al di fuori di `lib/index.js`, `lib/drawing.mjs`, `style/index.css`, `README.md`, `test/`. Nessun nuovo ciclo di import introdotto (il grafo attuale è aciclico).

## 2. Completeness — requisiti tracciati a task

| Requisito | Task | Stato |
|---|---|---|
| R1 Selezione precisa zoom alti | T-12 | Mappato |
| R2 Spostamento selezione non scorre | T-13 | Mappato |
| R3 Import immagini | T-10 | Mappato |
| R4 Specchiamento selezione | T-07 | Mappato |
| R5 Rimuovi tasto Scorri | T-01 | Mappato |
| R6 Rimuovi annulla/ripeti | T-02 | Mappato |
| R7 Ctrl+X taglia | T-06 | Mappato |
| R8 Ctrl+A seleziona tutto | T-05 | Mappato |
| R9 Rimuovi menù zoom | T-03 | Mappato |
| R10 File Changed | T-09 | Mappato |
| R11 Griglia 60% | T-08 | Mappato |
| R12 Copia tra fogli | T-11 | Mappato |

Tutti i 12 requisiti sono coperti da almeno un task. Nessun task senza requisito associato.

## 3. Feasibility — nessun blocco nascosto
- Nessuna nuova dipendenza esterna richiesta.
- Le funzioni esistenti in `lib/drawing.mjs` (exportate e testate) non vengono modificate, solo aggiunte nuove funzioni (T-07, T-10, T-11).
- I test esistenti (`test/drawing.test.mjs`, `test/cleanup-images.test.mjs`) continuano a passare poiché le funzioni testate non cambiano firma né comportamento.
- Il build `npm run build` (jupyter labextension build) non è impattato da modifiche al solo codice JS/CSS sorgente.

## 4. Redundancy check
Nessun task sovrapposto:
- T-01..T-04 sono rimozioni UI distinte (pan, undo/redo, zoom, cancella tutto).
- T-05 e T-06 aggiungono scorciatoie tastiera distinte (Ctrl+A, Ctrl+X).
- T-07 (specchiamento) e T-12 (precisione selezione) toccano codice diverso (`transformStrokes` vs `selectStrokes`).
- T-10 (import immagini) e T-11 (clipboard cross) sono feature indipendenti.

## 5. Risk matrix

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| T-10 import immagini cambia formato salvataggio | Medio | Alto | Usare schema v2 esistente, immagine come stroke con tipo dedicato |
| T-11 clipboard cross-notebook meccanismo non definito | Medio | Medio | Usare `window.localStorage` o variabile globale di modulo |
| T-09 File Changed non risolto completamente | Medio | Alto | Testare con scrittura prolungata e verifica revisioni |
| T-12 selezione a zoom alti richiede cambio coordinate | Basso | Medio | `selectStrokes` già usa coordinate logiche; verificare `pointWidth` |

## 6. Ambiguità non risolte (da chiarire prima dell'implementazione)

1. **R3 — Formato immagine importata:** non è definito se l'immagine importata viene memorizzata come PNG embedded nello stroke, come SVG, o come attachment separato nel notebook. Impatta `lib/drawing.mjs` (nuovo tipo stroke) e `lib/index.js` (logica di import e rendering).

2. **R12 — Meccanismo clipboard cross-notebook:** non è definito se il clipboard persistente usa `window.localStorage` (condiviso tra schede dello stesso browser), una variabile globale di modulo, o un altro meccanismo. Impatta dove viene salvato il clipboard tra chiusura e riapertura dell'editor.

3. **R10 — Causa esatta "File Changed":** non è confermato se il conflitto sia generato dal deferred save del disegno (500 ms) che sovrascrive l'immagine su disco, o dal `resaveNotebook()` che riscrive il notebook. Da verificare con test di scrittura prolungata.

4. **R4 — Comandi specchiamento:** non è definito se i comandi di specchiamento siano voci di menu, pulsanti toolbar, o scorciatoie da tastiera.

5. **R10 — Soglia di "scrittura prolungata":** non è definito dopo quanto tempo si manifesta il conflitto, né quale soglia di tempo considerare "prolungata".

## 7. Human approval gate

**Questo report è l'artefatto di approvazione.** L'implementazione (modifica del codice sorgente in `lib/`, `style/`, `test/`, `README.md`) non può iniziare senza un esplicito "approved" da parte dell'utente.

**Richiesta:** conferma di approvare il piano (o richiedi modifiche) prima di procedere alla fase di esecuzione.
