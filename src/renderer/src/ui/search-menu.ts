import { closeContextMenu, showInLayer } from './context-menu';
import { h } from './dom';
import { icon, type IconName } from './icons';

/** Something that can be found in the menu by its name and the folders it is in. */
export interface Listed {
  label: string;
  /** The folders it is in, from the outside in. None for what is at the top. */
  folders: readonly string[];
  /** Shown after the label, to tell items with the same label apart. */
  detail?: string;
}

export interface SearchItem extends Listed {
  icon: IconName;
  action: () => void;
  /** Stays above everything else, in every folder. For choosing nothing. */
  pinned?: boolean;
  /** What is below it in a tree. It can be chosen, or opened to see these. */
  children?: readonly SearchItem[];
}

/** What is in one folder of the menu. */
export interface Level<T extends Listed> {
  /** The names of the folders in it. */
  folders: string[];
  items: T[];
}

const byName = (a: string, b: string): number => a.localeCompare(b);

/** The folders and items that are in a folder, each of them by name. */
export function listLevel<T extends Listed>(
  items: readonly T[],
  path: readonly string[],
): Level<T> {
  const folders = new Set<string>();
  const here: T[] = [];
  for (const item of items) {
    if (!path.every((name, i) => item.folders[i] === name)) continue;
    const next = item.folders[path.length];
    if (next === undefined) here.push(item);
    else folders.add(next);
  }
  here.sort((a, b) => byName(a.label, b.label));
  return { folders: [...folders].sort(byName), items: here };
}

/** The items, whatever folder they are in, that have all the words of a search in their name. */
export function searchItems<T extends Listed>(items: readonly T[], search: string): T[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return items
    .filter((item) => {
      const text = [...item.folders, item.detail ?? '', item.label].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => byName(a.label, b.label));
}

/** The items and everything below them in their trees. */
function withDescendants(items: readonly SearchItem[]): SearchItem[] {
  return items.flatMap((item) => [item, ...withDescendants(item.children ?? [])]);
}

/** A row of the list: a folder to open, or an item to choose. */
interface Row {
  element: HTMLElement;
  open?: string;
  item?: SearchItem;
}

/** One of the lists of a menu that has several. */
export interface SearchTab {
  label: string;
  items: readonly SearchItem[];
  /** Shown when there is nothing to choose. */
  empty: string;
  /** Lists the items as given, such as in the order of the Hierarchy, and not by name. */
  ordered?: boolean;
}

/**
 * Shows things to choose from, below a point on the screen. The search field has the focus, and
 * finds items in every folder. Without a search, it lists one folder at a time.
 * @param title Names the popup.
 * @param empty Shown when there is nothing to choose.
 */
export function showSearchMenu(
  x: number,
  y: number,
  title: string,
  items: readonly SearchItem[],
  empty = 'Nothing to choose',
): void {
  showTabbedSearchMenu(x, y, title, [{ label: title, items, empty }]);
}

/**
 * A {@link showSearchMenu} with a tab for each list, which shows and searches only that one. `Tab`
 * goes to the next. A single list has no tabs.
 * @param initial The index of the tab that is open at first.
 */
export function showTabbedSearchMenu(
  x: number,
  y: number,
  title: string,
  tabs: readonly SearchTab[],
  initial = 0,
): void {
  showInLayer((layer) => {
    const popup = h('div', {
      class: 'add-popup',
      attrs: { role: 'dialog', 'aria-label': title },
    });
    const search = h('input', {
      class: 'add-search',
      attrs: { type: 'text', placeholder: 'Search', spellcheck: 'false', 'aria-label': 'Search' },
    });
    const back = h('button', { class: 'add-back', attrs: { type: 'button' } });
    const list = h('div', { class: 'add-list', attrs: { role: 'listbox' } });
    const tabButtons = tabs.map((tab) =>
      h('button', {
        class: 'add-tab',
        text: tab.label,
        attrs: { type: 'button', role: 'tab' },
      }),
    );
    const tabList = h('div', { class: 'add-tabs', attrs: { role: 'tablist' } }, ...tabButtons);
    popup.append(search, ...(tabs.length > 1 ? [tabList] : []), back, list);
    layer.appendChild(popup);

    let current = initial;
    let path: string[] = [];
    /** The items of a tree that are open, from the outside in. */
    let parents: SearchItem[] = [];
    let rows: Row[] = [];
    let active = 0;

    const canOpen = (row: Row | undefined): boolean =>
      row?.open !== undefined || row?.item?.children !== undefined;
    const openRow = (row: Row | undefined): void => {
      if (row?.open !== undefined) path = [...path, row.open];
      else if (row?.item?.children) parents = [...parents, row.item];
      else return;
      search.value = '';
      show();
    };
    const activate = (row: Row | undefined): void => {
      if (row?.open !== undefined) {
        openRow(row);
      } else if (row?.item) {
        closeContextMenu();
        row.item.action();
      }
    };
    const goUp = (): void => {
      if (parents.length > 0) parents = parents.slice(0, -1);
      else path = path.slice(0, -1);
      show();
    };
    const highlight = (index: number): void => {
      active = Math.max(0, Math.min(index, rows.length - 1));
      rows.forEach((row, i) => row.element.classList.toggle('active', i === active));
      const element = rows[active]?.element;
      if (!element) return;
      // Scroll to it if it is not in view.
      const top = element.offsetTop;
      const bottom = top + element.offsetHeight - list.clientHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop) list.scrollTop = bottom;
    };

    /** The row of an item, or without one, of a folder. */
    const rowFor = (label: string, item?: SearchItem, detail = ''): Row => {
      const element = h(
        'div',
        { class: `add-row ${item ? 'add-item' : 'add-folder'}` },
        icon(item?.icon ?? 'folder'),
        h('span', { class: 'add-label', text: label }),
        detail ? h('span', { class: 'add-detail', text: detail }) : null,
        item ? null : h('span', { class: 'add-arrow', text: '▸' }),
      );
      element.setAttribute('role', 'option');
      return { element };
    };
    const itemRow = (item: SearchItem, detail = item.detail): Row => ({
      ...rowFor(item.label, item, detail),
      item,
    });
    /** While browsing, an item with more below it has a button that opens it. */
    const treeRow = (item: SearchItem, detail?: string): Row => {
      const row = itemRow(item, detail);
      if (!item.children) return row;
      const button = h('button', {
        class: 'add-open',
        text: '▸',
        title: 'Show children (→)',
        attrs: { type: 'button', tabindex: '-1', 'aria-label': `Show children of ${item.label}` },
      });
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        openRow(row);
        search.focus();
      });
      row.element.appendChild(button);
      return row;
    };

    const show = (): void => {
      const { items, empty, ordered } = tabs[current]!;
      const pinned = items.filter((item) => item.pinned);
      const others = items.filter((item) => !item.pinned);
      tabButtons.forEach((button, i) => {
        button.classList.toggle('active', i === current);
        button.setAttribute('aria-selected', String(i === current));
      });
      const isSearching = search.value.trim() !== '';
      const opened = [...path, ...parents.map((item) => item.label)];
      back.hidden = isSearching || opened.length === 0;
      back.textContent = `‹ ${opened.join(' / ')}`;
      back.title = 'Back';
      const parent = parents.at(-1);
      if (isSearching) {
        const found = searchItems(withDescendants(items), search.value);
        found.sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false));
        rows = found.map((item) => itemRow(item, item.detail ?? item.folders.join(' / ')));
      } else if (parent) {
        // The button to go back already says where these are.
        rows = [
          ...pinned.map((item) => itemRow(item)),
          ...(parent.children ?? []).map((item) => treeRow(item, '')),
        ];
      } else {
        const level = listLevel(others, path);
        rows = [
          ...pinned.map((item) => itemRow(item)),
          ...level.folders.map((name) => ({ ...rowFor(name), open: name })),
          ...(ordered ? others : level.items).map((item) => treeRow(item)),
        ];
      }
      const nothing = h('div', {
        class: 'add-empty',
        text: isSearching ? 'Nothing found' : empty,
      });
      list.replaceChildren(...(rows.length > 0 ? rows.map((row) => row.element) : [nothing]));
      rows.forEach((row, index) => {
        row.element.addEventListener('pointerenter', () => highlight(index));
        row.element.addEventListener('click', () => activate(row));
      });
      highlight(0);
    };

    const openTab = (index: number): void => {
      current = index;
      path = [];
      parents = [];
      show();
      search.focus();
    };
    tabButtons.forEach((button, index) => button.addEventListener('click', () => openTab(index)));
    back.addEventListener('click', () => {
      goUp();
      search.focus();
    });
    search.addEventListener('input', show);
    search.addEventListener('keydown', (e) => {
      const isEmpty = search.value === '';
      switch (e.key) {
        case 'ArrowDown':
          highlight(active + 1);
          break;
        case 'ArrowUp':
          highlight(active - 1);
          break;
        case 'Enter':
          activate(rows[active]);
          break;
        case 'Tab':
          if (tabs.length < 2) return;
          openTab((current + 1) % tabs.length);
          break;
        case 'ArrowRight':
          if (!isEmpty || !canOpen(rows[active])) return;
          openRow(rows[active]);
          break;
        case 'ArrowLeft':
        case 'Backspace':
          if (!isEmpty || path.length + parents.length === 0) return;
          goUp();
          break;
        default:
          return;
      }
      e.preventDefault();
    });

    show();
    // Below the point, unless that does not fit on the screen.
    const { width, height } = popup.getBoundingClientRect();
    popup.style.left = `${Math.max(0, Math.min(x, window.innerWidth - width - 4))}px`;
    popup.style.top = `${Math.max(0, Math.min(y, window.innerHeight - height - 4))}px`;
    search.focus();
  });
}
