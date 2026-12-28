// @vitest-environment jsdom
import { beforeAll, expect, it } from 'vitest';
import { askToSaveChanges } from './save-question';

// jsdom has no modal dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

const dialog = (): HTMLDialogElement => document.querySelector('dialog')!;

it.each([
  ['Save', 'save'],
  ["Don't Save", 'discard'],
  ['Cancel', 'cancel'],
  ['Close', 'cancel'],
])('answers with %s', async (text, choice) => {
  const answer = askToSaveChanges('Level', 'scene');
  expect(dialog().querySelector('h2')!.textContent).toBe('Save changes to Level?');
  // A command of the menu can ask again meanwhile, which changes nothing.
  expect(await askToSaveChanges('Level', 'scene')).toBe('cancel');
  expect(document.querySelectorAll('dialog')).toHaveLength(1);
  [...dialog().querySelectorAll('button')]
    .find((button) => (button.ariaLabel ?? button.textContent) === text)!
    .click();
  expect(await answer).toBe(choice);
  expect(document.querySelector('dialog')).toBeNull();
});
