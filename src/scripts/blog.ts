import { initInteractiveDemos } from './demos';

async function copyText(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * 1. Sticky header border on scroll
 */
function initHeaderScroll(): void {
  const header = document.querySelector<HTMLElement>('.site-header');
  if (!header) return;
  const update = () => {
    header.classList.toggle('is-scrolled', window.scrollY > 8);
  };
  window.addEventListener('scroll', update, { passive: true });
  update();
}

/**
 * 2. Accessible mobile navigation drawer
 */
function initMobileDrawer(): void {
  const button = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const drawer = document.querySelector<HTMLElement>('[data-mobile-drawer]');
  if (!button || !drawer) return;

  const setOpen = (open: boolean) => {
    drawer.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
  };

  button.addEventListener('click', () => {
    const isOpen = drawer.classList.contains('is-open');
    setOpen(!isOpen);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drawer.classList.contains('is-open')) {
      setOpen(false);
      button.focus();
    }
  });
}

/**
 * 3. Manus-style instant category tabs with URL query sync (?category=...)
 */
function initCategoryTabs(): void {
  const tabList = document.querySelector<HTMLElement>('[data-category-tabs]');
  const grid = document.querySelector<HTMLElement>('[data-posts-grid]');
  if (!tabList || !grid) return;

  const tabs = Array.from(tabList.querySelectorAll<HTMLButtonElement>('[data-category]'));
  const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-post-category]'));
  const emptyState = document.querySelector<HTMLElement>('[data-empty-state]');

  const applyFilter = (category: string, updateUrl: boolean) => {
    const valid = tabs.some((t) => t.dataset.category === category);
    const active = valid ? category : '全部';

    let visibleCount = 0;
    for (const tab of tabs) {
      const isSelected = tab.dataset.category === active;
      tab.setAttribute('aria-pressed', String(isSelected));
    }

    const hideFeaturedInAll = cards.length > 3;
    for (const card of cards) {
      const isFeatured = card.dataset.featuredCard === 'true';
      const match =
        active === '全部'
          ? !(hideFeaturedInAll && isFeatured)
          : card.dataset.postCategory === active;
      card.hidden = !match;
      if (match) visibleCount += 1;
    }

    if (emptyState) {
      emptyState.hidden = visibleCount > 0;
    }

    if (updateUrl) {
      const url = new URL(window.location.href);
      if (active === '全部') {
        url.searchParams.delete('category');
      } else {
        url.searchParams.set('category', active);
      }
      window.history.replaceState({}, '', url.toString());
    }
  };

  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      applyFilter(tab.dataset.category ?? '全部', true);
    });
  }

  const initialCategory = new URLSearchParams(window.location.search).get('category');
  if (initialCategory) {
    applyFilter(initialCategory, false);
  }
}

/**
 * 4. Reading progress hairline bar
 */
function initReadingProgress(): void {
  const bar = document.querySelector<HTMLElement>('[data-reading-progress]');
  const prose = document.querySelector<HTMLElement>('.prose');
  if (!bar || !prose) return;

  let ticking = false;
  const update = () => {
    ticking = false;
    const rect = prose.getBoundingClientRect();
    const progress = Math.min(
      1,
      Math.max(0, (window.innerHeight * 0.45 - rect.top) / Math.max(1, rect.height))
    );
    bar.style.transform = `scaleX(${progress})`;
  };

  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  update();
}

/**
 * 5. Scroll-spy active heading in Table of Contents
 */
function initTocScrollSpy(): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-toc] a'));
  if (!links.length) return;

  const targetIds = new Set(links.map((a) => decodeURIComponent(a.hash.slice(1))));
  const headings = Array.from(
    document.querySelectorAll<HTMLElement>('.prose h2[id], .prose h3[id]')
  ).filter((h) => targetIds.has(h.id));

  if (!headings.length) return;

  let activeId = '';
  let ticking = false;

  const update = () => {
    ticking = false;
    let current = headings[0]?.id ?? '';
    for (const heading of headings) {
      if (heading.getBoundingClientRect().top > 120) break;
      current = heading.id;
    }
    if (current !== activeId) {
      activeId = current;
      for (const link of links) {
        if (decodeURIComponent(link.hash.slice(1)) === current) {
          link.setAttribute('aria-current', 'location');
        } else {
          link.removeAttribute('aria-current');
        }
      }
    }
  };

  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  update();
}

/**
 * 6. Copy code blocks, heading anchors, and article share link
 */
function initCopyActions(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.cb-wrap')) {
    btn.addEventListener('click', () => {
      const block = btn.closest('.codeblock');
      if (!block) return;
      const wrapped = block.classList.toggle('is-wrapped');
      btn.classList.toggle('is-active', wrapped);
      btn.setAttribute('aria-pressed', String(wrapped));
    });
  }

  for (const btn of document.querySelectorAll<HTMLButtonElement>('.cb-copy')) {
    btn.addEventListener('click', async () => {
      const pre = btn.closest('.codeblock')?.querySelector('pre');
      const lines = pre ? Array.from(pre.querySelectorAll('.line')) : [];
      const code = lines.length
        ? lines.map((line) => line.textContent ?? '').join('\n')
        : (pre?.innerText ?? '');
      if (!code) return;
      const ok = await copyText(code);
      if (ok) {
        btn.textContent = '✓ 已复制';
        btn.classList.add('is-copied');
        window.setTimeout(() => {
          btn.textContent = '复制';
          btn.classList.remove('is-copied');
        }, 1400);
      }
    });
  }

  for (const anchor of document.querySelectorAll<HTMLAnchorElement>('.prose .anchor')) {
    anchor.addEventListener('click', async () => {
      const ok = await copyText(anchor.href);
      if (ok) {
        anchor.classList.add('copied');
        window.setTimeout(() => anchor.classList.remove('copied'), 1200);
      }
    });
  }

  const shareBtn = document.querySelector<HTMLButtonElement>('[data-copy-url]');
  if (shareBtn) {
    const labelEl = shareBtn.querySelector<HTMLElement>('[data-copy-label]') ?? shareBtn;
    const defaultLabel = labelEl.textContent ?? '复制链接';
    shareBtn.addEventListener('click', async () => {
      const ok = await copyText(window.location.href);
      if (ok) {
        labelEl.textContent = '已复制链接';
        window.setTimeout(() => {
          labelEl.textContent = defaultLabel;
        }, 1600);
      }
    });
  }
}

function initSeriesRailScroll(): void {
  const list = document.querySelector<HTMLElement>('.series-rail-list');
  const active = list?.querySelector<HTMLElement>('.series-rail-item.is-current');
  if (!list || !active) return;
  const target = active.offsetTop - list.clientHeight / 2 + active.clientHeight / 2;
  if (target > 0) list.scrollTop = target;
}

initHeaderScroll();
initMobileDrawer();
initCategoryTabs();
initReadingProgress();
initTocScrollSpy();
initSeriesRailScroll();
initCopyActions();
initInteractiveDemos();
