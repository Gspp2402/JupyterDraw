import { INotebookTracker } from '@jupyterlab/notebook';
import { ICommandPalette, ToolbarButton } from '@jupyterlab/apputils';
import { addIcon, caretDownEmptyThinIcon, editIcon, saveIcon } from '@jupyterlab/ui-components';
import { A4_HEIGHT, A4_WIDTH, addStroke, applyStandardErase, compactStrokes, connectedStrokeIndices, createCosinePoints, createFrameRender, createImageSaver, createMiddleClickPasteGuard, drawInSlices, createShapePoints, drawStroke, duplicateSelectedStrokes, eraseStrokes, getAutoScrollDeltas, getCanvasResolution, getChangedBounds, getClipboardShortcut, getContentBounds, getCosineConstruction, GRID_MM, getDashPattern, getDrawingImageName, getDrawingSource, getExpandedStageHeight, getExportFormat, getExportLayout, getHistoryShortcut, getImageMesh, getMenusToClose, getPointerPressure, getResizeTransform, getSelectionFrame, getSelectionPointerMode, getSelectionShortcut, getSkewTransform, getStrokeAtPoint, getToolStrokeWidth, isDotStroke, isPointInsideRect, isSupportedImage, joinStrokePoints, linearizeSpline, modulatePoints, needsImageRefresh, normalizeDrawing, parseFavoriteColors, parseOpacityPercent, pasteStrokesAt, readClipboard, saveDrawingImage, reorderStrokes, resolveSelectionGesture, shouldExpandStage, splitPenStrokesByErase, toDocumentPoint, transformStrokes, updateSelectedStrokes, writeClipboard, ZOOM_LEVELS, zoomScrollPosition } from './drawing.mjs';
import { HIGHLIGHT_CLASSES, toggleHighlight } from './highlight.mjs';
import { xournalIcons } from './xournal-icons.mjs';

const metadataKey = 'jupyter_draw';
// Chiave separata per lo stato dell'immagine: leggere o scrivere `jupyter_draw` copia tutti i
// tratti (MB su disegni lunghi), quindi qui si tiene solo { imageId, revision }.
const imageKey = 'jupyter_draw_image';
const favoriteColorsKey = 'jupyter-draw:favorite-colors';
const pngAttachment = 'jupyter-draw.png';
const svgAttachment = 'jupyter-draw.svg';
const tileHeight = 256;
const gridSize = GRID_MM * 96 / 25.4;

// Fogli aperti (elemento .jd-stage -> funzione che vi incolla) e ultima posizione del puntatore:
// la tastiera arriva al foglio con il focus, ma si incolla in quello sotto il puntatore.
const pasteTargets = new WeakMap();
let lastPointer = null;

function trackPointer(event) {
  lastPointer = { clientX: event.clientX, clientY: event.clientY };
}

// Il foglio si cerca al momento dell'incolla: dopo uno scorrimento, sotto un puntatore fermo
// può essercene un altro.
function getPasteTargetUnderPointer() {
  if (!lastPointer) return null;
  const stage = document.elementFromPoint(lastPointer.clientX, lastPointer.clientY)?.closest('.jd-stage');
  return pasteTargets.get(stage) ?? null;
}

function imageDataUrl(stroke) {
  return `data:${stroke.mime};base64,${stroke.data}`;
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Immagine non valida o non leggibile'));
    image.src = source;
  });
}

async function drawingImages(strokes) {
  const sources = [...new Set(strokes.filter(stroke => stroke?.tool === 'image').map(imageDataUrl))];
  const images = await Promise.all(sources.map(async source => [source, await loadImage(source)]));
  return new Map(images);
}

async function renderPng(strokes, scale) {
  const layout = getExportLayout(strokes, { scale });
  const images = await drawingImages(strokes);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  // Canvas in memoria, non sulla GPU: su GPU i blocchi di drawInSlices accumulerebbero solo
  // comandi, e tutto il disegno avverrebbe di colpo alla lettura per toBlob (secondi di blocco
  // misurati con 4000 tratti). In memoria ogni blocco è disegnato subito e toBlob non blocca.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.scale(scale, scale);
  context.translate(layout.offsetX, layout.offsetY);
  await drawInSlices(strokes.filter(Boolean), stroke => {
    drawStroke(context, stroke.tool === 'image' ? { ...stroke, image: images.get(imageDataUrl(stroke)) } : stroke);
  });
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = 'destination-over';
  context.globalAlpha = 1;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, layout.width, layout.height);
  return { canvas, layout };
}

function svgStroke(stroke, color, idPrefix = 'drawing') {
  if (stroke.tool === 'image') {
    const dataUrl = imageDataUrl(stroke);
    if (stroke.quad) {
      const mesh = getImageMesh(stroke, stroke.width, stroke.height);
      const definitions = mesh.map((triangle, index) => {
        const clipId = `${idPrefix}-mesh-${index}`;
        const path = triangle.destination.map((point, pointIndex) => `${pointIndex ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ') + ' Z';
        return `<clipPath id="${clipId}" clipPathUnits="userSpaceOnUse"><path d="${path}"/></clipPath>`;
      }).join('');
      const images = mesh.map((triangle, index) => `<image href="${dataUrl}" width="${stroke.width}" height="${stroke.height}" transform="matrix(${triangle.transform.join(' ')})" clip-path="url(#${idPrefix}-mesh-${index})"/>`).join('');
      return `<defs>${definitions}</defs>${images}`;
    }
    const imageTransform = stroke.matrix
      ? `matrix(${stroke.matrix.join(' ')})`
      : `rotate(${(stroke.rotation || 0) * 180 / Math.PI}) scale(${stroke.flipX ? -1 : 1} ${stroke.flipY ? -1 : 1})`;
    const transform = `translate(${stroke.x + stroke.width / 2} ${stroke.y + stroke.height / 2}) ${imageTransform} translate(${-stroke.width / 2} ${-stroke.height / 2})`;
    return `<image href="${dataUrl}" width="${stroke.width}" height="${stroke.height}" transform="${transform}"/>`;
  }
  if (!stroke.points?.length) return '';
  const points = stroke.points;
  const paint = color || (stroke.tool === 'white' ? '#ffffff' : (stroke.color || '#20242b'));
  const safePaint = /^#[\da-f]{6}$/i.test(paint) ? paint : '#20242b';
  const width = stroke.width || (stroke.tool === 'pen' ? 3 : 20);
  const dashPattern = stroke.tool === 'pen' ? getDashPattern(stroke.style, width) : [];
  const dash = dashPattern.length ? ` stroke-dasharray="${dashPattern.join(' ')}"` : '';
  if (!stroke.shape && isDotStroke(points)) {
    const point = Array.isArray(points[0]) ? { x: points[0][0], y: points[0][1], pressure: points[0][2] } : points[0];
    return `<circle cx="${point.x}" cy="${point.y}" r="${width * Math.max(0.1, Math.min(1, point.pressure ?? 1)) / 2}" fill="${safePaint}"/>`;
  }
  if (stroke.shape) {
    const path = points.map((point, index) => `${!index || point.move ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
    const strokeAttributes = stroke.fill && stroke.highlighter ? '' : ` stroke="${safePaint}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dash}`;
    return `<path d="${path}" fill="${stroke.fill ? safePaint : 'none'}"${strokeAttributes}/>`;
  }
  if ((stroke.fill || stroke.highlighter) && points.length > 1) {
    const path = [`M ${points[0].x} ${points[0].y}`];
    for (let index = 1; index < points.length; index++) {
      const start = points[index - 1];
      const end = points[index];
      const endX = index === points.length - 1 ? end.x : (start.x + end.x) / 2;
      const endY = index === points.length - 1 ? end.y : (start.y + end.y) / 2;
      path.push(`Q ${start.x} ${start.y} ${endX} ${endY}`);
    }
    const fill = stroke.fill ? `<path d="${path.join(' ')}" fill="${safePaint}"/>` : '';
    if (stroke.highlighter) return `${fill}<path d="${path.join(' ')}" stroke="${safePaint}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round"${dash}/>`;
    return fill + svgStroke({ ...stroke, fill: false }, color);
  }
  const paths = [];
  {
    for (let index = 1; index < points.length; index++) {
      const start = points[index - 1];
      const end = points[index];
      const previous = points[index - 2] || start;
      const next = points[index + 1] || end;
      const startX = index === 1 ? start.x : (previous.x + start.x) / 2;
      const startY = index === 1 ? start.y : (previous.y + start.y) / 2;
      const endX = index === points.length - 1 ? end.x : (start.x + end.x) / 2;
      const endY = index === points.length - 1 ? end.y : (start.y + end.y) / 2;
      const pressure = ((start.pressure ?? 1) + (end.pressure ?? 1)) / 2;
      paths.push(`<path d="M ${startX} ${startY} Q ${start.x} ${start.y} ${endX} ${endY}" stroke-width="${width * pressure}"/>`);
    }
  }
  return paths.map(path => path.replace('/>', ` stroke="${safePaint}" fill="none" stroke-linecap="round" stroke-linejoin="round"${dash}/>`)).join('');
}

function createSvg(strokes, layout) {
  const logicalHeight = layout.height / layout.scale;
  const definitions = [];
  let content = '';
  for (const [index, stroke] of strokes.entries()) {
    if (stroke.tool === 'erase') {
      const maskId = `erase-${index}`;
      definitions.push(`<mask id="${maskId}" maskUnits="userSpaceOnUse" x="${-layout.offsetX}" y="${-layout.offsetY}" width="${A4_WIDTH}" height="${logicalHeight}"><rect x="${-layout.offsetX}" y="${-layout.offsetY}" width="${A4_WIDTH}" height="${logicalHeight}" fill="white"/>${svgStroke(stroke, '#000000', `erase-${index}`)}</mask>`);
      content = `<g mask="url(#${maskId})">${content}</g>`;
    } else {
      const opacity = stroke.tool === 'pen' && Number.isFinite(stroke.opacity) ? Math.max(0, Math.min(1, stroke.opacity)) : 1;
      content += `<g opacity="${opacity}">${svgStroke(stroke, undefined, `stroke-${index}`)}</g>`;
    }
  }
  const heightMm = logicalHeight * 25.4 / 96;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="${heightMm}mm" viewBox="0 0 ${A4_WIDTH} ${logicalHeight}"><defs>${definitions.join('')}</defs><rect width="${A4_WIDTH}" height="${logicalHeight}" fill="white"/><g transform="translate(${layout.offsetX} ${layout.offsetY})">${content}</g></svg>`;
}

function encodeBase64(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

// toBlob codifica il PNG fuori dal thread principale: l'interfaccia resta reattiva.
function canvasToBase64(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (!blob) return reject(new Error('codifica PNG non riuscita'));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  }, 'image/png'));
}

async function saveDrawing(strokes, panel, contents, imageId) {
  const { format, scale } = getExportFormat(strokes);
  const content = format === 'png'
    ? await canvasToBase64((await renderPng(strokes, scale)).canvas)
    : encodeBase64(createSvg(strokes, getExportLayout(strokes)));
  const imageName = getDrawingImageName(imageId, format);
  await saveDrawingImage(contents, panel.context.path, imageName, content);
  return imageName;
}

// Segna che il file corrisponde alla revisione dei tratti e aggiorna il testo della cella, così
// JupyterLab ridisegna l'anteprima con il file nuovo.
function markImageSaved(model, imageId, revision, imageName) {
  model.transact(() => {
    model.setMetadata(imageKey, { imageId, revision });
    model.setSource(getDrawingSource(imageName, revision));
  });
}

// Rete di sicurezza all'apertura del notebook: rigenera le immagini rimaste indietro rispetto
// ai tratti (es. browser chiuso senza premere "Fine").
async function refreshStaleImages(panel, contents) {
  await panel.context.ready;
  if (panel.model?.readOnly) return;
  for (const model of panel.model.sharedModel.cells) {
    const saved = model.getMetadata(metadataKey);
    if (!needsImageRefresh(saved, model.getMetadata(imageKey))) continue;
    const drawing = normalizeDrawing(saved);
    if (!drawing) continue;
    try {
      const imageName = await saveDrawing(drawing.strokes, panel, contents, saved.imageId);
      markImageSaved(model, saved.imageId, saved.revision, imageName);
    } catch (error) {
      console.error('Jupyter Draw:', error);
    }
  }
}

function createEditor(cell, panel, contents) {
  if (cell.node.querySelector('.jd-editor')) return;
  const model = cell.model.sharedModel;
  const initialMetadata = model.getMetadata(metadataKey);
  const drawing = normalizeDrawing(initialMetadata);
  if (!drawing) return;
  let strokes = drawing.strokes;
  let tool = 'pen';
  let inkTool = 'pen';
  let current = null;
  let dragPointer = null;
  let autoScrollFrame = null;
  let spline = null;
  let cosine = null;
  // Curve già scelte per "Modula": prima il segnale, poi la finestra. Ognuna può essere fatta
  // di più tratti (una funzione disegnata a linee).
  let modulation = [];
  let selection = null;
  let pasteCount = 0;
  let stageHeight = A4_HEIGHT;
  let zoom = 1;
  let dpr = getCanvasResolution(zoom, window.devicePixelRatio || 1);
  const imageId = Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');
  // L'immagine si rigenera solo su "Fine" e Ctrl+S: a risoluzione di stampa costa qualche
  // centinaio di millisecondi e non deve interrompere la scrittura. I tratti invece sono
  // salvati subito nei metadati della cella.
  // Revisione dei tratti tenuta in memoria: rileggerla dai metadati copierebbe tutto il disegno.
  let revision = initialMetadata?.revision || 0;
  const imageSaver = createImageSaver(async ({ snapshot, revision: savedRevision }) => {
    const imageName = await saveDrawing(snapshot, panel, contents, imageId);
    // Se nel frattempo il disegno è cambiato, ci penserà il salvataggio successivo.
    if (savedRevision === revision) markImageSaved(model, imageId, savedRevision, imageName);
  });
  const undoStack = [];
  const redoStack = [];
  const tiles = new Map();
  const strokeTiles = new Map();
  let strokeBounds = new WeakMap();
  const packedStrokes = new WeakMap();
  const imageCache = new Map();

  const editor = document.createElement('div');
  editor.className = 'jd-editor';
  const toolbar = document.createElement('div');
  toolbar.className = 'jd-toolbar';
  const makeButton = (label, className = '') => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (className) button.className = className;
    return button;
  };
  const setIcon = (container, svgText) => {
    const svg = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement;
    container.replaceChildren(document.importNode(svg, true));
  };
  const closeOtherMenus = details => details.addEventListener('toggle', () => {
    if (details.open) {
      for (const other of toolbar.querySelectorAll('.jd-menu[open]')) {
        if (other !== details) other.open = false;
      }
    }
  });
  const iconButton = (label, icon) => {
    const button = makeButton('');
    button.className = 'jd-icon-button';
    button.title = label;
    button.setAttribute('aria-label', label);
    if (typeof icon === 'string') setIcon(button, icon);
    else icon.element({ container: button });
    return button;
  };
  const makeMenu = (label, options, initial, preview = false, icons = null) => {
    const details = document.createElement('details');
    details.className = 'jd-menu';
    closeOtherMenus(details);
    const summary = document.createElement('summary');
    summary.title = label;
    summary.setAttribute('aria-label', label);
    caretDownEmptyThinIcon.element({ container: summary });
    const list = document.createElement('div');
    list.className = 'jd-menu-list';
    const menu = { node: details, value: initial, onchange: null };
    for (const [value, text] of options) {
      const option = makeButton('');
      option.className = 'jd-menu-option';
      option.setAttribute('aria-pressed', String(value === initial));
      const indicator = document.createElement('span');
      indicator.className = 'jd-menu-indicator';
      option.append(indicator);
      if (icons?.[value]) {
        const icon = document.createElement('span');
        icon.className = 'jd-menu-icon';
        setIcon(icon, icons[value]);
        option.append(icon);
      }
      if (preview) {
        const line = document.createElement('span');
        line.className = `jd-line-preview jd-line-${value}`;
        option.append(line);
      }
      option.append(document.createTextNode(text));
      option.onclick = () => {
        menu.value = value;
        for (const sibling of list.children) sibling.setAttribute('aria-pressed', String(sibling === option));
        details.open = false;
        menu.onchange?.();
      };
      list.append(option);
    }
    details.append(summary, list);
    return menu;
  };
  const pen = iconButton('Penna', xournalIcons.pencil);
  const highlighter = iconButton('Evidenziatore', xournalIcons.highlighter);
  highlighter.classList.add('jd-highlighter');
  let fillEnabled = false;
  const fill = iconButton('Riempi', xournalIcons.fill);
  fill.setAttribute('aria-pressed', 'false');
  const opacity = document.createElement('input');
  opacity.type = 'range';
  opacity.min = '0';
  opacity.max = '100';
  opacity.value = '100';
  opacity.title = 'Opacità';
  opacity.setAttribute('aria-label', 'Opacità');
  const opacityMenu = document.createElement('details');
  opacityMenu.className = 'jd-menu jd-opacity';
  closeOtherMenus(opacityMenu);
  const opacitySummary = document.createElement('summary');
  opacitySummary.title = 'Opacità';
  opacitySummary.setAttribute('aria-label', 'Opacità');
  setIcon(opacitySummary, xournalIcons.opacity);
  // Campo di testo accanto allo slider: mostra la percentuale e permette di scriverla a mano.
  const opacityValue = document.createElement('input');
  opacityValue.type = 'text';
  opacityValue.inputMode = 'numeric';
  opacityValue.className = 'jd-opacity-value';
  opacityValue.title = 'Opacità (%)';
  opacityValue.setAttribute('aria-label', 'Opacità in percentuale');
  const opacityUnit = document.createElement('span');
  opacityUnit.className = 'jd-opacity-unit';
  opacityUnit.textContent = '%';
  const opacityPanel = document.createElement('div');
  opacityPanel.className = 'jd-menu-list';
  opacityPanel.append(opacity, opacityValue, opacityUnit);
  opacityMenu.append(opacitySummary, opacityPanel);
  const penStyle = makeMenu('Stile della penna', [['solid', 'standard'], ['dashed', 'tratteggiato'], ['dashdot', 'tratteggiato-puntinato'], ['dotted', 'puntinato']], 'solid', true);
  const color = document.createElement('input');
  color.type = 'color';
  color.value = '#20242b';
  color.setAttribute('aria-label', 'Colore della penna');
  const colors = document.createElement('div');
  colors.className = 'jd-colors';
  const favorites = document.createElement('div');
  favorites.className = 'jd-favorites';
  favorites.setAttribute('role', 'group');
  favorites.setAttribute('aria-label', 'Colori preferiti');
  const saveColor = iconButton('Salva colore nel preferito selezionato', saveIcon);
  let favoriteIndex = 0;
  let favoriteColors;
  function updateFavorites() {
    try {
      favoriteColors = parseFavoriteColors(window.localStorage.getItem(favoriteColorsKey));
    } catch {
      favoriteColors = parseFavoriteColors(null);
    }
    for (const [index, button] of [...favorites.children].entries()) {
      button.firstChild.style.backgroundColor = favoriteColors[index];
      button.title = `Colore preferito ${index + 1}: ${favoriteColors[index]}`;
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-pressed', String(index === favoriteIndex));
    }
    saveColor.title = `Salva colore nel preferito ${favoriteIndex + 1}`;
    saveColor.setAttribute('aria-label', saveColor.title);
  }
  for (let index = 0; index < parseFavoriteColors(null).length; index++) {
    const button = makeButton('');
    button.append(document.createElement('span'));
    button.onclick = () => {
      favoriteIndex = index;
      color.value = favoriteColors[index];
      updateFavorites();
      applySelectionColor();
    };
    favorites.append(button);
  }
  color.addEventListener('input', () => {
    updateFavorites();
    applySelectionColor();
  });
  saveColor.onclick = () => {
    const updated = [...favoriteColors];
    updated[favoriteIndex] = color.value;
    try {
      window.localStorage.setItem(favoriteColorsKey, JSON.stringify(updated));
      window.dispatchEvent(new Event(favoriteColorsKey));
    } catch {
      window.alert('Impossibile salvare i colori preferiti nel browser.');
    }
  };
  const syncFavorites = event => {
    if (event.type !== 'storage' || event.key === favoriteColorsKey || event.key === null) updateFavorites();
  };
  window.addEventListener(favoriteColorsKey, syncFavorites);
  window.addEventListener('storage', syncFavorites);
  updateFavorites();
  colors.append(color, favorites, saveColor);
  const width = document.createElement('div');
  width.className = 'jd-widths';
  width.setAttribute('role', 'group');
  width.setAttribute('aria-label', 'Spessore della penna e della gomma');
  width.value = '3';
  for (const [value, label] of [['1', 'Sottile'], ['3', 'Medio'], ['6', 'Spesso']]) {
    const button = makeButton('');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(value === width.value));
    const dot = document.createElement('span');
    dot.style.width = dot.style.height = `${4 + Number(value) * 1.5}px`;
    button.append(dot);
    button.onclick = () => {
      width.value = value;
      for (const sibling of width.children) sibling.setAttribute('aria-pressed', String(sibling === button));
      applySelectionProperty('width', stroke => getToolStrokeWidth('pen', Number(width.value), stroke.highlighter));
    };
    width.append(button);
  }
  const eraser = iconButton('Gomma', xournalIcons.eraser);
  const eraserStyle = makeMenu('Tipo di gomma', [['erase', 'standard'], ['white', 'sbianca'], ['stroke', 'cancella tratto']], 'stroke');
  const shapeIcons = {
    rectangle: xournalIcons.rectangle,
    ellipse: xournalIcons.ellipse,
    arrow: xournalIcons.arrow,
    'double-arrow': xournalIcons.doubleArrow,
    line: xournalIcons.line,
    cosine: xournalIcons.cosine,
    spline: xournalIcons.spline,
    modulate: xournalIcons.modulate
  };
  const shape = iconButton('Forme', shapeIcons.line);
  const shapeStyle = makeMenu('Tipo di forma', [['rectangle', 'Disegna rettangolo'], ['ellipse', 'Disegna ellisse'], ['arrow', 'Disegna freccia'], ['double-arrow', 'Disegna doppia freccia'], ['line', 'Disegna linea retta'], ['cosine', 'Disegna coseno'], ['spline', 'Disegna spline'], ['modulate', 'Modula due curve: segnale, finestra, zero']], 'line', false, shapeIcons);
  const select = iconButton('Seleziona rettangolo', xournalIcons.selectRect);
  const importImage = iconButton('Importa immagine', xournalIcons.image);
  const imageInput = document.createElement('input');
  imageInput.type = 'file';
  imageInput.accept = 'image/png,image/jpeg,image/webp';
  imageInput.className = 'jd-image-input';
  const done = makeButton('Fine', 'jd-done');
  toolbar.append(pen, penStyle.node, highlighter, eraser, eraserStyle.node, shape, shapeStyle.node, select, importImage, imageInput, colors, width, fill, opacityMenu, done);

  const viewport = document.createElement('div');
  viewport.className = 'jd-viewport';
  const stage = document.createElement('div');
  stage.className = 'jd-stage';
  stage.setAttribute('role', 'application');
  stage.setAttribute('aria-label', 'Area di disegno A4');
  stage.tabIndex = 0;
  const selectionBox = document.createElement('div');
  selectionBox.className = 'jd-selection';
  selectionBox.hidden = true;
  for (const [direction, cursor] of [['nw', 'nwse'], ['n', 'ns'], ['ne', 'nesw'], ['e', 'ew'], ['se', 'nwse'], ['s', 'ns'], ['sw', 'nesw'], ['w', 'ew']]) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = `jd-selection-handle jd-selection-resize jd-selection-${direction}`;
    handle.dataset.transform = `resize-${direction}`;
    handle.title = 'Ridimensiona selezione';
    handle.setAttribute('aria-label', `Ridimensiona selezione ${direction}`);
    selectionBox.append(handle);
  }
  // Maniglie di inclinazione: trascinare quella di un lato sposta rigidamente il lato
  // (il lato opposto resta fermo) e trasforma la selezione in un parallelogramma.
  for (const direction of ['n', 'e', 's', 'w']) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = `jd-selection-handle jd-selection-skew jd-selection-skew-${direction}`;
    handle.dataset.transform = `skew-${direction}`;
    handle.title = 'Inclina selezione';
    handle.setAttribute('aria-label', `Inclina selezione lato ${direction}`);
    selectionBox.append(handle);
  }
  {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'jd-selection-handle jd-selection-rotate';
    handle.dataset.transform = 'rotate';
    handle.title = 'Ruota selezione';
    handle.setAttribute('aria-label', 'Ruota selezione');
    selectionBox.append(handle);
  }
  const eraserCursor = document.createElement('div');
  eraserCursor.className = 'jd-eraser-cursor';
  eraserCursor.hidden = true;
  stage.append(selectionBox, eraserCursor);
  viewport.append(stage);
  editor.append(toolbar, viewport);
  cell.node.appendChild(editor);
  cell.node.classList.add('jd-editing');

  function remember() {
    undoStack.push(strokes);
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }

  function editorImage(stroke) {
    const source = imageDataUrl(stroke);
    if (imageCache.has(source)) return imageCache.get(source);
    const image = new Image();
    imageCache.set(source, image);
    image.onload = () => scheduledRender.schedule(true, true);
    image.onerror = () => console.error('Jupyter Draw: impossibile leggere un\'immagine incorporata.');
    image.src = source;
    return image;
  }

  function drawEditorStroke(context, stroke) {
    drawStroke(context, stroke.tool === 'image' ? { ...stroke, image: editorImage(stroke) } : stroke);
  }

  function tileTop(index) {
    return index * tileHeight;
  }

  function boundsOverlap(first, second) {
    return first && second && first.left <= second.right && first.right >= second.left && first.top <= second.bottom && first.bottom >= second.top;
  }

  function renderTile(index, redrawBase = true, dirtyBounds = null) {
    const tile = tiles.get(index);
    if (!tile) return;
    const top = tileTop(index);
    if (redrawBase) {
      const tileBounds = { left: 0, top, right: A4_WIDTH, bottom: top + tileHeight };
      if (!dirtyBounds || boundsOverlap(dirtyBounds, tileBounds)) {
        const repaint = dirtyBounds ? {
          left: Math.max(0, dirtyBounds.left - 2),
          top: Math.max(top, dirtyBounds.top - 2),
          right: Math.min(A4_WIDTH, dirtyBounds.right + 2),
          bottom: Math.min(top + tileHeight, dirtyBounds.bottom + 2)
        } : null;
        tile.baseContext.setTransform(dpr, 0, 0, dpr, 0, -top * dpr);
        if (repaint) {
          tile.baseContext.clearRect(repaint.left, repaint.top, repaint.right - repaint.left, repaint.bottom - repaint.top);
          tile.baseContext.save();
          tile.baseContext.beginPath();
          tile.baseContext.rect(repaint.left, repaint.top, repaint.right - repaint.left, repaint.bottom - repaint.top);
          tile.baseContext.clip();
        } else tile.baseContext.clearRect(0, top, A4_WIDTH, tileHeight);
        const visibleStrokes = current?.preview || strokeTiles.get(index) || [];
        for (const stroke of visibleStrokes) {
          if (repaint && !boundsOverlap(strokeBounds.get(stroke), repaint)) continue;
          drawEditorStroke(tile.baseContext, stroke);
        }
        if (current?.tool === 'erase') drawEditorStroke(tile.baseContext, current);
        if (repaint) tile.baseContext.restore();
      }
    }
    tile.overlayContext.setTransform(dpr, 0, 0, dpr, 0, -top * dpr);
    if (current?.shape) {
      const bounds = getContentBounds([current]);
      for (const area of [tile.shapeBounds, bounds]) {
        if (area) tile.overlayContext.clearRect(area.left - 2, area.top - 2, area.right - area.left + 4, area.bottom - area.top + 4);
      }
      tile.shapeBounds = bounds;
    } else if (current?.tool === 'pen' && !current.shape && !spline) {
      tile.shapeBounds = null;
      const bounds = getContentBounds([current]);
      const padding = 2 / dpr;
      tile.overlayContext.clearRect(bounds.left - padding, bounds.top - padding, bounds.right - bounds.left + padding * 2, bounds.bottom - bounds.top + padding * 2);
    } else {
      tile.shapeBounds = null;
      tile.overlayContext.clearRect(0, top, A4_WIDTH, tileHeight);
    }
    if (spline) {
      const knots = spline.hover ? [...spline.knots, { ...spline.hover, dx: 0, dy: 0 }] : spline.knots;
      drawEditorStroke(tile.overlayContext, { ...spline.stroke, points: linearizeSpline(knots) });
      tile.overlayContext.save();
      tile.overlayContext.strokeStyle = '#3086cf';
      tile.overlayContext.fillStyle = '#fff';
      tile.overlayContext.lineWidth = 1.5 / zoom;
      tile.overlayContext.setLineDash([]);
      for (const knot of spline.knots) {
        tile.overlayContext.beginPath();
        tile.overlayContext.moveTo(knot.x - knot.dx, knot.y - knot.dy);
        tile.overlayContext.lineTo(knot.x + knot.dx, knot.y + knot.dy);
        tile.overlayContext.stroke();
        tile.overlayContext.beginPath();
        tile.overlayContext.arc(knot.x, knot.y, 4 / zoom, 0, Math.PI * 2);
        tile.overlayContext.fill();
        tile.overlayContext.stroke();
      }
      tile.overlayContext.restore();
    }
    if (cosine) {
      const [start, opposite] = cosine.points;
      const construction = start && opposite && cosine.hover
        ? getCosineConstruction(start, opposite, cosine.hover)
        : null;
      if (construction && Math.abs(construction.period) >= 1e-6) {
        const points = createCosinePoints(start, opposite, cosine.hover);
        if (points.length) drawEditorStroke(tile.overlayContext, { ...cosine.stroke, points });
      }
      tile.overlayContext.save();
      tile.overlayContext.strokeStyle = '#3086cf';
      tile.overlayContext.fillStyle = '#fff';
      tile.overlayContext.lineWidth = 1.5 / zoom;
      tile.overlayContext.setLineDash([4 / zoom, 4 / zoom]);
      if (start && opposite) {
        tile.overlayContext.beginPath();
        tile.overlayContext.moveTo(start.x, start.y);
        tile.overlayContext.lineTo(opposite.x, opposite.y);
        tile.overlayContext.stroke();
      }
      if (construction) {
        tile.overlayContext.beginPath();
        tile.overlayContext.moveTo(construction.center.x, construction.center.y);
        tile.overlayContext.lineTo(construction.periodEnd.x, construction.periodEnd.y);
        tile.overlayContext.stroke();
        if (cosine.hover && Math.hypot(cosine.hover.x - construction.periodEnd.x, cosine.hover.y - construction.periodEnd.y) > 1e-6) {
          tile.overlayContext.strokeStyle = '#8ba5c1';
          tile.overlayContext.beginPath();
          tile.overlayContext.moveTo(cosine.hover.x, cosine.hover.y);
          tile.overlayContext.lineTo(construction.periodEnd.x, construction.periodEnd.y);
          tile.overlayContext.stroke();
        }
      }
      const markers = [...cosine.points];
      if (current?.tool === 'cosine' && cosine.hover) markers.push(cosine.hover);
      if (construction && Math.abs(construction.period) >= 1e-6) markers.push(construction.periodEnd);
      for (const marker of markers) {
        tile.overlayContext.beginPath();
        tile.overlayContext.arc(marker.x, marker.y, 4 / zoom, 0, Math.PI * 2);
        tile.overlayContext.fill();
        tile.overlayContext.stroke();
      }
      tile.overlayContext.restore();
    }
    for (const picked of modulation.flat()) {
      drawEditorStroke(tile.overlayContext, { ...picked, color: '#3086cf', width: (picked.width || 3) + 3 / zoom, opacity: 0.6, highlighter: false, fill: false });
    }
    if (current?.tool === 'select' && current.points.length > 1) {
      const points = createShapePoints('rectangle', current.points[0], current.points.at(-1));
      drawStroke(tile.overlayContext, { tool: 'pen', style: 'dashed', width: 1 / zoom, color: '#3086cf', shape: true, points });
    } else if (!['pan', 'move', 'resize', 'rotate', 'erase', 'stroke'].includes(current?.tool) && current?.points?.length) drawEditorStroke(tile.overlayContext, current);
  }

  function createTile(index) {
    const base = document.createElement('canvas');
    const overlay = document.createElement('canvas');
    base.width = overlay.width = Math.ceil(A4_WIDTH * dpr);
    base.height = overlay.height = Math.ceil(tileHeight * dpr);
    base.className = overlay.className = 'jd-tile';
    overlay.classList.add('jd-overlay');
    base.style.top = overlay.style.top = `${tileTop(index) * zoom}px`;
    stage.append(base, overlay);
    tiles.set(index, { base, overlay, baseContext: base.getContext('2d'), overlayContext: overlay.getContext('2d') });
    renderTile(index);
  }

  function indexStroke(stroke) {
    const bounds = strokeBounds.get(stroke) || getContentBounds([stroke]);
    if (!bounds) return;
    strokeBounds.set(stroke, bounds);
    const first = Math.max(0, Math.floor(bounds.top / tileHeight));
    const last = Math.max(first, Math.floor(bounds.bottom / tileHeight));
    for (let index = first; index <= last; index++) {
      if (!strokeTiles.has(index)) strokeTiles.set(index, []);
      strokeTiles.get(index).push(stroke);
    }
  }

  function rebuildIndex() {
    strokeTiles.clear();
    for (const stroke of strokes) indexStroke(stroke);
  }

  function updateStageSize() {
    stage.style.width = `${A4_WIDTH * zoom}px`;
    stage.style.height = `${stageHeight * zoom}px`;
    stage.style.setProperty('--jd-grid-size', `${gridSize * zoom}px`);
    for (const [index, tile] of tiles) {
      tile.base.style.width = tile.overlay.style.width = `${A4_WIDTH * zoom}px`;
      tile.base.style.height = tile.overlay.style.height = `${tileHeight * zoom}px`;
      tile.base.style.top = tile.overlay.style.top = `${tileTop(index) * zoom}px`;
    }
    updateSelectionBox();
  }

  function updateSelectionBox() {
    selectionBox.hidden = !selection;
    if (!selection) return;
    const bounds = current?.preview ? getContentBounds(selection.indices.map(index => current.preview[index])) : selection.bounds;
    const frame = getSelectionFrame(bounds, zoom);
    selectionBox.style.left = `${frame.left * zoom}px`;
    selectionBox.style.top = `${frame.top * zoom}px`;
    selectionBox.style.width = `${(frame.right - frame.left) * zoom}px`;
    selectionBox.style.height = `${(frame.bottom - frame.top) * zoom}px`;
  }

  function renderVisible(force = false, redrawBase = true, dirtyBounds = null) {
    updateStageSize();
    const first = Math.max(0, Math.floor(viewport.scrollTop / zoom / tileHeight) - 1);
    const last = Math.floor((viewport.scrollTop + viewport.clientHeight) / zoom / tileHeight) + 1;
    for (const [index, tile] of tiles) {
      if (index < first || index > last) {
        tile.base.remove();
        tile.overlay.remove();
        tiles.delete(index);
      }
    }
    for (let index = first; index <= last; index++) {
      if (!tiles.has(index)) createTile(index);
      else if (force) renderTile(index, redrawBase, dirtyBounds);
    }
  }
  const scheduledRender = createFrameRender(renderVisible);

  function updateZoom() {
    const nextDpr = getCanvasResolution(zoom, window.devicePixelRatio || 1);
    if (nextDpr !== dpr) {
      dpr = nextDpr;
      for (const tile of tiles.values()) {
        tile.base.remove();
        tile.overlay.remove();
      }
      tiles.clear();
    }
    renderVisible();
  }

  function setZoom(value, anchorX, anchorY) {
    const previousZoom = zoom;
    const previousLeft = viewport.scrollLeft;
    const previousTop = viewport.scrollTop;
    zoom = Number(value);
    updateZoom();
    viewport.scrollLeft = zoomScrollPosition(previousLeft, anchorX, previousZoom, zoom);
    viewport.scrollTop = zoomScrollPosition(previousTop, anchorY, previousZoom, zoom);
    renderVisible();
  }

  function selectTool(value) {
    scheduledRender.cancel();
    finishSpline();
    if (cosine || modulation.length) {
      cosine = null;
      modulation = [];
      renderVisible(true, false);
    }
    if (['pen', 'highlighter'].includes(value) && value !== inkTool) {
      inkTool = value;
      opacity.value = value === 'highlighter' ? '35' : '100';
      showOpacity();
    }
    tool = value;
    selection = null;
    updateSelectionBox();
    eraserCursor.hidden = true;
    stage.classList.toggle('jd-erasing', ['erase', 'stroke', 'white'].includes(tool));
    pen.setAttribute('aria-pressed', String(tool === 'pen'));
    highlighter.setAttribute('aria-pressed', String(tool === 'highlighter'));
    eraser.setAttribute('aria-pressed', String(['erase', 'stroke', 'white'].includes(tool)));
    shape.setAttribute('aria-pressed', String(tool === 'shape'));
    select.setAttribute('aria-pressed', String(tool === 'select'));
  }

  function ensureHeight(y) {
    if (!shouldExpandStage(current?.tool)) return;
    const visibleHeight = viewport.clientHeight / zoom;
    const height = getExpandedStageHeight(stageHeight, y, visibleHeight);
    if (height !== stageHeight) {
      stageHeight = height;
      updateStageSize();
    }
  }

  function documentPoint(event, allowZeroPressure = false) {
    const bounds = stage.getBoundingClientRect();
    const pressure = getPointerPressure(event);
    if (pressure === null && !allowZeroPressure) return null;
    const point = toDocumentPoint(event.clientX, event.clientY, bounds, zoom);
    return {
      x: Math.max(0, Math.min(A4_WIDTH, point.x)),
      y: Math.max(0, point.y),
      pressure: pressure ?? 0.1,
      time: event.timeStamp
    };
  }

  function save(addedStroke = null, dirtyBounds = null) {
    scheduledRender.cancel();
    if (addedStroke) {
      const existingTiles = new Set(tiles.keys());
      indexStroke(addedStroke);
      renderVisible();
      for (const [index, tile] of tiles) {
        if (existingTiles.has(index) && strokeTiles.get(index)?.includes(addedStroke)) drawEditorStroke(tile.baseContext, addedStroke);
        renderTile(index, false);
      }
    } else {
      rebuildIndex();
      renderVisible(true, true, dirtyBounds);
    }
    publishReference();
  }

  function publishReference() {
    revision++;
    const imageName = getDrawingImageName(imageId, getExportFormat(strokes).format);
    const attachments = { ...model.getAttachments() };
    delete attachments[pngAttachment];
    delete attachments[svgAttachment];
    model.transact(() => {
      model.setMetadata(metadataKey, {
        version: 2,
        width: A4_WIDTH,
        revision,
        notebookPath: panel.context.path,
        imageId,
        strokes: compactStrokes(strokes, packedStrokes)
      });
      model.setAttachments(attachments);
      // Il testo cambia solo se cambia il nome del file: ridisegnare la cella a ogni tratto
      // ricaricherebbe ogni volta la vecchia immagine.
      const source = getDrawingSource(imageName, revision - 1);
      if (!model.getSource().startsWith(source.split('\n')[0] + '\n')) model.setSource(source);
    });
    imageSaver.markDirty();
  }

  function saveImage() {
    return imageSaver.flush(() => ({ snapshot: strokes, revision })).catch(error => {
      console.error('Jupyter Draw:', error);
      window.alert(`Impossibile salvare l'immagine del disegno: ${error.message}`);
    });
  }

  function flushPreview() {
    void saveImage();
  }

  function onPathChanged() {
    publishReference();
    void saveImage();
  }

  function applySelectionColor() {
    applySelectionProperty('color', color.value);
  }

  function mirrorSelection(axis) {
    if (!selection || current) return;
    const bounds = selection.bounds;
    const previous = strokes;
    remember();
    strokes = transformStrokes(strokes, selection.indices, {
      x: (bounds.left + bounds.right) / 2,
      y: (bounds.top + bounds.bottom) / 2,
      scaleX: axis === 'horizontal' ? -1 : 1,
      scaleY: axis === 'vertical' ? -1 : 1
    });
    selection.bounds = getContentBounds(selection.indices.map(index => strokes[index]));
    save(null, getChangedBounds(previous, strokes));
  }

  function applySelectionProperty(property, value) {
    if (!selection || current) return;
    const resolve = stroke => typeof value === 'function' ? value(stroke) : value;
    if (!selection.indices.some(index => strokes[index].tool === 'pen' && strokes[index][property] !== resolve(strokes[index]))) return;
    const previous = strokes;
    remember();
    strokes = updateSelectedStrokes(strokes, selection.indices, stroke => ({ [property]: resolve(stroke) }));
    save(null, getChangedBounds(previous, strokes));
  }

  // Aggiunge un tratto completato e lo salva. Se addStroke lo mette sotto altri tratti (evidenziatore
  // sotto l'inchiostro) non si può disegnarlo sopra il foglio come un tratto in cima: si ridisegna
  // la sua area con tutti i tratti nell'ordine giusto.
  function commitStroke(stroke) {
    strokes = addStroke(strokes, stroke);
    if (strokes.at(-1) === stroke) save(stroke);
    else save(null, getContentBounds([stroke]));
  }

  // Con la penna è difficile centrare un tratto sottile: se il clic esatto manca, si riprova
  // con un margine di qualche pixel sullo schermo. Immagini e gomme non sono curve.
  function curveAt(point) {
    const curves = strokes.map(stroke => stroke?.tool === 'pen' ? stroke : null);
    const index = getStrokeAtPoint(curves, point)
      ?? getStrokeAtPoint(curves.map(stroke => stroke && { ...stroke, width: (stroke.width || 3) + 16 / zoom }), point);
    return index === null ? [] : connectedStrokeIndices(strokes, index, 8 / zoom).map(found => strokes[found]);
  }

  // Tre clic: segnale, finestra, altezza dello zero.
  function pickModulation(point) {
    // Un annullamento può aver tolto una curva già scelta.
    modulation = modulation.filter(group => group.every(stroke => strokes.includes(stroke)));
    if (modulation.length < 2) {
      const curve = curveAt(point);
      if (curve.length && !curve.some(stroke => modulation.flat().includes(stroke))) modulation.push(curve);
      renderVisible(true, false);
      return;
    }
    const [signal, envelope] = modulation;
    modulation = [];
    const { points, error } = modulatePoints(joinStrokePoints(signal), joinStrokePoints(envelope), point.y);
    if (error) {
      renderVisible(true, false);
      window.alert(error);
      return;
    }
    const result = {
      tool: 'pen',
      shape: true,
      style: penStyle.value,
      color: color.value,
      width: getToolStrokeWidth('pen', Number(width.value)),
      fill: false,
      // Il risultato sta sempre sopra le curve di partenza, anche se è attivo l'evidenziatore.
      opacity: inkTool === 'highlighter' ? 1 : Number(opacity.value) / 100,
      highlighter: false,
      points
    };
    const signalIndices = signal.map(stroke => strokes.indexOf(stroke));
    const envelopeIndices = envelope.map(stroke => strokes.indexOf(stroke));
    remember();
    strokes = updateSelectedStrokes(strokes, signalIndices, () => ({ color: '#d6d6d6' }));
    strokes = updateSelectedStrokes(strokes, envelopeIndices, () => ({ color: '#9e9e9e' }));
    const bounds = getContentBounds([...signalIndices, ...envelopeIndices].map(index => strokes[index]).concat(result));
    strokes = addStroke(strokes, result);
    // Si ridisegna tutta l'area: oltre al tratto nuovo sono cambiati i colori degli originali.
    save(null, bounds);
  }

  function finishSpline(close = false) {
    if (!spline) return;
    if (close && spline.knots.length > 1) spline.knots.push({ ...spline.knots[0] });
    const points = linearizeSpline(spline.knots);
    if (points.length) remember();
    const addedStroke = points.length ? { ...spline.stroke, points } : null;
    spline = null;
    if (current?.tool === 'spline') current = null;
    if (addedStroke) commitStroke(addedStroke);
    else renderVisible(true);
  }

  function pushSamples(event) {
    const coalesced = event.getCoalescedEvents?.();
    const samples = coalesced?.length ? coalesced : [event];
    const previousLength = current.points.length;
    for (const sample of samples) {
      const point = documentPoint(sample);
      if (!point) continue;
      current.points.push(point);
      ensureHeight(point.y);
    }
    if (current.tool === 'erase') {
      const segment = { ...current, points: current.points.slice(Math.max(0, previousLength - 1)) };
      for (const tile of tiles.values()) drawStroke(tile.baseContext, segment);
    } else if (current.tool === 'stroke') {
      const preview = eraseStrokes(current.preview, current.points.slice(Math.max(0, previousLength - 1)), current.width / 2);
      const changed = preview.length !== current.preview.length;
      current.preview = preview;
      if (changed) scheduledRender.schedule(true, true);
    } else {
      scheduledRender.schedule(true, false);
    }
  }

  function undoChange() {
    finishSpline();
    if (!undoStack.length) return;
    const previous = strokes;
    redoStack.push(strokes);
    selection = null;
    strokes = undoStack.pop();
    save(null, getChangedBounds(previous, strokes));
  }

  function redoChange() {
    finishSpline();
    if (!redoStack.length) return;
    const previous = strokes;
    undoStack.push(strokes);
    selection = null;
    strokes = redoStack.pop();
    save(null, getChangedBounds(previous, strokes));
  }

  function storage() {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  pen.onclick = () => selectTool('pen');
  highlighter.onclick = () => selectTool('highlighter');
  fill.onclick = () => {
    fillEnabled = !fillEnabled;
    fill.setAttribute('aria-pressed', String(fillEnabled));
    applySelectionProperty('fill', fillEnabled);
  };
  function showOpacity() {
    opacityValue.value = opacity.value;
  }
  opacity.oninput = showOpacity;
  opacity.onchange = () => applySelectionProperty('opacity', Number(opacity.value) / 100);
  // Il valore scritto si applica con Invio o uscendo dal campo, come lo slider al rilascio.
  opacityValue.onchange = () => {
    opacity.value = String(parseOpacityPercent(opacityValue.value, Number(opacity.value)));
    showOpacity();
    applySelectionProperty('opacity', Number(opacity.value) / 100);
  };
  // Dopo Invio o Esc il focus torna al foglio, altrimenti le scorciatoie del disegno (Canc,
  // Ctrl+Maiusc+frecce…) restano inattive fino al clic successivo.
  opacityValue.onkeydown = event => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    if (event.key === 'Escape') showOpacity();
    stage.focus({ preventScroll: true });
  };
  opacityValue.onfocus = () => opacityValue.select();
  showOpacity();
  importImage.onclick = () => imageInput.click();
  eraser.onclick = () => selectTool(eraserStyle.value);
  shape.onclick = () => selectTool('shape');
  select.onclick = () => selectTool('select');
  penStyle.onchange = () => {
    if (selection) applySelectionProperty('style', penStyle.value);
    else selectTool('pen');
  };
  eraserStyle.onchange = () => selectTool(eraserStyle.value);
  shapeStyle.onchange = () => {
    setIcon(shape, shapeIcons[shapeStyle.value]);
    selectTool('shape');
  };
  imageInput.onchange = async () => {
    const file = imageInput.files?.[0];
    if (!file) return;
    imageInput.value = '';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      window.alert('Formato immagine non supportato. Usa PNG, JPEG o WebP.');
      return;
    }
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Lettura immagine non riuscita'));
        reader.readAsDataURL(file);
      });
      const comma = dataUrl.indexOf(',');
      const data = dataUrl.slice(comma + 1);
      if (!isSupportedImage(file.type, data)) throw new Error('Dati immagine non validi');
      const decoded = await loadImage(dataUrl);
      const scale = Math.min(1, (A4_WIDTH - 40) / decoded.naturalWidth);
      const width = decoded.naturalWidth * scale;
      const height = decoded.naturalHeight * scale;
      const y = viewport.scrollTop / zoom + 20;
      selectTool('select');
      const imageStroke = {
        tool: 'image',
        name: file.name,
        mime: file.type,
        data,
        x: (A4_WIDTH - width) / 2,
        y,
        width,
        height
      };
      remember();
      const index = strokes.length;
      strokes = [...strokes, imageStroke];
      imageCache.set(dataUrl, decoded);
      selection = { indices: [index], bounds: getContentBounds([imageStroke]) };
      ensureHeight(y + height);
      save(imageStroke);
    } catch (error) {
      console.error('Jupyter Draw:', error);
      window.alert(`Impossibile importare l'immagine: ${error.message}`);
    }
  };

  function insertCopies(copied) {
    if (!copied.length) return;
    // Con lo strumento selezione i tratti incollati si possono subito spostare.
    selectTool('select');
    remember();
    const firstIndex = strokes.length;
    strokes = [...strokes, ...copied];
    selection = {
      indices: copied.map((stroke, index) => firstIndex + index),
      bounds: getContentBounds(copied)
    };
    ensureHeight(selection.bounds.bottom);
    save();
  }
  pasteTargets.set(stage, (clipboard, pointer) => {
    if (current) return;
    // Il focus segue l'incolla: Ctrl+Z e Canc devono agire sul foglio che ha ricevuto i tratti.
    stage.focus({ preventScroll: true });
    insertCopies(pasteStrokesAt(clipboard, toDocumentPoint(pointer.clientX, pointer.clientY, stage.getBoundingClientRect(), zoom)));
  });

  function saveShortcut(event) {
    if (!editor.contains(event.target)) return;
    const historyAction = getHistoryShortcut(event);
    const clipboardAction = getClipboardShortcut(event);
    const selectionAction = getSelectionShortcut(event);
    if (clipboardAction && event.target === stage && !current) {
      event.preventDefault();
      event.stopPropagation();
      if (clipboardAction === 'copy' || clipboardAction === 'cut') {
        if (!selection) return;
        const copied = duplicateSelectedStrokes(strokes, selection.indices, { dx: 0, dy: 0 });
        if (!writeClipboard(storage(), copied)) window.alert('Clipboard del disegno disponibile solo nella scheda corrente: lo spazio di archiviazione del browser è pieno o non consentito.');
        pasteCount = 0;
        if (clipboardAction === 'cut') {
          const selected = new Set(selection.indices);
          const previous = strokes;
          remember();
          strokes = strokes.filter((stroke, index) => !selected.has(index));
          selection = null;
          save(null, getChangedBounds(previous, strokes));
        }
      } else {
        const clipboard = readClipboard(storage());
        if (!clipboard.length) return;
        const pasteUnderPointer = getPasteTargetUnderPointer();
        if (pasteUnderPointer) {
          pasteUnderPointer(clipboard, lastPointer);
          return;
        }
        // Puntatore fuori da ogni foglio: si incolla qui, accanto all'originale.
        const offset = 16 * (pasteCount + 1);
        pasteCount++;
        insertCopies(duplicateSelectedStrokes(clipboard, clipboard.map((stroke, index) => index), { dx: offset, dy: offset }));
      }
    } else if (selectionAction && event.target === stage && !current) {
      event.preventDefault();
      event.stopPropagation();
      if (selectionAction === 'select-all') {
        const indices = strokes.map((stroke, index) => index);
        selectTool('select');
        selection = indices.length ? { indices, bounds: getContentBounds(strokes) } : null;
        updateSelectionBox();
        return;
      }
      if (!selection) return;
      if (selectionAction === 'bring-to-front' || selectionAction === 'send-to-back') {
        const previous = strokes;
        const result = reorderStrokes(strokes, selection.indices, selectionAction === 'bring-to-front' ? 'front' : 'back');
        if (result.strokes === previous) return;
        remember();
        strokes = result.strokes;
        selection.indices = result.indices;
        // Cambia l'ordine di sovrapposizione: va ridisegnata tutta l'area dei tratti spostati.
        save(null, getContentBounds(result.indices.map(index => strokes[index])));
        return;
      }
      mirrorSelection(selectionAction === 'mirror-horizontal' ? 'horizontal' : 'vertical');
    } else if (cosine && event.target === stage && !current && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cosine = null;
      renderVisible(true, false);
    } else if (modulation.length && event.target === stage && !current && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      modulation = [];
      renderVisible(true, false);
    } else if (spline && event.target === stage && !current && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finishSpline();
    } else if (spline && event.target === stage && !current && event.key === 'Backspace') {
      event.preventDefault();
      event.stopPropagation();
      if (spline.knots.length > 1) spline.knots.pop();
      spline.hover = null;
      renderVisible(true);
    } else if (selection && !current && event.target === stage && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      event.stopPropagation();
      const previous = strokes;
      remember();
      strokes = strokes.filter((stroke, index) => !selection.indices.includes(index));
      selection = null;
      save(null, getChangedBounds(previous, strokes));
    } else if (historyAction && !current) {
      event.preventDefault();
      event.stopPropagation();
      (historyAction === 'undo' ? undoChange : redoChange)();
    } else if (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      void saveImage().then(() => panel.context.save());
    }
  }
  // I menu a tendina (<details>) si chiudono da soli solo cliccando il loro pulsante: un clic in
  // qualsiasi altro punto, foglio o altro strumento compreso, deve chiuderli. In cattura, perché
  // il foglio ferma la propagazione dei suoi pointerdown.
  function closeMenusOutside(event) {
    for (const menu of getMenusToClose(toolbar.querySelectorAll('.jd-menu[open]'), event.target)) {
      // Un valore scritto nel campo dell'opacità e non confermato si applica come uscendo dal
      // campo: blur() lancia "change" prima che il menu chiuso nasconda il campo.
      if (menu.contains(document.activeElement)) document.activeElement.blur();
      menu.open = false;
    }
  }
  // Il pan con la rotella non deve incollare la selezione primaria nella cella Markdown che ha
  // ancora il cursore (vedi createMiddleClickPasteGuard). In cattura su window, prima di CodeMirror.
  const middleClickPaste = createMiddleClickPasteGuard();
  function blockMiddleClickPaste(event) {
    if (!middleClickPaste.blocks(performance.now())) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function removeShortcut() {
    document.removeEventListener('pointerdown', closeMenusOutside, true);
    window.removeEventListener('paste', blockMiddleClickPaste, true);
    scheduledRender.cancel();
    flushPreview();
    window.removeEventListener('keydown', saveShortcut, true);
    window.removeEventListener('beforeunload', flushPreview);
    window.removeEventListener(favoriteColorsKey, syncFavorites);
    window.removeEventListener('storage', syncFavorites);
    panel.context.pathChanged?.disconnect(onPathChanged);
    cell.disposed.disconnect(removeShortcut);
  }
  window.addEventListener('keydown', saveShortcut, true);
  document.addEventListener('pointerdown', closeMenusOutside, true);
  window.addEventListener('paste', blockMiddleClickPaste, true);
  window.addEventListener('beforeunload', flushPreview);
  panel.context.pathChanged?.connect(onPathChanged);
  cell.disposed.connect(removeShortcut);
  done.onclick = async () => {
    finishSpline();
    cosine = null;
    modulation = [];
    removeShortcut();
    cell.node.classList.remove('jd-editing');
    editor.remove();
    // La cella si ridisegna solo a immagine scritta, altrimenti mostrerebbe un'immagine mancante.
    await saveImage();
    cell.rendered = false;
    cell.rendered = true;
  };
  editor.addEventListener('keydown', event => event.stopPropagation());
  stage.addEventListener('pointerdown', event => {
    if (current || (event.button !== 0 && event.button !== 1)) return;
    event.preventDefault();
    event.stopPropagation();
    stage.focus({ preventScroll: true });
    if (event.button === 1) {
      stage.setPointerCapture(event.pointerId);
      current = { tool: 'pan', startX: event.clientX, startY: event.clientY, scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop };
      return;
    }
    if (tool === 'shape' && shapeStyle.value === 'modulate') {
      pickModulation(documentPoint(event, true));
      return;
    }
    if (tool === 'shape' && shapeStyle.value === 'cosine') {
      const point = documentPoint(event, true);
      if (!cosine) {
        cosine = {
          points: [],
          hover: null,
          stroke: {
            tool: 'pen',
            shape: true,
            kind: 'cosine',
            style: penStyle.value,
            color: color.value,
            width: getToolStrokeWidth('pen', Number(width.value), inkTool === 'highlighter'),
            fill: false,
            opacity: Number(opacity.value) / 100,
            highlighter: inkTool === 'highlighter'
          }
        };
      }
      cosine.hover = point;
      current = { tool: 'cosine' };
      stage.setPointerCapture(event.pointerId);
      renderVisible(true, false);
      return;
    }
    if (tool === 'shape' && shapeStyle.value === 'spline') {
      const point = documentPoint(event, true);
      if (spline?.knots.length > 1 && Math.hypot(point.x - spline.knots[0].x, point.y - spline.knots[0].y) <= 10 / zoom) {
        finishSpline(true);
        return;
      }
      if (!spline) spline = { knots: [], hover: null, stroke: { tool: 'pen', shape: true, style: penStyle.value, color: color.value, width: Number(width.value) * (inkTool === 'highlighter' ? 4 : 1), fill: fillEnabled, opacity: Number(opacity.value) / 100, highlighter: inkTool === 'highlighter' } };
      spline.knots.push({ x: point.x, y: point.y, dx: 0, dy: 0 });
      spline.hover = null;
      current = { tool: 'spline' };
      stage.setPointerCapture(event.pointerId);
      ensureHeight(point.y);
      renderVisible(true);
      return;
    }
    stage.setPointerCapture(event.pointerId);
    if (tool === 'select') {
      const point = documentPoint(event, true);
      const bounds = selection?.bounds;
      const handle = event.target.dataset.transform;
      const pointerMode = getSelectionPointerMode(handle, bounds && getSelectionFrame(bounds, zoom), point);
      const hitIndex = getStrokeAtPoint(strokes, point);
      if (bounds && pointerMode) {
        const center = { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 };
        current = {
          tool: pointerMode,
          handle: handle?.startsWith('resize-') ? handle.slice(7) : handle?.startsWith('skew-') ? handle.slice(5) : null,
          start: point,
          center,
          bounds,
          preview: strokes,
          changed: false
        };
      } else {
        // Anche sopra un tratto si parte con il rettangolo: il tratto si seleziona al rilascio,
        // e solo se il gesto è stato un clic (vedi resolveSelectionGesture).
        selection = null;
        updateSelectionBox();
        current = { tool: 'select', points: [point], hitIndex };
      }
    } else {
      const activeTool = ['shape', 'highlighter'].includes(tool) ? 'pen' : tool;
      current = {
        tool: activeTool,
        style: penStyle.value,
        color: color.value,
        width: getToolStrokeWidth(activeTool, Number(width.value), inkTool === 'highlighter'),
        ...(activeTool === 'pen' ? { fill: fillEnabled, opacity: Number(opacity.value) / 100, highlighter: inkTool === 'highlighter' } : {}),
        ...(tool === 'shape' && shapeStyle.value !== 'spline' ? { shape: true, kind: shapeStyle.value } : {}),
        points: [documentPoint(event, true)]
      };
      if (activeTool === 'stroke') current.preview = eraseStrokes(strokes, current.points, current.width / 2);
      if (current.shape) current.start = current.points[0];
      ensureHeight(current.points[0].y);
      renderVisible(true, activeTool === 'erase' || activeTool === 'stroke');
    }
  });
  function updateSelectionTransform(point) {
    let transform;
    if (current.tool === 'move') {
      transform = {
        dx: Math.max(-current.bounds.left, Math.min(A4_WIDTH - current.bounds.right, point.x - current.start.x)),
        dy: Math.max(-current.bounds.top, point.y - current.start.y)
      };
    } else if (current.tool === 'resize') {
      transform = getResizeTransform(current.handle, current.bounds, current.start, point);
    } else if (current.tool === 'skew') {
      transform = getSkewTransform(current.handle, current.bounds, current.start, point);
      if (!transform) return;
    } else {
      const { x, y } = current.center;
      transform = { x, y, angle: Math.atan2(point.y - y, point.x - x) - Math.atan2(current.start.y - y, current.start.x - x) };
    }
    let preview = transformStrokes(strokes, selection.indices, transform);
    let bounds = getContentBounds(selection.indices.map(index => preview[index]));
    if (current.tool === 'rotate' || current.tool === 'skew') {
      // Come la rotazione, l'inclinazione non può portare il contenuto fuori dal foglio.
      if (bounds.right - bounds.left > A4_WIDTH) return;
      const dx = bounds.left < 0 ? -bounds.left : Math.min(0, A4_WIDTH - bounds.right);
      const dy = Math.max(0, -bounds.top);
      if (dx || dy) {
        transform = current.tool === 'skew'
          ? { affine: [...transform.affine.slice(0, 4), transform.affine[4] + dx, transform.affine[5] + dy] }
          : { ...transform, dx, dy };
        preview = transformStrokes(strokes, selection.indices, transform);
        bounds = getContentBounds(selection.indices.map(index => preview[index]));
      }
    }
    current.preview = preview;
    if (current.tool === 'skew') {
      current.changed = transform.affine.some((value, index) => Math.abs(value - [1, 0, 0, 1, 0, 0][index]) > 0.001);
    } else {
      current.changed = current.tool === 'move' ? Boolean(transform.dx || transform.dy) : current.tool === 'resize' ? Math.abs(transform.scaleX - 1) > 0.001 || Math.abs(transform.scaleY - 1) > 0.001 : Math.abs(transform.angle) > 0.001;
    }
    ensureHeight(bounds.bottom);
    scheduledRender.schedule(true, true);
  }

  function autoScrollDrag() {
    autoScrollFrame = null;
    if (!dragPointer || !['move', 'resize', 'rotate', 'skew'].includes(current?.tool)) return;
    const viewportBounds = viewport.getBoundingClientRect();
    const { x, y } = getAutoScrollDeltas({ x: dragPointer.clientX, y: dragPointer.clientY }, viewportBounds);
    if (!x && !y) return;
    const previousScrollLeft = viewport.scrollLeft;
    const previousScrollTop = viewport.scrollTop;
    viewport.scrollLeft += x;
    viewport.scrollTop += y;
    const horizontalMoved = viewport.scrollLeft !== previousScrollLeft;
    const verticalMoved = viewport.scrollTop !== previousScrollTop;
    if (y > 0 && !verticalMoved) ensureHeight(stageHeight);
    if (!horizontalMoved && !verticalMoved && y <= 0) return;
    updateSelectionTransform(documentPoint(dragPointer, true));
    autoScrollFrame = requestAnimationFrame(autoScrollDrag);
  }

  function scheduleAutoScroll() {
    if (autoScrollFrame === null) autoScrollFrame = requestAnimationFrame(autoScrollDrag);
  }

  stage.addEventListener('pointermove', event => {
    if (['erase', 'stroke', 'white'].includes(tool)) {
      const viewportBounds = viewport.getBoundingClientRect();
      const inside = isPointInsideRect({ x: event.clientX, y: event.clientY }, viewportBounds);
      stage.classList.toggle('jd-erasing', inside);
      eraserCursor.hidden = !inside;
      if (!inside && current && stage.hasPointerCapture(event.pointerId)) {
        finish(event, false);
        return;
      }
      const bounds = stage.getBoundingClientRect();
      eraserCursor.style.width = eraserCursor.style.height = `${getToolStrokeWidth(tool, Number(width.value)) * zoom}px`;
      eraserCursor.style.left = `${event.clientX - bounds.left}px`;
      eraserCursor.style.top = `${event.clientY - bounds.top}px`;
    }
    if (cosine && !current) {
      cosine.hover = documentPoint(event, true);
      if (cosine.points.length === 2) scheduledRender.schedule(true, false);
      return;
    }
    if (spline && !current) {
      spline.hover = documentPoint(event, true);
      scheduledRender.schedule(true, false);
      return;
    }
    if (!current || !stage.hasPointerCapture(event.pointerId)) return;
    event.preventDefault();
    if (current.tool === 'spline') {
      const point = documentPoint(event, true);
      const knot = spline.knots.at(-1);
      knot.dx = point.x - knot.x;
      knot.dy = point.y - knot.y;
      ensureHeight(point.y);
      scheduledRender.schedule(true, false);
      return;
    }
    if (current.tool === 'cosine') {
      cosine.hover = documentPoint(event, true);
      scheduledRender.schedule(true, false);
      return;
    }
    if (current.tool === 'pan') {
      viewport.scrollLeft = current.scrollLeft + current.startX - event.clientX;
      viewport.scrollTop = current.scrollTop + current.startY - event.clientY;
      return;
    }
    if (['move', 'resize', 'rotate', 'skew'].includes(current.tool)) {
      dragPointer = {
        clientX: event.clientX,
        clientY: event.clientY,
        pointerType: event.pointerType,
        pressure: event.pressure,
        timeStamp: event.timeStamp
      };
      updateSelectionTransform(documentPoint(dragPointer, true));
      scheduleAutoScroll();
      return;
    }
    if (current.shape) {
      const point = documentPoint(event, true);
      current.points = createShapePoints(current.kind, current.start, point, current.width);
      ensureHeight(point.y);
      scheduledRender.schedule(true, false);
      return;
    }
    pushSamples(event);
  });
  function finish(event, includePoint = true) {
    if (!current || !stage.hasPointerCapture(event.pointerId)) return;
    scheduledRender.cancel();
    dragPointer = null;
    if (autoScrollFrame !== null) cancelAnimationFrame(autoScrollFrame);
    autoScrollFrame = null;
    stage.releasePointerCapture(event.pointerId);
    if (current.tool === 'spline') {
      current = null;
      renderVisible(true);
      return;
    }
    if (current.tool === 'pan') {
      current = null;
      return;
    }
    if (current.tool === 'cosine') {
      const point = includePoint ? documentPoint(event, true) : null;
      if (point) cosine.points.push(point);
      if (cosine.points.length === 3) {
        const points = createCosinePoints(cosine.points[0], cosine.points[1], cosine.points[2]);
        if (points.length) {
          const completed = { ...cosine.stroke, points };
          cosine = null;
          current = null;
          remember();
          commitStroke(completed);
          return;
        }
        cosine.points.pop();
      }
      cosine.hover = point;
      current = null;
      renderVisible(true, false);
      return;
    }
    const point = includePoint ? documentPoint(event) : null;
    if (['move', 'resize', 'rotate', 'skew'].includes(current.tool)) {
      if (current.changed) {
        const previous = strokes;
        remember();
        strokes = current.preview;
        selection.bounds = getContentBounds(selection.indices.map(index => strokes[index]));
        current = null;
        save(null, getChangedBounds(previous, strokes));
      } else {
        current = null;
        renderVisible(true);
      }
      return;
    }
    if (current.tool === 'select') {
      if (point) current.points.push(point);
      const indices = resolveSelectionGesture(strokes, current.points, current.hitIndex, 3 / zoom);
      selection = indices.length ? { indices, bounds: getContentBounds(indices.map(index => strokes[index])) } : null;
      current = null;
      renderVisible(true);
      return;
    }
    if (current.shape && point) current.points = createShapePoints(current.kind, current.start, point, current.width);
    else if (point) current.points.push(point);
    delete current.start;
    delete current.kind;
    remember();
    const previous = strokes;
    const completed = current;
    const addedStroke = completed.tool === 'stroke' ? null : completed;
    current = null;
    if (completed.tool === 'erase') {
      strokes = applyStandardErase(strokes, completed.points, completed.width / 2);
      save(null, getChangedBounds(previous, strokes));
    } else if (addedStroke) {
      commitStroke(addedStroke);
    } else {
      strokes = eraseStrokes(strokes, completed.points, completed.width / 2);
      save(null, getChangedBounds(previous, strokes));
    }
  }
  stage.addEventListener('pointerup', finish);
  // Ascoltatori a parte: il pointerdown principale esce subito se c'è già un gesto in corso.
  stage.addEventListener('pointerdown', event => {
    if (event.button === 1) middleClickPaste.press();
  });
  stage.addEventListener('pointerup', event => {
    if (event.button === 1) middleClickPaste.release(performance.now());
  });
  stage.addEventListener('pointercancel', () => middleClickPaste.release(performance.now()));
  stage.addEventListener('pointerleave', () => {
    eraserCursor.hidden = true;
    stage.classList.remove('jd-erasing');
  });
  stage.addEventListener('pointercancel', event => {
    if (current?.tool === 'cosine' && cosine) {
      current = null;
      cosine.hover = null;
      if (!cosine.points.length) cosine = null;
      renderVisible(true, false);
      return;
    }
    if (current?.tool === 'spline' && spline) {
      spline.knots.pop();
      if (!spline.knots.length) spline = null;
      current = null;
      renderVisible(true);
      return;
    }
    finish(event);
  });
  stage.addEventListener('dblclick', event => {
    event.stopPropagation();
    if (!spline) return;
    const last = spline.knots.at(-1);
    const previous = spline.knots.at(-2);
    if (previous && Math.hypot(last.x - previous.x, last.y - previous.y) <= 10 / zoom) spline.knots.pop();
    finishSpline();
  });
  viewport.addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const next = event.deltaY < 0 ? ZOOM_LEVELS.find(level => level > zoom + 0.001) : ZOOM_LEVELS.findLast(level => level < zoom - 0.001);
    if (!next) return;
    const bounds = viewport.getBoundingClientRect();
    setZoom(String(next), event.clientX - bounds.left, event.clientY - bounds.top);
  }, { passive: false });
  viewport.addEventListener('scroll', () => {
    if (viewport.scrollTop + viewport.clientHeight >= stageHeight * zoom - 8) ensureHeight(stageHeight);
    scheduledRender.schedule();
  }, { passive: true });
  // Appena aperto, il foglio riceve la tastiera: altrimenti Ctrl+V dopo una copia da un'altra
  // cella richiederebbe prima un clic, che con la penna lascerebbe un punto. Si aspetta la prima
  // misura perché una cella appena inserita non è ancora nella pagina.
  let focusOnOpen = true;
  const resizeObserver = new ResizeObserver(() => {
    updateZoom();
    if (!focusOnOpen || !stage.isConnected) return;
    focusOnOpen = false;
    // Focus dato dal programma: senza focusVisible il browser contornerebbe tutto il foglio.
    stage.focus({ preventScroll: true, focusVisible: false });
  });
  resizeObserver.observe(viewport);
  cell.disposed.connect(() => resizeObserver.disconnect());
  selectTool('pen');
  rebuildIndex();
  updateZoom();
  if (!drawing.imageId || drawing.notebookPath !== panel.context.path) {
    publishReference();
    void saveImage();
  }
}

// Editor della cella Markdown attiva in modifica; non le celle di disegno, il cui testo è generato.
function highlightTarget(tracker) {
  const cell = tracker.currentWidget?.content.activeCell;
  if (!cell || cell.model.type !== 'markdown' || cell.rendered || cell.model.getMetadata?.(metadataKey)) return null;
  return cell.editor ?? null;
}

function insertDrawing(panel, contents) {
  if (!panel?.model || panel.model.readOnly) return;
  const notebook = panel.content;
  const index = notebook.activeCellIndex + 1;
  notebook.model.sharedModel.insertCell(index, {
    cell_type: 'markdown',
    source: '',
    metadata: { [metadataKey]: { version: 2, width: A4_WIDTH, strokes: [] } }
  });
  notebook.activeCellIndex = index;
  // In modalità modifica JupyterLab riporterebbe il cursore nella cella di testo.
  notebook.mode = 'command';
  const cell = notebook.activeCell;
  cell.rendered = true;
  createEditor(cell, panel, contents);
}

const plugin = {
  id: 'jupyter-draw:plugin',
  autoStart: true,
  requires: [INotebookTracker],
  optional: [ICommandPalette],
  activate: (app, tracker, palette) => {
    const contents = app.serviceManager.contents;
    for (const type of ['pointermove', 'pointerdown']) window.addEventListener(type, trackPointer, { capture: true, passive: true });
    app.commands.addCommand('jupyter-draw:insert', {
      label: 'Inserisci cella Draw',
      execute: () => insertDrawing(tracker.currentWidget, contents)
    });
    app.commands.addCommand('jupyter-draw:edit', {
      label: 'Modifica cella Draw',
      execute: () => {
        const panel = tracker.currentWidget;
        const cell = panel?.content.activeCell;
        if (cell && !panel.model?.readOnly) createEditor(cell, panel, contents);
      }
    });
    // Evidenzia la selezione della cella Markdown in modifica. Le scorciatoie si assegnano nelle
    // impostazioni con args { "classe": "titolo" | "formula" | "concetto" | "secondario" | "chiave" }.
    const highlightNames = { titolo: 'titolo (rosso)', formula: 'formula (azzurro)', concetto: 'concetto (giallo)', secondario: 'concetto secondario (verde)', chiave: 'parola chiave (arancione)' };
    app.commands.addCommand('jupyter-draw:highlight', {
      label: args => `Evidenzia ${highlightNames[args.classe] ?? ''}`.trim(),
      isEnabled: () => Boolean(highlightTarget(tracker)),
      execute: args => {
        const editor = highlightTarget(tracker);
        const classe = String(args.classe ?? '');
        if (!editor || !HIGHLIGHT_CLASSES.includes(classe)) return;
        const selection = editor.getSelection();
        const offsets = [editor.getOffsetAt(selection.start), editor.getOffsetAt(selection.end)];
        const start = Math.min(...offsets);
        const end = Math.max(...offsets);
        const source = editor.model.sharedModel.getSource();
        const result = toggleHighlight(source, start, end, classe);
        if (result.source === source) return;
        editor.model.sharedModel.setSource(result.source);
        editor.setSelection({ start: editor.getPositionAt(result.start), end: editor.getPositionAt(result.end) });
        editor.focus();
      }
    });
    for (const classe of HIGHLIGHT_CLASSES) {
      palette?.addItem({ command: 'jupyter-draw:highlight', args: { classe }, category: 'Draw' });
    }
    palette?.addItem({ command: 'jupyter-draw:insert', category: 'Draw' });
    palette?.addItem({ command: 'jupyter-draw:edit', category: 'Draw' });
    tracker.widgetAdded.connect((sender, panel) => {
      void refreshStaleImages(panel, contents);
      panel.toolbar.addItem('draw-insert', new ToolbarButton({ icon: addIcon, tooltip: 'Inserisci cella Draw', onClick: () => insertDrawing(panel, contents) }));
      panel.toolbar.addItem('draw-edit', new ToolbarButton({ icon: editIcon, tooltip: 'Modifica cella Draw selezionata', onClick: () => {
        if (!panel.model?.readOnly && panel.content.activeCell) createEditor(panel.content.activeCell, panel, contents);
      } }));
    });
  }
};

export default plugin;