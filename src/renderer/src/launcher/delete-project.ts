import type { ProjectInfo } from '../../../shared/project';
import { h } from '../ui/dom';
import '../ui/game-settings.css';
import { button, closeButton } from '../ui/settings-dialog';
import './delete-project.css';

/**
 * Asks whether to delete a project with all its files. The user has to type its name first.
 * @param remove Deletes it. The dialog stays until that is done, as many files take a while.
 */
export function askToDeleteProject(
  { name, path }: ProjectInfo,
  remove: () => Promise<void>,
): Promise<void> {
  const title = `Delete "${name}"?`;
  const trash = trashName();
  return new Promise((resolve, reject) => {
    let isDeleting = false;
    const close = (): void => {
      if (!isDeleting) dialog.close();
    };
    const input = h('input', {
      attrs: { type: 'text', spellcheck: 'false', autocomplete: 'off' },
    });
    const agree = h('button', { class: 'danger', text: 'Delete Project' });
    agree.type = 'submit';
    agree.disabled = true;
    const cancel = button('Cancel', close);
    const isNameTyped = (): boolean => input.value.trim() === name.trim();
    input.addEventListener('input', () => (agree.disabled = !isNameTyped()));

    const form = h(
      'form',
      {},
      h('h2', { text: title }),
      h(
        'div',
        { class: 'delete-project-text' },
        h('p', {
          text: `This takes the project off the list and moves its folder, with all the files in it, to the ${trash}:`,
        }),
        h('p', { class: 'delete-project-path', text: path }),
        h('label', {}, h('span', {}, 'Type ', h('strong', { text: name }), ' to confirm'), input),
      ),
      h('footer', {}, cancel, agree),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (isDeleting || !isNameTyped()) return;
      isDeleting = true;
      for (const control of [input, cancel, agree]) control.disabled = true;
      agree.textContent = 'Deleting…';
      void remove()
        .catch(reject)
        .finally(() => dialog.close());
    });

    const dialog = h(
      'dialog',
      { class: 'game-settings delete-project', attrs: { 'aria-label': title } },
      form,
      closeButton(close),
    );
    dialog.addEventListener('cancel', (event) => {
      if (isDeleting) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    });
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
  });
}

function trashName(): string {
  return navigator.userAgent.includes('Windows') ? 'Recycle Bin' : 'Trash';
}
