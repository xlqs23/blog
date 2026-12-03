import { enhanceCodeLines } from './code-lines.mjs';

// Shared by published articles, the local preview and unlocked content.
export function enhanceArticle(root, { diagramUrl = '/blog/diagram-assets/diagram-reader.js' } = {}) {
  enhanceCodeLines(root);
  let disposed = false;
  let cleanup = () => {};
  if (root.querySelector('pre > code.language-mermaid')) {
    import(/* @vite-ignore */ diagramUrl).then(({ enhanceDiagrams }) => {
      if (!disposed) cleanup = enhanceDiagrams(root);
    }).catch(() => {
      if (disposed || !root.isConnected) return;
      const note = (root.ownerDocument || root).createElement('p');
      note.className = 'diagram-error'; note.textContent = '图示暂时无法加载，请刷新后重试。下方保留了图示源码。';
      root.querySelector('pre > code.language-mermaid')?.parentElement.before(note);
    });
  }
  return () => { disposed = true; cleanup(); };
}
