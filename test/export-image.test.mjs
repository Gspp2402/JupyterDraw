// Immagine del disegno: risoluzione legata allo zoom massimo, salvataggio solo su "Fine" e
// Ctrl+S, rigenerazione all'apertura se l'immagine è rimasta indietro (2026-12-08).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  A4_WIDTH, EXPORT_SCALE, MAX_CANVAS_HEIGHT, MAX_PREVIEW_PIXELS, MAX_ZOOM,
  createImageSaver, drawInSlices, getDrawingImageName, getDrawingSource, getExportFormat, getExportLayout, needsImageRefresh
} from '../lib/drawing.mjs';

function line(top, bottom) {
  return { tool: 'pen', width: 2, points: [{ x: 100, y: top }, { x: 100, y: bottom }] };
}

test("la scala dell'esportazione è lo zoom massimo: il PNG ha il dettaglio visto al 240%", () => {
  assert.equal(EXPORT_SCALE, MAX_ZOOM);
  const format = getExportFormat([line(50, 400)]);
  assert.deepEqual(format, { format: 'png', scale: EXPORT_SCALE });
});

test('un disegno lungo abbassa la scala per restare PNG entro i limiti del canvas', () => {
  const strokes = [line(0, 12000)];
  const format = getExportFormat(strokes);
  assert.equal(format.format, 'png');
  assert.ok(format.scale >= 1 && format.scale < EXPORT_SCALE);
  const layout = getExportLayout(strokes, { scale: format.scale });
  assert.ok(layout.height <= MAX_CANVAS_HEIGHT);
  assert.ok(layout.width * layout.height <= MAX_PREVIEW_PIXELS);
});

test('un disegno troppo lungo anche a scala 1 diventa SVG', () => {
  const format = getExportFormat([line(0, MAX_CANVAS_HEIGHT + 1000)]);
  assert.deepEqual(format, { format: 'svg', scale: 1 });
});

test("il nome del file dell'immagine dipende da id e formato", () => {
  assert.equal(getDrawingImageName('abc', 'png'), 'jupyter-draw-abc.png');
  assert.equal(getDrawingImageName('abc', 'svg'), 'jupyter-draw-abc.svg');
  assert.ok(A4_WIDTH > 0);
});

test("l'immagine si salva solo quando richiesto e solo se il disegno è cambiato", async () => {
  const saved = [];
  const saver = createImageSaver(async snapshot => { saved.push(snapshot); });
  await saver.flush(() => 'mai');
  assert.deepEqual(saved, []);
  saver.markDirty();
  saver.markDirty();
  await saver.flush(() => 'a');
  await saver.flush(() => 'b');
  assert.deepEqual(saved, ['a']);
});

test('una modifica durante un salvataggio in corso richiede un nuovo salvataggio', async () => {
  const saved = [];
  let release;
  const saver = createImageSaver(snapshot => new Promise(resolve => {
    saved.push(snapshot);
    release = resolve;
  }));
  const tick = () => new Promise(resolve => setImmediate(resolve));
  saver.markDirty();
  const first = saver.flush(() => 'prima');
  await tick();
  saver.markDirty();
  release();
  await first;
  const second = saver.flush(() => 'dopo');
  await tick();
  release();
  await second;
  assert.deepEqual(saved, ['prima', 'dopo']);
});

test('un errore di salvataggio lascia il disegno da salvare', async () => {
  let fail = true;
  const saved = [];
  const saver = createImageSaver(async snapshot => {
    if (fail) throw new Error('disco pieno');
    saved.push(snapshot);
  });
  saver.markDirty();
  await assert.rejects(saver.flush(() => 'x'), /disco pieno/);
  fail = false;
  await saver.flush(() => 'y');
  assert.deepEqual(saved, ['y']);
});

test("all'apertura si rigenera solo l'immagine rimasta indietro rispetto ai tratti", () => {
  // Il numero dell'immagine sta in una chiave a parte: aggiornarlo non riscrive i tratti.
  const saved = { imageId: 'a', revision: 4, strokes: [] };
  assert.equal(needsImageRefresh(saved, { imageId: 'a', revision: 4 }), false);
  assert.equal(needsImageRefresh(saved, { imageId: 'a', revision: 3 }), true);
  assert.equal(needsImageRefresh(saved, { imageId: 'b', revision: 4 }), true);
  assert.equal(needsImageRefresh(saved, undefined), true);
  assert.equal(needsImageRefresh({ revision: 4, strokes: [] }, undefined), false);
  assert.equal(needsImageRefresh(null, undefined), false);
});

test("il testo della cella cambia solo quando l'immagine è stata scritta, così JupyterLab la ricarica", () => {
  assert.equal(getDrawingSource('jupyter-draw-a.png', 7), '![Disegno](Images/jupyter-draw-a.png)\n\n<!-- jupyter-draw:7 -->');
  assert.notEqual(getDrawingSource('jupyter-draw-a.png', 7), getDrawingSource('jupyter-draw-a.png', 8));
});

test("l'esportazione disegna i tratti a blocchi e lascia respirare l'interfaccia tra un blocco e l'altro", async () => {
  let clock = 0;
  const drawn = [];
  let pauses = 0;
  await drawInSlices([1, 2, 3, 4, 5], item => { drawn.push(item); clock += 6; }, {
    budgetMs: 10,
    now: () => clock,
    pause: async () => { pauses++; }
  });
  assert.deepEqual(drawn, [1, 2, 3, 4, 5]);
  assert.equal(pauses, 2);
});

test('senza tratti non si ferma mai', async () => {
  let pauses = 0;
  await drawInSlices([], () => {}, { pause: async () => { pauses++; } });
  assert.equal(pauses, 0);
});
