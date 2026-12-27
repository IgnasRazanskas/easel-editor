/* What the panels next to an animation graph are made of. */
import { showContextMenu, type MenuEntry } from './context-menu';
import { h } from './dom';
import type { Field, Input } from './fields';
import { icon, type IconName } from './icons';
import { showNotification } from './notifications';

/** Fields edit a list of things. Here it is always the graph. */
export const GRAPH = [null];

/**
 * A text box for a name. The name changes once the box loses the focus, because what is there while
 * typing may not be possible. If it is not possible in the end, the user is told why.
 */
export function nameInput(
  label: string,
  get: () => string,
  problemOf: (name: string) => string | null,
  set: (name: string) => void,
): Input {
  const input = h('input', {
    class: 'text-input',
    attrs: { type: 'text', spellcheck: 'false', 'aria-label': label },
  });
  const refresh = (): void => {
    if (document.activeElement !== input) input.value = get();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') input.value = get();
    if (e.key === 'Escape' || e.key === 'Enter') input.blur();
  });
  input.addEventListener('blur', () => {
    const name = input.value.trim();
    if (name !== get()) {
      const problem = problemOf(name);
      if (problem === null) set(name);
      else showNotification(problem);
    }
    input.value = get();
  });
  refresh();
  return { input, refresh };
}

/** A heading above some fields. */
export function panel(heading: () => string, fields: readonly Field[]): Field {
  const title = h('div', { class: 'graph-heading' });
  const body = h('div', { class: 'graph-fields' }, ...fields.map((field) => field.element));
  const refresh = (): void => {
    title.textContent = heading();
    for (const field of fields) field.refresh();
  };
  refresh();
  return { element: h('div', {}, title, body), refresh };
}

/** Inputs next to each other, and a button to remove what they edit. */
export function row(
  className: string,
  parts: readonly Input<HTMLElement>[],
  remove: HTMLButtonElement,
): Field {
  const refresh = (): void => {
    for (const part of parts) part.refresh();
  };
  const inputs = parts.map((part) => part.input);
  return { element: h('div', { class: `graph-row ${className}` }, ...inputs, remove), refresh };
}

/** Something without a value, so there is nothing to refresh. */
export function fixed(element: HTMLElement): Field {
  return { element, refresh: () => undefined };
}

export function note(text: string): Field {
  return fixed(h('div', { class: 'graph-note', text }));
}

export function button(text: string, action: () => void): HTMLButtonElement {
  const element = h('button', { class: 'list-add', text, attrs: { type: 'button' } });
  element.addEventListener('click', action);
  return element;
}

export function iconButton(name: IconName, label: string, action: () => void): HTMLButtonElement {
  const attrs = { type: 'button', 'aria-label': label };
  const element = h('button', { class: 'icon-button', title: label, attrs }, icon(name));
  element.addEventListener('click', action);
  return element;
}

export function showMenuBelow(element: HTMLElement, entries: MenuEntry[]): void {
  const { left, bottom } = element.getBoundingClientRect();
  showContextMenu(left, bottom, entries);
}
