import { h } from './dom';
import { reasonOf } from './reason-of';

/** The parts that all settings dialogs have. Nothing is shown until it is opened. */
function frame(name: string, submitText: string, cancelText: string, cancel: () => void) {
  const nav = h('nav');
  const pages = h('div', { class: 'game-pages' });
  const issue = h('span', { attrs: { role: 'alert' } });
  const save = h('button', { text: submitText, attrs: { type: 'submit' } });
  const footer = h('footer', {}, issue, button(cancelText, cancel), save);
  const form = h('form', {}, h('h2', { text: name }), nav, pages, footer);
  const dialog = h('dialog', { class: 'game-settings', attrs: { 'aria-label': name } }, form);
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
  fields: HTMLElement[],
  select: () => void,
): HTMLElement {
  const section = h('section', {}, h('h3', { text: name }), ...fields);
  nav.append(button(name, select));
  pages.append(section);
  return section;
}

function showPage({ nav, pages }: { nav: HTMLElement; pages: HTMLElement }, index: number): void {
  [...pages.children].forEach((page, i) => page.toggleAttribute('hidden', i !== index));
  [...nav.children].forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === index)));
}

/** A dialog where one action takes over all tabs at once, and Cancel drops all of them. */
export function settingsDialog(
  name: string,
  tabs: Record<string, HTMLElement[]>,
  submitText: string,
  submit: (action: string) => void | Promise<void>,
): void {
  const parts = frame(name, submitText, 'Cancel', () => dialog.close());
  const { dialog, form, nav, pages, issue, save } = parts;
  Object.entries(tabs).forEach(([label, fields], i) =>
    addPage(parts, label, fields, () => showPage(parts, i)),
  );
  showPage(parts, 0);
  form.addEventListener(
    'invalid',
    (e) => {
      if (!(e.target instanceof Element)) return;
      const index = [...pages.children].findIndex((section) => section.contains(e.target as Node));
      nav.querySelectorAll('button')[index]?.click();
    },
    true,
  );
  // Enter in an input always uses the footer action, even with other actions inside tabs.
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.defaultPrevented) {
      e.preventDefault();
      form.requestSubmit(save);
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    form.inert = true;
    const button = e.submitter;
    const action = button?.getAttribute('value') ?? '';
    issue.textContent = button?.getAttribute('data-busy') ?? '';
    void Promise.resolve()
      .then(() => submit(action))
      .then(
        () => {
          dialog.close();
        },
        (error: unknown) => {
          form.inert = false;
          issue.textContent = reasonOf(error);
        },
      );
  });
  dialog.addEventListener('cancel', (e) => {
    if (form.inert) e.preventDefault();
  });
  parts.open();
}

/** A tab that is saved on its own. */
export interface SettingsTab {
  fields: HTMLElement[];
  /** Marks what differs from what is saved, and says how many changes that is. */
  changes(): number;
  save(): Promise<void>;
  /** Whether what is saved changed since the tab was built. */
  isOutdated(): boolean;
}

const changeCount = (count: number): string => (count === 1 ? '1 change' : `${count} changes`);

/**
 * A dialog where each tab is saved on its own. Leaving a tab or closing the dialog with unsaved
 * changes asks what to do with them.
 * @param tabs Build the tabs from what is saved, at first and again to discard changes.
 */
export function savedTabsDialog(name: string, tabs: Record<string, () => SettingsTab>): void {
  const parts = frame(name, 'Save', 'Close', () => void leave(close));
  const { dialog, form, nav, issue, save } = parts;
  // Only the tab that is shown gets validated, when it is saved.
  form.noValidate = true;
  let current = 0;

  const pages = Object.entries(tabs).map(([label, build], i) => {
    const view = build();
    const section = addPage(parts, label, view.fields, () => {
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
  const saveShown = async (): Promise<boolean> => {
    const controls = shown().section.querySelectorAll<HTMLInputElement>('input, select, textarea');
    const invalid = [...controls].find((control) => !control.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      return false;
    }
    form.inert = true;
    issue.textContent = '';
    try {
      await shown().view.save();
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
      const answer = await askToSave(dialog, shown().label, count);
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
      if (!save.disabled) void saveShown();
    }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void saveShown();
  });
  // Escape is taken as a key press, because a browser does not let it be refused twice in a row.
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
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

function askToSave(
  parent: HTMLElement,
  tab: string,
  count: number,
): Promise<'save' | 'discard' | 'stay'> {
  return new Promise((resolve) => {
    const answer = (value: 'save' | 'discard' | 'stay'): void => {
      question.close();
      question.remove();
      resolve(value);
    };
    const save = button(`Save ${changeCount(count)}`, () => answer('save'));
    save.className = 'primary';
    save.autofocus = true;
    const question = h(
      'dialog',
      { class: 'settings-confirm', attrs: { 'aria-label': 'Unsaved changes' } },
      h('h2', { text: 'Unsaved changes' }),
      h('p', { text: `Save the ${changeCount(count)} in ${tab}?` }),
      h(
        'footer',
        {},
        button('Discard', () => answer('discard')),
        button('Keep editing', () => answer('stay')),
        save,
      ),
    );
    question.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      answer('stay');
    });
    question.addEventListener('cancel', (e) => {
      e.preventDefault();
      answer('stay');
    });
    parent.append(question);
    question.showModal();
  });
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
