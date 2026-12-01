import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkMath from 'remark-math';

const parser = unified().use(remarkParse).use(remarkMath);

function headingText(node) {
  if (['text', 'inlineCode', 'inlineMath'].includes(node.type)) return node.value;
  if (['image', 'imageReference'].includes(node.type)) return node.alt || '';
  if (node.type === 'break') return ' ';
  return (node.children || []).map(headingText).join('');
}

function containsMath(node) {
  return node.type === 'inlineMath' || (node.children || []).some(containsMath);
}

// Astro collects heading text after KaTeX has emitted both HTML and MathML.
// Read mathematical labels from Markdown, but keep Astro's existing anchor IDs.
export function readableArticleHeadings(source, headings = []) {
  if (typeof source !== 'string' || !source || !Array.isArray(headings) || !headings.length) return headings;
  let tree;
  try { tree = parser.parse(source); }
  catch { return headings; }
  const original = [];
  function visit(node) {
    if (node.type === 'heading') original.push(node);
    else (node.children || []).forEach(visit);
  }
  visit(tree);
  // MDX or another plugin can add headings. Do not pair unrelated labels by guesswork.
  if (original.length !== headings.length || original.some((node, index) => node.depth !== headings[index].depth)) return headings;
  return headings.map((heading, index) => containsMath(original[index])
    ? { ...heading, text: headingText(original[index]).replace(/\s+/g, ' ').trim() }
    : heading);
}
