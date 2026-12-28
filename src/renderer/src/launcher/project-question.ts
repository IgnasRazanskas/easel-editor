import { h } from '../ui/dom';
import '../ui/game-settings.css';
import { button, closeButton } from '../ui/settings-dialog';
import './project-question.css';

export interface ProjectQuestion {
  title: string;
  /** What the dialog says, above its buttons. */
  body: (Node | string)[];
  /** The button that agrees. */
  agree: HTMLButtonElement;
  /** What the button says while the action runs. */
  busy: string;
  /** Whether the user may agree now. */
  isReady?: () => boolean;
  /** Called when the action starts. */
  onStart?: () => void;
  /** What has the focus first. The button that agrees if it is left out. */
  focus?: HTMLElement;
}

/**
 * Asks before something is done with the files of a project.
 * @param action Does it. The dialog stays until that is done, as many files take a while.
 */
export function askAboutProject(
  { title, body, agree, busy, isReady = () => true, onStart, focus = agree }: ProjectQuestion,
  action: () => Promise<void>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let isBusy = false;
    const close = (): void => {
      if (!isBusy) dialog.close();
    };
    const cancel = button('Cancel', close);
    agree.type = 'submit';
    const form = h(
      'form',
      {},
      h('h2', { text: title }),
      h('div', { class: 'project-question-text' }, ...body),
      h('footer', {}, cancel, agree),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (isBusy || !isReady()) return;
      isBusy = true;
      for (const control of form.querySelectorAll('input, button')) {
        control.setAttribute('disabled', '');
      }
      agree.textContent = busy;
      onStart?.();
      void action()
        .catch(reject)
        .finally(() => dialog.close());
    });

    const dialog = h(
      'dialog',
      { class: 'game-settings project-question', attrs: { 'aria-label': title } },
      form,
      closeButton(close),
    );
    dialog.addEventListener('cancel', (event) => {
      if (isBusy) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve();
    });
    document.body.append(dialog);
    dialog.showModal();
    focus.focus();
  });
}
