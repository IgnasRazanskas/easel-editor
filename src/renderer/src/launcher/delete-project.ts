import type { ProjectInfo } from '../../../shared/project';
import { h } from '../ui/dom';
import { askAboutProject } from './project-question';

/**
 * Asks whether to delete a project with all its files. The user has to type its name first.
 * @param remove Deletes it.
 */
export function askToDeleteProject(
  { name, path }: ProjectInfo,
  remove: () => Promise<void>,
): Promise<void> {
  const input = h('input', { attrs: { type: 'text', spellcheck: 'false', autocomplete: 'off' } });
  const agree = h('button', { class: 'danger', text: 'Delete Project' });
  agree.disabled = true;
  const isReady = (): boolean => input.value.trim() === name.trim();
  input.addEventListener('input', () => (agree.disabled = !isReady()));
  const body = [
    h('p', {
      text: `This takes the project off the list and moves its folder, with all the files in it, to the ${trashName()}:`,
    }),
    h('p', { class: 'project-question-path', text: path }),
    h('label', {}, h('span', {}, 'Type ', h('strong', { text: name }), ' to confirm'), input),
  ];
  return askAboutProject(
    { title: `Delete "${name}"?`, body, agree, busy: 'Deleting…', isReady, focus: input },
    remove,
  );
}

function trashName(): string {
  return navigator.userAgent.includes('Windows') ? 'Recycle Bin' : 'Trash';
}
