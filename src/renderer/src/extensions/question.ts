import { h } from '../ui/dom';
import { button } from '../ui/settings-dialog';

/** Asks something in a dialog that looks like those of Easel. */
export function askQuestion(
  question: string,
  { detail = '', accept = 'OK' }: { detail?: string; accept?: string } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    const agree = button(accept, () => dialog.close('yes'));
    agree.className = 'primary';
    // The first of its classes also keeps shortcuts of the editor from running behind it.
    const dialog = h(
      'dialog',
      { class: 'game-settings package-question', attrs: { 'aria-label': question } },
      h('strong', { text: question }),
      detail !== '' && h('p', { text: detail }),
      h(
        'div',
        { class: 'package-buttons' },
        button('Cancel', () => dialog.close()),
        agree,
      ),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    });
    document.body.append(dialog);
    dialog.showModal();
    agree.focus();
  });
}
