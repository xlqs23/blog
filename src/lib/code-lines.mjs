const excludedLanguages = new Set(['math', 'mermaid', 'dot', 'graphviz', 'tikz', 'cetz']);

function splitLines(nodes, document) {
  const lines = [[]];
  for (const node of nodes) {
    const pieces = node.nodeType === 3
      ? node.textContent.split('\n').map(value => value ? [document.createTextNode(value)] : [])
      : node.childNodes.length
        ? splitLines([...node.childNodes], document).map(children => {
          const clone = node.cloneNode(false); clone.append(...children); return [clone];
        })
        : [[node.cloneNode(true)]];
    for (let index = 0; index < pieces.length; index++) {
      if (index) lines.push([]);
      lines.at(-1).push(...pieces[index]);
    }
  }
  return lines;
}

// Also upgrades already-encrypted older articles after unlocking, without a resave.
export function enhanceCodeLines(root = document) {
  for (const pre of root.querySelectorAll('pre:not(.numbered-code)')) {
    const code = [...pre.children].find(child => child.tagName === 'CODE');
    if (!code || !code.textContent) continue;
    const names = [...pre.classList, ...code.classList];
    const language = names.find(name => name.startsWith('language-'))?.slice('language-'.length) || pre.dataset.language || code.dataset.language;
    if (names.some(name => ['math-display', 'math-inline', 'mermaid'].includes(name)) || excludedLanguages.has(String(language || '').toLowerCase())) continue;
    const document = pre.ownerDocument;
    let count = 0;
    const shikiLines = [...code.children].filter(child => child.tagName === 'SPAN' && child.classList.contains('line'));
    const hasShikiLines = shikiLines.length && [...code.childNodes].every(child => shikiLines.includes(child) || (child.nodeType === 3 && !child.textContent.trim()));
    if (hasShikiLines) {
      for (const line of shikiLines) { line.classList.add('code-line'); line.dataset.line = String(++count); }
    } else {
      const lines = splitLines([...code.childNodes], document);
      const terminalNewline = lines.length > 1 && code.textContent.endsWith('\n') && lines.at(-1).every(node => !node.textContent);
      if (terminalNewline) lines.pop();
      const children = lines.flatMap((parts, index) => {
        const line = document.createElement('span'); line.className = 'code-line'; line.dataset.line = String(++count); line.append(...parts);
        return index ? [document.createTextNode('\n'), line] : [line];
      });
      if (terminalNewline) children.push(document.createTextNode('\n'));
      code.replaceChildren(...children);
    }
    pre.classList.add('numbered-code');
    code.classList.add('numbered-code-content');
    pre.style.setProperty('--code-line-digits', String(String(count).length));
  }
}
