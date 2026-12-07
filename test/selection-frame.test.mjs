// Riquadro di selezione con dimensione minima: su oggetti piccoli le maniglie non si accavallano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSelectionFrame, getSelectionPointerMode } from '../lib/drawing.mjs';

test('un oggetto grande ha il riquadro con il solo margine di 10 px', () => {
  const frame = getSelectionFrame({ left: 100, top: 50, right: 300, bottom: 250 }, 2);
  assert.deepEqual(frame, { left: 95, top: 45, right: 305, bottom: 255 });
});

test('un oggetto piccolo ha un riquadro minimo di 72 px sullo schermo, centrato', () => {
  const zoom = 2;
  const frame = getSelectionFrame({ left: 100, top: 100, right: 104, bottom: 102 }, zoom);
  assert.ok(Math.abs((frame.right - frame.left) * zoom - 72) < 1e-9);
  assert.ok(Math.abs((frame.bottom - frame.top) * zoom - 72) < 1e-9);
  assert.ok(Math.abs((frame.left + frame.right) / 2 - 102) < 1e-9);
  assert.ok(Math.abs((frame.top + frame.bottom) / 2 - 101) < 1e-9);
});

test('il minimo vale per ogni lato separatamente', () => {
  const frame = getSelectionFrame({ left: 0, top: 0, right: 200, bottom: 1 }, 1);
  assert.deepEqual([frame.left, frame.right], [-10, 210]);
  assert.ok(Math.abs(frame.bottom - frame.top - 72) < 1e-9);
});

test("si sposta un oggetto piccolo afferrandolo in tutto il riquadro visibile", () => {
  const frame = getSelectionFrame({ left: 100, top: 100, right: 104, bottom: 102 }, 1);
  assert.equal(getSelectionPointerMode(null, frame, { x: 130, y: 120 }), 'move');
  assert.equal(getSelectionPointerMode(null, frame, { x: 150, y: 120 }), null);
});
