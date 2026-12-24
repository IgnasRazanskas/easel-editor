import type { MenuEntry } from './context-menu';

/** Something the user can do in the editor, for the list of all actions. */
export interface Action {
  label: string;
  /** Where it is, such as the menus it is in, from the outside in. */
  path: readonly string[];
  /** More about it, which a search finds too. */
  about?: string;
  shortcut?: string;
  /** Cannot be done now. */
  disabled?: boolean;
  /** For what is on or chosen now. */
  checked?: boolean;
  run: () => void;
}

/** The entries of a menu and of its submenus. */
export function menuEntryActions(entries: readonly MenuEntry[], path: readonly string[]): Action[] {
  return entries.flatMap((entry): Action[] => {
    if ('separator' in entry) return [];
    const { label } = entry;
    if ('submenu' in entry) return menuEntryActions(entry.submenu, [...path, label]);
    const { shortcut, disabled, isNote, action } = entry;
    return isNote ? [] : [{ label, path, shortcut, disabled, run: action }];
  });
}

const CONTROLS = 'button, input[type="checkbox"], input[type="radio"]';

/**
 * What a panel lists or was told, such as files, commits and messages. Buttons in there are about
 * one of them, and nobody should allow something that an AI asks for without reading it.
 */
const CONTENT = [
  '[role="tree"], [role="list"], [role="listbox"], li',
  '.claude-list, .claude-log, .claude-requests, .claude-group',
].join(', ');

/** Hidden for now, unlike what is in a popup that a button opens. */
const HIDDEN = '[hidden]:not([role="dialog"])';

/**
 * The buttons and checkboxes in a part of the editor, also those in its closed popups. They are
 * named the way a screen reader does, and are in the groups that have a name.
 */
export function buttonActions(root: Element, path: readonly string[]): Action[] {
  const actions = [...root.querySelectorAll<HTMLButtonElement | HTMLInputElement>(CONTROLS)]
    .filter((control) => !control.closest(CONTENT) && !control.closest(HIDDEN))
    .map((control): Action => {
      const label = nameOf(control);
      const about = control.title || control.closest('label')?.title || '';
      return {
        label,
        path: [...path, ...groupsOf(control, root)],
        about: about === label ? '' : about,
        shortcut: control.getAttribute('aria-keyshortcuts')?.replace('Control', 'Ctrl'),
        disabled: control.matches(':disabled'),
        checked: isChecked(control),
        run: () => control.click(),
      };
    });
  // Of several with the same name, such as the Remove buttons of a list, nobody knows which is which.
  const counts = new Map<string, number>();
  for (const action of actions) {
    const key = keyOf(action);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return actions.filter((action) => action.label !== '' && counts.get(keyOf(action)) === 1);
}

function nameOf(control: HTMLElement): string {
  const names = [
    control.getAttribute('aria-label'),
    control.textContent,
    control.closest('label')?.textContent,
    control.title,
  ];
  return names.map((name) => name?.trim()).find(Boolean) ?? '';
}

function isChecked(control: HTMLButtonElement | HTMLInputElement): boolean {
  if (control instanceof HTMLInputElement) return control.checked;
  return ['aria-checked', 'aria-pressed'].some((name) => control.getAttribute(name) === 'true');
}

/** The names of the groups around a control, from the outside in. */
function groupsOf(control: Element, root: Element): string[] {
  const groups: string[] = [];
  for (let at = control.parentElement; at && at !== root; at = at.parentElement) {
    const legend = at instanceof HTMLFieldSetElement ? at.querySelector('legend') : null;
    const name = at.getAttribute('aria-label') ?? legend?.textContent;
    if (name) groups.unshift(name);
  }
  return groups;
}

/** Names an action, to know it again the next time the actions are listed. */
export function keyOf({ path, label }: Pick<Action, 'path' | 'label'>): string {
  return [...path, label].join(' › ');
}

/**
 * Leaves out what is there already. The same menu can be in several places, such as Transform in
 * the native menu and in that of an object, so only the innermost name of where it is counts.
 */
export function uniqueActions(actions: readonly Action[]): Action[] {
  const seen = new Set<string>();
  return actions.filter(({ path, label }) => {
    const key = keyOf({ path: path.slice(-1), label });
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
