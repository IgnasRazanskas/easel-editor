import { h } from './dom';
import { reasonOf } from './reason-of';

export function settingsDialog(
  name: string,
  tabs: Record<string, HTMLElement[]>,
  submitText: string,
  submit: (action: string) => void | Promise<void>,
): void {
  const title = h('h2', { text: name });
  const nav = h('nav');
  const pages = h('div', { class: 'game-pages' });
  function page(name: string, ...children: HTMLElement[]): void {
    const section = h('section', {}, h('h3', { text: name }), ...children);
    const tab = button(name, () => {
      for (const child of pages.children) child.toggleAttribute('hidden', child !== section);
      for (const child of nav.children) child.setAttribute('aria-pressed', String(child === tab));
    });
    nav.append(tab);
    pages.append(section);
  }
  for (const [label, fields] of Object.entries(tabs)) page(label, ...fields);
  nav.querySelector('button')?.click();

  const issue = h('span', { attrs: { role: 'alert' } });
  const save = h('button', { text: submitText, attrs: { type: 'submit' } });
  const cancel = button('Cancel', () => dialog.close());
  const form = h('form', {}, title, nav, pages, h('footer', {}, issue, cancel, save));
  const dialog = h('dialog', { class: 'game-settings', attrs: { 'aria-label': name } }, form);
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
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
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
