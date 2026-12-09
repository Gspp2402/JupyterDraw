// L'evidenziatore si disegna a larghezza costante, senza pressione: il suo ingombro deve usare
// la larghezza piena. Con un ingombro ridotto dalla pressione della penna, il livello
// semitrasparente su cui viene disegnato lo tagliava a rettangolo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getContentBounds, getStrokeAtPoint } from '../lib/drawing.mjs';

const highlighter = pressure => ({
  tool: 'pen', highlighter: true, width: 24, opacity: 0.35, color: '#e53935',
  points: [{ x: 100, y: 100, pressure }, { x: 200, y: 100, pressure }]
});

test('l\'ingombro dell\'evidenziatore non si restringe con la pressione della penna', () => {
  assert.deepEqual(getContentBounds([highlighter(0.25)]), { left: 88, top: 88, right: 212, bottom: 112 });
});

test('con pressione piena l\'ingombro è lo stesso', () => {
  assert.deepEqual(getContentBounds([highlighter(1)]), getContentBounds([highlighter(0.25)]));
});

test('un clic sul bordo visibile dell\'evidenziatore leggero lo trova', () => {
  assert.equal(getStrokeAtPoint([highlighter(0.25)], { x: 150, y: 110 }), 0);
});

test('la penna normale continua a seguire la pressione', () => {
  const pen = { ...highlighter(0.25), highlighter: false, width: 24 };
  const bounds = getContentBounds([pen]);
  assert.equal(bounds.top, 97);
  assert.equal(bounds.bottom, 103);
});
