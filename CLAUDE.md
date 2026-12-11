# Jupyter Draw

Estensione JupyterLab 4.6 che aggiunge celle di disegno (penna, forme, gomma, selezione, immagini).
L'utente scrive in italiano: rispondi in italiano.

## Struttura
- `lib/drawing.mjs`: logica pura (geometria, rendering su canvas, trasformazioni). Tutto ciò che si
  può testare va qui, come funzione esportata.
- `lib/highlight.mjs`: evidenziatori delle celle Markdown (`toggleHighlight`, classi
  `titolo|formula|concetto|secondario|chiave` di `<mark>`); colori in `style/index.css`.
- `lib/index.js`: plugin JupyterLab, DOM, eventi del puntatore, tile del canvas. Non ha test.
- `style/index.css`: stili, maniglie della selezione, griglia (`--jd-grid-size`).
- `test/*.test.mjs`: test con `node --test`, mock del contesto canvas che registra le chiamate.

## Comandi
- Test: `npm test`
- Build + installazione in entrambi gli ambienti + verifica: `npm run install:local`
  (lo script è `scripts/install-local.sh`). Dopo, l'utente deve riavviare JupyterLab e
  ricaricare con Ctrl+Shift+R.
- `npm run build` da solo fallisce: `jupyter` non è nel PATH, serve `PATH="$PWD/.venv/bin:$PATH"`.

## Ambienti
L'estensione è installata in due ambienti con ruoli diversi:
- `.venv` del progetto: **ambiente di test**. Qui si provano le modifiche.
- conda `jupyter` (`~/Programmi/miniconda3/envs/jupyter`): **ambiente di uso reale**, dove
  l'utente lavora davvero. Installarci solo codice con i test verdi.

`npm run install:local` esegue i test, poi installa prima nel `.venv` e poi nel conda; se i
test falliscono non installa nulla, e se qualcosa fallisce nel `.venv` si ferma prima di
toccare il conda. Per installare solo nell'ambiente di test:
`JD_ENVS="$PWD/.venv" npm run install:local`.

## Modo di lavorare
- Bug e nuove funzioni: prima un test che fallisce, poi la correzione.
- Commenti, nomi dei test e messaggi di commit in italiano. I commenti spiegano il perché.
- `upgrade/` (ignorata da git) contiene video e screenshot dei bug inviati dall'utente.
  Per i video: estrai i fotogrammi con `ffmpeg` nella scratchpad e confrontali; una striscia
  di ritagli impilati nel tempo (`crop` + `tile`) mostra bene cosa cambia tra un ridisegno e l'altro.
- `docs/` è ignorata da git di proposito: non aggiungerla.

## Insidie note
- Il canvas viene ridisegnato a tile e a regioni parziali (`renderTile` con `dirtyBounds`):
  un tratto può essere ridisegnato dopo tratti diversi da quelli della prima volta. Ogni
  proprietà del contesto usata da `drawStroke` (es. `lineDashOffset`) va impostata ogni volta,
  mai ereditata.
- Griglia e zoom: `GRID_MM` e `MAX_ZOOM` in `lib/drawing.mjs`. Lo zoom massimo è calcolato
  (3 mm × 400% = 5 mm × 240%), non scriverlo a mano.
- Immagine del disegno (`Images/jupyter-draw-<id>.png`): è quella che Designer impagina nel
  PDF, quindi deve restare PNG (Designer rifila e taglia solo i PNG). Scala `EXPORT_SCALE =
  MAX_ZOOM` (~300 dpi nella colonna di Designer), ridotta da `getExportFormat` per i disegni
  lunghi. Si salva solo su "Fine", Ctrl+S e cambio di percorso, mai durante la scrittura.
  La chiave separata `jupyter_draw_image` ({ imageId, revision }) dice a quale `revision` dei
  tratti corrisponde il file; all'apertura del notebook `refreshStaleImages` rigenera quelle
  rimaste indietro.
- `model.getMetadata('jupyter_draw')` / `setMetadata` copiano tutti i tratti (MB su disegni
  lunghi, centinaia di ms): mai per leggere o scrivere un singolo campo. La `revision` è tenuta
  in memoria nell'editor.
- Esportazione PNG: canvas con `willReadFrequently: true` + `drawInSlices`. Su un canvas GPU il
  disegno resta in coda e si esegue tutto alla lettura di `toBlob` (misurati 3,7 s di blocco con
  4000 tratti); in memoria il blocco massimo è ~100 ms.
- Per provare le prestazioni: JupyterLab del `.venv` in una cartella della scratchpad, con token,
  e tratti simulati con `PointerEvent` sintetici sul `.jd-stage` (sostituendo
  `setPointerCapture`/`hasPointerCapture`, che con eventi sintetici falliscono).
- JupyterLab ridisegna una cella Markdown solo se il testo cambia: dopo aver scritto l'immagine
  bisogna cambiare il testo (il numero nel commento `<!-- jupyter-draw:N -->`), altrimenti
  resta visibile il file vecchio.
- Il riquadro di selezione ha un lato minimo sullo schermo (`getSelectionFrame`); il riquadro
  disegnato e l'area di "sposta" devono usare la stessa funzione.
- Evidenziatori: comando `jupyter-draw:highlight` con `{ classe }`. I tasti (Alt R/B/G/V/O) non
  sono nel plugin ma nelle impostazioni dell'utente; il suo elenco di scorciatoie è in
  `~/Documenti/Jupyter/shortcutJupyter.ipynb`, da aggiornare se cambiano. `Alt A` è preso da
  CodeMirror (commento a blocchi). Il sanificatore di JupyterLab tiene `class` su `<mark>` ma
  toglie gli attributi `data-*`.
- Per provare le scorciatoie senza toccare `~/.jupyter` (condivisa dai due ambienti): avvia il
  JupyterLab di prova con `JUPYTERLAB_SETTINGS_DIR` e `JUPYTERLAB_WORKSPACES_DIR` nella scratchpad.

## Git
- Remote HTTPS su GitHub; il push richiede le credenziali dell'utente (token): lancialo nel
  pannello Terminale, non dalla shell di Claude.
- A volte l'utente modifica il repo dal sito: fai `git fetch` prima del push.
