import test from 'node:test';
import assert from 'node:assert/strict';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { mathRemarkPlugins, rehypeBlogMath } from '../src/lib/markdown-math.mjs';
import { rehypeBlogBlocks } from '../src/lib/markdown-blocks.mjs';

const textContent = node => node.type === 'text' ? node.value : (node.children || []).map(textContent).join('');
const elements = (node, tag) => [node.tagName === tag ? [node] : [], ...(node.children || []).map(child => elements(child, tag))].flat();
const pipeline = () => unified().use(remarkParse).use(remarkGfm).use(mathRemarkPlugins).use(remarkRehype, { allowDangerousHtml: false }).use(rehypeSanitize).use(rehypeBlogMath).use(rehypeBlogBlocks).use(rehypeStringify);
async function render(source) { const processor = pipeline(); const tree = await processor.run(processor.parse(source)); return { tree, html: processor.stringify(tree) }; }

test('callouts use native details with explicit/default expansion and safe title text', async () => {
  const { tree, html } = await render('> [!NOTE]+ 状态数上界\n>\n> 正文\n\n> [!PROOF]- 推导\n>\n> **证明** 内容。\n\n> [!TIP]\n> 内容');
  const details = elements(tree, 'details');
  assert.deepEqual(details.map(node => node.properties.open), [true, false, true]);
  assert.deepEqual(elements(tree, 'summary').map(node => textContent(node)), ['i状态数上界', 'i推导', 'i技巧']);
  assert.equal(elements(tree, 'button').length, 0, 'Native summary works without a separate script or button');
  assert.match(html, /class="blog-callout-chevron" aria-hidden="true"/);
  assert.match(html, /<strong>证明<\/strong>/);
  assert.match(html, /<p>内容<\/p>/, 'Text on the line after a marker remains body text');
});

test('nested callouts keep paragraphs, lists, math and numbered code', async () => {
  const source = '> [!NOTE] **数学提示**\n> 首段内容。\n>\n> - 第一项\n> - 第二项\n>\n> $$\n> E=mc^2\n> $$\n>\n> > [!PROOF]- 展开证明\n> >\n> > ```python\n> > print(1)\n> >\n> > print(2)\n> > ```';
  const { tree, html } = await render(source);
  assert.equal(elements(tree, 'details').length, 2);
  assert.equal(elements(tree, 'ul').length, 1);
  assert.match(html, /class="blog-callout-title">数学提示<\/span>/);
  assert.match(html, /首段内容。/);
  assert.match(html, /katex/);
  const pre = elements(tree, 'pre')[0];
  assert(pre.properties.className.includes('numbered-code'));
  assert.equal(textContent(pre), 'print(1)\n\nprint(2)\n');
  assert.deepEqual(elements(pre, 'span').filter(node => node.properties?.dataLine).map(node => node.properties.dataLine), [1, 2, 3]);
});

test('images immediately after a marker are retained as callout body content', async () => {
  const { tree } = await render('> [!NOTE] 图片说明\n> ![图示](/blog/images/uploads/diagram.png)');
  assert.equal(elements(tree, 'details').length, 1);
  const image = elements(tree, 'img')[0];
  assert.equal(image.properties.src, '/blog/images/uploads/diagram.png');
  assert.equal(image.properties.alt, '图示');
});

test('sanitized Markdown cannot inject active HTML through a callout title or body', async () => {
  const { html } = await render('> [!WARNING]- &lt;img src=x onerror=alert(1)&gt;\n>\n> <script>alert(1)</script>\n>\n> [链接](javascript:alert(1))\n>\n> <details open ontoggle="alert(2)"><summary>bad</summary></details>');
  assert.match(html, /blog-callout-warning/);
  assert.match(html, /&#x3C;img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /<script|<img|ontoggle=|href="javascript:/);
  assert.equal((html.match(/<details\b/g) || []).length, 1);
});

test('ordinary quotations, unknown markers, inline code and diagram languages remain intact', async () => {
  const { tree, html } = await render('> 普通引用\n\n> [!UNKNOWN] 未知\n\n`inline()`\n\n```mermaid\ngraph TD\nA-->B\n```\n\n```dot\ndigraph { A -> B }\n```\n\n```math\nx+y\n```');
  assert.equal(elements(tree, 'blockquote').length, 2);
  assert.equal(elements(tree, 'details').length, 0);
  assert.doesNotMatch(html, /numbered-code|data-line=/);
  assert.match(html, /<code>inline\(\)<\/code>/);
});

test('plain code preserves all text, blank lines and escaping; transforms are idempotent', async () => {
  const body = '<tag> & "quoted"\n\n  indented\n\n';
  const { tree, html } = await render(`~~~text\n${body}~~~`);
  const code = elements(tree, 'code')[0];
  assert.equal(textContent(code), body);
  assert.deepEqual(code.children.filter(node => node.tagName === 'span').map(node => node.properties.dataLine), [1, 2, 3, 4]);
  assert.match(html, /&#x3C;tag> &#x26; "quoted"/);
  assert.doesNotMatch(html, /<tag>/);
  const before = structuredClone(tree);
  rehypeBlogBlocks()(tree);
  assert.deepEqual(tree, before);
});

test('actual Astro Shiki token spans and colours survive line numbering', async () => {
  const renderer = await createMarkdownProcessor({ syntaxHighlight: 'shiki', rehypePlugins: [rehypeBlogBlocks] });
  const { code } = await renderer.render('```js\nconst a = 1;\n\nconsole.log(a);\n```');
  assert.match(code, /astro-code[^" ]*|astro-code/);
  assert.match(code, /numbered-code/);
  assert.match(code, /class="line code-line" data-line="1"/);
  assert.match(code, /class="line code-line" data-line="2"/);
  assert.match(code, /class="line code-line" data-line="3"/);
  assert.match(code, /<span style="color:/, 'Shiki colour tokens are retained');
  assert.equal((code.match(/data-line=/g) || []).length, 3);
});

test('multi-line highlight spans keep text and styles when split into numbered rows', () => {
  const tree = { type: 'root', children: [{ type: 'element', tagName: 'pre', properties: {}, children: [{ type: 'element', tagName: 'code', properties: {}, children: [{ type: 'element', tagName: 'span', properties: { className: ['token'], style: 'color:red' }, children: [{ type: 'text', value: 'first\nsecond' }] }, { type: 'text', value: '\n' }] }] }] };
  rehypeBlogBlocks()(tree);
  const code = elements(tree, 'code')[0];
  assert.equal(textContent(code), 'first\nsecond\n');
  const tokens = elements(code, 'span').filter(node => node.properties.className.includes('token'));
  assert.deepEqual(tokens.map(node => node.properties.style), ['color:red', 'color:red']);
  assert.deepEqual(tokens.map(textContent), ['first', 'second']);
});
