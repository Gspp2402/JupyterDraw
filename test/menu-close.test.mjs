// Menu a tendina della barra: un clic fuori da un menu aperto lo chiude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getMenusToClose } from '../lib/drawing.mjs';


test('un clic fuori dal menu aperto lo chiude', () => {
  const slider = {};
  const opacity = { contains: node => node === slider };
  assert.deepEqual(getMenusToClose([opacity], {}), [opacity]);
});

test('un clic dentro il menu aperto (slider o campo) lo lascia aperto', () => {
  const slider = {};
  const field = {};
  const opacity = { contains: node => node === slider || node === field };
  assert.deepEqual(getMenusToClose([opacity], slider), []);
  assert.deepEqual(getMenusToClose([opacity], field), []);
});

test('un clic su un altro menu chiude solo quelli che non contengono il bersaglio', () => {
  const summary = {};
  const opacity = { contains: () => false };
  const penStyle = { contains: node => node === summary };
  assert.deepEqual(getMenusToClose([opacity, penStyle], summary), [opacity]);
});

test('senza bersaglio non chiude nulla', () => {
  assert.deepEqual(getMenusToClose([{ contains: () => false }], null), []);
});
