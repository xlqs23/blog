export function setupArticleToc() {
  const toc = document.querySelector('.article-toc');
  if (!toc || toc.hasAttribute('data-enhanced')) return;
  const list = toc.querySelector('ul');
  const toggle = toc.querySelector('.toc-toggle');
  const items = [...toc.querySelectorAll('a[href^="#"]')].map(link => {
    const id = link.getAttribute('href').slice(1);
    let heading = document.getElementById(id);
    if (!heading) {
      try { heading = document.getElementById(decodeURIComponent(id)); } catch { /* A literal percent sign can be part of a heading. */ }
    }
    return { link, heading };
  }).filter(({ heading }) => heading);
  if (!items.length) return;

  const compact = matchMedia('(max-width: 1100px)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let active;
  let scheduled = false;
  toc.dataset.enhanced = '';
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  });

  function activate(item) {
    if (item === active) return;
    for (const entry of items) {
      if (entry === item) entry.link.setAttribute('aria-current', 'location');
      else entry.link.removeAttribute('aria-current');
    }
    active = item;
    // Keep the current entry visible in a long desktop TOC without moving the page.
    if (!compact.matches && !toc.contains(document.activeElement)) {
      const row = item.link.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top + 8;
      else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom + 8;
    }
  }

  function update() {
    scheduled = false;
    const threshold = 48;
    let current = items[0];
    for (const item of items) {
      if (item.heading.getBoundingClientRect().top <= threshold) current = item;
      else break;
    }
    if (scrollY > 0 && Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 2) current = items.at(-1);
    activate(current);
  }

  function schedule() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(update); }
  }

  for (const item of items) {
    item.link.addEventListener('click', event => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (compact.matches) toggle.setAttribute('aria-expanded', 'false');
      history.pushState(null, '', item.link.getAttribute('href'));
      // Focusing the target keeps keyboard navigation usable after the mobile list closes.
      item.heading.setAttribute('tabindex', '-1');
      item.heading.focus({ preventScroll: true });
      item.heading.scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth', block: 'start' });
      activate(item);
    });
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('hashchange', schedule);
  window.addEventListener('pageshow', schedule);
  // Covers and embedded documents may settle after the first layout.
  window.addEventListener('load', schedule, { once: true });
  update();
}
