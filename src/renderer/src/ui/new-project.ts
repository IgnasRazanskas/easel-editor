import type { ProjectsBridge } from '../../../shared/ipc';
import {
  PROJECT_TEMPLATES,
  type NewProjectPackage,
  type NewProjectState,
  type ProjectTemplate,
} from '../../../shared/new-project';
import { h, svg } from './dom';
import './game-settings.css';
import { easelLoader } from './loading-note';
import './new-project.css';
import { button, closeButton } from './settings-dialog';

const PICTURES: Record<ProjectTemplate, string> = {
  basic: `<path d="M0 62 80 44l80 18v28H0z" fill="#3b4658"/>
    <path d="m80 20 24 11v26L80 68 56 57V31z" fill="#7fa9f5"/>
    <path d="m80 42 24-11v26L80 68z" fill="#4a72bd"/><path d="m80 42-24-11v26l24 11z" fill="#6189d6"/>`,
  'first-person': `<path d="M0 50h160v40H0z" fill="#648058"/><path d="M0 34h160v16H0z" fill="#a4a8b0"/>
    <path d="M26 42h24v24H26z" fill="#d98c47"/><path d="M50 42l8-4v22l-8 6z" fill="#8f5522"/>
    <path d="M108 40h36v14h-36z" fill="#c5c8ce"/><path d="M114 54h24v5h-24z" fill="#b1b5bc"/>
    <circle cx="80" cy="45" r="2.5" fill="#fff"/>`,
  empty: `<path d="M0 62h160M20 90l28-28M140 90l-28-28M80 90V62M0 74h160" stroke="#4a5568" fill="none"/>
    <circle cx="80" cy="34" r="9" fill="#f2cd6b"/>`,
};

let isOpening = false;

/** Opens the New Project screen over the page. Creating the project replaces the window. */
export async function openNewProject(projects: ProjectsBridge): Promise<void> {
  if (isOpening || document.querySelector('.new-project')) return;
  isOpening = true;
  try {
    show(projects, await projects.readNew());
  } finally {
    isOpening = false;
  }
}

function show(projects: ProjectsBridge, state: NewProjectState): void {
  let isBusy = false;
  const name = textInput('Name', state.name);
  const folder = textInput('Location', state.folder);
  const place = h('p', { class: 'new-project-place', attrs: { role: 'status' } });
  const create = h('button', { text: 'Create Project', attrs: { type: 'submit' } });
  const templates = templateChoice();
  const packages = state.packages.map(packageRow);

  // Only the answer to the last question counts.
  let question = 0;
  const check = async (): Promise<void> => {
    const asked = ++question;
    create.disabled = true;
    const { path, problem } = await projects.checkNew(name.value, folder.value);
    if (asked !== question) return;
    place.textContent = problem ?? `Makes the folder ${path}`;
    place.classList.toggle('problem', problem !== null);
    create.disabled = problem !== null;
  };
  name.addEventListener('input', () => void check());
  folder.addEventListener('input', () => void check());
  const browse = button('Browse…', () => {
    void projects.chooseNewFolder(folder.value).then((chosen) => {
      if (chosen === null) return;
      folder.value = chosen;
      void check();
    });
  });

  const close = (): void => {
    if (!isBusy) dialog.close();
  };
  const content = h(
    'div',
    { class: 'new-project-content' },
    templates.element,
    h('label', { class: 'new-project-field' }, h('span', { text: 'Name' }), name),
    h(
      'div',
      { class: 'new-project-field' },
      h('span', { text: 'Location' }),
      h('div', { class: 'new-project-location' }, folder, browse),
    ),
    place,
    packages.length > 0 &&
      h(
        'fieldset',
        { class: 'new-project-packages' },
        h('legend', { text: 'Packages' }),
        ...packages.map(({ element }) => element),
      ),
  );
  const progress = h(
    'div',
    { class: 'new-project-progress', attrs: { role: 'status' } },
    easelLoader(),
    h('p', { text: 'Creating the project…' }),
  );
  progress.hidden = true;
  const footer = h('footer', {}, versions(state), button('Cancel', close), create);
  const form = h('form', {}, h('h2', { text: 'New Project' }), content, progress, footer);
  const setBusy = (busy: boolean): void => {
    isBusy = busy;
    content.hidden = busy;
    progress.hidden = !busy;
    footer.inert = busy;
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (isBusy || create.disabled) return;
    setBusy(true);
    const chosen = packages.filter(({ input }) => input.checked).map(({ input }) => input.value);
    void projects
      .create({
        name: name.value,
        folder: folder.value,
        template: templates.value(),
        packages: chosen,
      })
      // The window is gone by now, unless it was cancelled or did not work, which Easel told.
      .finally(() => {
        setBusy(false);
        void check();
      });
  });

  const dialog = h(
    'dialog',
    { class: 'game-settings new-project', attrs: { 'aria-label': 'New Project' } },
    form,
    closeButton(close),
  );
  dialog.addEventListener('cancel', (event) => {
    if (isBusy) event.preventDefault();
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
  name.select();
  void check();
}

function textInput(label: string, value: string): HTMLInputElement {
  const attrs = { type: 'text', 'aria-label': label, autocomplete: 'off', spellcheck: 'false' };
  const input = h('input', { attrs });
  input.value = value;
  return input;
}

function templateChoice(): { element: HTMLElement; value: () => ProjectTemplate } {
  const inputs: HTMLInputElement[] = [];
  const cards = (Object.keys(PROJECT_TEMPLATES) as ProjectTemplate[]).map((id, i) => {
    const { title, description } = PROJECT_TEMPLATES[id];
    const input = h('input', { attrs: { type: 'radio', name: 'template', value: id } });
    input.checked = i === 0;
    inputs.push(input);
    return h(
      'label',
      { class: 'new-project-template' },
      input,
      svg(
        `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${PICTURES[id]}</svg>`,
      ),
      h('strong', { text: title }),
      h('span', { text: description }),
    );
  });
  const attrs = { role: 'radiogroup', 'aria-label': 'Template' };
  return {
    element: h('div', { class: 'new-project-templates', attrs }, ...cards),
    value: () => inputs.find((input) => input.checked)!.value as ProjectTemplate,
  };
}

function packageRow({ name, title, description }: NewProjectPackage): {
  element: HTMLElement;
  input: HTMLInputElement;
} {
  const input = h('input', { attrs: { type: 'checkbox', value: name } });
  const text = h(
    'span',
    {},
    h('strong', { text: title }),
    description && h('span', { text: description }),
  );
  return { element: h('label', {}, input, text), input };
}

/** Which Easel and PlayCanvas the project gets, and whether there is a newer one. */
function versions({ easel, engine, newer }: NewProjectState): HTMLElement {
  const element = h('span', { class: 'new-project-versions apart' });
  element.append(`Easel ${easel} · PlayCanvas ${engine}`);
  if (newer) {
    const attrs = { href: newer.downloads, target: '_blank', rel: 'noreferrer' };
    element.append(h('a', { text: `Download Easel ${newer.version}`, attrs }));
  }
  return element;
}
