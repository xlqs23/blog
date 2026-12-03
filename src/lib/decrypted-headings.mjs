const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

function headingText(node) {
  if (node.nodeType === 3) return node.nodeValue || '';
  if (node.nodeType !== 1) return '';
  if (node.classList.contains('katex')) {
    // KaTeX contains both MathML and a visual copy of the same formula.
    const source = node.querySelector('annotation[encoding="application/x-tex"]');
    if (source) return source.textContent || '';
  }
  if (node.getAttribute('aria-hidden') === 'true' || /^(SCRIPT|STYLE)$/.test(node.tagName)) return '';
  if (node.tagName === 'IMG') return node.getAttribute('alt') || '';
  if (node.tagName === 'BR') return ' ';
  return Array.from(node.childNodes, headingText).join('');
}

function labelOf(node) {
  return headingText(node).replace(/\s+/gu, ' ').trim();
}

function slugOf(value) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\p{Mark}\s_-]/gu, '')
    .trim().replace(/\s+/gu, '-');
}

function fragmentOf(value) {
  if (typeof value !== 'string') return null;
  let fragment = value.startsWith('#') ? value.slice(1) : value;
  if (!fragment) return null;
  try { fragment = decodeURIComponent(fragment); } catch { /* A literal percent sign is valid in an ID. */ }
  return fragment.normalize('NFC');
}

function addTarget(map, alias, element) {
  if (!alias) return;
  const key = alias.normalize('NFC');
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(element);
}

function uniqueTarget(map, key) {
  const candidates = map.get(key);
  return candidates?.size === 1 ? candidates.values().next().value : null;
}

function takeUnique(base, occupied) {
  let candidate = base;
  for (let suffix = 1; occupied.has(candidate); suffix += 1) candidate = `${base}-${suffix}`;
  occupied.add(candidate);
  return candidate;
}

function comparableLabel(value) {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
}

/**
 * Add navigation to already-encrypted HTML after it has been decrypted locally.
 * Older payloads have no heading IDs and may refer to raw anchors removed by
 * Markdown sanitization. Only IDs and fragment hrefs are changed here.
 */
export function prepareDecryptedHeadings(root) {
  const elements = Array.from(root.querySelectorAll(HEADING_SELECTOR));
  const headingElements = new Set(elements);
  const documentIds = Array.from(root.ownerDocument.querySelectorAll('[id]'));
  const occupiedIds = new Set(documentIds.filter((element) => !headingElements.has(element)).map((element) => element.id));
  const outsideIds = new Set(documentIds.filter((element) => !root.contains(element)).map((element) => element.id.normalize('NFC')));
  const aliases = new Map();
  const markdownSlugs = new Set();

  const headings = elements.map((element) => {
    const previousId = element.id;
    const text = labelOf(element);
    const base = slugOf(text) || 'section';
    const markdownSlug = takeUnique(base, markdownSlugs);
    const slug = takeUnique(`decrypted-heading-${base}`, occupiedIds);
    element.id = slug;
    addTarget(aliases, previousId, element);
    addTarget(aliases, markdownSlug, element);
    return { depth: Number(element.tagName.slice(1)), slug, text, element };
  });

  const directIds = new Map();
  for (const element of root.querySelectorAll('[id]')) addTarget(directIds, element.id, element);

  function resolveFragment(fragment) {
    const key = fragmentOf(fragment);
    if (!key) return null;
    // Real IDs always take precedence over inferred aliases.
    if (directIds.has(key)) return uniqueTarget(directIds, key);
    if (outsideIds.has(key)) return null;
    return uniqueTarget(aliases, key);
  }

  const links = Array.from(root.querySelectorAll('a[href]')).filter((link) => link.getAttribute('href').startsWith('#'));
  const inferredAliases = new Map();
  for (const link of links) {
    const fragment = fragmentOf(link.getAttribute('href'));
    if (!fragment || directIds.has(fragment) || aliases.has(fragment) || outsideIds.has(fragment)) continue;
    const label = comparableLabel(labelOf(link));
    if (!label) continue;
    let candidates = headings.filter((heading) => comparableLabel(heading.text) === label);
    if (candidates.length === 0) {
      // Existing manual TOCs append descriptions such as “：第 1–27 题”.
      // Do not use broad prefix/fuzzy matching that could jump to a wrong section.
      candidates = headings.filter((heading) => {
        const title = comparableLabel(heading.text);
        return title && label.startsWith(`${title}:`);
      });
    }
    for (const candidate of candidates) addTarget(inferredAliases, fragment, candidate.element);
  }
  for (const [alias, targets] of inferredAliases) {
    for (const target of targets) addTarget(aliases, alias, target);
  }
  for (const link of links) {
    const target = resolveFragment(link.getAttribute('href'));
    if (target) link.setAttribute('href', `#${encodeURIComponent(target.id)}`);
  }

  return { headings, resolveFragment };
}
