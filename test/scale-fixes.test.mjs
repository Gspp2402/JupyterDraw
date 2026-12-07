// Test di regressione per la scrittura a zoom 300-400% (rapporto 2026-12-06, D1, D2, D3, D5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawStroke, getDashPattern, getToolStrokeWidth, isDotStroke } from '../lib/drawing.mjs';

function recorder(extra = {}) {
  return {
    calls: [],
    globalAlpha: 1,
    save() {}, restore() {},
    beginPath() {}, closePath() {},
    moveTo(x, y) { this.calls.push(['move', x, y]); },
    lineTo(x, y) { this.calls.push(['line', x, y]); },
    quadraticCurveTo(x1, y1, x, y) { this.calls.push(['curve', x1, y1, x, y]); },
    arc(x, y, r) { this.calls.push(['arc', x, y, r]); },
    stroke() { this.calls.push(['stroke', this.globalAlpha]); },
    fill() { this.calls.push(['fill', this.fillStyle, this.globalAlpha]); },
    setLineDash(dash) { this.calls.push(['dash', dash]); },
    ...extra
  };
}

test('un tap (punti coincidenti) disegna un puntino pieno di diametro pari allo spessore', () => {
  const canvas = recorder();
  drawStroke(canvas, { tool: 'pen', width: 3, points: [[5, 5, 1], [5, 5, 1]] });
  assert.deepEqual(canvas.calls.filter(call => call[0] === 'arc'), [['arc', 5, 5, 1.5]]);
  assert.ok(canvas.calls.some(call => call[0] === 'fill'));
});

test('anche un tratto di un solo punto è un puntino', () => {
  const canvas = recorder();
  drawStroke(canvas, { tool: 'pen', width: 6, points: [[2, 3, 1]] });
  assert.deepEqual(canvas.calls.filter(call => call[0] === 'arc'), [['arc', 2, 3, 3]]);
});

test('riconosce i tratti puntiformi', () => {
  assert.equal(isDotStroke([{ x: 1, y: 1 }, { x: 1.001, y: 1 }]), true);
  assert.equal(isDotStroke([{ x: 1, y: 1 }, { x: 3, y: 1 }]), false);
  assert.equal(isDotStroke([]), false);
});

test('i tratteggi sono proporzionali allo spessore e compensano le estremità arrotondate', () => {
  assert.deepEqual(getDashPattern('solid', 3), []);
  assert.deepEqual(getDashPattern('dashed', 1), [3, 4]);
  assert.deepEqual(getDashPattern('dashed', 6), [18, 24]);
  assert.deepEqual(getDashPattern('dotted', 2), [0, 6]);
  assert.deepEqual(getDashPattern('dashdot', 1), [3, 4, 0, 4]);
  const canvas = recorder();
  drawStroke(canvas, { tool: 'pen', style: 'dashed', width: 2, points: [[0, 0], [10, 0]] });
  assert.deepEqual(canvas.calls.find(call => call[0] === 'dash'), ['dash', [6, 8]]);
});

test('la gomma ha spessori propri, la penna resta invariata', () => {
  assert.deepEqual([1, 3, 6].map(width => getToolStrokeWidth('erase', width)), [6, 12, 24]);
  assert.deepEqual([1, 3, 6].map(width => getToolStrokeWidth('stroke', width)), [6, 12, 24]);
  assert.deepEqual([1, 3, 6].map(width => getToolStrokeWidth('white', width)), [6, 12, 24]);
  assert.deepEqual([1, 3, 6].map(width => getToolStrokeWidth('pen', width)), [1, 3, 6]);
  assert.equal(getToolStrokeWidth('pen', 3, true), 12);
});

test('un tratto libero semitrasparente viene composto una sola volta senza accumulare opacità', () => {
  const layer = recorder({ setTransform(...matrix) { this.transform = matrix; } });
  const layerCanvas = { width: 0, height: 0, getContext: () => layer };
  const composed = [];
  const canvas = recorder({
    canvas: { width: 800, height: 600, ownerDocument: { createElement: () => layerCanvas } },
    getTransform: () => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }),
    setTransform() {},
    drawImage(image, x, y) { composed.push([image, x, y, this.globalAlpha]); }
  });
  drawStroke(canvas, { tool: 'pen', width: 3, opacity: 0.5, points: [[10, 10], [40, 12], [60, 30]] });
  assert.equal(composed.length, 1);
  assert.equal(composed[0][0], layerCanvas);
  assert.equal(composed[0][3], 0.5);
  assert.equal(canvas.calls.filter(call => call[0] === 'stroke').length, 0);
  assert.ok(layer.calls.filter(call => call[0] === 'stroke').length > 1);
  assert.ok(layer.calls.filter(call => call[0] === 'stroke').every(call => call[1] === 1));
});
