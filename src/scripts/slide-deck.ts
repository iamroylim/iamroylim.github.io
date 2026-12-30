// Manual step-by-step source-code walkthrough deck.
// Defaults to focused single-step mode; supports keyboard arrows, touch swipe,
// and an "expand all" toggle for vertical scrolling or Ctrl+F search.

function mountTraceDeck(root: HTMLElement): void {
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-td-panel]'));
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-td-goto]'));
  const prevBtn = root.querySelector<HTMLButtonElement>('[data-td-prev]');
  const nextBtn = root.querySelector<HTMLButtonElement>('[data-td-next]');
  const counter = root.querySelector<HTMLElement>('[data-td-counter]');
  const expandBtn = root.querySelector<HTMLButtonElement>('[data-td-expand]');
  const codeCards = Array.from(root.querySelectorAll<HTMLElement>('[data-td-code-card]'));
  const wrapBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-td-wrap]'));
  const total = panels.length;
  if (!total) return;

  let index = 0;
  let expanded = false;
  let wrapped = true;

  function setWrap(next: boolean): void {
    wrapped = next;
    codeCards.forEach((card) => card.classList.toggle('is-wrapped', wrapped));
    wrapBtns.forEach((btn) => {
      btn.classList.toggle('is-active', wrapped);
      btn.setAttribute('aria-pressed', String(wrapped));
    });
  }

  wrapBtns.forEach((btn) => {
    btn.addEventListener('click', () => setWrap(!wrapped));
  });

  function render(): void {
    panels.forEach((panel, i) => {
      const active = expanded || i === index;
      panel.classList.toggle('is-active', active);
      panel.setAttribute('aria-hidden', active ? 'false' : 'true');
    });

    tabs.forEach((tab, i) => {
      const current = !expanded && i === index;
      const done = !expanded && i < index;
      tab.classList.toggle('is-active', current);
      tab.classList.toggle('is-done', done);
      tab.setAttribute('aria-selected', current ? 'true' : 'false');
      tab.tabIndex = expanded || current ? 0 : -1;
    });

    if (counter) {
      counter.textContent = expanded ? `全部 ${total} 步` : `${index + 1} / ${total}`;
    }

    if (prevBtn) prevBtn.disabled = expanded || index === 0;
    if (nextBtn) {
      nextBtn.disabled = expanded;
      nextBtn.textContent = index >= total - 1 ? '回到第 1 步 ↺' : '下一步 →';
    }
  }

  function show(next: number, focusTab = false): void {
    const clamped = Math.max(0, Math.min(total - 1, next));
    if (expanded) {
      const target = panels[clamped];
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    index = clamped;
    render();
    if (focusTab) tabs[index]?.focus();
  }

  prevBtn?.addEventListener('click', () => {
    show(index - 1);
    if (prevBtn.disabled && document.activeElement === prevBtn) nextBtn?.focus();
  });
  nextBtn?.addEventListener('click', () => show(index >= total - 1 ? 0 : index + 1));
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => show(Number(tab.dataset.tdGoto ?? 0)));
  });

  expandBtn?.addEventListener('click', () => {
    expanded = !expanded;
    root.classList.toggle('is-expanded', expanded);
    expandBtn.setAttribute('aria-pressed', expanded ? 'true' : 'false');
    expandBtn.textContent = expanded ? '切回单步模式' : '展开全部';
    render();
  });

  root.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (expanded || !target) return;

    const tab = target.closest<HTMLButtonElement>('[data-td-goto]');
    if (tab) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        if (index < total - 1) show(index + 1, true);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (index > 0) show(index - 1, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        show(0, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        show(total - 1, true);
      }
      return;
    }

    // Never hijack arrow/page keys when focus is inside a slide panel (e.g. wrap toggle or code links).
    if (target.closest('[data-td-panel]')) return;
    if (target !== root && target !== prevBtn && target !== nextBtn) return;

    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      if (index < total - 1) show(index + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      if (index > 0) {
        show(index - 1);
        if (target === prevBtn && prevBtn?.disabled) nextBtn?.focus();
      }
    }
  });

  let touchX = 0;
  let touchY = 0;
  let touchInCode = false;
  const stage = root.querySelector<HTMLElement>('.td-stage');
  stage?.addEventListener(
    'touchstart',
    (e) => {
      // Do not hijack horizontal scrolling when an unwrapped code block can actually scroll.
      const codeBody = (e.target as HTMLElement | null)?.closest<HTMLElement>('.td-code-body');
      touchInCode = !!(codeBody && codeBody.scrollWidth > codeBody.clientWidth + 1);
      touchX = e.touches[0].clientX;
      touchY = e.touches[0].clientY;
    },
    { passive: true },
  );
  stage?.addEventListener(
    'touchend',
    (e) => {
      if (expanded || touchInCode) return;
      const dx = e.changedTouches[0].clientX - touchX;
      const dy = e.changedTouches[0].clientY - touchY;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        const next = index + (dx < 0 ? 1 : -1);
        if (next >= 0 && next < total) show(next);
      }
    },
    { passive: true },
  );

  root.dataset.ready = 'true';
  render();
}

export function initTraceDecks(): void {
  document.querySelectorAll<HTMLElement>('[data-trace-deck]:not([data-ready])').forEach(mountTraceDeck);
}
