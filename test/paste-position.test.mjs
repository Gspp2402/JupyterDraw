// Incolla nel punto in cui si trova il puntatore: il centro della selezione copiata va lì.
import test from 'node:test';
import assert from 'node:assert/strict';
import { A4_WIDTH, getContentBounds, pasteStrokesAt } from '../lib/drawing.mjs';

const line = (x0, y0, x1, y1) => ({ tool: 'pen', width: 4, points: [{ x: x0, y: y0, pressure: 1 }, { x: x1, y: y1, pressure: 1 }] });
const center = strokes => {
  const bounds = getContentBounds(strokes);
  return { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 };
};

test('il centro della selezione incollata coincide con il puntatore', () => {
  const copied = pasteStrokesAt([line(100, 100, 200, 140)], { x: 400, y: 600 });
  assert.deepEqual(center(copied), { x: 400, y: 600 });
});

test('più tratti mantengono le distanze tra loro', () => {
  const copied = pasteStrokesAt([line(100, 100, 200, 100), line(100, 150, 200, 150)], { x: 300, y: 300 });
  assert.equal(copied[1].points[0].y - copied[0].points[0].y, 50);
  assert.deepEqual(center(copied), { x: 300, y: 300 });
});

test('vicino ai bordi la selezione resta dentro il foglio', () => {
  const strokes = [line(100, 100, 200, 140)];
  const topLeft = getContentBounds(pasteStrokesAt(strokes, { x: 0, y: 0 }));
  assert.deepEqual([topLeft.left, topLeft.top], [0, 0]);
  const right = getContentBounds(pasteStrokesAt(strokes, { x: A4_WIDTH, y: 300 }));
  assert.ok(Math.abs(right.right - A4_WIDTH) < 1e-9);
});

test('le immagini seguono il puntatore come i tratti', () => {
  const [copied] = pasteStrokesAt([{ tool: 'image', x: 10, y: 20, width: 100, height: 80 }], { x: 300, y: 200 });
  assert.deepEqual([copied.x, copied.y], [250, 160]);
});

test('una clipboard vuota non incolla nulla e gli originali non cambiano', () => {
  assert.deepEqual(pasteStrokesAt([], { x: 10, y: 10 }), []);
  const strokes = [line(100, 100, 200, 140)];
  pasteStrokesAt(strokes, { x: 400, y: 600 });
  assert.equal(strokes[0].points[0].x, 100);
});
