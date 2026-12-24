import { h } from './dom';

/** `icon` makes a fresh picture shown before the label. */
export type MenuEntry =
  | {
      label: string;
      action: () => void;
      disabled?: boolean;
      /** Only says something, so the list of all actions leaves it out. */
      isNote?: boolean;
      shortcut?: string;
      icon?: () => SVGSVGElement;
    }
  | { label: string; submenu: MenuEntry[]; icon?: () => SVGSVGElement }
  | { separator: true };

let open: { root: HTMLElement; abort: AbortController } | null = null;

export function closeContextMenu(): void {
  open?.abort.abort();
  open?.root.remove();
  open = null;
}

/** True while a menu, or what {@link showInLayer} shows, is open. */
export function isMenuOpen(): boolean {
  return open !== null;
}

/** Shows a menu at a screen position. Clicking an item or anywhere else closes it. */
export function showContextMenu(x: number, y: number, entries: MenuEntry[]): void {
  showInLayer((layer) => openMenu(entries, x, y, layer));
}

/**
 * Shows something above everything else, as the only thing of its kind. Clicking anywhere else,
 * or pressing Escape, closes it, and so does {@link closeContextMenu}.
 * @param fill Puts what to show in the layer, which is part of the page by then. `closed` aborts
 *   when the layer is closed, for listeners outside of it.
 */
export function showInLayer(fill: (layer: HTMLElement, closed: AbortSignal) => void): void {
  closeContextMenu();
  const root = h('div', { class: 'menu-layer' });
  const abort = new AbortController();
  document.body.appendChild(root);
  open = { root, abort };

  fill(root, abort.signal);
  root.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target === root) closeContextMenu();
    },
    { signal: abort.signal },
  );
  root.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (e.target === root) closeContextMenu();
  });
  // Capture, to run before the editor's shortcuts: there Escape would also clear the selection.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      closeContextMenu();
    },
    { capture: true, signal: abort.signal },
  );
  window.addEventListener('blur', closeContextMenu, { signal: abort.signal });
}

/** Adds a menu to `layer`. Returns a function that removes it, together with its open submenus. */
function openMenu(
  entries: MenuEntry[],
  x: number,
  y: number,
  layer: HTMLElement,
  parentLeft?: number,
): () => void {
  const menu = h('div', { class: 'menu', attrs: { role: 'menu' } });
  let closeSubmenu: (() => void) | null = null;
  // Labels line up when only some entries have an icon.
  const hasIcons = entries.some((entry) => 'icon' in entry && entry.icon);

  for (const entry of entries) {
    if ('separator' in entry) {
      menu.appendChild(h('div', { class: 'menu-separator', attrs: { role: 'separator' } }));
      continue;
    }
    const item = h(
      'div',
      { class: 'menu-item', attrs: { role: 'menuitem' } },
      hasIcons ? h('span', { class: 'menu-icon' }, 'icon' in entry ? entry.icon?.() : null) : null,
      h('span', { class: 'menu-label', text: entry.label }),
      'shortcut' in entry && entry.shortcut
        ? h('span', { class: 'menu-shortcut', text: entry.shortcut })
        : null,
      'submenu' in entry ? h('span', { class: 'menu-arrow', text: '▸' }) : null,
    );
    if ('action' in entry && entry.disabled) item.classList.add('disabled');

    item.addEventListener('pointerenter', () => {
      closeSubmenu?.();
      closeSubmenu = null;
      if (!('submenu' in entry)) return;
      const rect = item.getBoundingClientRect();
      closeSubmenu = openMenu(entry.submenu, rect.right - 2, rect.top - 4, layer, rect.left);
    });
    item.addEventListener('click', () => {
      if ('action' in entry && !entry.disabled) {
        closeContextMenu();
        entry.action();
      }
    });
    menu.appendChild(item);
  }

  layer.appendChild(menu);
  // Open to the left near the right edge so a submenu doesn't cover its parent item.
  const { width, height } = menu.getBoundingClientRect();
  if (parentLeft !== undefined && x + width > window.innerWidth - 4 && parentLeft >= width) {
    x = parentLeft - width + 2;
  }
  menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width - 4))}px`;
  menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height - 4))}px`;
  return () => {
    closeSubmenu?.();
    menu.remove();
  };
}
