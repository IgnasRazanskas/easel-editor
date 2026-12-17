import { SCRIPTS_FOLDER, toProjectPath } from '../../../shared/project';
import { closeContextMenu, showInLayer } from './context-menu';
import { h } from './dom';
import { icon } from './icons';

/** Something the Add Component menu can add. */
export interface AddItem {
  label: string;
  /** The folders it is in, from the outside in. None for what is at the top. */
  folders: readonly string[];
  kind: 'component' | 'script';
  action: () => void;
}

/** What is in one folder of the menu. */
export interface AddLevel {
  /** The names of the folders in it. */
  folders: string[];
  items: AddItem[];
}

/** Name of the folder of all scripts. */
export const SCRIPTS_MENU_FOLDER = 'Scripts';

/**
 * The folders a script is in. Those in the scripts folder of the project are in the same folders
 * there; others, which the project panel only lists as one, are in none.
 * @param path Of the file, relative to the project.
 */
export function scriptFolders(path: string): string[] {
  const prefix = `${toProjectPath(SCRIPTS_FOLDER)}/`;
  const inside = path.startsWith(prefix) ? path.slice(prefix.length).split('/').slice(0, -1) : [];
  return [SCRIPTS_MENU_FOLDER, ...inside];
}

const byName = (a: string, b: string): number => a.localeCompare(b);

/** The folders and items that are in a folder, each of them by name. */
export function listLevel(items: readonly AddItem[], path: readonly string[]): AddLevel {
  const folders = new Set<string>();
  const here: AddItem[] = [];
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
export function searchItems(items: readonly AddItem[], search: string): AddItem[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return items
    .filter((item) => {
      const text = [...item.folders, item.label].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => byName(a.label, b.label));
}

/** A row of the list: a folder to open, or an item to add. */
interface Row {
  element: HTMLElement;
  open?: string;
  item?: AddItem;
}

/**
 * Shows what can be added to an object, below a point on the screen. The search field has the
 * focus, and finds items in every folder. Without a search, it lists one folder at a time,
 * starting with the one that has the built-in components and the folder for scripts.
 */
export function showAddComponentMenu(x: number, y: number, items: readonly AddItem[]): void {
  showInLayer((layer) => {
    const popup = h('div', {
      class: 'add-popup',
      attrs: { role: 'dialog', 'aria-label': 'Add Component' },
    });
    const search = h('input', {
      class: 'add-search',
      attrs: { type: 'text', placeholder: 'Search', spellcheck: 'false', 'aria-label': 'Search' },
    });
    const back = h('button', { class: 'add-back', attrs: { type: 'button' } });
    const list = h('div', { class: 'add-list', attrs: { role: 'listbox' } });
    popup.append(search, back, list);
    layer.appendChild(popup);

    let path: string[] = [];
    let rows: Row[] = [];
    let active = 0;

    const activate = (row: Row | undefined): void => {
      if (row?.open !== undefined) {
        path = [...path, row.open];
        search.value = '';
        show();
      } else if (row?.item) {
        closeContextMenu();
        row.item.action();
      }
    };
    const goUp = (): void => {
      path = path.slice(0, -1);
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

    const rowFor = (label: string, kind: 'folder' | 'script' | 'component', detail = ''): Row => {
      const element = h(
        'div',
        { class: `add-row ${kind === 'folder' ? 'add-folder' : 'add-item'}` },
        icon(kind === 'folder' ? 'folder' : kind === 'script' ? 'script' : 'gameObject'),
        h('span', { class: 'add-label', text: label }),
        detail ? h('span', { class: 'add-detail', text: detail }) : null,
        kind === 'folder' ? h('span', { class: 'add-arrow', text: '▸' }) : null,
      );
      element.setAttribute('role', 'option');
      return { element };
    };

    const show = (): void => {
      const isSearching = search.value.trim() !== '';
      back.hidden = isSearching || path.length === 0;
      back.textContent = `‹ ${path.join(' / ')}`;
      back.title = 'Back';
      if (isSearching) {
        rows = searchItems(items, search.value).map((item) => ({
          ...rowFor(item.label, item.kind, item.folders.join(' / ')),
          item,
        }));
      } else {
        const level = listLevel(items, path);
        rows = [
          ...level.folders.map((name) => ({ ...rowFor(name, 'folder'), open: name })),
          ...level.items.map((item) => ({ ...rowFor(item.label, item.kind), item })),
        ];
      }
      const empty = h('div', {
        class: 'add-empty',
        text: isSearching ? 'Nothing found' : 'Nothing to add',
      });
      list.replaceChildren(...(rows.length > 0 ? rows.map((row) => row.element) : [empty]));
      rows.forEach((row, index) => {
        row.element.addEventListener('pointerenter', () => highlight(index));
        row.element.addEventListener('click', () => activate(row));
      });
      highlight(0);
    };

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
        case 'ArrowRight':
          if (!isEmpty || rows[active]?.open === undefined) return;
          activate(rows[active]);
          break;
        case 'ArrowLeft':
        case 'Backspace':
          if (!isEmpty || path.length === 0) return;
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
