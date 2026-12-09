// Campo numerico dell'opacità: il valore digitato diventa una percentuale intera tra 0 e 100.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOpacityPercent } from '../lib/drawing.mjs';

test('un numero valido resta com\'è', () => {
  assert.equal(parseOpacityPercent('35', 100), 35);
  assert.equal(parseOpacityPercent('0', 100), 0);
});

test('accetta il simbolo % e gli spazi', () => {
  assert.equal(parseOpacityPercent(' 60 % ', 100), 60);
});

test('i decimali con virgola o punto si arrotondano', () => {
  assert.equal(parseOpacityPercent('42,6', 100), 43);
  assert.equal(parseOpacityPercent('42.4', 100), 42);
});

test('i valori fuori intervallo si limitano a 0–100', () => {
  assert.equal(parseOpacityPercent('150', 50), 100);
  assert.equal(parseOpacityPercent('-5', 50), 0);
});

test('un testo non numerico o vuoto lascia il valore precedente', () => {
  assert.equal(parseOpacityPercent('abc', 70), 70);
  assert.equal(parseOpacityPercent('', 70), 70);
});
