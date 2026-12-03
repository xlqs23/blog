const controllers = new WeakMap();

export function setupArticleToc(toc = document.querySelector('.article-toc'), { contentRoot, privateNavigation = false, resolveFragment } = {}) {
  if (!toc && !contentRoot) return () => {};
  const owner = toc || contentRoot;
  if (controllers.has(owner)) return controllers.get(owner);
  const document = owner.ownerDocument;
  const window = document.defaultView;
  const list = toc?.querySelector('ul');
  const toggle = toc?.querySelector('.toc-toggle');
  const resolve = fragment => {
    if (resolveFragment) return resolveFragment(fragment);
    let id = fragment.replace(/^#/, '');
    try { id = decodeURIComponent(id); } catch { /* A literal percent can be part of a heading. */ }
    const target = document.getElementById(id);
    return target && (!contentRoot || contentRoot.contains(target)) ? target : null;
  };
  const items = [...(toc?.querySelectorAll('a[href^="#"]') || [])].map(link => ({ link, heading: resolve(link.getAttribute('href')) })).filter(item => item.heading);
  const compact = window.matchMedia('(max-width: 1100px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active, frame, disposed = false;
  const listeners = [];
  function on(target, event, handler, options) {
    target?.addEventListener(event, handler, options);
    listeners.push(() => target?.removeEventListener(event, handler, options));
  }
  if (toc && items.length) toc.dataset.enhanced = '';
  if (toggle && items.length) toggle.hidden = false;
  on(toggle, 'click', () => toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true')));

  function activate(item) {
    if (!item || item === active) return;
    for (const entry of items) {
      if (entry === item) entry.link.setAttribute('aria-current', 'location');
      else entry.link.removeAttribute('aria-current');
    }
    active = item;
    if (list && !compact.matches && !toc.contains(document.activeElement)) {
      const row = item.link.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top + 8;
      else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom + 8;
    }
  }
  function update() {
    frame = undefined;
    if (disposed) return;
    const visible = items.filter(item => item.heading.getClientRects().length);
    let current = visible[0];
    for (const item of visible) {
      if (item.heading.getBoundingClientRect().top <= 48) current = item;
      else break;
    }
    if (window.scrollY > 0 && Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight - 2) current = visible.at(-1);
    activate(current);
  }
  function schedule() {
    if (!disposed && frame === undefined) frame = window.requestAnimationFrame(update);
  }
  function reveal(target) {
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
  }
  function navigate(target, fragment, initial = false) {
    reveal(target);
    if (compact.matches) toggle?.setAttribute('aria-expanded', 'false');
    // Private chapter titles stay in the unlocked DOM, not the address bar/history.
    if (!privateNavigation && !initial) window.history.pushState(null, '', fragment);
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: initial || reducedMotion.matches ? 'instant' : 'smooth', block: 'start' });
    activate(items.find(item => item.heading === target));
    schedule();
  }
  function click(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest?.('a[href^="#"]');
    if (!link || (!toc?.contains(link) && !contentRoot?.contains(link))) return;
    const fragment = link.getAttribute('href');
    const target = resolve(fragment);
    if (!target) return;
    event.preventDefault();
    navigate(target, fragment);
  }
  on(toc, 'click', click);
  if (contentRoot && contentRoot !== toc) on(contentRoot, 'click', click);
  on(contentRoot || document.querySelector('.article-container'), 'toggle', schedule, true);
  on(window, 'scroll', schedule, { passive: true });
  on(window, 'resize', schedule);
  on(window, 'pageshow', schedule);
  on(window, 'load', schedule, { once: true });
  const hashChange = () => {
    const target = resolve(window.location.hash);
    if (target && window.location.hash) navigate(target, window.location.hash, true);
    else schedule();
  };
  on(window, 'hashchange', hashChange);
  on(window, 'popstate', hashChange);
  const body = contentRoot || document.querySelector('.article-container');
  const observer = window.ResizeObserver && body ? new window.ResizeObserver(schedule) : null;
  if (observer) observer.observe(body);
  const initialFrame = window.requestAnimationFrame(() => {
    if (!disposed) hashChange();
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    listeners.forEach(remove => remove());
    observer?.disconnect();
    window.cancelAnimationFrame(initialFrame);
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    if (privateNavigation && window.location.hash && resolve(window.location.hash)) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    toc?.removeAttribute('data-enhanced');
    controllers.delete(owner);
  };
  controllers.set(owner, dispose);
  schedule();
  return dispose;
}
