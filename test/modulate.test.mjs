import test from 'node:test';
import assert from 'node:assert/strict';
import { connectedStrokeIndices, joinStrokePoints, modulatePoints } from '../lib/drawing.mjs';

const zero = 100;
// Curva campionata: f dà il valore sopra l'asse (sul canvas la y cresce verso il basso).
const curve = (from, to, f, count = 200) => Array.from({ length: count + 1 }, (_, i) => {
  const x = from + (to - from) * i / count;
  return { x, y: zero - f(x), pressure: 1 };
});
const valueAt = (points, x) => zero - points.reduce((best, p) => Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best).y;

test('il prodotto di due curve sopra l\'asse resta sopra l\'asse', () => {
  const { points } = modulatePoints(curve(0, 100, () => 20), curve(0, 100, () => 30), zero);
  assert.ok(points.every(p => Math.abs(zero - p.y - 30) < 1e-6));
});

test('un segnale sotto l\'asse dà un risultato sotto l\'asse', () => {
  const { points } = modulatePoints(curve(0, 100, () => -20), curve(0, 100, () => 30), zero);
  assert.ok(points.every(p => Math.abs(p.y - zero - 30) < 1e-6));
});

test('il risultato non esce mai dalla finestra e la tocca sui picchi del segnale', () => {
  const signal = x => 15 * Math.sin(x / 100 * Math.PI * 2);
  const bell = x => 40 * Math.sin(x / 100 * Math.PI);
  const { points } = modulatePoints(curve(0, 100, signal), curve(0, 100, bell), zero);
  for (const p of points) assert.ok(Math.abs(zero - p.y) <= Math.abs(bell(p.x)) + 0.1, `fuori a x=${p.x}`);
  assert.ok(Math.abs(valueAt(points, 25) - bell(25)) < 0.5);
});

test('una retta di due soli punti per una gaussiana dà una curva fitta e dispari', () => {
  const line = [{ x: 0, y: zero + 50 }, { x: 100, y: zero - 50 }];
  const gauss = curve(0, 100, x => 40 * Math.exp(-(((x - 50) / 15) ** 2)));
  const { points } = modulatePoints(line, gauss, zero);
  assert.ok(points.length > 90);
  assert.ok(valueAt(points, 35) < -1);
  assert.ok(Math.abs(valueAt(points, 35) + valueAt(points, 65)) < 0.2);
});

test('il risultato copre solo la parte in cui le due curve si sovrappongono', () => {
  const { points } = modulatePoints(curve(0, 80, () => 10), curve(30, 120, () => 10), zero);
  assert.equal(points[0].x, 30);
  assert.equal(points.at(-1).x, 80);
});

test('accetta i punti compatti riletti dai metadati', () => {
  const packed = curve(0, 50, () => 10).map(p => [p.x, p.y, 1]);
  const { points } = modulatePoints(packed, packed, zero);
  assert.ok(Math.abs(valueAt(points, 25) - 10) < 1e-6);
});

test('il verso in cui è disegnata una curva non cambia il risultato', () => {
  const signal = curve(0, 100, x => x / 5);
  const bell = curve(0, 100, x => 40 * Math.sin(x / 100 * Math.PI));
  assert.deepEqual(modulatePoints([...signal].reverse(), bell, zero), modulatePoints(signal, bell, zero));
});

test('di un rettangolo appoggiato sull\'asse vale il lato superiore', () => {
  // Rettangolo chiuso: lato superiore a 30, lato inferiore sull'asse.
  const rectangle = [[0, zero], [100, zero], [100, zero - 30], [0, zero - 30], [0, zero]].map(([x, y]) => ({ x, y }));
  const { points } = modulatePoints(curve(0, 100, () => 5), rectangle, zero);
  assert.ok(Math.abs(valueAt(points, 50) - 30) < 1e-6);
});

test('dove la penna è sollevata non si interpola e il risultato si interrompe', () => {
  const gapped = [{ x: 0, y: 90 }, { x: 30, y: 90 }, { x: 70, y: 90, move: true }, { x: 100, y: 90 }];
  const { points } = modulatePoints(gapped, curve(0, 100, () => 10), zero);
  assert.ok(points.every(p => p.x <= 30 || p.x >= 70));
  assert.equal(points.filter(p => p.move).length, 1);
});

test('curve senza sovrapposizione non producono un tratto', () => {
  const result = modulatePoints(curve(0, 10, () => 5), curve(50, 60, () => 5), zero);
  assert.match(result.error, /sovrappong/);
  assert.equal(result.points, undefined);
});

test('un segnale o una finestra piatti sullo zero non producono un tratto', () => {
  const flat = curve(0, 100, () => 0);
  const other = curve(0, 100, () => 10);
  assert.match(modulatePoints(flat, other, zero).error, /zero/);
  assert.match(modulatePoints(other, flat, zero).error, /zero/);
});

test('con una finestra chiusa sopra e sotto l\'asse vale il bordo superiore', () => {
  // Rombo disegnato a mano: la metà inferiore è un po' più grande di quella superiore.
  const diamond = [[0, zero], [50, zero - 40], [100, zero], [50, zero + 45], [0, zero]].map(([x, y]) => ({ x, y }));
  const { points } = modulatePoints(curve(0, 100, () => 5), diamond, zero);
  assert.ok(points.every(p => p.y <= zero + 1e-6));
  assert.ok(Math.abs(valueAt(points, 25) - 20) < 1e-6);
});

// Una funzione fatta con lo strumento linea è composta da più tratti, uno per ogni linea.
const line = (from, to, color = '#e53935') => ({
  tool: 'pen', shape: true, color, width: 3,
  points: [{ x: from[0], y: from[1], pressure: 1 }, { x: to[0], y: to[1], pressure: 1 }]
});
const redV = [line([103, 149], [103, 38]), line([103, 38], [350, 149]), line([351, 150], [583, 47]), line([583, 47], [583, 149])];

test('i tratti collegati agli estremi dello stesso colore formano una sola curva', () => {
  const strokes = [line([0, 0], [10, 0], '#00c800'), redV[3], redV[0], redV[2], redV[1], line([500, 500], [510, 500])];
  assert.deepEqual(connectedStrokeIndices(strokes, 2, 4).sort(), [1, 2, 3, 4]);
});

test('un tratto di altro colore o troppo lontano non entra nella curva', () => {
  const strokes = [redV[0], line([103, 38], [350, 149], '#00c800'), line([110, 38], [350, 149])];
  assert.deepEqual(connectedStrokeIndices(strokes, 0, 4), [0]);
});

test('una curva fatta di più linee dà lo stesso risultato di un tratto unico', () => {
  const green = curve(148, 570, x => 86 * (1 - Math.abs(x - 359) / 211));
  const single = [[103, 149], [103, 38], [350, 149], [583, 47], [583, 149]].map(([x, y]) => ({ x, y }));
  const pieces = [[single[0], single[1]], [single[1], single[2]], [single[2], single[3]], [single[3], single[4]]]
    .map(points => ({ tool: 'pen', color: '#e53935', width: 3, points }));
  assert.deepEqual(modulatePoints(joinStrokePoints(pieces), green, 149), modulatePoints(single, green, 149));
});

test('le linee che non combaciano al pixel non lasciano un buco nel risultato', () => {
  const green = curve(148, 570, x => 86 * (1 - Math.abs(x - 359) / 211));
  const { points, error } = modulatePoints(joinStrokePoints(redV), green, 149);
  assert.equal(error, undefined);
  assert.ok(points.length > 400);
  assert.ok(points.every(p => !p.move));
});
