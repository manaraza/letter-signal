/**
 * Text helpers used by LetterSignal.
 *
 * All verification in LetterSignal happens in ordinary code, not in the AI model.
 * These helpers turn Jira's rich-text format (ADF) into plain text and normalise
 * text so that quotes can be compared reliably (curly quotes, extra spaces, etc).
 */

/**
 * Convert Atlassian Document Format (the JSON format Jira uses for descriptions)
 * into plain text. Paragraphs and headings become separate lines.
 */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  const children = (node.content || []).map(adfToText).join('');
  const blockTypes = ['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock', 'tableRow'];
  return blockTypes.includes(node.type) ? `${children}\n` : children;
}

/**
 * Normalise text for comparison: lower case, straight quotes and dashes,
 * no soft hyphens, and single spaces. Two strings that only differ in
 * formatting will produce the same normalised string.
 */
export function normalise(text) {
  return String(text || '')
    .replace(/\u00ad/g, '') // soft hyphen
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Keep only digits, used to compare amounts such as "$1,240.50" and "1240.50". */
export function digitsOnly(text) {
  return String(text || '').replace(/[^0-9]/g, '');
}

/**
 * Return the sentence around a character position, used to show the
 * context of a date or amount that the brief did not include.
 */
export function sentenceAround(text, index, length) {
  const before = text.slice(0, index);
  const start = Math.max(before.lastIndexOf('. '), before.lastIndexOf('\n'), before.lastIndexOf('? '), -1) + 1;
  const afterIdx = index + length;
  const candidates = ['. ', '\n', '? ']
    .map((sep) => text.indexOf(sep, afterIdx))
    .filter((i) => i !== -1);
  const end = candidates.length ? Math.min(...candidates) + 1 : text.length;
  return text.slice(start, end).replace(/\s+/g, ' ').trim().slice(0, 300);
}
