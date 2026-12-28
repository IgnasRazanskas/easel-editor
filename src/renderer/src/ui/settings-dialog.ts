import { h } from './dom';
import { icon, type IconName } from './icons';
import { reasonOf } from './reason-of';

/** The parts that all settings dialogs have. Nothing is shown until it is opened. */
function frame(name: string, close: () => void) {
  const nav = h('nav');
  const pages = h('div', { class: 'game-pages' });
  const issue = h('span', { attrs: { role: 'alert' } });
  const save = h('button', { text: 'Save', attrs: { type: 'submit' } });
  const footer = h('footer', {}, issue, save);
  const form = h('form', {}, h('h2', { text: name }), nav, pages, footer);
  const dialog = h(
    'dialog',
    { class: 'game-settings', attrs: { 'aria-label': name } },
    form,
    closeButton(close),
  );
  dialog.addEventListener('close', () => dialog.remove());
  const open = (): void => {
    document.body.append(dialog);
    dialog.showModal();
  };
  return { dialog, form, nav, pages, issue, save, open };
}

/** Adds a tab button and its page. */
function addPage(
  { nav, pages }: { nav: HTMLElement; pages: HTMLElement },
  name: string,
  iconName: IconName,
  fields: HTMLElement[],
  select: () => void,
): HTMLElement {
  const section = h('section', {}, h('h3', { text: name }), ...fields);
  nav.append(tabButton(name, iconName, select));
  pages.append(section);
  return section;
}

/** A button in the side bar of a dialog, which shows a page. */
export function tabButton(name: string, iconName: IconName, select: () => void): HTMLButtonElement {
  const control = button(name, select);
  control.prepend(icon(iconName));
  return control;
}

function showPage({ nav, pages }: { nav: HTMLElement; pages: HTMLElement }, index: number): void {
  [...pages.children].forEach((page, i) => page.toggleAttribute('hidden', i !== index));
  [...nav.children].forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
}

/** A tab that is saved on its own. */
export interface SettingsTab {
  fields: HTMLElement[];
  /** Marks what differs from what is saved, and says how many changes that is. */
  changes(): number;
  /**
   * @param action The `value` of the submit button in the tab that asked for more than saving,
   * or empty. Such a button can say in `data-busy` what to show while it works.
   */
  save(action: string): Promise<void>;
  /** Whether what is saved changed since the tab was built. */
  isOutdated(): boolean;
}

/** How a tab is listed, and what builds it. */
export interface SettingsPage {
  icon: IconName;
  build: () => SettingsTab;
}

const changeCount = (count: number): string => (count === 1 ? '1 change' : `${count} changes`);

/**
 * A dialog where each tab is saved on its own. Leaving a tab or closing the dialog with unsaved
 * changes asks what to do with them.
 * @param tabs Their `build` makes the tabs from what is saved, at first and again to discard changes.
 */
export function savedTabsDialog(name: string, tabs: Record<string, SettingsPage>): void {
  const parts = frame(name, () => void leave(close));
  const { dialog, form, issue, save } = parts;
  // Only the tab that is shown gets validated, when it is saved.
  form.noValidate = true;
  let current = 0;

  const pages = Object.entries(tabs).map(([label, { icon: iconName, build }], i) => {
    const view = build();
    const section = addPage(parts, label, iconName, view.fields, () => {
      if (i !== current) void leave(() => show(i));
    });
    return { label, build, view, section };
  });
  const shown = () => pages[current]!;

  const rebuild = (): void => {
    const page = shown();
    page.view = page.build();
    page.section.replaceChildren(page.section.firstElementChild!, ...page.view.fields);
  };
  const refresh = (): void => {
    const count = shown().view.changes();
    save.textContent = count ? `Save ${changeCount(count)}` : 'Save';
    save.disabled = count === 0;
  };
  const show = (index: number): void => {
    current = index;
    if (shown().view.isOutdated()) rebuild();
    showPage(parts, index);
    issue.textContent = '';
    refresh();
  };

  /** Saves the tab that is shown. False if that did not work. */
  const saveShown = async (action = '', busy = ''): Promise<boolean> => {
    const controls = shown().section.querySelectorAll<HTMLInputElement>('input, select, textarea');
    const invalid = [...controls].find((control) => !control.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      return false;
    }
    form.inert = true;
    issue.textContent = busy;
    try {
      await shown().view.save(action);
      issue.textContent = '';
      rebuild();
      return true;
    } catch (error) {
      issue.textContent = reasonOf(error);
      return false;
    } finally {
      form.inert = false;
      refresh();
    }
  };

  /** Goes on, unless there are changes that the user neither saves nor discards. */
  const leave = async (then: () => void): Promise<void> => {
    if (form.inert || dialog.querySelector('.settings-confirm')) return;
    const count = shown().view.changes();
    if (count > 0) {
      const answer = await askToSave(
        dialog,
        `Save the ${changeCount(count)} in ${shown().label}?`,
        `Save ${changeCount(count)}`,
      );
      if (answer === 'stay') return;
      if (answer === 'discard') rebuild();
      else if (!(await saveShown())) return;
    }
    then();
    refresh();
  };
  const close = (): void => dialog.close();

  // Every way of editing ends in one of these.
  for (const type of ['input', 'change', 'click', 'drop']) form.addEventListener(type, refresh);
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.defaultPrevented) {
      e.preventDefault();
      // In a color picker it only closes the picker.
      if (!save.disabled && !e.target.closest('[popover]')) void saveShown();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const { submitter } = e;
    void saveShown(
      submitter?.getAttribute('value') ?? '',
      submitter?.getAttribute('data-busy') ?? '',
    );
  });
  // Escape is taken as a key press, because a browser does not let it be refused twice in a row.
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    // A window that was opened over this one closes by itself.
    if (document.querySelector('.asset-picker[open]')) return;
    if (dialog.querySelector(':popover-open')) return; // so does a color picker
    // It empties a search field first.
    const { target } = e;
    if (target instanceof HTMLInputElement && target.type === 'search' && target.value) return;
    e.preventDefault();
    void leave(close);
  };
  window.addEventListener('keydown', escape);
  dialog.addEventListener('close', () => window.removeEventListener('keydown', escape));
  dialog.addEventListener('cancel', (e) => {
    if (e.target !== dialog) return;
    e.preventDefault();
    void leave(close);
  });

  show(0);
  parts.open();
}

/** Asks over a dialog what to do with its unsaved changes. Escape keeps editing. */
export function askToSave(
  parent: HTMLElement,
  message: string,
  saveLabel: string,
): Promise<'save' | 'discard' | 'stay'> {
  const choices = { discard: 'Discard', stay: 'Keep editing', save: saveLabel };
  return ask(parent, 'Unsaved changes', message, choices, {
    primary: 'save',
    focused: 'save',
    escape: 'stay',
  });
}

/** Asks over a dialog whether to do something that cannot be undone. Escape does not do it. */
export async function askToConfirm(
  parent: HTMLElement,
  title: string,
  message: string,
  action: string,
): Promise<boolean> {
  const answer = await ask(
    parent,
    title,
    message,
    { cancel: 'Cancel', confirm: action },
    { primary: 'confirm', focused: 'cancel', escape: 'cancel' },
  );
  return answer === 'confirm';
}

/** @param choices The text of a button for each answer, in their order. */
function ask<T extends string>(
  parent: HTMLElement,
  title: string,
  message: string,
  choices: Record<T, string>,
  { primary, focused, escape }: { primary: T; focused: T; escape: T },
): Promise<T> {
  return new Promise((resolve) => {
    const answer = (value: T): void => {
      question.close();
      question.remove();
      resolve(value);
    };
    const buttons = (Object.keys(choices) as T[]).map((value) => {
      const control = button(choices[value], () => answer(value));
      if (value === primary) control.className = 'primary';
      control.autofocus = value === focused;
      return control;
    });
    const question = h(
      'dialog',
      { class: 'settings-confirm', attrs: { 'aria-label': title } },
      h('h2', { text: title }),
      h('p', { text: message }),
      h('footer', {}, ...buttons),
      closeButton(() => answer(escape)),
    );
    question.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      answer(escape);
    });
    question.addEventListener('cancel', (e) => {
      e.preventDefault();
      answer(escape);
    });
    parent.append(question);
    question.showModal();
  });
}

/**
 * The X in the top right corner that every dialog has. Goes last into the dialog itself, so that
 * the first control of the content gets the focus when it opens.
 */
export function closeButton(close: () => void): HTMLButtonElement {
  const control = h(
    'button',
    {
      class: 'dialog-close',
      title: 'Close (Esc)',
      attrs: { type: 'button', 'aria-label': 'Close' },
    },
    icon('close'),
  );
  control.addEventListener('click', close);
  return control;
}

export function button(text: string, action: () => void): HTMLButtonElement {
  const control = h('button', { text, attrs: { type: 'button' } });
  control.addEventListener('click', action);
  return control;
}

export function field(name: string, control: HTMLElement): HTMLElement {
  return h('label', {}, h('span', { text: name }), control);
}

export function check(name: string, value: boolean, update: (value: boolean) => void): HTMLElement {
  const input = h('input', { attrs: { type: 'checkbox' } });
  input.checked = value;
  input.addEventListener('change', () => update(input.checked));
  return field(name, input);
}

/** A field and a button that adds something by the name typed into it. */
export function addName(
  label: string,
  taken: (name: string) => boolean,
  add: (name: string) => void,
  text = 'Add',
): HTMLElement {
  const input = h('input', { attrs: { 'aria-label': label, placeholder: label } });
  const create = button(text, () => {
    const name = input.value.trim();
    if (!name || taken(name)) {
      input.setCustomValidity('Choose a unique, non-empty name.');
      input.reportValidity();
      return;
    }
    input.setCustomValidity('');
    input.value = '';
    add(name);
  });
  input.addEventListener('input', () =>
    input.setCustomValidity(input.value ? `Click ${text} to include this name.` : ''),
  );
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      create.click();
    }
  });
  return h('div', { class: 'game-row' }, input, create);
}

export function choice<T extends string>(
  name: string,
  value: T,
  options: Record<T, string>,
  update: (value: T) => void,
): HTMLElement {
  const select = h('select');
  for (const key of Object.keys(options) as T[]) select.add(new Option(options[key], key));
  select.value = value;
  select.addEventListener('change', () => update(select.value as T));
  return field(name, select);
}
