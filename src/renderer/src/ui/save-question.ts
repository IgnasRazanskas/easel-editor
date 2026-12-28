import { h } from './dom';
import { button, closeButton } from './settings-dialog';

/** What to do with unsaved changes before something else opens. */
export type SaveChoice = 'save' | 'discard' | 'cancel';

let isAsking = false;

/**
 * Asks what to do with the unsaved changes of a scene or prefab. Escape and the X cancel.
 * @param name What {@link kind} is called.
 */
export function askToSaveChanges(name: string, kind: 'scene' | 'prefab'): Promise<SaveChoice> {
  if (isAsking) return Promise.resolve('cancel'); // the first question is still there
  isAsking = true;
  const title = `Save changes to ${name}?`;
  return new Promise((resolve) => {
    let choice: SaveChoice = 'cancel';
    const answer = (text: string, value: SaveChoice): HTMLButtonElement =>
      button(text, () => {
        choice = value;
        dialog.close();
      });
    const discard = answer("Don't Save", 'discard');
    discard.className = 'apart';
    const save = answer('Save', 'save');
    save.className = 'primary';
    // The first of its classes also keeps shortcuts of the editor from running behind it.
    const dialog = h(
      'dialog',
      { class: 'game-settings save-question', attrs: { 'aria-label': title } },
      h('h2', { text: title }),
      h('p', { text: `The ${kind} has changes that are not saved.` }),
      h('footer', {}, discard, answer('Cancel', 'cancel'), save),
      closeButton(() => dialog.close()),
    );
    dialog.addEventListener('close', () => {
      isAsking = false;
      dialog.remove();
      resolve(choice);
    });
    document.body.append(dialog);
    dialog.showModal();
    save.focus();
  });
}
