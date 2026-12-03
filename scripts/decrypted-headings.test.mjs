import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'parse5';
import { prepareDecryptedHeadings } from '../src/lib/decrypted-headings.mjs';
import { renderMarkdownPreview } from '../src/lib/markdown-preview.mjs';

// parse5 supplies HTML parsing; this small adapter implements only the DOM
// reads/writes used by heading preparation. Browser scrolling is tested separately.
function documentFor(html) {
  const source = parse(html);
  function matches(node, selector) {
    return selector.split(',').some((part) => {
      part = part.trim();
      if (/^h[1-6]$/.test(part)) return node.tagName === part.toUpperCase();
      if (part === '[id]') return node.getAttribute('id') !== null;
      if (part === 'a[href]') return node.tagName === 'A' && node.getAttribute('href') !== null;
      if (part === 'annotation[encoding="application/x-tex"]') return node.tagName === 'ANNOTATION' && node.getAttribute('encoding') === 'application/x-tex';
      return false;
    });
  }
  function wrap(raw) {
    const attrs = new Map((raw.attrs || []).map(({ name, value }) => [name, value]));
    const node = {
      nodeType: raw.nodeName === '#text' ? 3 : raw.tagName ? 1 : 9,
      nodeValue: raw.value,
      tagName: raw.tagName?.toUpperCase(),
      childNodes: (raw.childNodes || []).map(wrap),
      getAttribute(name) { return attrs.get(name) ?? null; },
      setAttribute(name, value) { attrs.set(name, String(value)); },
      get id() { return attrs.get('id') || ''; },
      set id(value) { attrs.set('id', value); },
      get textContent() { return raw.nodeName === '#text' ? raw.value : this.childNodes.map((child) => child.textContent).join(''); },
      classList: { contains(name) { return (attrs.get('class') || '').split(/\s+/u).includes(name); } },
      contains(target) { return target === this || this.childNodes.some((child) => child.contains(target)); },
      querySelectorAll(selector) {
        return this.childNodes.flatMap((child) => [
          ...(child.nodeType === 1 && matches(child, selector) ? [child] : []),
          ...child.querySelectorAll(selector),
        ]);
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    };
    return node;
  }
  const document = wrap(source);
  function setOwner(node) {
    node.ownerDocument = document;
    node.childNodes.forEach(setOwner);
  }
  setOwner(document);
  return { document, root: document.querySelectorAll('[id]').find((node) => node.id === 'content') };
}

test('legacy encrypted Markdown with removed raw anchors recovers manual TOC links', async () => {
  const { html } = await renderMarkdownPreview([
    '- [第一章：第 1–9 题](#legacy-one)',
    '- [第二章](#legacy-two)',
    '',
    '<a id="legacy-one"></a>',
    '## 第一章',
    '',
    '正文保持原样。',
    '',
    '<a id="legacy-two"></a>',
    '## 第二章',
  ].join('\n'));
  assert.ok(!html.includes('id="legacy-one"'));
  const { root } = documentFor(`<article id="content">${html}</article>`);
  const originalText = root.textContent;
  const result = prepareDecryptedHeadings(root);
  assert.deepEqual(result.headings.map(({ depth, text }) => ({ depth, text })), [
    { depth: 2, text: '第一章' }, { depth: 2, text: '第二章' },
  ]);
  assert.equal(result.resolveFragment('#legacy-one'), result.headings[0].element);
  assert.equal(result.resolveFragment('legacy-two'), result.headings[1].element);
  for (const [index, link] of root.querySelectorAll('a[href]').entries()) {
    assert.equal(result.resolveFragment(link.getAttribute('href')), result.headings[index].element);
  }
  assert.equal(root.textContent, originalText);
});

test('duplicate headings and encoded Chinese fragments remain unique across the whole page', () => {
  const { root } = documentFor('<div id="decrypted-heading-重复标题"></div><article id="content"><a href="#重复标题">一</a><a href="#重复标题-1">二</a><a href="#%E9%87%8D%E5%A4%8D%E6%A0%87%E9%A2%98-2">三</a><h2>重复标题</h2><h2>重复标题</h2><h3>重复标题</h3></article>');
  const result = prepareDecryptedHeadings(root);
  assert.equal(new Set(result.headings.map((heading) => heading.slug)).size, 3);
  assert.ok(result.headings.every((heading) => heading.slug !== 'decrypted-heading-重复标题'));
  for (const [index, link] of root.querySelectorAll('a[href]').entries()) {
    assert.equal(result.resolveFragment(link.getAttribute('href')), result.headings[index].element);
  }
  const secondPass = prepareDecryptedHeadings(root);
  assert.deepEqual(secondPass.headings.map((heading) => heading.slug), result.headings.map((heading) => heading.slug));
});

test('KaTeX headings and links use the formula source once instead of duplicate render text', async () => {
  const { html } = await renderMarkdownPreview('- [公式 $x^2$ 与结论](#legacy-formula)\n\n## 公式 $x^2$ 与结论');
  const { root } = documentFor(`<article id="content">${html}</article>`);
  const result = prepareDecryptedHeadings(root);
  assert.equal(result.headings[0].text, '公式 x^2 与结论');
  assert.equal(result.resolveFragment('#legacy-formula'), result.headings[0].element);
  assert.equal(result.resolveFragment(root.querySelector('a[href]').getAttribute('href')), result.headings[0].element);
});

test('ambiguous labels, conflicting aliases, unrelated targets and outside-page anchors are left alone', () => {
  const { root } = documentFor('<div id="outside"></div><article id="content"><a href="#ambiguous">相同</a><a href="#conflict">甲</a><a href="#conflict">乙</a><a href="#unknown">甲和更多内容</a><a href="#outside">甲</a><a href="https://example.test/#甲">甲</a><h2>相同</h2><h2>相同</h2><h2>甲</h2><h2>乙</h2></article>');
  const originalLinks = root.querySelectorAll('a[href]').map((link) => link.getAttribute('href'));
  const result = prepareDecryptedHeadings(root);
  assert.deepEqual(root.querySelectorAll('a[href]').map((link) => link.getAttribute('href')), originalLinks);
  for (const fragment of ['ambiguous', 'conflict', 'unknown', 'outside']) assert.equal(result.resolveFragment(fragment), null);
});

test('existing in-article anchors and heading IDs remain reachable without selector injection', () => {
  const { root } = documentFor('<article id="content"><a href="#old-heading">标题</a><a href="#note%3A1">注释</a><h2 id="old-heading">标题</h2><p id="note:1">附注</p><h6>末级标题</h6></article>');
  const result = prepareDecryptedHeadings(root);
  assert.equal(result.resolveFragment('#old-heading'), result.headings[0].element);
  assert.equal(result.resolveFragment('#note%3A1').textContent, '附注');
  assert.equal(result.resolveFragment('#a%22%5D%3Cscript%3E'), null);
  assert.equal(result.headings[1].depth, 6);
});
