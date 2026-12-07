// Deformazione a parallelogramma (spec 2026-12-06-parallelogram-design.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { getContentBounds, getSelectionPointerMode, getSkewTransform, transformStrokes } from '../lib/drawing.mjs';

const bounds = { left: 0, top: 0, right: 100, bottom: 100 };
const square = { tool: 'pen', width: 3, shape: true, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }] };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const nearPoint = (actual, x, y) => { near(actual.x, x); near(actual.y, y); };

test('trascinando il lato destro in alto il lato sinistro resta fermo e i lati restano paralleli', () => {
  const transform = getSkewTransform('e', bounds, { x: 100, y: 50 }, { x: 100, y: 20 });
  const [p0, p1, p2, p3] = transformStrokes([square], [0], transform)[0].points;
  nearPoint(p0, 0, 0);
  nearPoint(p1, 100, -30);
  nearPoint(p2, 100, 70);
  nearPoint(p3, 0, 100);
  near(p1.x - p0.x, p2.x - p3.x);
  near(p1.y - p0.y, p2.y - p3.y);
});

test('trascinando il lato superiore a sinistra il lato inferiore resta fermo', () => {
  const transform = getSkewTransform('n', bounds, { x: 50, y: 0 }, { x: 30, y: 0 });
  const [p0, p1, p2, p3] = transformStrokes([square], [0], transform)[0].points;
  nearPoint(p0, -20, 0);
  nearPoint(p1, 80, 0);
  nearPoint(p2, 100, 100);
  nearPoint(p3, 0, 100);
});

test('i lati sinistro e inferiore si comportano in modo simmetrico', () => {
  const west = transformStrokes([square], [0], getSkewTransform('w', bounds, { x: 0, y: 50 }, { x: 10, y: 60 }))[0].points;
  nearPoint(west[0], 10, 10);
  nearPoint(west[1], 100, 0);
  const south = transformStrokes([square], [0], getSkewTransform('s', bounds, { x: 50, y: 100 }, { x: 70, y: 100 }))[0].points;
  nearPoint(south[2], 120, 100);
  nearPoint(south[0], 0, 0);
});

test('rifiuta inclinazioni che schiacciano la selezione', () => {
  assert.equal(getSkewTransform('e', bounds, { x: 100, y: 50 }, { x: 2, y: 50 }), null);
  assert.equal(getSkewTransform('x', bounds, { x: 0, y: 0 }, { x: 1, y: 1 }), null);
});

test('l\'inclinazione pura non cambia lo spessore, la scala sì', () => {
  const sheared = transformStrokes([square], [0], getSkewTransform('e', bounds, { x: 100, y: 50 }, { x: 100, y: 0 }))[0];
  near(sheared.width, 3);
  const stretched = transformStrokes([square], [0], getSkewTransform('e', bounds, { x: 100, y: 50 }, { x: 300, y: 50 }))[0];
  near(stretched.width, 3 * Math.sqrt(3));
});

test('inclina immagini componendo la matrice', () => {
  const transform = getSkewTransform('e', bounds, { x: 100, y: 50 }, { x: 100, y: 20 });
  const image = { tool: 'image', x: 0, y: 0, width: 100, height: 100 };
  const skewed = transformStrokes([image], [0], transform)[0];
  assert.deepEqual(skewed.matrix.map(value => Math.round(value * 1000) / 1000), [1, -0.3, 0, 1]);
  const box = getContentBounds([skewed]);
  near(box.top, -30);
  near(box.bottom, 100);
  const withQuad = { ...image, quad: [{ x: 0, y: 0 }, { x: 80, y: 10 }, { x: 100, y: 100 }, { x: 0, y: 100 }] };
  const quad = transformStrokes([withQuad], [0], transform)[0].quad;
  nearPoint(quad[1], 80, -14);
  nearPoint(quad[3], 0, 100);
});

test('le maniglie di inclinazione attivano la modalità inclina', () => {
  assert.equal(getSelectionPointerMode('skew-e', bounds, { x: 122, y: 50 }, 6), 'skew');
});
