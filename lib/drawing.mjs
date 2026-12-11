// Pattern dei tratteggi in multipli dello spessore w. Con estremità arrotondate ogni trattino
// si allunga di w e ogni spazio si accorcia di w: i valori compensano questo effetto, così il
// risultato visivo è trattino 4w / spazio 3w e punti tondi di diametro w con spazio 2w.
const dashFactors = { solid: [], dashed: [3, 4], dotted: [0, 3], dashdot: [3, 4, 0, 4] };
// Spessori della gomma (Sottile/Medio/Spesso) separati da quelli della penna: a 400% i valori
// della penna (1/3/6) rendevano la gomma troppo piccola per cancellare una parola.
const eraserWidths = { 1: 6, 3: 12, 6: 24 };
// Quadretti da 5 mm. Lo zoom massimo è calcolato per mostrare la stessa porzione di foglio del
// vecchio 400% con quadretti da 3 mm: un quadretto occupa 3 mm × 4 = 12 mm sullo schermo.
export const GRID_MM = 5;
export const MAX_ZOOM = 3 * 4 / GRID_MM;
export const ZOOM_LEVELS = [0.5, 0.75, 1, 1.25, 1.5, 2, MAX_ZOOM];
// L'immagine esportata ha lo stesso dettaglio dell'editor allo zoom massimo: nella colonna di
// 160 mm del PDF di Designer sono circa 300 dpi, la qualità di stampa.
export const EXPORT_SCALE = MAX_ZOOM;
export const MAX_CANVAS_HEIGHT = 32767;
export const MAX_PREVIEW_PIXELS = 40_000_000;
const dotTolerance = 0.01;
const clipboardKey = 'jupyter-draw:clipboard';
const imageMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
let memoryClipboard = [];
let preferMemoryClipboard = false;

export const A4_WIDTH = 210 * 96 / 25.4;

function isTextTarget(target) {
  return target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName);
}

export function getHistoryShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z' ||
      isTextTarget(event.target)) return null;
  return event.shiftKey ? 'redo' : 'undo';
}
export function getClipboardShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || !['c', 'x', 'v'].includes(event.key.toLowerCase()) ||
      isTextTarget(event.target) || (event.shiftKey && event.key.toLowerCase() === 'v')) return null;
  return { c: 'copy', x: 'cut', v: 'paste' }[event.key.toLowerCase()];
}
export function getSelectionShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || isTextTarget(event.target)) return null;
  const key = event.key.toLowerCase();
  if (key === 'a' && !event.shiftKey) return 'select-all';
  if (event.shiftKey && key === 'arrowup') return 'bring-to-front';
  if (event.shiftKey && key === 'arrowdown') return 'send-to-back';
  if (event.shiftKey && key === 'h') return 'mirror-horizontal';
  if (event.shiftKey && key === 'v') return 'mirror-vertical';
  return null;
}
// Valore digitato nel campo dell'opacità. Si accetta la virgola decimale (tastiera italiana) e il
// simbolo %; un testo non valido non deve azzerare l'opacità, quindi resta il valore precedente.
export function parseOpacityPercent(text, fallback) {
  const cleaned = String(text).replace('%', '').replace(',', '.').trim();
  const value = cleaned === '' ? NaN : Number(cleaned);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}
// Menu della barra da chiudere a una pressione del puntatore: tutti quelli aperti che non contengono
// il punto premuto. Il menu che lo contiene resta com'è: il suo <summary> lo apre e chiude da solo.
export function getMenusToClose(openMenus, target) {
  if (!target) return [];
  return [...openMenus].filter(menu => !menu.contains(target));
}
// Su Linux il clic con la rotella incolla la selezione primaria al rilascio, dove si trova il
// cursore di testo: il foglio annulla il pointerdown per il pan, quindi il cursore resta nella
// cella Markdown in cui l'utente aveva selezionato del testo. La guardia dice quando un "paste"
// nasce da quel clic: con la rotella premuta e per un breve margine dopo il rilascio.
export function createMiddleClickPasteGuard(margin = 300) {
  let pressed = false;
  let releasedAt = -Infinity;
  return {
    press() {
      pressed = true;
    },
    release(now) {
      if (!pressed) return;
      pressed = false;
      releasedAt = now;
    },
    blocks(now) {
      return pressed || now - releasedAt <= margin;
    }
  };
}
export function zoomScrollPosition(scroll, anchor, oldZoom, newZoom) {
  return (scroll + anchor) * newZoom / oldZoom - anchor;
}
export function getAutoScrollDelta(position, top, bottom, edge = 40, max = 24) {
  if (position > bottom - edge) return Math.min(max, Math.ceil((position - bottom + edge) / 3));
  if (position < top + edge) return -Math.min(max, Math.ceil((top + edge - position) / 3));
  return 0;
}
export function getAutoScrollDeltas(point, bounds, edge = 40, max = 24) {
  return {
    x: getAutoScrollDelta(point.x, bounds.left, bounds.right, edge, max),
    y: getAutoScrollDelta(point.y, bounds.top, bounds.bottom, edge, max)
  };
}
export function getCanvasResolution(zoom, devicePixelRatio, maxScale = 8) {
  const scale = Number.isFinite(zoom) && zoom > 0 && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
    ? zoom * devicePixelRatio
    : 1;
  return Math.max(1, Math.min(maxScale, scale));
}
export function toDocumentPoint(clientX, clientY, rect, zoom) {
  return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
}
export function shouldExpandStage(tool) {
  return tool !== 'pan';
}
export function getExpandedStageHeight(stageHeight, y, visibleHeight) {
  let height = stageHeight;
  while (y + visibleHeight * 0.6 > height) height += Math.max(A4_HEIGHT, visibleHeight);
  return height;
}
export function isPointInsideRect(point, rect) {
  return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
}

export function isSupportedImage(mime, data) {
  if (!imageMimes.has(mime) || typeof data !== 'string' || !data ||
      !/^[a-z\d+/]+={0,2}$/i.test(data)) return false;
  try {
    const bytes = Uint8Array.from(globalThis.atob(data), character => character.charCodeAt(0));
    if (mime === 'image/png') return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
    if (mime === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    return bytes.length >= 12 &&
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  } catch {
    return false;
  }
}

function isClipboardObject(stroke) {
  if (!stroke || typeof stroke !== 'object') return false;
  if (stroke.tool === 'image') {
    return isSupportedImage(stroke.mime, stroke.data) &&
      [stroke.x, stroke.y, stroke.width, stroke.height].every(Number.isFinite) &&
      stroke.width > 0 && stroke.height > 0;
  }
  if (!['pen', 'erase', 'white'].includes(stroke.tool) || !Array.isArray(stroke.points) || !stroke.points.length) return false;
  return stroke.points.every(rawPoint => {
    const point = readPoint(rawPoint);
    return Number.isFinite(point.x) && Number.isFinite(point.y);
  });
}

export function readClipboard(storage) {
  if (preferMemoryClipboard) return memoryClipboard;
  try {
    const serialized = storage?.getItem(clipboardKey);
    if (serialized) {
      const parsed = JSON.parse(serialized);
      if (Array.isArray(parsed) && parsed.every(isClipboardObject)) {
        memoryClipboard = parsed;
        return parsed;
      }
    }
  } catch {
    // Keep the current-tab clipboard when browser storage is unavailable.
  }
  return memoryClipboard;
}

export function writeClipboard(storage, strokes) {
  memoryClipboard = strokes;
  if (!storage) {
    preferMemoryClipboard = true;
    return false;
  }
  try {
    storage.setItem(clipboardKey, JSON.stringify(strokes));
    preferMemoryClipboard = false;
    return true;
  } catch {
    preferMemoryClipboard = true;
    return false;
  }
}

export async function saveDrawingImage(contents, notebookPath, name, content) {
  const separator = Math.max(notebookPath.lastIndexOf('/'), notebookPath.lastIndexOf(':'));
  const directory = `${notebookPath.slice(0, separator + 1)}Images`;
  await contents.save(directory, { type: 'directory' });
  await contents.save(`${directory}/${name}`, { type: 'file', format: 'base64', content });
}

// Salvataggio dell'immagine del disegno: avviene solo quando richiesto ("Fine", Ctrl+S) e solo
// se il disegno è cambiato dall'ultimo salvataggio. I salvataggi sono in fila, mai sovrapposti.
export function createImageSaver(save) {
  let dirty = false;
  let queue = Promise.resolve();
  return {
    markDirty() {
      dirty = true;
    },
    flush(snapshot) {
      if (!dirty) return queue;
      dirty = false;
      const value = snapshot();
      const run = queue.then(() => save(value)).catch(error => {
        dirty = true;
        throw error;
      });
      queue = run.catch(() => {});
      return run;
    }
  };
}

// Disegna gli elementi a blocchi di al massimo budgetMs, con una pausa tra un blocco e l'altro:
// esportare migliaia di tratti a risoluzione di stampa richiede secondi e, tutto d'un fiato,
// bloccherebbe JupyterLab.
export async function drawInSlices(items, draw, {
  budgetMs = 12,
  now = () => performance.now(),
  pause = () => new Promise(resolve => setTimeout(resolve, 0))
} = {}) {
  let start = now();
  for (let index = 0; index < items.length; index++) {
    draw(items[index]);
    if (index < items.length - 1 && now() - start >= budgetMs) {
      await pause();
      start = now();
    }
  }
}

export function getDrawingImageName(imageId, format) {
  return `jupyter-draw-${imageId}.${format}`;
}

// Testo della cella Markdown. JupyterLab ricarica l'immagine solo se il testo cambia: il
// numero nel commento è la revisione a cui corrisponde il file salvato.
export function getDrawingSource(imageName, imageRevision) {
  return `![Disegno](Images/${imageName})\n\n<!-- jupyter-draw:${imageRevision} -->`;
}

// La scala più alta (fino a EXPORT_SCALE) per cui il PNG resta entro i limiti del canvas; se
// nemmeno la scala 1 ci sta, il disegno si esporta in SVG.
export function getExportFormat(strokes) {
  const bounds = getContentBounds(strokes);
  const fits = scale => {
    const layout = exportLayoutFromBounds(bounds, DEFAULT_EXPORT_MARGIN, scale);
    return layout.height <= MAX_CANVAS_HEIGHT && layout.width * layout.height <= MAX_PREVIEW_PIXELS;
  };
  if (!fits(1)) return { format: 'svg', scale: 1 };
  if (fits(EXPORT_SCALE)) return { format: 'png', scale: EXPORT_SCALE };
  const base = exportLayoutFromBounds(bounds, DEFAULT_EXPORT_MARGIN, 1);
  let scale = Math.min(EXPORT_SCALE, MAX_CANVAS_HEIGHT / base.height, Math.sqrt(MAX_PREVIEW_PIXELS / (base.width * base.height)));
  scale = Math.floor(scale * 100) / 100;
  while (scale > 1 && !fits(scale)) scale = Math.round((scale - 0.01) * 100) / 100;
  return { format: 'png', scale: Math.max(1, scale) };
}

// L'immagine è rimasta indietro rispetto ai tratti (es. browser chiuso senza premere "Fine").
// `image` è la chiave separata { imageId, revision } scritta dopo ogni salvataggio del file.
export function needsImageRefresh(saved, image) {
  if (!saved?.imageId || !Array.isArray(saved.strokes)) return false;
  return image?.imageId !== saved.imageId || image.revision !== saved.revision;
}

export function createFrameRender(render, request = callback => globalThis.requestAnimationFrame(callback), cancel = id => globalThis.cancelAnimationFrame(id)) {
  let frame = null;
  let force = false;
  let redrawBase = false;
  const run = () => {
    frame = null;
    const nextForce = force;
    const nextRedrawBase = redrawBase;
    force = false;
    redrawBase = false;
    render(nextForce, nextRedrawBase);
  };
  return {
    schedule(nextForce = false, nextRedrawBase = true) {
      force ||= nextForce;
      redrawBase ||= nextRedrawBase;
      if (frame === null) frame = request(run);
    },
    cancel() {
      if (frame !== null) cancel(frame);
      frame = null;
      force = false;
      redrawBase = false;
    }
  };
}
export const A4_HEIGHT = 297 * 96 / 25.4;
export const DEFAULT_EXPORT_MARGIN = 5 * 96 / 25.4;

export function parseFavoriteColors(serialized) {
  // Il sesto slot (viola) è stato aggiunto dopo: chi ha salvato cinque colori li ritrova tutti.
  const defaults = ['#20242b', '#e53935', '#1976d2', '#2e7d32', '#f9a825', '#8e24aa'];
  try {
    const saved = JSON.parse(serialized);
    return defaults.map((color, index) => typeof saved?.[index] === 'string' && /^#[0-9a-f]{6}$/i.test(saved[index]) ? saved[index].toLowerCase() : color);
  } catch {
    return defaults;
  }
}

export function createShapePoints(shape, start, end, width = 3) {
  const point = (x, y, move = false) => ({ x, y, pressure: 1, ...(move ? { move: true } : {}) });
  const arrowhead = (from, to) => {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const size = Math.min(Math.max(5, width * 2.5), Math.hypot(to.x - from.x, to.y - from.y) / 3);
    return [point(to.x - size * Math.cos(angle - Math.PI / 6), to.y - size * Math.sin(angle - Math.PI / 6), true), point(to.x, to.y), point(to.x - size * Math.cos(angle + Math.PI / 6), to.y - size * Math.sin(angle + Math.PI / 6))];
  };
  if (shape === 'rectangle') return [point(start.x, start.y), point(end.x, start.y), point(end.x, end.y), point(start.x, end.y), point(start.x, start.y)];
  if (shape === 'ellipse') {
    const centerX = (start.x + end.x) / 2;
    const centerY = (start.y + end.y) / 2;
    return Array.from({ length: 65 }, (_, index) => point(centerX + (end.x - start.x) / 2 * Math.cos(index * Math.PI / 32), centerY + (end.y - start.y) / 2 * Math.sin(index * Math.PI / 32)));
  }
  const points = [point(start.x, start.y), point(end.x, end.y)];
  if (shape === 'arrow' || shape === 'double-arrow') points.push(...arrowhead(start, end));
  if (shape === 'double-arrow') points.push(...arrowhead(end, start));
  return points;
}

export function getCosineConstruction(start, opposite, periodPoint) {
  if (![start.x, start.y, opposite.x, opposite.y, periodPoint.x, periodPoint.y].every(Number.isFinite)) return null;
  const axisX = opposite.x - start.x;
  const axisY = opposite.y - start.y;
  const amplitude = Math.hypot(axisX, axisY);
  if (amplitude < 1e-6) return null;
  const center = { x: (start.x + opposite.x) / 2, y: (start.y + opposite.y) / 2 };
  const perpendicularX = -axisY / amplitude;
  const perpendicularY = axisX / amplitude;
  const period = (periodPoint.x - center.x) * perpendicularX + (periodPoint.y - center.y) * perpendicularY;
  if (!Number.isFinite(period)) return null;
  return {
    center,
    periodEnd: {
      x: center.x + perpendicularX * period,
      y: center.y + perpendicularY * period
    },
    amplitudeX: (start.x - opposite.x) / 2,
    amplitudeY: (start.y - opposite.y) / 2,
    period
  };
}

export function createCosinePoints(start, opposite, periodPoint) {
  const construction = getCosineConstruction(start, opposite, periodPoint);
  if (!construction || Math.abs(construction.period) < 1e-6) return [];
  const { center, amplitudeX, amplitudeY, period } = construction;
  const perpendicularX = -(opposite.y - start.y) / Math.hypot(opposite.x - start.x, opposite.y - start.y);
  const perpendicularY = (opposite.x - start.x) / Math.hypot(opposite.x - start.x, opposite.y - start.y);
  return Array.from({ length: 65 }, (_, index) => {
    const progress = index / 64;
    const amplitudeFactor = Math.cos(progress * Math.PI * 2);
    return {
      x: center.x + perpendicularX * period * progress + amplitudeX * amplitudeFactor,
      y: center.y + perpendicularY * period * progress + amplitudeY * amplitudeFactor,
      pressure: 1
    };
  });
}

// Valore di una curva all'ascissa x, misurato dallo zero verso l'alto (sul canvas la y cresce
// verso il basso). Se la curva passa più volte da x (rettangolo, rombo) vale il bordo superiore;
// quello inferiore solo se la curva sta tutta sotto l'asse. Scegliere il più lontano dallo zero
// farebbe cambiare segno a caso a una finestra simmetrica disegnata a mano. null dove la curva
// non c'è.
function curveValue(segments, x, zeroY) {
  let highest = -Infinity;
  let lowest = Infinity;
  const consider = y => {
    highest = Math.max(highest, zeroY - y);
    lowest = Math.min(lowest, zeroY - y);
  };
  for (const [left, right] of segments) {
    if (x < left.x || x > right.x) continue;
    if (right.x === left.x) {
      consider(left.y);
      consider(right.y);
    } else consider(left.y + (right.y - left.y) * (x - left.x) / (right.x - left.x));
  }
  if (highest === -Infinity) return bridgeGap(segments, x, zeroY);
  return highest > 1e-6 ? highest : lowest;
}

// Le linee disegnate una per una non combaciano al pixel: tra la fine di una e l'inizio della
// successiva resta uno spazio di qualche unità. Se è stretto lo si copre unendo i due estremi,
// altrimenti il risultato avrebbe un buco. Uno spazio più largo è davvero una penna sollevata.
const MAX_BRIDGE = 8;
function bridgeGap(segments, x, zeroY) {
  let before = null;
  let after = null;
  for (const segment of segments) {
    for (const point of segment) {
      if (point.x <= x && (!before || point.x > before.x)) before = point;
      if (point.x >= x && (!after || point.x < after.x)) after = point;
    }
  }
  if (!before || !after || after.x - before.x > MAX_BRIDGE) return null;
  if (after.x === before.x) return zeroY - before.y;
  return zeroY - (before.y + (after.y - before.y) * (x - before.x) / (after.x - before.x));
}

// Tratti di retta della curva, orientati da sinistra a destra così il verso del disegno non conta.
// Un punto "move" (penna sollevata) non è collegato al precedente.
function curveSegments(points) {
  const segments = [];
  for (let index = 1; index < points.length; index++) {
    if (points[index].move) continue;
    const start = readPoint(points[index - 1]);
    const end = readPoint(points[index]);
    segments.push(start.x <= end.x ? [start, end] : [end, start]);
  }
  return segments;
}

// Una funzione disegnata con lo strumento linea è fatta di più tratti. Dal tratto cliccato si
// risale a tutti quelli collegati per un estremo (entro `tolerance`) e dello stesso colore e
// spessore: il colore evita di inglobare l'altra curva quando i due grafici partono dallo
// stesso punto.
export function connectedStrokeIndices(strokes, start, tolerance) {
  const ends = stroke => {
    const points = stroke.points.filter(point => !point.move).map(readPoint);
    return points.length ? [points[0], points.at(-1)] : [];
  };
  const isCurve = stroke => stroke?.tool === 'pen' && Array.isArray(stroke.points) && stroke.points.length;
  const same = (a, b) => a.color === b.color && strokeWidth(a) === strokeWidth(b);
  const found = [start];
  for (let cursor = 0; cursor < found.length; cursor++) {
    const current = strokes[found[cursor]];
    for (let index = 0; index < strokes.length; index++) {
      const other = strokes[index];
      if (found.includes(index) || !isCurve(other) || !same(current, other)) continue;
      const touching = ends(current).some(a => ends(other).some(b => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance));
      if (touching) found.push(index);
    }
  }
  return found;
}

// Unisce più tratti in un'unica serie di punti; l'inizio di ogni tratto è segnato "move" perché
// la fine di uno non sia collegata all'inizio del successivo.
export function joinStrokePoints(strokes) {
  return strokes.flatMap(stroke => stroke.points.map((point, index) => index === 0 ? { ...readPoint(point), move: true } : point));
}

// Prodotto di due curve rispetto allo stesso asse. Il segnale è portato a picco 1, così il
// risultato resta dentro l'inviluppo dato dalla finestra e lo tocca sui picchi del segnale.
export function modulatePoints(signalPoints, windowPoints, zeroY) {
  const signal = curveSegments(signalPoints);
  const envelope = curveSegments(windowPoints);
  const left = segments => segments.reduce((min, segment) => Math.min(min, segment[0].x), Infinity);
  const right = segments => segments.reduce((max, segment) => Math.max(max, segment[1].x), -Infinity);
  const from = Math.max(left(signal), left(envelope));
  const to = Math.min(right(signal), right(envelope));
  const noOverlap = { error: 'Le due curve non si sovrappongono in orizzontale.' };
  if (!(to > from)) return noOverlap;
  // Campioni a passo fisso (circa un'unità): una linea retta ha solo due punti.
  const steps = Math.ceil(to - from);
  const samples = Array.from({ length: steps + 1 }, (_, index) => {
    const x = index === steps ? to : from + (to - from) * index / steps;
    return { x, s: curveValue(signal, x, zeroY), w: curveValue(envelope, x, zeroY) };
  });
  const defined = samples.filter(({ s, w }) => s !== null && w !== null);
  if (!defined.length) return noOverlap;
  const peak = defined.reduce((max, { s }) => Math.max(max, Math.abs(s)), 0);
  if (peak < 1e-6 || defined.every(({ s, w }) => Math.abs(s * w) < 1e-6)) {
    return { error: 'Il prodotto è zero ovunque: controlla l\'altezza dello zero.' };
  }
  const points = [];
  let gap = false;
  for (const { x, s, w } of samples) {
    if (s === null || w === null) {
      gap = points.length > 0;
      continue;
    }
    points.push({ x, y: zeroY - s / peak * w, pressure: 1, ...(gap ? { move: true } : {}) });
    gap = false;
  }
  return { points };
}

export function linearizeSpline(knots) {
  if (knots.length < 2) return [];
  const points = [{ x: knots[0].x, y: knots[0].y, pressure: 1 }];
  for (let index = 1; index < knots.length; index++) {
    const start = knots[index - 1];
    const end = knots[index];
    const control1 = { x: start.x + start.dx, y: start.y + start.dy };
    const control2 = { x: end.x - end.dx, y: end.y - end.dy };
    const length = Math.hypot(start.dx, start.dy) + Math.hypot(control2.x - control1.x, control2.y - control1.y) + Math.hypot(end.dx, end.dy);
    const steps = Math.max(1, Math.ceil(length / 4));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const inverse = 1 - t;
      points.push({
        x: inverse ** 3 * start.x + 3 * inverse ** 2 * t * control1.x + 3 * inverse * t ** 2 * control2.x + t ** 3 * end.x,
        y: inverse ** 3 * start.y + 3 * inverse ** 2 * t * control1.y + 3 * inverse * t ** 2 * control2.y + t ** 3 * end.y,
        pressure: 1
      });
    }
  }
  return points;
}

function readPoint(point) {
  return Array.isArray(point)
    ? { x: point[0], y: point[1], pressure: point[2] ?? 1, time: point[3] }
    : { x: point.x, y: point.y, pressure: point.pressure ?? 1, time: point.time };
}

export function compactStrokes(strokes, cache = new WeakMap()) {
  if (!Array.isArray(strokes)) return [];
  return strokes.filter(Boolean).map(stroke => {
    if (!stroke) return stroke;
    if (cache.has(stroke)) return cache.get(stroke);
    if (!Array.isArray(stroke.points)) {
      cache.set(stroke, stroke);
      return stroke;
    }
    const packed = {
      ...stroke,
      points: stroke.points.map(point => {
        if (Array.isArray(point) || point.move) return point;
        const pointData = [point.x, point.y, point.pressure ?? 1];
        if (Number.isFinite(point.time)) pointData.push(point.time);
        return pointData;
      })
    };
    cache.set(stroke, packed);
    return packed;
  });
}

export function getPointerPressure(event) {
  if (event.pointerType !== 'pen') return 1;
  if (!Number.isFinite(event.pressure)) return 1;
  if (event.pressure <= 0) return null;
  return Math.min(1, event.pressure);
}

export function getToolStrokeWidth(tool, width, highlighter = false) {
  if (['erase', 'stroke', 'white'].includes(tool)) return eraserWidths[width] ?? width * 4;
  return tool === 'pen' && highlighter ? width * 4 : width;
}

export function getDashPattern(style, width) {
  const factors = dashFactors[style] || [];
  const unit = Number.isFinite(width) && width > 0 ? width : 1;
  return factors.map(factor => factor * unit);
}

// Un tap produce due punti coincidenti: va disegnato come puntino, perché il browser non
// traccia segmenti di lunghezza zero.
export function isDotStroke(points) {
  if (!points?.length) return false;
  const first = readPoint(points[0]);
  return points.every(rawPoint => {
    const point = readPoint(rawPoint);
    return Math.abs(point.x - first.x) <= dotTolerance && Math.abs(point.y - first.y) <= dotTolerance;
  });
}

function createLayerCanvas(target, width, height) {
  const canvas = target.ownerDocument?.createElement?.('canvas') ??
    (typeof globalThis.OffscreenCanvas === 'function' ? new globalThis.OffscreenCanvas(width, height) : null);
  if (!canvas) return null;
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// Un tratto libero è disegnato a segmenti sovrapposti (per la pressione variabile): con
// globalAlpha < 1 le sovrapposizioni si scurirebbero. Lo si disegna opaco su un livello
// temporaneo, limitato al suo ingombro in pixel, e lo si compone una sola volta con l'opacità.
// Ritorna false se il contesto non permette il livello (es. contesti di test minimali).
function drawTranslucentOnLayer(context, stroke, alpha) {
  const target = context.canvas;
  if (typeof context.getTransform !== 'function' || typeof context.drawImage !== 'function' ||
      !target?.width || !target?.height) return false;
  const bounds = getContentBounds([stroke]);
  if (!bounds) return true;
  const matrix = context.getTransform();
  const corners = [[bounds.left, bounds.top], [bounds.right, bounds.top], [bounds.right, bounds.bottom], [bounds.left, bounds.bottom]]
    .map(([x, y]) => [matrix.a * x + matrix.c * y + matrix.e, matrix.b * x + matrix.d * y + matrix.f]);
  const left = Math.max(0, Math.floor(Math.min(...corners.map(corner => corner[0]))) - 2);
  const top = Math.max(0, Math.floor(Math.min(...corners.map(corner => corner[1]))) - 2);
  const right = Math.min(target.width, Math.ceil(Math.max(...corners.map(corner => corner[0]))) + 2);
  const bottom = Math.min(target.height, Math.ceil(Math.max(...corners.map(corner => corner[1]))) + 2);
  if (right <= left || bottom <= top) return true;
  const layer = createLayerCanvas(target, right - left, bottom - top);
  const layerContext = layer?.getContext('2d');
  if (!layerContext) return false;
  layerContext.setTransform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e - left, matrix.f - top);
  drawStroke(layerContext, { ...stroke, opacity: 1 });
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = 'source-over';
  context.globalAlpha = alpha;
  context.drawImage(layer, left, top);
  context.restore();
  return true;
}

function strokeWidth(stroke) {
  return stroke.width ?? (stroke.tool === 'pen' ? 3 : 20);
}

function pointWidth(stroke, point) {
  // L'evidenziatore si disegna come un unico tracciato a larghezza costante (drawStroke): la
  // pressione non conta, e ingombro, selezione e livello semitrasparente devono saperlo.
  if (stroke.highlighter) return strokeWidth(stroke);
  return strokeWidth(stroke) * Math.max(0.1, Math.min(1, Number.isFinite(point.pressure) ? point.pressure : 1));
}

function isValidImageMatrix(matrix) {
  return Array.isArray(matrix) && matrix.length === 4 && matrix.every(Number.isFinite) && Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]) > 1e-8;
}

function imageMatrix(stroke) {
  if (isValidImageMatrix(stroke.matrix)) return stroke.matrix;
  const rotation = stroke.rotation || 0;
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  const flipX = stroke.flipX ? -1 : 1;
  const flipY = stroke.flipY ? -1 : 1;
  return [cosine * flipX, sine * flipX, -sine * flipY, cosine * flipY];
}

function isValidQuadrilateral(quad) {
  if (!Array.isArray(quad) || quad.length !== 4 || !quad.every(point => Number.isFinite(point?.x) && Number.isFinite(point?.y))) return false;
  let orientation = 0;
  for (let index = 0; index < 4; index++) {
    const first = quad[index];
    const second = quad[(index + 1) % 4];
    const third = quad[(index + 2) % 4];
    const cross = (second.x - first.x) * (third.y - second.y) - (second.y - first.y) * (third.x - second.x);
    if (Math.abs(cross) < 1e-8 || (orientation && Math.sign(cross) !== orientation)) return false;
    orientation = Math.sign(cross);
  }
  return true;
}

function getPerspectiveMap(bounds, quad) {
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  if (width <= 0 || height <= 0 || !isValidQuadrilateral(quad)) return null;
  const [topLeft, topRight, bottomRight, bottomLeft] = quad;
  const dx1 = topRight.x - bottomRight.x;
  const dx2 = bottomLeft.x - bottomRight.x;
  const dx3 = topLeft.x - topRight.x + bottomRight.x - bottomLeft.x;
  const dy1 = topRight.y - bottomRight.y;
  const dy2 = bottomLeft.y - bottomRight.y;
  const dy3 = topLeft.y - topRight.y + bottomRight.y - bottomLeft.y;
  let perspectiveX = 0;
  let perspectiveY = 0;
  if (Math.abs(dx3) + Math.abs(dy3) > 1e-8) {
    const denominator = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(denominator) < 1e-8) return null;
    perspectiveX = (dx3 * dy2 - dx2 * dy3) / denominator;
    perspectiveY = (dx1 * dy3 - dx3 * dy1) / denominator;
  }
  const matrix = [
    topRight.x - topLeft.x + perspectiveX * topRight.x,
    bottomLeft.x - topLeft.x + perspectiveY * bottomLeft.x,
    topLeft.x,
    topRight.y - topLeft.y + perspectiveX * topRight.y,
    bottomLeft.y - topLeft.y + perspectiveY * bottomLeft.y,
    topLeft.y,
    perspectiveX,
    perspectiveY
  ];
  const divisors = [1, 1 + perspectiveX, 1 + perspectiveX + perspectiveY, 1 + perspectiveY];
  if (divisors.some(value => Math.abs(value) < 1e-8) || divisors.some(value => Math.sign(value) !== Math.sign(divisors[0]))) return null;
  return { bounds, quad, matrix };
}

function mapPerspectivePoint(point, perspective) {
  const { bounds, matrix } = perspective;
  const x = (point.x - bounds.left) / (bounds.right - bounds.left);
  const y = (point.y - bounds.top) / (bounds.bottom - bounds.top);
  const denominator = matrix[6] * x + matrix[7] * y + 1;
  return {
    x: (matrix[0] * x + matrix[1] * y + matrix[2]) / denominator,
    y: (matrix[3] * x + matrix[4] * y + matrix[5]) / denominator
  };
}

function imageCorners(stroke) {
  if (isValidQuadrilateral(stroke.quad)) return stroke.quad;
  const centerX = stroke.x + stroke.width / 2;
  const centerY = stroke.y + stroke.height / 2;
  const [a, b, c, d] = imageMatrix(stroke);
  return [
    [-stroke.width / 2, -stroke.height / 2],
    [stroke.width / 2, -stroke.height / 2],
    [stroke.width / 2, stroke.height / 2],
    [-stroke.width / 2, stroke.height / 2]
  ].map(([x, y]) => ({ x: centerX + a * x + c * y, y: centerY + b * x + d * y }));
}

export function getImageMesh(stroke, sourceWidth = stroke.width, sourceHeight = stroke.height, divisions = 8) {
  if (!isValidQuadrilateral(stroke.quad) || ![stroke.width, stroke.height, sourceWidth, sourceHeight].every(Number.isFinite) ||
      stroke.width <= 0 || stroke.height <= 0 || sourceWidth <= 0 || sourceHeight <= 0 || !Number.isInteger(divisions) || divisions < 1) return [];
  const perspective = getPerspectiveMap({ left: 0, top: 0, right: stroke.width, bottom: stroke.height }, stroke.quad);
  if (!perspective) return [];
  const vertices = Array.from({ length: divisions + 1 }, (_, row) => Array.from({ length: divisions + 1 }, (_, column) => {
    const u = column / divisions;
    const v = row / divisions;
    return {
      source: { x: u * sourceWidth, y: v * sourceHeight },
      destination: mapPerspectivePoint({ x: u * stroke.width, y: v * stroke.height }, perspective)
    };
  }));
  const triangles = [];
  for (let row = 0; row < divisions; row++) {
    for (let column = 0; column < divisions; column++) {
      const topLeft = vertices[row][column];
      const topRight = vertices[row][column + 1];
      const bottomRight = vertices[row + 1][column + 1];
      const bottomLeft = vertices[row + 1][column];
      triangles.push([topLeft, topRight, bottomRight], [topLeft, bottomRight, bottomLeft]);
    }
  }
  return triangles.map(triangle => ({
    source: triangle.map(vertex => vertex.source),
    destination: triangle.map(vertex => vertex.destination),
    transform: getTriangleTransform(triangle.map(vertex => vertex.source), triangle.map(vertex => vertex.destination))
  }));
}

function getTriangleTransform(source, destination) {
  const [sourceStart, sourceNext, sourceLast] = source;
  const [targetStart, targetNext, targetLast] = destination;
  const sourceDx1 = sourceNext.x - sourceStart.x;
  const sourceDy1 = sourceNext.y - sourceStart.y;
  const sourceDx2 = sourceLast.x - sourceStart.x;
  const sourceDy2 = sourceLast.y - sourceStart.y;
  const determinant = sourceDx1 * sourceDy2 - sourceDx2 * sourceDy1;
  if (Math.abs(determinant) < 1e-8) return null;
  const targetDx1 = targetNext.x - targetStart.x;
  const targetDy1 = targetNext.y - targetStart.y;
  const targetDx2 = targetLast.x - targetStart.x;
  const targetDy2 = targetLast.y - targetStart.y;
  const a = (targetDx1 * sourceDy2 - targetDx2 * sourceDy1) / determinant;
  const c = (sourceDx1 * targetDx2 - sourceDx2 * targetDx1) / determinant;
  const b = (targetDy1 * sourceDy2 - targetDy2 * sourceDy1) / determinant;
  const d = (sourceDx1 * targetDy2 - sourceDx2 * targetDy1) / determinant;
  const e = targetStart.x - a * sourceStart.x - c * sourceStart.y;
  const f = targetStart.y - b * sourceStart.x - d * sourceStart.y;
  return [a, b, c, d, e, f];
}

function drawImageTriangle(context, image, { destination, transform }) {
  if (!transform) return;
  const [targetStart, targetNext, targetLast] = destination;
  context.save();
  context.beginPath();
  context.moveTo(targetStart.x, targetStart.y);
  context.lineTo(targetNext.x, targetNext.y);
  context.lineTo(targetLast.x, targetLast.y);
  context.closePath();
  context.clip();
  context.transform(...transform);
  context.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight);
  context.restore();
}

function resampleStrokePoints(points, maximumDistance) {
  if (points.length < 2) return points;
  const resampled = [points[0]];
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    const distance = Math.hypot(end.x - start.x, end.y - start.y);
    const subdivisions = Math.ceil(distance / maximumDistance);
    for (let step = 1; step < subdivisions; step++) {
      const progress = step / subdivisions;
      resampled.push({
        x: start.x + (end.x - start.x) * progress,
        y: start.y + (end.y - start.y) * progress,
        pressure: start.pressure + (end.pressure - start.pressure) * progress
      });
    }
    resampled.push(end);
  }
  return resampled;
}

export function drawStroke(context, stroke) {
  if (!stroke) return;
  if (stroke.tool === 'image') {
    const image = stroke.image;
    if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return;
    if (isValidQuadrilateral(stroke.quad)) {
      context.save();
      context.globalCompositeOperation = 'source-over';
      context.globalAlpha = 1;
      for (const triangle of getImageMesh(stroke, image.naturalWidth, image.naturalHeight)) drawImageTriangle(context, image, triangle);
      context.restore();
      return;
    }
    const rotation = stroke.rotation || 0;
    context.save();
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = 1;
    context.translate(stroke.x + stroke.width / 2, stroke.y + stroke.height / 2);
    if (stroke.matrix) context.transform(...imageMatrix(stroke), 0, 0);
    else {
      context.rotate(rotation);
      context.scale(stroke.flipX ? -1 : 1, stroke.flipY ? -1 : 1);
    }
    context.drawImage(image, -stroke.width / 2, -stroke.height / 2, stroke.width, stroke.height);
    context.restore();
    return;
  }
  if (!stroke.points?.length) return;
  context.globalCompositeOperation = stroke.tool === 'erase' ? 'destination-out' : 'source-over';
  context.strokeStyle = stroke.tool === 'white' ? '#ffffff' : (stroke.color || '#20242b');
  context.fillStyle = context.strokeStyle;
  context.globalAlpha = stroke.tool === 'pen' && Number.isFinite(stroke.opacity) ? Math.max(0, Math.min(1, stroke.opacity)) : 1;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.setLineDash(stroke.tool === 'pen' ? getDashPattern(stroke.style, strokeWidth(stroke)) : []);
  // lineDashOffset fa parte dello stato del contesto: senza azzerarlo una forma tratteggiata
  // eredita la fase dell'ultimo tratto a mano libera e cambia aspetto a ogni ridisegno parziale.
  context.lineDashOffset = 0;
  if (stroke.shape) {
    context.lineWidth = strokeWidth(stroke);
    context.beginPath();
    for (const [index, rawPoint] of stroke.points.entries()) {
      const point = readPoint(rawPoint);
      if (!index || rawPoint.move) context.moveTo(point.x, point.y);
      else context.lineTo(point.x, point.y);
    }
    if (stroke.fill) context.fill();
    if (!(stroke.fill && (stroke.highlighter || context.globalAlpha < 1))) context.stroke();
    return;
  }
  if (stroke.tool === 'pen' && context.globalAlpha < 1 && drawTranslucentOnLayer(context, stroke, context.globalAlpha)) return;
  if (isDotStroke(stroke.points)) {
    const point = readPoint(stroke.points[0]);
    context.beginPath();
    context.arc(point.x, point.y, pointWidth(stroke, point) / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }
  const points = resampleStrokePoints(
    stroke.points.map(readPoint),
    Math.max(0.5, Math.min(1, strokeWidth(stroke) / 2))
  );
  if ((stroke.fill || stroke.highlighter) && points.length > 1) {
    context.lineWidth = strokeWidth(stroke);
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index++) {
      const start = points[index - 1];
      const end = points[index];
      const endX = index === points.length - 1 ? end.x : (start.x + end.x) / 2;
      const endY = index === points.length - 1 ? end.y : (start.y + end.y) / 2;
      context.quadraticCurveTo(start.x, start.y, endX, endY);
    }
    if (stroke.fill) context.fill();
    if (stroke.highlighter) {
      context.stroke();
      return;
    }
  }
  let dashOffset = 0;
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    const previous = points[index - 2] || start;
    const next = points[index + 1] || end;
    const startX = index === 1 ? start.x : (previous.x + start.x) / 2;
    const startY = index === 1 ? start.y : (previous.y + start.y) / 2;
    const endX = index === points.length - 1 ? end.x : (start.x + end.x) / 2;
    const endY = index === points.length - 1 ? end.y : (start.y + end.y) / 2;
    const width = (pointWidth(stroke, start) + pointWidth(stroke, end)) / 2;
    context.lineWidth = width;
    context.lineDashOffset = -dashOffset;
    context.beginPath();
    context.moveTo(startX, startY);
    if (context.quadraticCurveTo) context.quadraticCurveTo(start.x, start.y, endX, endY);
    else context.lineTo(endX, endY);
    context.stroke();
    dashOffset += Math.hypot(endX - startX, endY - startY);
    if (index === points.length - 1 && (endX !== end.x || endY !== end.y)) {
      context.lineWidth = pointWidth(stroke, end);
      context.beginPath();
      context.moveTo(endX, endY);
      context.lineTo(end.x, end.y);
      context.stroke();
    }
  }
}

function pointDistance(point, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = dx * dx + dy * dy;
  const position = length ? Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length)) : 0;
  return Math.hypot(point[0] - start[0] - position * dx, point[1] - start[1] - position * dy);
}

// Riquadro di selezione in coordinate del documento: margine fisso in pixel e lato minimo sullo
// schermo, così su un oggetto piccolo le maniglie restano distinte e l'oggetto resta visibile.
export function getSelectionFrame(bounds, zoom, padding = 10, minSize = 72) {
  const frame = {};
  for (const [start, end] of [['left', 'right'], ['top', 'bottom']]) {
    const size = Math.max((bounds[end] - bounds[start]) * zoom + padding * 2, minSize) / zoom;
    const center = (bounds[start] + bounds[end]) / 2;
    frame[start] = center - size / 2;
    frame[end] = center + size / 2;
  }
  return { left: frame.left, top: frame.top, right: frame.right, bottom: frame.bottom };
}

export function getSelectionPointerMode(handle, bounds, point, padding = 0) {
  if (handle === 'rotate') return 'rotate';
  if (handle?.startsWith('skew-')) return 'skew';
  if (handle?.startsWith('resize-')) return 'resize';
  if (bounds && point.x >= bounds.left - padding && point.x <= bounds.right + padding &&
      point.y >= bounds.top - padding && point.y <= bounds.bottom + padding) return 'move';
  return null;
}

export function getStrokeAtPoint(strokes, point) {
  for (let strokeIndex = strokes.length - 1; strokeIndex >= 0; strokeIndex--) {
    const stroke = strokes[strokeIndex];
    if (stroke?.tool === 'image') {
      const corners = imageCorners(stroke);
      let inside = false;
      for (let index = 0, previous = corners.length - 1; index < corners.length; previous = index++) {
        const a = corners[index];
        const b = corners[previous];
        if ((a.y > point.y) !== (b.y > point.y) &&
            point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      if (inside) return strokeIndex;
      continue;
    }
    if (stroke?.tool !== 'pen' || !stroke.points?.length) continue;
    const points = stroke.points.map(readPoint);
    const threshold = strokeWidth(stroke) / 2;
    if (points.length === 1) {
      if (Math.hypot(point.x - points[0].x, point.y - points[0].y) <= threshold + pointWidth(stroke, points[0]) / 2) return strokeIndex;
      continue;
    }
    for (let index = 1; index < points.length; index++) {
      if (stroke.points[index]?.move) continue;
      const start = points[index - 1];
      const end = points[index];
      const radius = threshold + Math.max(pointWidth(stroke, start), pointWidth(stroke, end)) / 2;
      if (pointDistance([point.x, point.y], [start.x, start.y], [end.x, end.y]) <= radius) return strokeIndex;
    }
  }
  return null;
}

export function getContentBounds(strokes) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const stroke of strokes) {
    if (stroke?.tool === 'image') {
      const width = stroke.width;
      const height = stroke.height;
      if (![stroke.x, stroke.y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) continue;
      const corners = imageCorners(stroke);
      left = Math.min(left, ...corners.map(point => point.x));
      top = Math.min(top, ...corners.map(point => point.y));
      right = Math.max(right, ...corners.map(point => point.x));
      bottom = Math.max(bottom, ...corners.map(point => point.y));
      continue;
    }
    if (!stroke?.points?.length) continue;
    for (const rawPoint of stroke.points) {
      const point = readPoint(rawPoint);
      const radius = pointWidth(stroke, point) / 2;
      left = Math.min(left, point.x - radius);
      top = Math.min(top, point.y - radius);
      right = Math.max(right, point.x + radius);
      bottom = Math.max(bottom, point.y + radius);
    }
  }
  return left === Infinity ? null : { left, top, right, bottom };
}

export function getChangedBounds(previous, next) {
  const previousSet = new Set(previous);
  const nextSet = new Set(next);
  return getContentBounds([
    ...previous.filter(stroke => !nextSet.has(stroke)),
    ...next.filter(stroke => !previousSet.has(stroke))
  ]);
}

export function getExportLayout(strokes, { margin = DEFAULT_EXPORT_MARGIN, scale = 1 } = {}) {
  return exportLayoutFromBounds(getContentBounds(strokes), margin, scale);
}

function exportLayoutFromBounds(bounds, margin, scale) {
  let offsetX = 0;
  let height = A4_HEIGHT;
  let offsetY = 0;
  if (bounds) {
    if (bounds.left < margin) offsetX = margin - bounds.left;
    if (bounds.right + offsetX > A4_WIDTH - margin) offsetX = A4_WIDTH - margin - bounds.right;
    height = Math.max(1, bounds.bottom - bounds.top + margin * 2);
    offsetY = margin - bounds.top;
  }
  return {
    width: Math.ceil(A4_WIDTH * scale),
    height: Math.ceil(height * scale),
    scale,
    offsetX,
    offsetY
  };
}

export function normalizeDrawing(saved) {
  if (!saved || !Array.isArray(saved.strokes) || ![1, 2].includes(saved.version)) return null;
  const legacyScale = saved.version === 1 ? A4_WIDTH / 1000 : 1;
  const strokes = saved.strokes.flatMap(stroke => {
    if (stroke?.tool === 'image') {
      if (saved.version !== 2 || !isSupportedImage(stroke.mime, stroke.data) ||
          ![stroke.x, stroke.y, stroke.width, stroke.height].every(Number.isFinite) ||
          stroke.x < 0 || stroke.y < 0 || stroke.width <= 0 || stroke.height <= 0) return [];
      const image = { ...stroke };
      if (image.matrix !== undefined && !isValidImageMatrix(image.matrix)) delete image.matrix;
      if (image.quad !== undefined && !isValidQuadrilateral(image.quad)) delete image.quad;
      return [image];
    }
    if (!stroke || !['pen', 'erase', 'white'].includes(stroke.tool) || !Array.isArray(stroke.points)) return [];
    const points = stroke.points.flatMap(rawPoint => {
      const point = readPoint(rawPoint);
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return [];
      const normalized = {
        x: point.x * legacyScale,
        y: point.y * legacyScale,
        pressure: Number.isFinite(point.pressure) ? Math.max(0, Math.min(1, point.pressure)) : 1
      };
      if (Number.isFinite(point.time)) normalized.time = point.time;
      if (rawPoint.move) normalized.move = true;
      return [normalized];
    });
    if (!points.length) return [];
    const width = Number.isFinite(stroke.width) && stroke.width > 0
      ? stroke.width * legacyScale
      : (stroke.tool === 'pen' ? 3 : 20) * legacyScale;
    return [{ ...stroke, width, points }];
  });
  return { ...saved, version: 2, width: A4_WIDTH, strokes };
}

function segmentDistance(start, end, otherStart, otherEnd) {
  const cross = (a, b, point) => (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
  const first = cross(start, end, otherStart);
  const second = cross(start, end, otherEnd);
  const third = cross(otherStart, otherEnd, start);
  const fourth = cross(otherStart, otherEnd, end);
  if (first * second < 0 && third * fourth < 0) return 0;
  return Math.min(pointDistance(start, otherStart, otherEnd), pointDistance(end, otherStart, otherEnd), pointDistance(otherStart, start, end), pointDistance(otherEnd, start, end));
}

function segmentsCross(start, end, otherStart, otherEnd) {
  const cross = (a, b, point) => (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
  return cross(start, end, otherStart) * cross(start, end, otherEnd) < 0 &&
    cross(otherStart, otherEnd, start) * cross(otherStart, otherEnd, end) < 0;
}

// Esito di un gesto con lo strumento selezione. Il tratto sotto il puntatore alla pressione conta
// solo se il gesto è un clic: se l'utente trascina vuole il rettangolo, anche partendo da un tratto.
export function resolveSelectionGesture(strokes, points, hitIndex, clickTolerance = 3) {
  const start = points[0];
  const end = points.at(-1);
  const isClick = Math.hypot(end.x - start.x, end.y - start.y) <= clickTolerance;
  if (isClick) return hitIndex === null || hitIndex === undefined ? [] : [hitIndex];
  return selectStrokes(strokes, createShapePoints('rectangle', start, end));
}

// Porta i tratti selezionati sopra tutti gli altri o sotto, senza cambiare il loro ordine relativo.
export function reorderStrokes(strokes, indices, direction) {
  const selected = new Set(indices);
  const picked = strokes.filter((stroke, index) => selected.has(index));
  const others = strokes.filter((stroke, index) => !selected.has(index));
  const reordered = direction === 'front' ? [...others, ...picked] : [...picked, ...others];
  if (reordered.every((stroke, index) => stroke === strokes[index])) return { strokes, indices: [...indices] };
  const first = direction === 'front' ? others.length : 0;
  return { strokes: reordered, indices: picked.map((stroke, index) => first + index) };
}

// Aggiunge un tratto nuovo. L'evidenziatore va sotto l'inchiostro, come su carta: subito sopra
// l'ultima immagine (per poter evidenziare uno screenshot) e sopra gli evidenziatori già lì, ma
// sotto la prima penna o forma che segue. Uno spostato in primo piano dall'utente resta dov'è.
export function addStroke(strokes, stroke) {
  if (!stroke.highlighter) return [...strokes, stroke];
  let start = 0;
  for (let index = strokes.length - 1; index >= 0; index--) {
    if (strokes[index]?.tool === 'image') {
      start = index + 1;
      break;
    }
  }
  let position = strokes.length;
  for (let index = start; index < strokes.length; index++) {
    if (!strokes[index]?.highlighter) {
      position = index;
      break;
    }
  }
  return [...strokes.slice(0, position), stroke, ...strokes.slice(position)];
}

export function selectStrokes(strokes, region) {
  if (region.length < 3) return [];
  const inside = point => {
    for (let index = 0; index < region.length; index++) {
      const start = region[index];
      const end = region[(index + 1) % region.length];
      if (pointDistance([point.x, point.y], [start.x, start.y], [end.x, end.y]) < 1e-7) return true;
    }
    let contained = false;
    for (let index = 0, previous = region.length - 1; index < region.length; previous = index++) {
      const a = region[index];
      const b = region[previous];
      if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) contained = !contained;
    }
    return contained;
  };
  const boundaryDistance = point => {
    let distance = Infinity;
    for (let index = 0; index < region.length; index++) {
      const start = region[index];
      const end = region[(index + 1) % region.length];
      distance = Math.min(distance, pointDistance([point.x, point.y], [start.x, start.y], [end.x, end.y]));
    }
    return distance;
  };
  const containsSegment = (start, end, radius = 0) => {
    const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    if (![start, midpoint, end].every(point => inside(point) && boundaryDistance(point) + 1e-7 >= radius)) return false;
    for (let index = 0; index < region.length; index++) {
      const edgeStart = region[index];
      const edgeEnd = region[(index + 1) % region.length];
      const segmentStart = [start.x, start.y];
      const segmentEnd = [end.x, end.y];
      const boundaryStart = [edgeStart.x, edgeStart.y];
      const boundaryEnd = [edgeEnd.x, edgeEnd.y];
      const distance = segmentDistance(segmentStart, segmentEnd, boundaryStart, boundaryEnd);
      if (radius > 0 ? distance + 1e-7 < radius : segmentsCross(segmentStart, segmentEnd, boundaryStart, boundaryEnd)) return false;
    }
    return true;
  };
  return strokes.flatMap((stroke, strokeIndex) => {
    if (stroke.tool === 'image') {
      if (![stroke.x, stroke.y, stroke.width, stroke.height].every(Number.isFinite) || stroke.width <= 0 || stroke.height <= 0) return [];
      const corners = imageCorners(stroke);
      if (!corners.every(inside)) return [];
      for (let index = 0; index < corners.length; index++) {
        if (!containsSegment(corners[index], corners[(index + 1) % corners.length])) return [];
      }
      return [strokeIndex];
    }
    const points = stroke.points?.map(readPoint);
    if (!points?.length) return [];
    const radii = points.map(point => pointWidth(stroke, point) / 2);
    if (!points.every((point, index) => inside(point) && boundaryDistance(point) + 1e-7 >= radii[index])) return [];
    for (let index = 1; index < points.length; index++) {
      if (stroke.points[index]?.move) continue;
      if (!containsSegment(points[index - 1], points[index], Math.max(radii[index - 1], radii[index]))) return [];
    }
    return [strokeIndex];
  });
}

export function getResizeTransform(handle, bounds, start, point) {
  const centerX = (bounds.left + bounds.right) / 2;
  const centerY = (bounds.top + bounds.bottom) / 2;
  const handles = {
    nw: [{ x: bounds.left, y: bounds.top }, { x: bounds.right, y: bounds.bottom }, true, true],
    n: [{ x: centerX, y: bounds.top }, { x: centerX, y: bounds.bottom }, false, true],
    ne: [{ x: bounds.right, y: bounds.top }, { x: bounds.left, y: bounds.bottom }, true, true],
    e: [{ x: bounds.right, y: centerY }, { x: bounds.left, y: centerY }, true, false],
    se: [{ x: bounds.right, y: bounds.bottom }, { x: bounds.left, y: bounds.top }, true, true],
    s: [{ x: centerX, y: bounds.bottom }, { x: centerX, y: bounds.top }, false, true],
    sw: [{ x: bounds.left, y: bounds.bottom }, { x: bounds.right, y: bounds.top }, true, true],
    w: [{ x: bounds.left, y: centerY }, { x: bounds.right, y: centerY }, true, false]
  };
  const [origin, anchor, horizontal, vertical] = handles[handle] || handles.se;
  const clampScale = scale => scale < 0 ? Math.max(-20, Math.min(-0.05, scale)) : Math.min(20, Math.max(0.05, scale));
  const factor = (value, pointerStart, origin, fixed) => clampScale(1 + (value - pointerStart) / (origin - fixed));
  const diagonal = (origin.x - anchor.x) ** 2 + (origin.y - anchor.y) ** 2;
  const uniformScale = horizontal && vertical
    ? clampScale(1 + ((point.x - start.x) * (origin.x - anchor.x) + (point.y - start.y) * (origin.y - anchor.y)) / diagonal)
    : null;
  return {
    x: anchor.x,
    y: anchor.y,
    scaleX: horizontal ? uniformScale ?? factor(point.x, start.x, origin.x, anchor.x) : 1,
    scaleY: vertical ? uniformScale ?? factor(point.y, start.y, origin.y, anchor.y) : 1
  };
}

// Inclinazione a parallelogramma: il lato `handle` della selezione viene traslato rigidamente di
// (point - start) mentre il lato opposto resta fermo. Ogni punto si sposta in proporzione alla
// sua distanza dal lato fermo, quindi la trasformazione è affine: rette e parallele sono
// preservate (proiezione parallela, adatta a portare una figura da un piano all'altro).
// Restituisce la matrice [a, b, c, d, e, f] con x' = a x + c y + e, y' = b x + d y + f,
// oppure null se la selezione verrebbe schiacciata (|det| < 0.05).
export function getSkewTransform(handle, bounds, start, point) {
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  let affine;
  if (handle === 'e' && width > 0) affine = [1 + dx / width, dy / width, 0, 1, -bounds.left * dx / width, -bounds.left * dy / width];
  else if (handle === 'w' && width > 0) affine = [1 - dx / width, -dy / width, 0, 1, bounds.right * dx / width, bounds.right * dy / width];
  else if (handle === 's' && height > 0) affine = [1, 0, dx / height, 1 + dy / height, -bounds.top * dx / height, -bounds.top * dy / height];
  else if (handle === 'n' && height > 0) affine = [1, 0, -dx / height, 1 - dy / height, bounds.bottom * dx / height, bounds.bottom * dy / height];
  else return null;
  const determinant = affine[0] * affine[3] - affine[1] * affine[2];
  return Math.abs(determinant) < 0.05 ? null : { affine };
}

function transformAffine(strokes, indices, [a, b, c, d, e, f]) {
  const selected = new Set(indices);
  const map = point => ({ x: a * point.x + c * point.y + e, y: b * point.x + d * point.y + f });
  const widthScale = Math.sqrt(Math.abs(a * d - b * c));
  return strokes.map((stroke, index) => {
    if (!selected.has(index)) return stroke;
    if (stroke.tool === 'image') {
      if (isValidQuadrilateral(stroke.quad)) return { ...stroke, quad: stroke.quad.map(map) };
      const center = map({ x: stroke.x + stroke.width / 2, y: stroke.y + stroke.height / 2 });
      const [m0, m1, m2, m3] = imageMatrix(stroke);
      return {
        ...stroke,
        x: center.x - stroke.width / 2,
        y: center.y - stroke.height / 2,
        matrix: [a * m0 + c * m1, b * m0 + d * m1, a * m2 + c * m3, b * m2 + d * m3],
        rotation: 0,
        flipX: false,
        flipY: false
      };
    }
    return {
      ...stroke,
      width: strokeWidth(stroke) * widthScale,
      points: stroke.points.map(rawPoint => {
        const point = readPoint(rawPoint);
        return { ...rawPoint, ...map(point), pressure: point.pressure };
      })
    };
  });
}

export function transformStrokes(strokes, indices, transform = {}) {
  const { x = 0, y = 0, scale = 1, scaleX = scale, scaleY = scale, angle = 0, dx = 0, dy = 0, affine } = transform;
  if (affine) return transformAffine(strokes, indices, affine);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const transformPoint = point => {
    const scaledX = (point.x - x) * scaleX;
    const scaledY = (point.y - y) * scaleY;
    return {
      x: x + scaledX * cosine - scaledY * sine + dx,
      y: y + scaledX * sine + scaledY * cosine + dy
    };
  };
  return strokes.map((stroke, index) => {
    if (!indices.includes(index)) return stroke;
    if (stroke.tool === 'image') {
      if (isValidQuadrilateral(stroke.quad)) return { ...stroke, quad: stroke.quad.map(transformPoint) };
      const center = transformPoint({ x: stroke.x + stroke.width / 2, y: stroke.y + stroke.height / 2 });
      if (stroke.matrix) {
        const outerA = cosine * scaleX;
        const outerB = sine * scaleX;
        const outerC = -sine * scaleY;
        const outerD = cosine * scaleY;
        const [a, b, c, d] = imageMatrix(stroke);
        return {
          ...stroke,
          x: center.x - stroke.width / 2,
          y: center.y - stroke.height / 2,
          matrix: [outerA * a + outerC * b, outerB * a + outerD * b, outerA * c + outerC * d, outerB * c + outerD * d],
          rotation: 0,
          flipX: false,
          flipY: false
        };
      }
      const width = stroke.width * Math.abs(scaleX);
      const height = stroke.height * Math.abs(scaleY);
      const mirrored = (scaleX < 0) !== (scaleY < 0);
      return {
        ...stroke,
        x: center.x - width / 2,
        y: center.y - height / 2,
        width,
        height,
        rotation: mirrored ? -(stroke.rotation || 0) + angle : (stroke.rotation || 0) + angle,
        flipX: scaleX < 0 ? !stroke.flipX : Boolean(stroke.flipX),
        flipY: scaleY < 0 ? !stroke.flipY : Boolean(stroke.flipY)
      };
    }
    const widthScale = Math.sqrt(Math.abs(scaleX * scaleY));
    return {
      ...stroke,
      width: strokeWidth(stroke) * widthScale,
      points: stroke.points.map(rawPoint => {
        const point = readPoint(rawPoint);
        return { ...rawPoint, ...transformPoint(point), pressure: point.pressure };
      })
    };
  });
}

export function updateSelectedStrokes(strokes, indices, update) {
  const selected = new Set(indices);
  return strokes.map((stroke, index) => selected.has(index) && stroke.tool === 'pen'
    ? { ...stroke, ...update(stroke) }
    : stroke);
}

export function duplicateSelectedStrokes(strokes, indices, { dx = 16, dy = 16 } = {}) {
  const selected = indices.map(index => strokes[index]).filter(Boolean);
  const bounds = getContentBounds(selected);
  if (!bounds) return [];
  const offsetX = Math.max(-bounds.left, Math.min(A4_WIDTH - bounds.right, dx));
  const offsetY = Math.max(-bounds.top, dy);
  return selected.map(stroke => ({
    ...stroke,
    ...(stroke.tool === 'image'
      ? {
        x: stroke.x + offsetX,
        y: stroke.y + offsetY,
        ...(isValidQuadrilateral(stroke.quad)
          ? { quad: stroke.quad.map(point => ({ x: point.x + offsetX, y: point.y + offsetY })) }
          : {})
      }
      : {}),
    ...(stroke.tool === 'image' ? {} : { points: stroke.points.map(rawPoint => {
      const point = readPoint(rawPoint);
      const copied = { x: point.x + offsetX, y: point.y + offsetY, pressure: point.pressure };
      if (Number.isFinite(point.time)) copied.time = point.time;
      if (rawPoint.move) copied.move = true;
      return copied;
    }) })
  }));
}

// Copia i tratti della clipboard centrandoli sul punto indicato; duplicateSelectedStrokes li
// trattiene dentro il foglio quando il punto è vicino a un bordo.
export function pasteStrokesAt(clipboard, point) {
  const bounds = getContentBounds(clipboard);
  if (!bounds) return [];
  return duplicateSelectedStrokes(clipboard, clipboard.map((stroke, index) => index), {
    dx: point.x - (bounds.left + bounds.right) / 2,
    dy: point.y - (bounds.top + bounds.bottom) / 2
  });
}

export function eraseStrokes(strokes, path, radius = 10) {
  if (!path.length) return strokes;
  const eraser = (path.length === 1 ? [path[0], path[0]] : path).map(readPoint);
  const eraserPoints = eraser.map(point => [point.x, point.y]);
  return strokes.flatMap(stroke => {
    if (stroke.tool !== 'pen' || !stroke.points?.length) return [stroke];
    const points = stroke.points.map(readPoint);
    const threshold = radius + strokeWidth(stroke) / 2;
    const erased = (start, end) => {
      for (let index = 1; index < eraserPoints.length; index++) {
        if (segmentDistance([start.x, start.y], [end.x, end.y], eraserPoints[index - 1], eraserPoints[index]) <= threshold) return true;
      }
      return false;
    };

    if (points.length === 1) return erased(points[0], points[0]) ? [] : [stroke];

    if (stroke.shape || !stroke.points.some(point => point.move)) {
      for (let index = 1; index < points.length; index++) {
        if (stroke.points[index]?.move) continue;
        if (erased(points[index - 1], points[index])) return [];
      }
      return [stroke];
    }

    let fragment = [stroke.points[0]];
    const fragments = [];
    const finishFragment = () => {
      if (fragment.length > 1) fragments.push({ ...stroke, points: fragment });
      fragment = [];
    };
    let didErase = false;
    for (let index = 1; index < points.length; index++) {
      if (stroke.points[index]?.move) {
        finishFragment();
        fragment = [stroke.points[index]];
      } else if (erased(points[index - 1], points[index])) {
        didErase = true;
        finishFragment();
      } else {
        if (!fragment.length) fragment.push(stroke.points[index - 1]);
        fragment.push(stroke.points[index]);
      }
    }
    if (!didErase) return [stroke];
    finishFragment();
    return fragments;
  });
}

export function applyStandardErase(strokes, path, radius = 10) {
  if (!Array.isArray(strokes)) return [];
  return splitPenStrokesByErase(strokes.filter(Boolean), path, radius).filter(stroke => stroke?.tool !== 'erase');
}

export function splitPenStrokesByErase(strokes, path, radius = 10) {
  if (!path.length) return strokes;
  const eraser = (path.length === 1 ? [path[0], path[0]] : path).map(readPoint);
  const eraserPoints = eraser.map(point => [point.x, point.y]);
  return strokes.flatMap(stroke => {
    if (!stroke) return [];
    if (stroke.tool !== 'pen' || !stroke.points?.length) return [stroke];
    const points = stroke.points.map(readPoint);
    const threshold = radius + strokeWidth(stroke) / 2;
    const erased = (start, end) => {
      for (let index = 1; index < eraserPoints.length; index++) {
        if (segmentDistance([start.x, start.y], [end.x, end.y], eraserPoints[index - 1], eraserPoints[index]) <= threshold) return true;
      }
      return false;
    };
    if (points.length === 1) return erased(points[0], points[0]) ? [] : [stroke];
    const erasedRange = (start, end, eraserStart, eraserEnd) => {
      if (segmentDistance([start.x, start.y], [end.x, end.y], eraserStart, eraserEnd) > threshold) return null;
      const distanceAt = amount => pointDistance([
        start.x + (end.x - start.x) * amount,
        start.y + (end.y - start.y) * amount
      ], eraserStart, eraserEnd);
      let minimumStart = 0;
      let minimumEnd = 1;
      for (let iteration = 0; iteration < 24; iteration++) {
        const first = (2 * minimumStart + minimumEnd) / 3;
        const second = (minimumStart + 2 * minimumEnd) / 3;
        if (distanceAt(first) <= distanceAt(second)) minimumEnd = second;
        else minimumStart = first;
      }
      const minimum = (minimumStart + minimumEnd) / 2;
      let from = 0;
      let to = 1;
      if (distanceAt(0) > threshold) {
        let outside = 0;
        let inside = minimum;
        for (let iteration = 0; iteration < 24; iteration++) {
          const middle = (outside + inside) / 2;
          if (distanceAt(middle) <= threshold) inside = middle;
          else outside = middle;
        }
        from = inside;
      }
      if (distanceAt(1) > threshold) {
        let inside = minimum;
        let outside = 1;
        for (let iteration = 0; iteration < 24; iteration++) {
          const middle = (inside + outside) / 2;
          if (distanceAt(middle) <= threshold) inside = middle;
          else outside = middle;
        }
        to = inside;
      }
      return [from, to];
    };
    const pointAt = (rawStart, rawEnd, start, end, amount) => {
      if (amount <= 0) return rawStart;
      if (amount >= 1) return rawEnd;
      const point = {
        x: start.x + (end.x - start.x) * amount,
        y: start.y + (end.y - start.y) * amount,
        pressure: start.pressure + (end.pressure - start.pressure) * amount
      };
      if (Number.isFinite(start.time) && Number.isFinite(end.time)) {
        point.time = start.time + (end.time - start.time) * amount;
      }
      return point;
    };

    let didErase = false;
    let fragment = [stroke.points[0]];
    const fragments = [];
    const finishFragment = () => {
      if (fragment.length > 1) fragments.push({ ...stroke, points: fragment });
      fragment = [];
    };

    for (let index = 1; index < points.length; index++) {
      if (stroke.points[index]?.move) {
        finishFragment();
        fragment = [stroke.points[index]];
      } else {
        const start = points[index - 1];
        const end = points[index];
        const intervals = [];
        for (let pathIndex = 1; pathIndex < eraserPoints.length; pathIndex++) {
          const interval = erasedRange(start, end, eraserPoints[pathIndex - 1], eraserPoints[pathIndex]);
          if (interval) intervals.push(interval);
        }
        if (!intervals.length) {
          if (!fragment.length) fragment.push(stroke.points[index - 1]);
          fragment.push(stroke.points[index]);
          continue;
        }
        didErase = true;
        intervals.sort((first, second) => first[0] - second[0]);
        const merged = [];
        for (const interval of intervals) {
          const previous = merged.at(-1);
          if (previous && interval[0] <= previous[1] + 1e-9) previous[1] = Math.max(previous[1], interval[1]);
          else merged.push([...interval]);
        }
        const appendSafeRun = (from, to) => {
          if (to - from <= 1e-9) return;
          if (from > 0) finishFragment();
          if (!fragment.length) fragment.push(pointAt(stroke.points[index - 1], stroke.points[index], start, end, from));
          fragment.push(pointAt(stroke.points[index - 1], stroke.points[index], start, end, to));
          if (to < 1) finishFragment();
        };
        let cursor = 0;
        for (const [from, to] of merged) {
          if (from > cursor) appendSafeRun(cursor, from);
          else finishFragment();
          cursor = Math.max(cursor, to);
        }
        if (cursor < 1) appendSafeRun(cursor, 1);
        else finishFragment();
      }
    }
    if (!didErase) return [stroke];
    finishFragment();
    if (fragments.length > 1 && !stroke.points.some((point, index) => index > 0 && point?.move) &&
        Math.hypot(points[0].x - points.at(-1).x, points[0].y - points.at(-1).y) < 1e-9) {
      const first = fragments[0];
      const last = fragments.at(-1);
      const firstPoint = first.points[0];
      const lastPoint = last.points.at(-1);
      if (Math.hypot(readPoint(firstPoint).x - readPoint(lastPoint).x, readPoint(firstPoint).y - readPoint(lastPoint).y) < 1e-9) {
        fragments[0] = { ...last, points: [...last.points, ...first.points.slice(1)] };
        fragments.pop();
      }
    }
    return fragments;
  });
}