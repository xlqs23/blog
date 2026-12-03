import { prepareDecryptedHeadings } from './decrypted-headings.mjs';
import { setupArticleToc } from './article-toc.mjs';

// Build navigation only after successful decryption. No private headings are
// placed in the published page, its metadata, or a separate public endpoint.
export function setupDecryptedToc(root) {
  const { headings, resolveFragment } = prepareDecryptedHeadings(root);
  const document = root.ownerDocument;
  const grid = root.closest('.article-grid');
  const entries = headings.filter(item => item.depth >= 2 && item.depth <= 4);
  let toc = null;
  const alreadyWide = grid?.classList.contains('with-toc');
  if (grid && entries.length) {
    toc = document.createElement('aside');
    toc.className = 'article-toc';
    toc.dataset.decryptedToc = '';
    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', '文章目录');
    const title = document.createElement('h2');
    title.className = 'toc-heading';
    title.textContent = 'TABLE OF CONTENTS';
    const toggle = document.createElement('button');
    toggle.className = 'toc-toggle'; toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false'); toggle.hidden = true;
    toggle.append(document.createTextNode('文章目录'));
    const chevron = document.createElement('span');
    chevron.className = 'chevron'; chevron.setAttribute('aria-hidden', 'true');
    toggle.append(chevron);
    const list = document.createElement('ul');
    let id = 'decrypted-article-toc-list', suffix = 0;
    while (document.getElementById(id)) id = `decrypted-article-toc-list-${++suffix}`;
    list.id = id; toggle.setAttribute('aria-controls', id);
    const base = Math.min(...entries.map(item => item.depth));
    for (const item of entries) {
      const row = document.createElement('li');
      row.style.setProperty('--toc-depth', String(item.depth - base));
      const link = document.createElement('a');
      link.setAttribute('href', `#${encodeURIComponent(item.slug)}`);
      link.textContent = item.text;
      row.append(link); list.append(row);
    }
    nav.append(title, toggle, list); toc.append(nav);
    grid.prepend(toc); grid.classList.add('with-toc');
  }
  const dispose = setupArticleToc(toc, { contentRoot: root, privateNavigation: true, resolveFragment });
  return () => {
    dispose();
    toc?.remove();
    if (grid && !alreadyWide) grid.classList.remove('with-toc');
  };
}
