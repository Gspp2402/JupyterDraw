import test from 'node:test';
import assert from 'node:assert/strict';
import { A4_HEIGHT, A4_WIDTH, applyStandardErase, drawStroke, eraseStrokes, getContentBounds, getExportLayout, getPointerPressure, getSelectionPointerMode, getStrokeAtPoint, normalizeDrawing, splitPenStrokesByErase } from '../lib/drawing.mjs';
import * as drawing from '../lib/drawing.mjs';

test('writes the image beside the notebook and propagates save errors', async () => {
  const calls = [];
  const contents = { save: async (path, model) => { calls.push([path, model]); } };
  await drawing.saveDrawingImage(contents, 'corso/lezione.ipynb', 'draw-123.png', 'aGVsbG8=');
  assert.deepEqual(calls, [
    ['corso/Images', { type: 'directory' }],
    ['corso/Images/draw-123.png', { type: 'file', format: 'base64', content: 'aGVsbG8=' }]
  ]);
  await assert.rejects(drawing.saveDrawingImage({ save: async () => { throw new Error('negato'); } }, 'lezione.ipynb', 'draw-123.png', ''), /negato/);
});

test('recognizes drawing history shortcuts without intercepting text editing', () => {
  assert.equal(drawing.getHistoryShortcut({ key: 'z', ctrlKey: true }), 'undo');
  assert.equal(drawing.getHistoryShortcut({ key: 'Z', ctrlKey: true, shiftKey: true }), 'redo');
  assert.equal(drawing.getHistoryShortcut({ key: 'z', metaKey: true }), 'undo');
  assert.equal(drawing.getHistoryShortcut({ key: 'z', ctrlKey: true, target: { tagName: 'INPUT' } }), null);
  assert.equal(drawing.getHistoryShortcut({ key: 'z', ctrlKey: true, altKey: true }), null);
});

test('recognizes copy and paste shortcuts without intercepting text editing', () => {
  assert.equal(drawing.getClipboardShortcut({ key: 'c', ctrlKey: true }), 'copy');
  assert.equal(drawing.getClipboardShortcut({ key: 'x', ctrlKey: true }), 'cut');
  assert.equal(drawing.getClipboardShortcut({ key: 'V', metaKey: true }), 'paste');
  assert.equal(drawing.getClipboardShortcut({ key: 'v', ctrlKey: true, target: { tagName: 'TEXTAREA' } }), null);
  assert.equal(drawing.getClipboardShortcut({ key: 'c', ctrlKey: true, altKey: true }), null);
});

test('recognizes selection and mirror shortcuts only outside text controls', () => {
  assert.equal(drawing.getSelectionShortcut({ key: 'a', ctrlKey: true }), 'select-all');
  assert.equal(drawing.getSelectionShortcut({ key: 'H', metaKey: true, shiftKey: true }), 'mirror-horizontal');
  assert.equal(drawing.getSelectionShortcut({ key: 'V', ctrlKey: true, shiftKey: true }), 'mirror-vertical');
  assert.equal(drawing.getSelectionShortcut({ key: 'a', ctrlKey: true, target: { isContentEditable: true } }), null);
});

test('zoom keeps the document point under the cursor fixed', () => {
  assert.equal(drawing.zoomScrollPosition(100, 50, 1, 2), 250);
  assert.equal(drawing.zoomScrollPosition(250, 50, 2, 1), 100);
});

test('auto-scroll delta is bounded and activates only near viewport edges', () => {
  assert.equal(drawing.getAutoScrollDelta(300, 100, 500), 0);
  assert.equal(drawing.getAutoScrollDelta(461, 100, 500), 1);
  assert.equal(drawing.getAutoScrollDelta(490, 100, 500), 10);
  assert.equal(drawing.getAutoScrollDelta(20, 100, 500), -24);
});

test('auto-scroll computes deltas for both viewport axes', () => {
  assert.deepEqual(drawing.getAutoScrollDeltas(
    { x: 990, y: 490 },
    { left: 100, right: 1000, top: 100, bottom: 500 }
  ), { x: 10, y: 10 });
  assert.deepEqual(drawing.getAutoScrollDeltas(
    { x: 110, y: 110 },
    { left: 100, right: 1000, top: 100, bottom: 500 }
  ), { x: -10, y: -10 });
});

test('canvas backing resolution follows zoom and device pixels within its cap', () => {
  assert.equal(drawing.getCanvasResolution(1, 1), 1);
  assert.equal(drawing.getCanvasResolution(4, 1), 4);
  assert.equal(drawing.getCanvasResolution(4, 2), 8);
  assert.equal(drawing.getCanvasResolution(4, 3), 8);
  assert.equal(drawing.getCanvasResolution(0.5, 1), 1);
});

test('detects when a captured pointer leaves the visible viewport', () => {
  const viewport = { left: 10, top: 20, right: 110, bottom: 220 };
  assert.equal(drawing.isPointInsideRect({ x: 60, y: 120 }, viewport), true);
  assert.equal(drawing.isPointInsideRect({ x: 10, y: 20 }, viewport), true);
  assert.equal(drawing.isPointInsideRect({ x: 5, y: 120 }, viewport), false);
  assert.equal(drawing.isPointInsideRect({ x: 60, y: 221 }, viewport), false);
});

test('coalesces preview saves and flushes pending work exactly once', async () => {
  let saves = 0;
  const deferred = drawing.createDeferredSave(() => { saves++; }, 20);
  deferred.schedule();
  deferred.schedule();
  assert.equal(saves, 0);
  deferred.flush();
  deferred.flush();
  assert.equal(saves, 1);
  deferred.schedule();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(saves, 2);
  deferred.flush();
  assert.equal(saves, 2);
});

test('coalesces pointer renders into one animation frame', () => {
  const frames = new Map();
  let nextId = 1;
  const renders = [];
  const scheduled = drawing.createFrameRender((force, redrawBase) => renders.push([force, redrawBase]), callback => {
    const id = nextId++;
    frames.set(id, callback);
    return id;
  }, id => frames.delete(id));
  scheduled.schedule(true, false);
  scheduled.schedule(false, true);
  assert.equal(frames.size, 1);
  const frame = frames.get(1);
  frames.delete(1);
  frame();
  assert.deepEqual(renders, [[true, true]]);
  scheduled.schedule();
  assert.equal(frames.size, 1);
  scheduled.cancel();
  assert.equal(frames.size, 0);
});

test('packs stroke points without losing precision, timestamps or disconnected shapes', () => {
  const saved = { version: 2, width: drawing.A4_WIDTH, strokes: [
    { tool: 'pen', width: 3, points: [
      { x: 10.123456789, y: 20.987654321, pressure: 0.321234, time: 123.456 },
      { x: 30, y: 40, pressure: 1, time: 124.789 }
    ] },
    { tool: 'pen', shape: true, width: 2, points: [
      { x: 0, y: 0, pressure: 1 }, { x: 10, y: 10, pressure: 1, move: true }
    ] }
  ] };
  const packed = { ...saved, strokes: drawing.compactStrokes(saved.strokes) };
  assert.ok(JSON.stringify(packed).length < JSON.stringify(saved).length);
  assert.deepEqual(normalizeDrawing(packed), saved);
});

test('compaction ignores malformed stroke entries instead of crashing save', () => {
  assert.deepEqual(drawing.compactStrokes([undefined, { tool: 'pen', points: [{ x: 1, y: 2, pressure: 1 }] }]), [
    { tool: 'pen', points: [[1, 2, 1]] }
  ]);
});

test('reuses packed immutable strokes and repacks changed strokes', () => {
  const cache = new WeakMap();
  const stroke = { tool: 'pen', color: '#000000', points: [{ x: 1, y: 2, pressure: 1 }] };
  const [first] = drawing.compactStrokes([stroke], cache);
  assert.equal(drawing.compactStrokes([stroke], cache)[0], first);
  const [changed] = drawing.compactStrokes([{ ...stroke, color: '#ff0000' }], cache);
  assert.notEqual(changed, first);
  assert.equal(changed.color, '#ff0000');
});

test('restores five valid favorite colors and falls back safely on invalid data', () => {
  const defaults = drawing.parseFavoriteColors(null);
  assert.equal(defaults.length, 5);
  assert.deepEqual(drawing.parseFavoriteColors('{broken'), defaults);
  assert.deepEqual(drawing.parseFavoriteColors(JSON.stringify(['#123456', 'invalid', '#abcdef'])), [
    '#123456', defaults[1], '#abcdef', defaults[3], defaults[4]
  ]);
});

test('creates a closed rectangle and an arrow with a separate arrowhead', () => {
  const start = { x: 10, y: 20 };
  const end = { x: 110, y: 70 };
  const rectangle = drawing.createShapePoints('rectangle', start, end);
  assert.deepEqual(rectangle.map(({ x, y }) => [x, y]), [[10, 20], [110, 20], [110, 70], [10, 70], [10, 20]]);
  const arrow = drawing.createShapePoints('arrow', start, end);
  assert.deepEqual([arrow[0].x, arrow[0].y, arrow[1].x, arrow[1].y], [10, 20, 110, 70]);
  assert.equal(arrow[2].move, true);
});

test('scales arrowheads with stroke width, including double arrows', () => {
  const start = { x: 0, y: 0 };
  const end = { x: 200, y: 100 };
  for (const shape of ['arrow', 'double-arrow']) {
    const thin = drawing.createShapePoints(shape, start, end, 1);
    const thick = drawing.createShapePoints(shape, start, end, 10);
    assert.ok(Math.hypot(thick[2].x - thick[3].x, thick[2].y - thick[3].y) > Math.hypot(thin[2].x - thin[3].x, thin[2].y - thin[3].y));
  }
});

test('creates a cubic spline through knots with user-controlled tangents', () => {
  const knots = [
    { x: 0, y: 0, dx: 0, dy: 80 },
    { x: 100, y: 0, dx: 0, dy: -80 }
  ];
  const points = drawing.linearizeSpline(knots);
  assert.deepEqual([points[0].x, points[0].y], [0, 0]);
  assert.deepEqual([points.at(-1).x, points.at(-1).y], [100, 0]);
  assert.ok(points.some(point => point.y > 50));
  assert.deepEqual(drawing.linearizeSpline([knots[0]]), []);
});

test('creates ellipses, lines and double arrows', () => {
  const start = { x: 10, y: 20 };
  const end = { x: 110, y: 70 };
  const ellipse = drawing.createShapePoints('ellipse', start, end);
  assert.equal(ellipse.length, 65);
  assert.ok(Math.hypot(ellipse[0].x - ellipse.at(-1).x, ellipse[0].y - ellipse.at(-1).y) < 1e-10);
  assert.equal(drawing.createShapePoints('line', start, end).length, 2);
  assert.equal(drawing.createShapePoints('double-arrow', start, end).filter(point => point.move).length, 2);
});

test('creates one cosine period from opposite amplitude points and a perpendicular period', () => {
  const start = { x: 0, y: 10 };
  const opposite = { x: 0, y: -10 };
  const points = drawing.createCosinePoints(start, opposite, { x: 30, y: 0 });
  assert.equal(points.length, 65);
  for (const [index, x, y] of [[0, 0, 10], [16, 7.5, 0], [32, 15, -10], [48, 22.5, 0], [64, 30, 10]]) {
    assert.ok(Math.abs(points[index].x - x) < 1e-10);
    assert.ok(Math.abs(points[index].y - y) < 1e-10);
  }
  const diagonal = drawing.createCosinePoints({ x: 10, y: 20 }, { x: 18, y: 26 }, { x: -2, y: 36 });
  assert.ok(Math.abs(diagonal[0].x - 10) < 1e-10);
  assert.ok(Math.abs(diagonal[0].y - 20) < 1e-10);
  assert.ok(Math.abs(diagonal.at(-1).x + 2) < 1e-10);
  assert.ok(Math.abs(diagonal.at(-1).y - 36) < 1e-10);
});

test('calculates cosine construction guides through the amplitude midpoint', () => {
  const guides = drawing.getCosineConstruction({ x: 0, y: 10 }, { x: 0, y: -10 }, { x: 30, y: 2 });
  assert.deepEqual(guides, {
    center: { x: 0, y: 0 },
    periodEnd: { x: 30, y: 0 },
    amplitudeX: 0,
    amplitudeY: 10,
    period: 30
  });
});

test('rejects a cosine with zero amplitude or period', () => {
  assert.deepEqual(drawing.createCosinePoints({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 30, y: 0 }), []);
  assert.deepEqual(drawing.createCosinePoints({ x: 0, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 5 }), []);
});

test('selects only strokes fully enclosed by a region', () => {
  const strokes = [
    { tool: 'pen', points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] },
    { tool: 'pen', points: [{ x: 45, y: 50 }, { x: 55, y: 50 }] },
    { tool: 'pen', points: [{ x: 0, y: 10 }, { x: 100, y: 10 }] }
  ];
  const region = [{ x: 40, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 60 }, { x: 40, y: 60 }];
  assert.deepEqual(drawing.selectStrokes(strokes, region), [1]);
});

test('selection handles keep the selection active instead of clearing it', () => {
  const bounds = { left: 10, top: 20, right: 110, bottom: 120 };
  assert.equal(getSelectionPointerMode('resize-se', bounds, { x: 110, y: 120 }, 6), 'resize');
  assert.equal(getSelectionPointerMode('perspective-ne', bounds, { x: 116, y: 14 }, 6), 'perspective');
  assert.equal(getSelectionPointerMode('rotate', bounds, { x: 60, y: 14 }, 6), 'rotate');
  assert.equal(getSelectionPointerMode(null, bounds, { x: 60, y: 70 }, 6), 'move');
  assert.equal(getSelectionPointerMode(null, bounds, { x: 200, y: 200 }, 6), null);
});

test('selects the entire pen stroke when clicked at a point along it', () => {
  const strokes = [
    { tool: 'pen', width: 4, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] },
    { tool: 'pen', width: 4, points: [{ x: 20, y: 20 }, { x: 80, y: 80 }] }
  ];
  assert.equal(getStrokeAtPoint(strokes, { x: 50, y: 1 }), 0);
  assert.equal(getStrokeAtPoint(strokes, { x: 50, y: 50 }), 1);
  assert.equal(getStrokeAtPoint(strokes, { x: 200, y: 200 }), null);
});

test('selects a dot only when its visible width is fully enclosed', () => {
  const strokes = [
    { tool: 'pen', width: 10, points: [{ x: 38, y: 50 }] },
    { tool: 'pen', width: 10, points: [{ x: 50, y: 50 }] }
  ];
  const region = [{ x: 40, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 60 }, { x: 40, y: 60 }];
  assert.deepEqual(drawing.selectStrokes(strokes, region), [1]);
});

test('rejects an image whose edges leave a concave selection region', () => {
  const image = { tool: 'image', x: 20, y: 40, width: 60, height: 10 };
  const region = [
    { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 70, y: 100 },
    { x: 70, y: 30 }, { x: 30, y: 30 }, { x: 30, y: 100 }, { x: 0, y: 100 }
  ];
  assert.deepEqual(drawing.selectStrokes([image], region), []);
});

test('rejects image edges that cross a narrow concavity at the midpoint', () => {
  const image = { tool: 'image', x: 10, y: 40, width: 80, height: 10 };
  const region = [
    { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 100 },
    { x: 50, y: 30 }, { x: 45, y: 30 }, { x: 45, y: 100 }, { x: 0, y: 100 }
  ];
  assert.deepEqual(drawing.selectStrokes([image], region), []);
});

test('selects a rotated image only when all rotated corners are enclosed', () => {
  const image = { tool: 'image', x: 45, y: 45, width: 10, height: 10, rotation: Math.PI / 4 };
  const region = [{ x: 35, y: 35 }, { x: 65, y: 35 }, { x: 65, y: 65 }, { x: 35, y: 65 }];
  assert.deepEqual(drawing.selectStrokes([image], region), [0]);
});

test('selects an image in a freeform region with many vertices', () => {
  const sideSteps = 40_000;
  const corners = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]];
  const region = [];
  for (let side = 0; side < 4; side++) {
    const [startX, startY] = corners[side];
    const [endX, endY] = corners[side + 1];
    for (let step = 0; step < sideSteps; step++) {
      const progress = step / sideSteps;
      region.push({ x: startX + (endX - startX) * progress, y: startY + (endY - startY) * progress });
    }
  }
  assert.deepEqual(drawing.selectStrokes([{ tool: 'image', x: 40, y: 40, width: 20, height: 20 }], region), [0]);
});

test('transforms selected strokes without changing the originals', () => {
  const strokes = [{ tool: 'pen', width: 4, points: [{ x: 10, y: 0, pressure: 0.5 }] }];
  const transformed = drawing.transformStrokes(strokes, [0], { x: 0, y: 0, scale: 2, angle: Math.PI / 2, dx: 3, dy: 4 });
  assert.ok(Math.abs(transformed[0].points[0].x - 3) < 1e-10);
  assert.ok(Math.abs(transformed[0].points[0].y - 24) < 1e-10);
  assert.equal(transformed[0].width, 8);
  assert.equal(strokes[0].points[0].x, 10);
});

test('resizes from each handle while keeping its opposite anchor fixed', () => {
  const bounds = { left: 10, top: 20, right: 30, bottom: 40 };
  assert.deepEqual(drawing.getResizeTransform('se', bounds, { x: 36, y: 46 }, { x: 36, y: 46 }), {
    x: 10, y: 20, scaleX: 1, scaleY: 1
  });
  assert.deepEqual(drawing.getResizeTransform('se', bounds, { x: 30, y: 40 }, { x: 50, y: 60 }), {
    x: 10, y: 20, scaleX: 2, scaleY: 2
  });
  assert.deepEqual(drawing.getResizeTransform('n', bounds, { x: 20, y: 20 }, { x: 99, y: 10 }), {
    x: 20, y: 40, scaleX: 1, scaleY: 1.5
  });
});

test('corner resizing preserves image proportions while edge handles can change them', () => {
  const bounds = { left: 10, top: 20, right: 30, bottom: 40 };
  const corner = drawing.getResizeTransform('se', bounds, { x: 30, y: 40 }, { x: 50, y: 45 });
  assert.equal(corner.scaleX, corner.scaleY);
  const image = drawing.transformStrokes([
    { tool: 'image', x: 10, y: 20, width: 20, height: 10 }
  ], [0], corner)[0];
  assert.equal(image.width / image.height, 2);
  assert.equal(image.x + image.width / 2, corner.x + 10 * corner.scaleX);
  assert.equal(image.y + image.height / 2, corner.y + 5 * corner.scaleY);

  const edge = drawing.getResizeTransform('e', bounds, { x: 30, y: 30 }, { x: 40, y: 30 });
  assert.equal(edge.scaleY, 1);
  assert.notEqual(edge.scaleX, edge.scaleY);
});

test('perspective handles map a selection to a quadrilateral, not an affine shear', () => {
  const bounds = { left: 0, top: 0, right: 100, bottom: 100 };
  const transform = drawing.getPerspectiveTransform('ne', bounds, { x: 100, y: 0 }, { x: 80, y: 10 });
  const strokes = [
    { tool: 'pen', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 50, y: 50 }] },
    { tool: 'pen', points: [{ x: 10, y: 10 }] }
  ];
  const transformed = drawing.transformStrokes(strokes, [0], transform);
  const points = transformed[0].points;
  for (const [index, x, y] of [[0, 0, 0], [1, 80, 10], [2, 100, 100], [3, 0, 100]]) {
    assert.ok(Math.abs(points[index].x - x) < 1e-8);
    assert.ok(Math.abs(points[index].y - y) < 1e-8);
  }
  assert.ok(Math.abs(points[4].x - 800 / 17) < 1e-8);
  assert.ok(Math.abs(points[4].y - 800 / 17) < 1e-8);
  assert.equal(transformed[1], strokes[1]);
  assert.deepEqual(strokes[0].points[1], { x: 100, y: 0 });
});

test('rejects perspective drags that fold the selection across itself', () => {
  const bounds = { left: 0, top: 0, right: 100, bottom: 100 };
  assert.equal(drawing.getPerspectiveTransform('ne', bounds, { x: 100, y: 0 }, { x: -10, y: 110 }), null);
});

test('projects selected images through a perspective mesh', () => {
  const bounds = { left: 0, top: 0, right: 100, bottom: 100 };
  const transform = drawing.getPerspectiveTransform('ne', bounds, { x: 100, y: 0 }, { x: 80, y: 10 });
  const image = { tool: 'image', x: 0, y: 0, width: 100, height: 100 };
  const projected = drawing.transformStrokes([image], [0], transform)[0];
  assert.ok(Math.abs(projected.quad[1].x - 80) < 1e-8);
  assert.ok(Math.abs(projected.quad[1].y - 10) < 1e-8);
  assert.deepEqual(drawing.getContentBounds([projected]), { left: 0, top: 0, right: 100, bottom: 100 });
  const mesh = drawing.getImageMesh(projected, 200, 100, 2);
  assert.equal(mesh.length, 8);
  for (const [actual, expected] of [
    [mesh[0].source[1], { x: 100, y: 0 }],
    [mesh[0].destination[1], { x: 800 / 19, y: 100 / 19 }],
    [mesh[0].destination[2], { x: 800 / 17, y: 800 / 17 }]
  ]) {
    assert.ok(Math.abs(actual.x - expected.x) < 1e-8);
    assert.ok(Math.abs(actual.y - expected.y) < 1e-8);
  }
  const canvas = {
    transforms: 0,
    drawCalls: 0,
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {},
    transform() { this.transforms++; },
    drawImage() { this.drawCalls++; }
  };
  drawStroke(canvas, { ...projected, image: { complete: true, naturalWidth: 200, naturalHeight: 100 } });
  assert.equal(canvas.transforms, 128);
  assert.equal(canvas.drawCalls, 128);
});

test('resize handles flip objects when dragged past the opposite anchor', () => {
  const bounds = { left: 10, top: 20, right: 30, bottom: 40 };
  const transform = drawing.getResizeTransform('e', bounds, { x: 30, y: 30 }, { x: 0, y: 30 });
  assert.equal(transform.scaleX, -0.5);
  assert.equal(transform.scaleY, 1);
  const image = drawing.transformStrokes([
    { tool: 'image', x: 10, y: 20, width: 20, height: 20 }
  ], [0], transform)[0];
  assert.deepEqual([image.x, image.y, image.width, image.height, image.flipX, image.flipY], [0, 20, 10, 20, true, false]);
});

test('updates style and width only on selected ink strokes', () => {
  const strokes = [
    { tool: 'pen', style: 'solid', width: 3, points: [[0, 0]] },
    { tool: 'pen', highlighter: true, style: 'solid', width: 12, points: [[1, 1]] },
    { tool: 'white', style: 'solid', width: 20, points: [[2, 2]] }
  ];
  const updated = drawing.updateSelectedStrokes(strokes, [0, 1, 2], stroke => ({
    style: 'dashed',
    width: drawing.getToolStrokeWidth('pen', 6, stroke.highlighter)
  }));
  assert.equal(updated[0].style, 'dashed');
  assert.equal(updated[0].width, 6);
  assert.equal(updated[1].style, 'dashed');
  assert.equal(updated[1].width, 24);
  assert.equal(updated[2], strokes[2]);
  assert.equal(strokes[0].style, 'solid');
});

test('duplicates selected strokes with an offset without mutating originals', () => {
  const strokes = [
    { tool: 'pen', width: 4, points: [{ x: 10, y: 20, pressure: 0.5 }] },
    { tool: 'pen', width: 2, points: [{ x: 300, y: 40, pressure: 1 }] }
  ];
  const copied = drawing.duplicateSelectedStrokes(strokes, [0, 1], { dx: 16, dy: 8 });
  assert.deepEqual(copied.map(stroke => [stroke.points[0].x, stroke.points[0].y]), [[26, 28], [316, 48]]);
  assert.equal(strokes[0].points[0].x, 10);
  assert.notEqual(copied[0], strokes[0]);
  assert.notEqual(copied[0].points, strokes[0].points);
});

test('preserves disconnected shape segments when saving and erasing', () => {
  const shape = { tool: 'pen', shape: true, width: 2, points: [
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 90, y: 0, move: true }, { x: 100, y: 0 }
  ] };
  const saved = normalizeDrawing({ version: 2, strokes: [shape] }).strokes[0];
  assert.equal(saved.points[2].move, true);
  assert.deepEqual(eraseStrokes([saved], [{ x: 50, y: 0 }], 2), [saved]);
  const canvas = context();
  drawStroke(canvas, saved);
  assert.ok(canvas.calls.some(call => call[0] === 'move' && call[1] === 90));
});

function context() {
  return {
    calls: [],
    beginPath() {},
    moveTo(x, y) { this.calls.push(['move', x, y]); },
    lineTo(x, y) { this.calls.push(['line', x, y]); },
    quadraticCurveTo(x1, y1, x, y) { this.calls.push(['curve', x1, y1, x, y]); },
    stroke() { this.calls.push(['stroke', this.globalCompositeOperation, this.strokeStyle]); },
    fill() { this.calls.push(['fill', this.fillStyle, this.globalAlpha]); },
    setLineDash(dash) { this.calls.push(['dash', dash]); },
  };
}

test('draws filled shapes and highlighter strokes with their opacity', () => {
  const canvas = context();
  drawStroke(canvas, { tool: 'pen', shape: true, fill: true, opacity: 0.4, color: '#ff0000', points: [[0, 0], [10, 0], [10, 10], [0, 0]] });
  assert.ok(canvas.calls.some(call => call[0] === 'fill' && call[1] === '#ff0000' && call[2] === 0.4));
  const marker = context();
  drawStroke(marker, { tool: 'pen', highlighter: true, opacity: 0.3, points: [[0, 0], [5, 5], [10, 0]] });
  assert.equal(marker.calls.filter(call => call[0] === 'stroke').length, 1);
  assert.equal(marker.globalAlpha, 0.3);
  drawStroke(marker, { tool: 'erase', points: [[0, 0], [1, 1]] });
  assert.equal(marker.globalAlpha, 1);
});

test('draws embedded images with independent alpha and compositing state', () => {
  let drawn;
  const canvas = {
    globalCompositeOperation: 'destination-out',
    globalAlpha: 0.35,
    transforms: [],
    save() {},
    restore() {},
    translate() {},
    transform(...matrix) { this.transforms.push(matrix); },
    rotate() {},
    scale() {},
    drawImage() {
      drawn = [this.globalCompositeOperation, this.globalAlpha];
    }
  };
  drawStroke(canvas, {
    tool: 'image',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    image: { complete: true, naturalWidth: 100, naturalHeight: 50 }
  });
  assert.deepEqual(drawn, ['source-over', 1]);
  drawStroke(canvas, {
    tool: 'image',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    matrix: [1, 0, -0.5, 1],
    image: { complete: true, naturalWidth: 100, naturalHeight: 50 }
  });
  assert.deepEqual(canvas.transforms, [[1, 0, -0.5, 1, 0, 0]]);
});

test('fills a highlighter shape once without a darker inner border', () => {
  const canvas = context();
  drawStroke(canvas, { tool: 'pen', shape: true, highlighter: true, fill: true, opacity: 0.35, color: '#f9a825', points: [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]] });
  assert.equal(canvas.calls.filter(call => call[0] === 'fill').length, 1);
  assert.equal(canvas.calls.filter(call => call[0] === 'stroke').length, 0);
});

test('preserves highlighter, fill and opacity through compact storage', () => {
  const stroke = { tool: 'pen', highlighter: true, fill: true, opacity: 0.35, points: [{ x: 1, y: 2, pressure: 1 }, { x: 5, y: 6, pressure: 1 }] };
  const saved = normalizeDrawing({ version: 2, strokes: drawing.compactStrokes([stroke]) }).strokes[0];
  assert.equal(saved.highlighter, true);
  assert.equal(saved.fill, true);
  assert.equal(saved.opacity, 0.35);
});

test('draws each pen style with its dash pattern', () => {
  for (const [style, pattern] of Object.entries({ solid: [], dashed: [12, 8], dotted: [1, 7], dashdot: [12, 7, 1, 7] })) {
    const canvas = context();
    drawStroke(canvas, { tool: 'pen', style, points: [[1, 2], [3, 4]] });
    assert.deepEqual(canvas.calls[0], ['dash', pattern]);
    assert.deepEqual(canvas.calls.at(-1), ['stroke', 'source-over', '#20242b']);
  }
});

test('standard eraser removes ink while whitening paints white', () => {
  for (const [tool, composite, color] of [['erase', 'destination-out', '#20242b'], ['white', 'source-over', '#ffffff']]) {
    const canvas = context();
    drawStroke(canvas, { tool, points: [[0, 0], [1, 1]] });
    assert.deepEqual(canvas.calls.at(-1), ['stroke', composite, color]);
  }
});

test('stroke eraser removes only pen strokes intersecting the eraser path', () => {
  const hit = { tool: 'pen', points: [[0, 0], [100, 0]] };
  const miss = { tool: 'pen', points: [[0, 50], [100, 50]] };
  const white = { tool: 'white', points: [[0, 0], [1, 1]] };
  assert.deepEqual(eraseStrokes([hit, miss, white], [[50, -20], [50, 20]], 5), [miss, white]);
});

test('stroke eraser removes an entire hand-drawn square or handwriting stroke', () => {
  const square = {
    tool: 'pen', shape: true, width: 3,
    points: [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]
  };
  assert.deepEqual(eraseStrokes([square], [[50, -10], [50, 10]], 5), []);

  const handwriting = {
    tool: 'pen', width: 3,
    points: [[10, 10], [20, 12], [30, 11], [40, 15], [50, 14], [60, 18]]
  };
  assert.deepEqual(eraseStrokes([handwriting], [[35, 0], [35, 30]], 5), []);
});

test('stroke eraser removes a shape as one stroke instead of one arc', () => {
  const circle = {
    tool: 'pen',
    shape: true,
    width: 3,
    points: drawing.createShapePoints('ellipse', { x: 0, y: 0 }, { x: 100, y: 100 })
  };
  const standardErase = { tool: 'erase', points: [[50, 0], [50, 100]] };
  const lowerHalf = circle.points.slice(0, 33).map(({ x, y }) => ({ x, y }));
  assert.deepEqual(eraseStrokes([standardErase, circle], lowerHalf, 4), [standardErase]);
});

test('standard eraser leaves only remaining pen geometry and no transparent erase object', () => {
  const line = { tool: 'pen', shape: true, width: 3, points: [{ x: 0, y: 20 }, { x: 100, y: 20 }] };
  const result = applyStandardErase([undefined, line], [{ x: 50, y: 0 }, { x: 50, y: 40 }], 5);
  assert.ok(result.every(stroke => stroke.tool === 'pen'));
  assert.ok(!result.some(stroke => stroke.tool === 'erase'));
  assert.deepEqual(getContentBounds([undefined, line]), { left: -1.5, top: 18.5, right: 101.5, bottom: 21.5 });
});

test('standard eraser removes its radius from a shape instead of cutting only at its centerline', () => {
  const shape = {
    tool: 'pen', shape: true, width: 3,
    points: Array.from({ length: 21 }, (_, index) => ({ x: index * 5, y: 50 }))
  };
  const split = applyStandardErase([shape], [{ x: 50, y: 30 }, { x: 50, y: 70 }], 5);
  assert.equal(split.length, 2);
  assert.ok(Math.abs(split[0].points.at(-1).x - 43.5) < 0.01);
  assert.ok(Math.abs(split[1].points[0].x - 56.5) < 0.01);
});

test('standard eraser follows every segment of a combined path through a shape', () => {
  const shape = {
    tool: 'pen', shape: true, width: 3,
    points: Array.from({ length: 21 }, (_, index) => ({ x: index * 5, y: 50 }))
  };
  const split = applyStandardErase([shape], [{ x: 50, y: 10 }, { x: 0, y: 50 }, { x: 50, y: 90 }], 5);
  assert.equal(split.length, 1);
  assert.ok(split[0].points[0].x >= 10);
  assert.equal(split[0].points.at(-1).x, 100);
});

test('standard eraser keeps both sides of a long shape segment outside the erased band', () => {
  const shape = { tool: 'pen', shape: true, width: 3, points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] };
  const split = applyStandardErase([shape], [{ x: 50, y: 30 }, { x: 50, y: 70 }], 5);
  assert.equal(split.length, 2);
  assert.ok(Math.abs(split[0].points.at(-1).x - 43.5) < 0.01);
  assert.ok(Math.abs(split[1].points[0].x - 56.5) < 0.01);
});

test('standard eraser removes isolated dots inside its radius and keeps dots outside', () => {
  const dot = { tool: 'pen', shape: true, width: 3, points: [{ x: 50, y: 50 }] };
  assert.deepEqual(applyStandardErase([dot], [{ x: 40, y: 50 }, { x: 60, y: 50 }], 5), []);
  assert.deepEqual(applyStandardErase([dot], [{ x: 40, y: 60 }, { x: 60, y: 60 }], 5), [dot]);
});

test('standard eraser splits a square into halves that the stroke eraser removes independently', () => {
  const square = {
    tool: 'pen', shape: true, width: 3,
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 0, y: 0 }]
  };
  const split = splitPenStrokesByErase([square], [[50, -10], [50, 110]], 5);
  assert.equal(split.length, 2);
  const left = split.find(stroke => stroke.points.every(point => point.x <= 50));
  const right = split.find(stroke => stroke.points.every(point => point.x >= 50));
  assert.ok(left);
  assert.ok(right);
  assert.ok(left.points.some(point => point.y === 0));
  assert.ok(left.points.some(point => point.y === 100));
  assert.ok(right.points.some(point => point.y === 0));
  assert.ok(right.points.some(point => point.y === 100));
  assert.deepEqual(eraseStrokes(split, [[0, 50], [0, 50]], 5), split.filter(stroke => stroke !== left));
});

test('content bounds include each stroke width and point pressure', () => {
  const bounds = getContentBounds([
    { tool: 'pen', width: 10, points: [{ x: 20, y: 30, pressure: 0.5 }, { x: 40, y: 50, pressure: 1 }] }
  ]);
  assert.deepEqual(bounds, { left: 17.5, top: 27.5, right: 45, bottom: 55 });
});

test('computes dirty bounds only from strokes added, removed, or replaced', () => {
  const kept = { tool: 'pen', width: 2, points: [[0, 0], [10, 0]] };
  const removed = { tool: 'pen', width: 2, points: [[100, 100], [120, 100]] };
  const changed = { tool: 'pen', width: 2, points: [[200, 200], [220, 200]] };
  assert.deepEqual(drawing.getChangedBounds([kept, removed], [kept]), {
    left: 99, top: 99, right: 121, bottom: 101
  });
  assert.deepEqual(drawing.getChangedBounds([kept, removed], [kept, changed]), {
    left: 99, top: 99, right: 221, bottom: 201
  });
  assert.equal(drawing.getChangedBounds([kept], [kept]), null);
});

test('uses logical coordinates that remain stable across zoom levels', () => {
  const rect = { left: 100, top: 50 };
  assert.deepEqual(drawing.toDocumentPoint(350, 225, rect, 0.5), { x: 500, y: 350 });
  assert.deepEqual(drawing.toDocumentPoint(1100, 750, rect, 2), { x: 500, y: 350 });
  assert.deepEqual(drawing.toDocumentPoint(1100, 750, rect, 4), { x: 250, y: 175 });
});

test('expands the stage while drawing or transforming a selection', () => {
  assert.equal(drawing.shouldExpandStage('pen'), true);
  assert.equal(drawing.shouldExpandStage('spline'), true);
  assert.equal(drawing.shouldExpandStage('move'), true);
  assert.equal(drawing.shouldExpandStage('resize'), true);
  assert.equal(drawing.shouldExpandStage('rotate'), true);
  assert.equal(drawing.shouldExpandStage('pan'), false);
});

test('grows the stage only when content approaches its lower edge', () => {
  assert.equal(drawing.getExpandedStageHeight(1000, 100, 200), 1000);
  assert.ok(drawing.getExpandedStageHeight(1000, 1050, 200) > 1050);
  assert.ok(drawing.getExpandedStageHeight(1000, 5000, 200) > 5120);
});

test('smooths pen segments and varies width with sampled pressure', () => {
  const canvas = context();
  drawStroke(canvas, {
    tool: 'pen',
    width: 8,
    points: [{ x: 0, y: 0, pressure: 0.25 }, { x: 10, y: 10, pressure: 1 }]
  });
  assert.ok(canvas.calls.some(call => call[0] === 'curve'));
  assert.equal(canvas.lineWidth, 5);
});

test('does not convert a zero-pressure pen release to full pressure', () => {
  assert.equal(getPointerPressure({ pointerType: 'pen', pressure: 0 }), null);
  assert.equal(getPointerPressure({ pointerType: 'pen', pressure: 0.375 }), 0.375);
  assert.equal(getPointerPressure({ pointerType: 'pen' }), 1);
  assert.equal(getPointerPressure({ pointerType: 'mouse', pressure: 0 }), 1);
});

test('export keeps A4 width and crops height to content plus margins', () => {
  const layout = getExportLayout([
    { tool: 'pen', width: 4, points: [{ x: 100, y: 200 }, { x: 120, y: 300 }] }
  ], { margin: 10, scale: 2 });
  assert.equal(layout.width, 1588);
  assert.equal(layout.height, 248);
  assert.equal(layout.offsetX, 0);
  assert.equal(layout.offsetY, -188);
  assert.equal(getExportLayout([]).height, Math.ceil(A4_HEIGHT));
});

test('migrates version one strokes to A4 logical coordinates', () => {
  const drawing = normalizeDrawing({
    version: 1,
    strokes: [{ tool: 'pen', style: 'solid', points: [[0, 0], [1000, 500]] }]
  });
  assert.equal(drawing.version, 2);
  assert.equal(drawing.width, 210 * 96 / 25.4);
  assert.deepEqual(drawing.strokes[0].points, [
    { x: 0, y: 0, pressure: 1 },
    { x: drawing.width, y: drawing.width / 2, pressure: 1 }
  ]);
  assert.equal(drawing.strokes[0].width, 3 * drawing.width / 1000);
});

test('keeps version two vector strokes unchanged', () => {
  const saved = {
    version: 2,
    width: 210 * 96 / 25.4,
    strokes: [{ tool: 'pen', width: 4, color: '#123456', points: [{ x: 2, y: 3, pressure: 0.4, time: 12 }] }]
  };
  assert.deepEqual(normalizeDrawing(saved), saved);
});

test('normalizes embedded images without rebuilding their data', () => {
  const image = {
    tool: 'image',
    name: 'photo.png',
    mime: 'image/png',
    data: 'iVBORw0KGgo=',
    x: 10,
    y: 20,
    width: 200,
    height: 100,
    matrix: [1, 0, -0.5, 1]
  };
  const normalized = normalizeDrawing({ version: 2, width: A4_WIDTH, strokes: [image] });
  assert.deepEqual(normalized.strokes, [image]);
  assert.equal(drawing.compactStrokes(normalized.strokes)[0].data, image.data);
  assert.deepEqual(getContentBounds([image]), { left: -15, top: 20, right: 235, bottom: 120 });
  const malformed = normalizeDrawing({ version: 2, strokes: [{ ...image, matrix: [1, 0, 1] }] }).strokes[0];
  assert.equal('matrix' in malformed, false);
});

test('preserves valid perspective image quads through normalization and duplication', () => {
  const image = {
    tool: 'image', mime: 'image/png', data: 'iVBORw0KGgo=', x: 10, y: 20, width: 20, height: 10,
    quad: [{ x: 10, y: 20 }, { x: 26, y: 21 }, { x: 30, y: 30 }, { x: 10, y: 30 }]
  };
  const normalized = normalizeDrawing({ version: 2, strokes: [image] }).strokes[0];
  assert.deepEqual(normalized.quad, image.quad);
  const duplicate = drawing.duplicateSelectedStrokes([normalized], [0], { dx: 5, dy: 7 })[0];
  assert.deepEqual(duplicate.quad, image.quad.map(point => ({ x: point.x + 5, y: point.y + 7 })));
  const malformed = normalizeDrawing({ version: 2, strokes: [{ ...image, quad: [image.quad[0], image.quad[2], image.quad[1], image.quad[3]] }] }).strokes[0];
  assert.equal('quad' in malformed, false);
});

test('selects and duplicates embedded images as drawing objects', () => {
  const image = {
    tool: 'image',
    mime: 'image/jpeg',
    data: '/9j/4AAQSkZJRg==',
    x: 10,
    y: 20,
    width: 100,
    height: 80
  };
  const region = [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 120 }, { x: 0, y: 120 }];
  assert.deepEqual(drawing.selectStrokes([image], region), [0]);
  const copied = drawing.duplicateSelectedStrokes([image], [0], { dx: 16, dy: 8 });
  assert.deepEqual([copied[0].x, copied[0].y], [26, 28]);
  assert.equal(image.x, 10);
});

test('mirrors selected vector strokes and images on either axis without negative sizes', () => {
  const objects = [
    { tool: 'pen', width: 4, points: [{ x: 10, y: 20 }] },
    { tool: 'image', mime: 'image/png', data: 'iVBORw0KGgo=', x: 20, y: 30, width: 40, height: 20 }
  ];
  const mirroredX = drawing.transformStrokes(objects, [0, 1], { x: 50, y: 40, scaleX: -1 });
  assert.equal(mirroredX[0].points[0].x, 90);
  assert.equal(mirroredX[0].width, 4);
  assert.deepEqual([mirroredX[1].x, mirroredX[1].width], [40, 40]);
  const mirroredY = drawing.transformStrokes(objects, [0, 1], { x: 50, y: 40, scaleY: -1 });
  assert.equal(mirroredY[0].points[0].y, 60);
  assert.deepEqual([mirroredY[1].y, mirroredY[1].height], [30, 20]);
});

test('persists copied objects across editors and falls back to memory on storage errors', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  const objects = [{ tool: 'pen', width: 3, points: [{ x: 1, y: 2 }] }];
  drawing.writeClipboard(storage, objects);
  assert.deepEqual(drawing.readClipboard(storage), objects);
  const denied = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); }
  };
  drawing.writeClipboard(denied, objects);
  assert.deepEqual(drawing.readClipboard(denied), objects);
});

test('prefers the newest in-memory clipboard after a storage quota failure', () => {
  const oldObjects = [{ tool: 'pen', points: [{ x: 1, y: 2 }] }];
  const newObjects = [{ tool: 'pen', points: [{ x: 8, y: 9 }] }];
  let stored = JSON.stringify(oldObjects);
  const storage = {
    getItem: () => stored,
    setItem: () => { throw new Error('quota'); }
  };
  assert.equal(drawing.writeClipboard(storage, newObjects), false);
  assert.deepEqual(drawing.readClipboard(storage), newObjects);
});

test('ignores malformed clipboard storage instead of returning unusable objects', () => {
  const values = new Map([['jupyter-draw:clipboard', JSON.stringify([{ tool: 'image', mime: 'text/html', data: 'PHNjcmlwdD4=' }])]]);
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  assert.equal(drawing.readClipboard(storage).some(stroke => stroke.mime === 'text/html'), false);
});

test('imports only supported embedded image MIME types', () => {
  assert.equal(drawing.isSupportedImage('image/png', 'iVBORw0KGgo='), true);
  assert.equal(drawing.isSupportedImage('image/jpeg', '/9j/4AAQSkZJRg=='), true);
  assert.equal(drawing.isSupportedImage('image/webp', 'UklGRhgAAABXRUJQ'), true);
  assert.equal(drawing.isSupportedImage('image/svg+xml', 'PHN2Zz4='), false);
  assert.equal(drawing.isSupportedImage('image/png', 'AAAA'), false);
  assert.equal(drawing.isSupportedImage('image/png', ''), false);
});

test('publishes the notebook preview reference before asynchronous preview saving', async () => {
  const events = [];
  await drawing.publishThenSaveDrawing(
    () => events.push('publish'),
    async () => events.push('save')
  );
  assert.deepEqual(events, ['publish', 'save']);
  await assert.rejects(drawing.publishThenSaveDrawing(
    () => events.push('publish-before-failure'),
    async () => { throw new Error('save failed'); }
  ), /save failed/);
  assert.equal(events.includes('publish-before-failure'), true);
});