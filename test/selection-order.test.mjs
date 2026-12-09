// Selezione per clic o per rettangolo, e ordine dei piani dei tratti selezionati.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSelectionShortcut, reorderStrokes, resolveSelectionGesture } from '../lib/drawing.mjs';

const line = (x, y) => ({ tool: 'pen', color: '#000', width: 2, points: [{ x, y }, { x: x + 20, y }] });

test('un clic senza trascinamento sopra un tratto seleziona quel tratto', () => {
  const strokes = [line(0, 10), line(100, 10)];
  const point = { x: 10, y: 10 };
  assert.deepEqual(resolveSelectionGesture(strokes, [point], 0), [0]);
});

test('un clic che si muove poco resta un clic', () => {
  const strokes = [line(0, 10)];
  assert.deepEqual(resolveSelectionGesture(strokes, [{ x: 10, y: 10 }, { x: 11, y: 11 }], 0), [0]);
});

test('trascinando a partire da un tratto vale il rettangolo, non il tratto cliccato', () => {
  const strokes = [line(10, 10), line(10, 50), line(10, 90)];
  const points = [{ x: 0, y: 0 }, { x: 200, y: 120 }];
  assert.deepEqual(resolveSelectionGesture(strokes, points, 0), [0, 1, 2]);
});

test('un clic nel vuoto non seleziona nulla', () => {
  assert.deepEqual(resolveSelectionGesture([line(0, 10)], [{ x: 150, y: 150 }], null), []);
});

test('il tratto selezionato va in primo piano mantenendo l\'ordine relativo', () => {
  const strokes = [line(0, 0), line(0, 10), line(0, 20), line(0, 30)];
  const result = reorderStrokes(strokes, [0, 2], 'front');
  assert.deepEqual(result.strokes, [strokes[1], strokes[3], strokes[0], strokes[2]]);
  assert.deepEqual(result.indices, [2, 3]);
});

test('i tratti selezionati vanno in secondo piano mantenendo l\'ordine relativo', () => {
  const strokes = [line(0, 0), line(0, 10), line(0, 20), line(0, 30)];
  const result = reorderStrokes(strokes, [1, 3], 'back');
  assert.deepEqual(result.strokes, [strokes[1], strokes[3], strokes[0], strokes[2]]);
  assert.deepEqual(result.indices, [0, 1]);
});

test('se l\'ordine non cambia restituisce gli stessi tratti', () => {
  const strokes = [line(0, 0), line(0, 10)];
  assert.equal(reorderStrokes(strokes, [1], 'front').strokes, strokes);
  assert.equal(reorderStrokes(strokes, [0], 'back').strokes, strokes);
});

test('le scorciatoie Ctrl+Maiusc+Freccia su/giù portano avanti e indietro', () => {
  assert.equal(getSelectionShortcut({ key: 'ArrowUp', ctrlKey: true, shiftKey: true }), 'bring-to-front');
  assert.equal(getSelectionShortcut({ key: 'ArrowDown', ctrlKey: true, shiftKey: true }), 'send-to-back');
  assert.equal(getSelectionShortcut({ key: 'ArrowUp', ctrlKey: true }), null);
});
