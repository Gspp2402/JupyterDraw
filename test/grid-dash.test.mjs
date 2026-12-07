// Griglia a 5 mm con zoom massimo calcolato e fase dei tratteggi stabile (2026-12-06).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID_MM, MAX_ZOOM, ZOOM_LEVELS, drawStroke } from '../lib/drawing.mjs';

test('la griglia è a quadretti da 5 mm', () => {
  assert.equal(GRID_MM, 5);
});

test('lo zoom massimo mostra quanto il vecchio 400% con quadretti da 3 mm', () => {
  // Un quadretto deve occupare sullo schermo la stessa larghezza: 3 mm × 4 = 5 mm × MAX_ZOOM.
  assert.ok(Math.abs(GRID_MM * MAX_ZOOM - 3 * 4) < 1e-9);
  assert.ok(Math.abs(MAX_ZOOM - 2.4) < 1e-9);
  assert.equal(ZOOM_LEVELS.at(-1), MAX_ZOOM);
  assert.ok(ZOOM_LEVELS.every((level, index) => !index || level > ZOOM_LEVELS[index - 1]));
});

function recorder() {
  return {
    lineDashOffset: 0,
    dashOffsets: [],
    globalAlpha: 1,
    save() {}, restore() {}, beginPath() {}, closePath() {},
    moveTo() {}, lineTo() {}, quadraticCurveTo() {}, arc() {}, fill() {},
    setLineDash() {},
    stroke() { this.dashOffsets.push(this.lineDashOffset); }
  };
}

test('una linea tratteggiata non eredita la fase del tratto disegnato prima', () => {
  const canvas = recorder();
  drawStroke(canvas, { tool: 'pen', style: 'dashed', width: 2, points: [[0, 0], [7, 0], [13, 0]] });
  canvas.dashOffsets = [];
  drawStroke(canvas, { tool: 'pen', style: 'dashed', width: 2, shape: true, points: [{ x: 0, y: 20 }, { x: 100, y: 20 }] });
  assert.deepEqual(canvas.dashOffsets, [0]);
});
