/**
 * Makes every long drop-down searchable, across the whole application: opening a list with more than a few choices shows a box to type in instead of a
 * long list to scroll. The real select stays where it is and gets the same "change" event as before, so screens need nothing of their own.
 * Add data-plain to a select to leave it as it is.
 */
const MIN_OPTIONS = 9;
const MAX_SHOWN = 200;

export function searchableSelects(): void {
  let panel: HTMLDivElement | null = null;
  let source: HTMLSelectElement | null = null;
  let touch: { x: number; y: number } | null = null;

  const eligible = (t: EventTarget | null): HTMLSelectElement | null => {
    const s = t instanceof Element ? t.closest('select') : null;
    return s && !s.multiple && s.size <= 1 && !s.disabled && s.options.length >= MIN_OPTIONS && !s.hasAttribute('data-plain') ? s : null;
  };

  const close = (refocus = false): void => {
    if (!panel) return;
    panel.remove();
    panel = null;
    if (refocus) source?.focus();
    source = null;
  };

  const open = (select: HTMLSelectElement, typed = '', keyboard = true): void => {
    close();
    source = select;
    const box = document.createElement('div');
    box.className = 'ss-panel';
    const search = document.createElement('input');
    search.type = 'text';
    search.className = 'ss-search';
    search.placeholder = 'Type to search…';
    search.setAttribute('aria-label', 'Search the list');
    search.autocomplete = 'off';
    search.value = typed;
    const list = document.createElement('div');
    list.className = 'ss-list';
    list.setAttribute('role', 'listbox');
    box.append(search, list);
    let shown: HTMLButtonElement[] = [];
    let at = 0;

    const choose = (index: number): void => {
      const changed = select.selectedIndex !== index;
      select.selectedIndex = index;
      close(true);
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    const highlight = (to: number): void => {
      shown[at]?.classList.remove('on');
      at = Math.max(0, Math.min(to, shown.length - 1));
      shown[at]?.classList.add('on');
      shown[at]?.scrollIntoView({ block: 'nearest' });
    };
    const fill = (): void => {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      const found = Array.from(select.options).filter(o => !o.hidden && !o.disabled && words.every(w => o.text.toLowerCase().includes(w)));
      shown = found.slice(0, MAX_SHOWN).map(o => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ss-item';
        b.setAttribute('role', 'option');
        b.textContent = o.text.trim() || '—';
        if (o.index === select.selectedIndex) b.setAttribute('aria-selected', 'true');
        b.addEventListener('click', () => choose(o.index));
        return b;
      });
      list.replaceChildren(...shown);
      if (!found.length || found.length > MAX_SHOWN) {
        const note = document.createElement('div');
        note.className = 'ss-note';
        note.textContent = found.length ? `${found.length - MAX_SHOWN} more: keep typing` : 'Nothing matches';
        list.append(note);
      }
      at = 0;
      highlight(words.length ? 0 : Math.max(0, shown.findIndex(b => b.hasAttribute('aria-selected'))));
    };

    search.addEventListener('input', fill);
    search.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') highlight(at + 1);
      else if (e.key === 'ArrowUp') highlight(at - 1);
      else if (e.key === 'Enter') shown[at]?.click();
      else if (e.key === 'Escape') close(true);
      else if (e.key === 'Tab') {
        close(true);
        return;
      } else return;
      e.preventDefault();
      e.stopPropagation();
    });
    // nothing behind the list (a window that closes on an outside click, a menu) should think it was clicked outside
    for (const type of ['click', 'mousedown', 'pointerdown', 'touchend']) box.addEventListener(type, e => e.stopPropagation());

    (select.closest('.modal-backdrop') ?? document.body).appendChild(box);
    const r = select.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 240), window.innerWidth - 16);
    box.style.width = `${width}px`;
    box.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - width - 8))}px`;
    panel = box;
    fill();
    const below = window.innerHeight - r.bottom;
    if (below < 260 && r.top > below) box.style.bottom = `${window.innerHeight - r.top + 4}px`;
    else box.style.top = `${r.bottom + 4}px`;
    list.style.maxHeight = `${Math.max(120, Math.min(300, Math.max(below, r.top) - 70))}px`;
    highlight(at);
    if (keyboard) search.focus();
  };

  document.addEventListener('mousedown', e => {
    if (panel?.contains(e.target as Node)) return;
    const select = eligible(e.target);
    if (!select || e.button !== 0) {
      close();
      return;
    }
    e.preventDefault();
    if (select === source) close(true);
    else open(select);
  }, true);

  document.addEventListener('keydown', e => {
    const select = eligible(e.target);
    if (!select || e.ctrlKey || e.metaKey) return;
    const letter = e.key.length === 1 && e.key !== ' ';
    if (letter || e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowDown' && e.altKey)) {
      e.preventDefault();
      open(select, letter ? e.key : '');
    }
  }, true);

  // on a phone the list opens without the keyboard, so that the choices can be seen; tapping the box brings it up
  document.addEventListener('touchstart', e => (touch = { x: e.touches[0].clientX, y: e.touches[0].clientY }), { capture: true, passive: true });
  document.addEventListener('touchend', e => {
    const select = eligible(e.target);
    const end = e.changedTouches[0];
    if (!select || !touch || Math.abs(end.clientX - touch.x) > 10 || Math.abs(end.clientY - touch.y) > 10) return;
    e.preventDefault();
    open(select, '', false);
  }, { capture: true, passive: false });

  document.addEventListener('scroll', e => {
    if (panel && !panel.contains(e.target as Node)) close();
  }, true);
  window.addEventListener('popstate', () => close());
  // a phone's keyboard resizes the window: only a change of width moves things enough to matter
  let width = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth !== width) close();
    width = window.innerWidth;
  });
}
