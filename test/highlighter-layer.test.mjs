// Un nuovo tratto di evidenziatore va sotto l'inchiostro (penna, forme) e sopra le immagini;
// poi resta spostabile con le scorciatoie di primo e secondo piano.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addStroke } from '../lib/drawing.mjs';

const ink = name => ({ tool: 'pen', name, points: [{ x: 0, y: 0 }] });
const hl = name => ({ tool: 'pen', highlighter: true, name, points: [{ x: 0, y: 0 }] });
const image = name => ({ tool: 'image', name, x: 0, y: 0, width: 10, height: 10 });
const names = strokes => strokes.map(stroke => stroke.name);

test('un tratto di penna va sempre in cima', () => {
  assert.deepEqual(names(addStroke([hl('h1'), ink('p1')], ink('p2'))), ['h1', 'p1', 'p2']);
});

test('l\'evidenziatore va sotto tutta la penna', () => {
  assert.deepEqual(names(addStroke([ink('p1'), ink('p2')], hl('h1'))), ['h1', 'p1', 'p2']);
});

test('un nuovo evidenziatore sta sopra quelli già sotto l\'inchiostro', () => {
  assert.deepEqual(names(addStroke([hl('h1'), ink('p1')], hl('h2'))), ['h1', 'h2', 'p1']);
});

test('l\'evidenziatore resta sopra le immagini', () => {
  assert.deepEqual(names(addStroke([ink('p1'), image('i1'), ink('p2')], hl('h1'))), ['p1', 'i1', 'h1', 'p2']);
});

test('senza inchiostro sopra l\'ultima immagine va in cima', () => {
  assert.deepEqual(names(addStroke([ink('p1'), image('i1')], hl('h1'))), ['p1', 'i1', 'h1']);
});

test('un evidenziatore portato in primo piano dall\'utente resta sopra', () => {
  assert.deepEqual(names(addStroke([ink('p1'), hl('su')], hl('h1'))), ['h1', 'p1', 'su']);
});

test('una forma con l\'evidenziatore segue la stessa regola', () => {
  const shape = { ...hl('forma'), shape: true };
  assert.deepEqual(names(addStroke([ink('p1')], shape)), ['forma', 'p1']);
});

test('non modifica l\'elenco ricevuto', () => {
  const strokes = [ink('p1')];
  addStroke(strokes, hl('h1'));
  assert.deepEqual(names(strokes), ['p1']);
});
