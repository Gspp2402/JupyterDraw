# Requirements — JupyterDraw upgrade (da upgrade.md)

Ogni requisito ha un ID univoco (R1..R12) e criterio di accettazione verificabile.

## R1 — Selezione precisa a zoom alti
**Descrizione:** Lo strumento selezione deve individuare correttamente i tratti anche a ingrandimenti elevati del foglio.
**Criterio di accettazione:** A qualsiasi livello di zoom (50%–400%), `selectStrokes` restituisce gli stessi indici di tratto che a zoom 100% per una stessa regione logica.

## R2 — Spostamento selezione non sposta l'inquadratura
**Descrizione:** Spostare una selezione oltre il limite inferiore della cella non deve far scorrere il foglio verso il basso.
**Criterio di accettazione:** Durante il drag di una selezione con `current.tool === 'move'`, `ensureHeight` non viene chiamato per espandere `stageHeight` a causa del movimento della selezione.

## R3 — Importazione immagini con selezione e ridimensionamento
**Descrizione:** Aggiungere la possibilità di importare un'immagine nel foglio, selezionarla e ridimensionarla.
**Criterio di accettazione:** Esiste un pulsante "Importa immagine" nella toolbar; dopo l'import l'immagine appare come oggetto selezionabile con maniglie di ridimensionamento; il ridimensionamento aggiorna le dimensioni dell'oggetto salvato.

## R4 — Specchiamento selezione (stile xournal++)
**Descrizione:** Aggiungere comandi di specchiamento orizzontale e verticale della selezione.
**Criterio di accettazione:** Due nuovi comandi (menu o tastiera) applicano `transformStrokes` con `scale = -1` sull'asse X o Y rispettivamente, limitati all'area A4.

## R5 — Rimuovere tasto "Scorri"
**Descrizione:** Il tasto "Scorri" (pan) è inutile; lo spostamento si fa con mouse/touchpad.
**Criterio di accettazione:** Il bottone `pan` non è più presente nella toolbar; lo strumento pan non è più selezionabile.

## R6 — Rimuovere tasti annulla/ripeti dalla toolbar
**Descrizione:** Annulla e ripeti si gestiscono da tastiera (Ctrl+Z / Ctrl+Shift+Z).
**Criterio di accettazione:** I bottoni `undo` e `redo` non sono più presenti nella toolbar; le scorciatoie da tastiera continuano a funzionare.

## R7 — Ctrl+X taglia selezione
**Descrizione:** Ctrl+X deve tagliare (copia + rimuovi) gli elementi selezionati.
**Criterio di accettazione:** Premendo Ctrl+X con selezione attiva, gli elementi selezionati vengono copiati negli appunti e rimossi dal foglio; Ctrl+V li incolla.

## R8 — Ctrl+A seleziona tutto; rimuovere tasto "Cancella tutto"
**Descrizione:** Ctrl+A seleziona ogni elemento nel foglio. Con questa funzione, il tasto "Cancella tutto" può essere rimosso.
**Criterio di accettazione:** Premendo Ctrl+A tutti i tratti sono selezionati (selection.indices copre tutti gli indici); il bottone "Cancella tutto" non è più presente nella toolbar.

## R9 — Rimuovere menù zoom
**Descrizione:** Il menù zoom è inutile; lo zoom si gestisce con mouse e tastiera (Ctrl+rotella).
**Criterio di accettazione:** Il `zoomSelect` non è più presente nella toolbar; `setZoom` via rotella rimane funzionante.

## R10 — Risolvere messaggio "File Changed"
**Descrizione:** Dopo scrittura prolungata sul foglio appare il conflitto "File Changed" sul notebook su disco.
**Criterio di accettazione:** Il deferred save (500 ms) e il resave del notebook non sovrascrivono il file su disco in modo da generare conflitti di revisione durante l'editing attivo del disegno.

## R11 — Griglia al 60% della dimensione attuale
**Descrizione:** La griglia di quadratini deve essere al 60% rispetto allo stato attuale (5 mm → 3 mm).
**Criterio di accettazione:** `gridSize` è pari al 60% del valore attuale; lo sfondo della stage mostra la griglia ridotta.

## R12 — Copia/incolla tra fogli differenti
**Descrizione:** Copia (o taglia) e incolla tra fogli/notebook differenti non funziona.
**Criterio di accettazione:** Il clipboard sopravvive alla chiusura dell'editor di una cella e permette incolla in un'altra cella Draw (anche in notebook diverso).

## Vincoli
- Nessuna modifica al formato di salvataggio esistente (schema v2) se non strettamente necessario.
- Nessuna nuova dipendenza esterna oltre quelle già in `package.json`.
- I test esistenti in `test/` devono continuare a passare.
- L'estensione deve rimanere compatibile con JupyterLab 4.6.

## Ambiguità note (da risolvere in Fase 4)
- R3: il formato di memorizzazione dell'immagine importata (PNG come stroke? SVG? attachment separato?) non è definito.
- R12: il meccanismo di clipboard cross-notebook (localStorage? memoria globale?) non è definito.
- R10: non è chiaro se il conflitto "File Changed" sia causato dal deferred save del disegno o dal resave del notebook.
