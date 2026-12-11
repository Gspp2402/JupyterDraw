// Evidenziatori delle celle Markdown: <mark class="titolo|formula|concetto|secondario|chiave">. I colori
// sono in style/index.css; qui c'è solo la modifica del testo sorgente della cella.
export const HIGHLIGHT_CLASSES = ['titolo', 'formula', 'concetto', 'secondario', 'chiave'];

const openTag = cls => `<mark class="${cls}">`;
const closeTag = '</mark>';
const markRe = /^<mark class="([\w-]+)">([\s\S]*)<\/mark>$/;
const openBeforeRe = /<mark class="([\w-]+)">$/;
// Simboli di inizio riga che devono restare fuori dal tag, altrimenti il Markdown non li
// riconosce più: titoli, elenchi, citazioni.
const blockMarkerRe = /^\s*(?:(?:#{1,6}|[-*+]|\d+[.)]|>)\s+)*/;

// Avvolge, cambia colore o toglie l'evidenziazione della selezione [start, end) di `source`.
// Restituisce il nuovo testo e la selezione da ripristinare (sul testo evidenziato).
export function toggleHighlight(source, start, end, cls) {
  const unchanged = { source, start, end };
  if (!HIGHLIGHT_CLASSES.includes(cls)) return unchanged;
  const selected = source.slice(start, end);
  const before = source.slice(0, start);
  const after = source.slice(end);

  if (!selected) {
    const tag = openTag(cls);
    return { source: before + tag + closeTag + after, start: start + tag.length, end: start + tag.length };
  }

  if (!selected.includes('\n')) {
    // Selezione = tag completo: stesso colore lo toglie, altro colore lo cambia.
    const whole = selected.match(markRe);
    if (whole) return retag(before, whole[2], after, whole[1], cls);
    // Selezione = contenuto di un tag: stesso controllo sui tag attorno.
    const around = before.match(openBeforeRe);
    if (around && after.startsWith(closeTag)) {
      return retag(before.slice(0, -around[0].length), selected, after.slice(closeTag.length), around[1], cls);
    }
  }

  // Formula su più righe ($$ … $$): va avvolta per intero, spezzarla romperebbe la formula.
  const trimmed = selected.trim();
  if (selected.includes('\n') && trimmed.length >= 4 && trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
    const lead = selected.length - selected.trimStart().length;
    const contentStart = start + lead;
    const tag = openTag(cls);
    const text = before + selected.slice(0, lead) + tag + trimmed + closeTag + selected.slice(lead + trimmed.length) + after;
    return { source: text, start: contentStart + tag.length, end: contentStart + tag.length + trimmed.length };
  }

  // Caso generale: ogni riga non vuota viene avvolta a parte, con i simboli di inizio riga e
  // gli spazi ai bordi lasciati fuori dal tag.
  let text = '';
  let first = null;
  let last = null;
  const lines = selected.split('\n');
  lines.forEach((line, index) => {
    if (index) text += '\n';
    const marker = index === 0 && !atLineStart(before) ? (line.match(/^\s*/)[0]) : line.match(blockMarkerRe)[0];
    const rest = line.slice(marker.length);
    const content = rest.trimEnd();
    if (!content) {
      text += line;
      return;
    }
    const tag = openTag(cls);
    const offset = before.length + text.length + marker.length + tag.length;
    first ??= offset;
    last = offset + content.length;
    text += marker + tag + content + closeTag + rest.slice(content.length);
  });
  if (first === null) return unchanged;
  return { source: before + text + after, start: first, end: last };
}

function atLineStart(before) {
  return before === '' || before.endsWith('\n');
}

function retag(before, inner, after, current, cls) {
  if (current === cls) {
    return { source: before + inner + after, start: before.length, end: before.length + inner.length };
  }
  const tag = openTag(cls);
  return {
    source: before + tag + inner + closeTag + after,
    start: before.length + tag.length,
    end: before.length + tag.length + inner.length
  };
}
