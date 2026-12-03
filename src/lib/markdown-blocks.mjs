const text = value => ({ type: 'text', value });
const element = (tagName, properties, children) => ({ type: 'element', tagName, properties, children });
const plainText = node => node.type === 'text' ? node.value : (node.children || []).map(plainText).join('');
const classes = node => [node.properties?.className, node.properties?.class].flatMap(value => Array.isArray(value) ? value : String(value || '').split(/\s+/)).filter(Boolean);
const addClass = (node, name) => { node.properties ||= {}; node.properties.className = [...new Set([...classes(node), name])]; delete node.properties.class; };
const labels = { NOTE: '提示', TIP: '技巧', IMPORTANT: '重要', WARNING: '注意', CAUTION: '警告', PROOF: '证明' };
const excludedLanguages = new Set(['math', 'mermaid', 'dot', 'graphviz', 'tikz', 'cetz']);

// Split inline trees without losing token styles or putting line numbers in text.
function splitLines(nodes) {
  const lines = [[]];
  for (const node of nodes) {
    const pieces = node.type === 'text'
      ? node.value.split('\n').map(value => value ? [text(value)] : [])
      : node.children
        ? splitLines(node.children).map(children => [{ ...node, properties: node.properties && { ...node.properties }, children }])
        : [[node]];
    for (let index = 0; index < pieces.length; index++) {
      if (index) lines.push([]);
      lines.at(-1).push(...pieces[index]);
    }
  }
  return lines;
}

function joinLines(lines) {
  return lines.flatMap((line, index) => index ? [text('\n'), ...line] : line);
}

function callout(node) {
  if (node.tagName !== 'blockquote') return node;
  const paragraphIndex = node.children.findIndex(child => child.type !== 'text' || child.value.trim());
  const paragraph = node.children[paragraphIndex];
  if (paragraph?.tagName !== 'p') return node;
  const [heading, ...remaining] = splitLines(paragraph.children || []);
  const match = heading.map(plainText).join('').match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|PROOF)\]([+-])?(?:[ \t]+(.*))?$/i);
  if (!match) return node;
  const kind = match[1].toUpperCase();
  const body = node.children.slice(paragraphIndex + 1);
  if (remaining.length && remaining.some(line => line.some(child => child.type !== 'text' || child.value.trim()))) body.unshift(element('p', {}, joinLines(remaining)));
  return element('details', { className: ['blog-callout', `blog-callout-${kind.toLowerCase()}`], open: match[2] !== '-' }, [
    element('summary', { className: ['blog-callout-summary'] }, [
      element('span', { className: ['blog-callout-icon'], ariaHidden: 'true' }, [text(kind === 'WARNING' || kind === 'CAUTION' ? '!' : 'i')]),
      element('span', { className: ['blog-callout-title'] }, [text(match[3]?.trim() || labels[kind])]),
      element('span', { className: ['blog-callout-chevron'], ariaHidden: 'true' }, []),
    ]),
    element('div', { className: ['blog-callout-body'] }, body),
  ]);
}

function numberCode(pre) {
  if (pre.tagName !== 'pre' || classes(pre).includes('numbered-code')) return;
  const code = pre.children?.find(child => child.tagName === 'code');
  if (!code) return;
  const names = [...classes(pre), ...classes(code)];
  const language = names.find(name => name.startsWith('language-'))?.slice('language-'.length) || pre.properties?.dataLanguage || code.properties?.dataLanguage;
  if (names.some(name => ['math-display', 'math-inline', 'mermaid'].includes(name)) || excludedLanguages.has(String(language || '').toLowerCase())) return;
  if (!plainText(code)) return;
  let count = 0;
  const shikiLines = code.children.filter(child => child.tagName === 'span' && classes(child).includes('line'));
  const hasShikiLines = shikiLines.length && code.children.every(child => shikiLines.includes(child) || (child.type === 'text' && !child.value.trim()));
  if (hasShikiLines) {
    for (const line of shikiLines) { addClass(line, 'code-line'); line.properties.dataLine = ++count; }
  } else {
    const lines = splitLines(code.children || []);
    const terminalNewline = lines.length > 1 && plainText(code).endsWith('\n') && lines.at(-1).every(node => !plainText(node));
    if (terminalNewline) lines.pop();
    code.children = lines.flatMap((children, index) => [
      ...(index ? [text('\n')] : []),
      element('span', { className: ['code-line'], dataLine: ++count }, children),
    ]);
    if (terminalNewline) code.children.push(text('\n'));
  }
  addClass(pre, 'numbered-code');
  addClass(code, 'numbered-code-content');
  pre.properties.style = `${pre.properties.style || ''};--code-line-digits:${String(count).length}`;
}

// Run after sanitize / math / syntax highlighting. Only generated nodes use HTML.
export function rehypeBlogBlocks() {
  return tree => {
    function visit(parent) {
      if (!parent.children) return;
      parent.children = parent.children.map(child => {
        const node = child.type === 'element' ? callout(child) : child;
        if (node.type === 'element') numberCode(node);
        visit(node);
        return node;
      });
    }
    visit(tree);
  };
}
