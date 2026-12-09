// Clic con la rotella sul foglio: su Linux il browser incollerebbe la selezione primaria nella
// cella che ha ancora il cursore di testo. La guardia blocca gli incolla legati a quel clic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMiddleClickPasteGuard } from '../lib/drawing.mjs';

test('senza clic con la rotella l\'incolla è libero', () => {
  const guard = createMiddleClickPasteGuard();
  assert.equal(guard.blocks(1000), false);
});

test('blocca l\'incolla mentre la rotella è premuta, anche a lungo', () => {
  const guard = createMiddleClickPasteGuard();
  guard.press();
  assert.equal(guard.blocks(1000), true);
  assert.equal(guard.blocks(60000), true);
});

test('blocca l\'incolla subito dopo il rilascio, quando il browser lo esegue', () => {
  const guard = createMiddleClickPasteGuard(300);
  guard.press();
  guard.release(1000);
  assert.equal(guard.blocks(1000), true);
  assert.equal(guard.blocks(1300), true);
});

test('passato il margine, gli incolla normali (Ctrl+V) tornano liberi', () => {
  const guard = createMiddleClickPasteGuard(300);
  guard.press();
  guard.release(1000);
  assert.equal(guard.blocks(1301), false);
});

test('un rilascio senza pressione non blocca nulla', () => {
  const guard = createMiddleClickPasteGuard(300);
  guard.release(1000);
  assert.equal(guard.blocks(1000), false);
});
