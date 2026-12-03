let enginePromise;
let renderQueue = Promise.resolve();
let sequence = 0;
const active = new WeakSet();

function engine() {
  // The two generated modules are served by this site (or the local manager).
  // Diagram text, including decrypted text, never leaves this browser.
  return enginePromise ||= import('./diagram-engine.js').then(module => module.default).catch(error => { enginePromise = undefined; throw error; });
}

export function validateDiagramSource(source) {
  if (typeof source !== 'string' || !source.trim() || source.length > 30_000) throw new Error('图示需包含 1 至 30000 个字符。');
  if (/^\s*---(?:\r?\n|$)/.test(source) || /%%\s*\{/.test(source)) throw new Error('图示不支持自定义初始化或配置指令。');
  if (/(?:^|[\n;])\s*click\s/i.test(source) || /["']?(?:img|image|icon)["']?\s*:/i.test(source) || /url\s*\(|@import|<\/?[a-z][^>]*>/i.test(source)) throw new Error('请使用文字、节点和连线绘图，不要添加外部图片、链接或 HTML。');
  return source.trim();
}

function sanitizedSvg(svg, document) {
  const template = document.createElement('template');
  template.innerHTML = svg;
  for (const element of template.content.querySelectorAll('script,iframe,object,embed,foreignObject,image,animate,animateMotion,animateTransform,set')) element.remove();
  for (const element of template.content.querySelectorAll('*')) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith('on') || name === 'src' || ((name === 'href' || name === 'xlink:href') && !attribute.value.startsWith('#')) || (name === 'style' && /@import|url\s*\(\s*(?!["']?#)/i.test(attribute.value))) element.removeAttribute(attribute.name);
    }
    if (element.tagName.toLowerCase() === 'style' && /@import|url\s*\(\s*(?!["']?#)/i.test(element.textContent)) element.remove();
  }
  const output = template.content.querySelector('svg');
  if (!output) throw new Error('未能生成图示。');
  output.setAttribute('role', 'img');
  if (!output.getAttribute('aria-label') && !output.getAttribute('aria-labelledby')) output.setAttribute('aria-label', '文章图示');
  return output;
}

function mermaidConfig(dark) {
  return {
    startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
    maxTextSize: 30_000, maxEdges: 300, htmlLabels: false,
    theme: dark ? 'dark' : 'neutral',
    fontFamily: 'IBM Plex Sans, Microsoft YaHei, sans-serif',
    secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'maxEdges', 'suppressErrorRendering', 'theme', 'themeCSS', 'themeVariables', 'htmlLabels', 'fontFamily', 'flowchart'],
    flowchart: { htmlLabels: false, useMaxWidth: true, curve: 'linear', padding: 14 },
  };
}

// Call after attaching rendered Markdown to the DOM. The disposer also prevents
// a pending asynchronous render from mounting after an encrypted article locks.
export function enhanceDiagrams(root) {
  const document = root.ownerDocument || root;
  const window = document.defaultView;
  const entries = [];
  let disposed = false;
  const darkMode = () => document.documentElement.dataset.theme === 'dark';
  for (const code of root.querySelectorAll('pre > code.language-mermaid')) {
    const pre = code.parentElement;
    if (active.has(pre) || pre.closest('.diagram-source')) continue;
    active.add(pre);
    const source = code.textContent;
    const card = document.createElement('figure'); card.className = 'blog-diagram';
    const view = document.createElement('div'); view.className = 'diagram-view'; view.setAttribute('tabindex', '0'); view.setAttribute('aria-label', '图示，可横向滚动查看');
    const status = document.createElement('p'); status.className = 'diagram-status'; status.setAttribute('role', 'status'); status.textContent = '正在绘制图示…';
    const caption = document.createElement('figcaption'); caption.className = 'diagram-caption'; caption.textContent = '图示';
    const details = document.createElement('details'); details.className = 'diagram-source';
    const summary = document.createElement('summary'); summary.textContent = '图示源码';
    pre.replaceWith(card); details.append(summary, pre); card.append(view, status, caption, details);
    const entry = { pre, card, view, status, details, source, revision: 0, theme: null, container: null };
    entries.push(entry);
  }
  if (!entries.length) return () => {};

  function schedule(entry) {
    const theme = darkMode();
    if (disposed || entry.theme === theme || !entry.card.isConnected) return;
    entry.theme = theme;
    const revision = ++entry.revision;
    renderQueue = renderQueue.catch(() => {}).then(async () => {
      if (disposed || entry.revision !== revision || !entry.card.isConnected) return;
      let container;
      try {
        const source = validateDiagramSource(entry.source);
        const mermaid = await engine();
        if (disposed || entry.revision !== revision || !entry.card.isConnected) return;
        mermaid.initialize(mermaidConfig(theme));
        // A visible offscreen host gives diagrams inside a closed details block
        // a stable layout width, without opening that block or exposing text.
        container = document.createElement('div');
        entry.container = container;
        container.className = 'diagram-render-host';
        container.setAttribute('aria-hidden', 'true');
        document.body.append(container);
        const id = `article-diagram-${Date.now()}-${++sequence}`;
        const { svg } = await mermaid.render(id, source, container);
        if (disposed || entry.revision !== revision || !entry.card.isConnected) return;
        const output = sanitizedSvg(svg, document);
        entry.view.replaceChildren(output);
        entry.card.classList.remove('diagram-error');
        entry.status.hidden = true;
      } catch (error) {
        if (disposed || entry.revision !== revision || !entry.card.isConnected) return;
        entry.view.replaceChildren();
        entry.card.classList.add('diagram-error');
        entry.status.hidden = false;
        entry.status.textContent = '图示暂时无法显示，请检查下方 Mermaid 源码。';
        entry.details.open = true;
      } finally { container?.remove(); if (entry.container === container) entry.container = null; }
    });
  }
  for (const entry of entries) schedule(entry);
  const observer = new window.MutationObserver(() => entries.forEach(schedule));
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    disposed = true;
    observer.disconnect();
    for (const entry of entries) {
      entry.revision++;
      entry.container?.remove();
      entry.container = null;
      active.delete(entry.pre);
      if (entry.card.isConnected) entry.card.replaceWith(entry.pre);
      entry.view.replaceChildren();
    }
  };
}
