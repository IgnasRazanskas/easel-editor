import { searchActions } from './action-search';
import { keyOf, type Action } from './actions';
import { h } from './dom';

/** Where the actions that were used last are remembered. They are the same for all projects. */
export const RECENT_KEY = 'easel.actions.recent';
const MAX_RECENT = 8;

/** The list of all actions, with a search field, at the top of the window. */
export class ActionFinder {
  private dialog: HTMLDialogElement | null = null;
  private onClosed: () => void = () => undefined;

  get isOpen(): boolean {
    return this.dialog !== null;
  }

  close(): void {
    const { dialog } = this;
    if (!dialog) return;
    this.dialog = null;
    dialog.close();
    dialog.remove();
    this.onClosed();
  }

  /**
   * @param actions What can be found, in the order to list them in.
   * @param onClosed Called when it is gone and the focus is back, before the chosen action runs.
   */
  open(actions: readonly Action[], onClosed: () => void = () => undefined): void {
    this.close();
    const recent = readRecent();
    const search = h('input', {
      class: 'action-search',
      attrs: {
        type: 'text',
        placeholder: 'Find an action',
        spellcheck: 'false',
        role: 'combobox',
        'aria-label': 'Find an action',
        'aria-expanded': 'true',
        'aria-controls': 'action-list',
      },
    });
    const list = h('div', {
      class: 'action-list',
      attrs: { id: 'action-list', role: 'listbox', 'aria-label': 'Actions' },
    });
    const dialog = h(
      'dialog',
      { class: 'action-finder', attrs: { 'aria-label': 'Find Action' } },
      h('div', { class: 'action-finder-content' }, search, list),
    );
    let found: Action[] = [];
    let rows: HTMLElement[] = [];
    let active = 0;

    const leave = (): void => {
      if (this.dialog === dialog) this.close();
    };
    const choose = (index: number): void => {
      const action = found[index];
      if (!action || action.disabled) return;
      leave();
      remember(keyOf(action), recent);
      action.run();
    };
    const highlight = (index: number): void => {
      rows[active]?.setAttribute('aria-selected', 'false');
      active = Math.max(0, Math.min(index, rows.length - 1));
      const row = rows[active];
      row?.setAttribute('aria-selected', 'true');
      if (row) search.setAttribute('aria-activedescendant', row.id);
      else search.removeAttribute('aria-activedescendant');
    };
    const goTo = (index: number): void => {
      highlight(index);
      rows[active]?.scrollIntoView?.({ block: 'nearest' });
    };
    const show = (): void => {
      found = searchActions(actions, search.value, (action) => recent.includes(keyOf(action)));
      if (search.value.trim() === '') found = recentFirst(found, recent);
      rows = found.map(rowOf);
      rows.forEach((row, i) => {
        // Not when it only scrolls to below the pointer.
        row.addEventListener('pointermove', () => highlight(i));
        row.addEventListener('click', () => choose(i));
      });
      const nothing = h('div', { class: 'action-empty', text: 'No actions found' });
      list.replaceChildren(...(rows.length > 0 ? rows : [nothing]));
      list.scrollTop = 0;
      highlight(
        Math.max(
          0,
          found.findIndex(({ disabled }) => !disabled),
        ),
      );
    };

    search.addEventListener('input', show);
    dialog.addEventListener('keydown', (e) => {
      // None of these keys are for the editor behind it.
      e.stopPropagation();
      const page = Math.max(1, Math.floor(list.clientHeight / (rows[0]?.offsetHeight || 1)) - 1);
      switch (e.key) {
        case 'ArrowDown':
          goTo(active === rows.length - 1 ? 0 : active + 1);
          break;
        case 'ArrowUp':
          goTo(active === 0 ? rows.length - 1 : active - 1);
          break;
        case 'PageDown':
          goTo(active + page);
          break;
        case 'PageUp':
          goTo(active - page);
          break;
        case 'Enter':
          // It chooses a word of an input method then.
          if (e.isComposing) return;
          choose(active);
          break;
        case 'Escape':
          leave();
          break;
        case 'Tab':
          break; // the search field keeps the focus
        default:
          return;
      }
      e.preventDefault();
    });
    // A press in the list must not take the focus from the search field.
    list.addEventListener('mousedown', (e) => e.preventDefault());
    dialog.addEventListener('pointerdown', (e) => {
      if (e.target === dialog) leave(); // the backdrop, as the content fills the dialog
    });
    dialog.addEventListener('close', leave);

    this.dialog = dialog;
    this.onClosed = onClosed;
    document.body.append(dialog);
    show();
    dialog.showModal();
    search.focus();
  }
}

function rowOf(action: Action, index: number): HTMLElement {
  const { label, path, about, shortcut, disabled, checked } = action;
  return h(
    'div',
    {
      class: 'action-row',
      title: about,
      attrs: {
        id: `action-${index}`,
        role: 'option',
        'aria-selected': 'false',
        ...(disabled ? { 'aria-disabled': 'true' } : {}),
      },
    },
    h('span', { class: 'action-label', text: label }),
    h('span', { class: 'action-path', text: path.join(' › ') }),
    checked && h('span', { class: 'action-on', text: '✓', title: 'On' }),
    shortcut && h('kbd', { class: 'action-shortcut', text: shortcut }),
  );
}

function recentFirst(actions: readonly Action[], recent: readonly string[]): Action[] {
  const used = recent.flatMap((key) => actions.find((action) => keyOf(action) === key) ?? []);
  return [...used, ...actions.filter((action) => !used.includes(action))];
}

function readRecent(): string[] {
  try {
    const recent: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(recent) ? recent.filter((key) => typeof key === 'string') : [];
  } catch {
    return []; // not readable: start with none
  }
}

function remember(key: string, recent: readonly string[]): void {
  const next = [key, ...recent.filter((other) => other !== key)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch (error) {
    console.error('The recent actions could not be saved', error);
  }
}
