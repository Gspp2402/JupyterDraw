import test from 'node:test';
import assert from 'node:assert/strict';
import { xournalIcons } from '../lib/xournal-icons.mjs';

test('ogni strumento del menu forme ha un\'icona diversa dagli altri', () => {
  const tools = ['rectangle', 'ellipse', 'arrow', 'doubleArrow', 'line', 'cosine', 'spline', 'modulate'];
  for (const tool of tools) assert.ok(xournalIcons[tool], `manca l'icona ${tool}`);
  assert.equal(new Set(tools.map(tool => xournalIcons[tool])).size, tools.length);
});
