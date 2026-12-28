import type { ProjectInfo } from '../../../shared/project';
import { h } from '../ui/dom';
import { easelLoader } from '../ui/loading-note';
import { askAboutProject } from './project-question';

/**
 * Asks whether to move a project, once its new place is chosen.
 * @param to The path that its folder gets.
 * @param move Moves it.
 */
export function askToMoveProject(
  { name, path }: ProjectInfo,
  to: string,
  move: () => Promise<void>,
): Promise<void> {
  const question = [
    h('p', { text: 'Its folder moves with all the files in it, from:' }),
    h('p', { class: 'project-question-path', text: path }),
    h('p', { text: 'to:' }),
    h('p', { class: 'project-question-path', text: to }),
    h('p', {
      text:
        'Claude does not remember earlier chats after this, but you can still read them. What games ' +
        'saved in Play on this computer starts empty.',
    }),
  ];
  const progress = h(
    'div',
    { class: 'project-question-progress', attrs: { role: 'status' } },
    easelLoader(),
    h('p', {
      text: 'Moving to another drive can take minutes. Easel stays open until it is done.',
    }),
  );
  progress.hidden = true;
  const agree = h('button', { text: 'Move Project' });
  const onStart = (): void => {
    for (const element of question) element.hidden = true;
    progress.hidden = false;
  };
  return askAboutProject(
    { title: `Move "${name}"?`, body: [...question, progress], agree, busy: 'Moving…', onStart },
    move,
  );
}
