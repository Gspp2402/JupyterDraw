// Evidenziatori delle celle Markdown: avvolgere la selezione in <mark class="..."> (2026-12-08).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HIGHLIGHT_CLASSES, toggleHighlight } from '../lib/highlight.mjs';

function apply(text, cls) {
  // La selezione è indicata da [ e ] nel testo di prova.
  const start = text.indexOf('[');
  const end = text.indexOf(']') - 1;
  const source = text.replace('[', '').replace(']', '');
  const result = toggleHighlight(source, start, end, cls);
  return result.source.slice(0, result.start) + '[' + result.source.slice(result.start, result.end) + ']' + result.source.slice(result.end);
}

test('le classi sono le cinque dei colori', () => {
  assert.deepEqual(HIGHLIGHT_CLASSES, ['titolo', 'formula', 'concetto', 'secondario', 'chiave']);
});

test('avvolge la selezione e la lascia selezionata', () => {
  assert.equal(apply('Lo stimatore è [non distorto].', 'concetto'), 'Lo stimatore è <mark class="concetto">[non distorto]</mark>.');
});

test('gli spazi ai bordi della selezione restano fuori dal tag', () => {
  assert.equal(apply('si parla di[ efficienza ]oggi', 'chiave'), 'si parla di <mark class="chiave">[efficienza]</mark> oggi');
});

test('senza selezione inserisce il tag vuoto con il cursore dentro', () => {
  assert.equal(apply('ab[]cd', 'formula'), 'ab<mark class="formula">[]</mark>cd');
});

test('ripetere lo stesso colore toglie l’evidenziazione', () => {
  assert.equal(apply('x <mark class="concetto">[testo]</mark> y', 'concetto'), 'x [testo] y');
  assert.equal(apply('x [<mark class="concetto">testo</mark>] y', 'concetto'), 'x [testo] y');
});

test('un colore diverso cambia solo la classe', () => {
  assert.equal(apply('x <mark class="concetto">[testo]</mark> y', 'chiave'), 'x <mark class="chiave">[testo]</mark> y');
});

test('in un titolo il cancelletto resta fuori dal tag', () => {
  assert.equal(apply('[# 1.2 Stimatori]', 'titolo'), '# <mark class="titolo">[1.2 Stimatori]</mark>');
});

test('su più righe evidenzia ogni riga lasciando fuori i simboli di elenco e citazione', () => {
  assert.equal(
    apply('[- primo punto\n- secondo punto]', 'concetto'),
    '- <mark class="concetto">[primo punto</mark>\n- <mark class="concetto">secondo punto]</mark>'
  );
  assert.equal(
    apply('[riga uno\n\nriga due]', 'chiave'),
    '<mark class="chiave">[riga uno</mark>\n\n<mark class="chiave">riga due]</mark>'
  );
});

test('un blocco $$ su più righe viene avvolto per intero, senza spezzare la formula', () => {
  assert.equal(
    apply('[$$\n\\begin{align*}\nx &= 1\n\\end{align*}\n$$]', 'formula'),
    '<mark class="formula">[$$\n\\begin{align*}\nx &= 1\n\\end{align*}\n$$]</mark>'
  );
});

test('un concetto si può declassare a secondario e il verde si toglie ripetendolo', () => {
  assert.equal(apply('x <mark class="concetto">[testo]</mark> y', 'secondario'), 'x <mark class="secondario">[testo]</mark> y');
  assert.equal(apply('x <mark class="secondario">[testo]</mark> y', 'secondario'), 'x [testo] y');
});

test('una classe sconosciuta non modifica nulla', () => {
  assert.equal(apply('a [b] c', 'viola'), 'a [b] c');
});
