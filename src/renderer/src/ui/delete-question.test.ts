// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import { askToDelete } from './delete-question';

// jsdom has no modal dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (value?: string) {
    this.open = false;
    if (value !== undefined) this.returnValue = value;
    this.dispatchEvent(new Event('close'));
  };
});

const dialog = (): HTMLDialogElement => document.querySelector('dialog')!;
const click = (text: string): void =>
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === text)!.click();

describe('askToDelete', () => {
  it('says that nothing uses it, and deletes only if asked to', async () => {
    const question = { fileCount: 1, trash: 'Trash' as const, users: [] };
    const cancelled = askToDelete(['textures/wood.png'], question);
    expect(dialog().querySelector('h2')!.textContent).toBe('Delete "wood.png"?');
    expect(dialog().textContent).toContain('Nothing in the project uses it.');
    click('Cancel');
    expect(await cancelled).toBe(false);

    const agreed = askToDelete(['textures/wood.png'], question);
    click('Move to Trash');
    expect(await agreed).toBe(true);
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('lists what uses the files by kind', () => {
    void askToDelete(['textures'], {
      fileCount: 2,
      trash: 'Recycle Bin',
      users: [
        { path: null, kind: 'scene', uses: ['textures/a.png'] },
        { path: 'src/scripts/fly.mjs', kind: 'script', uses: ['textures/a.png', 'textures/b.png'] },
      ],
    });
    const list = dialog().querySelector('.delete-users')!;
    expect([...list.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      'Scenes (1)',
      'Scripts and code (1)',
    ]);
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'The open scene, not saved yetuses a.png',
      'scripts/fly.mjsuses a.png, b.png',
    ]);
    click('Cancel');
  });

  it('says when the project could not be searched', () => {
    void askToDelete(['a.png', 'b.png'], { fileCount: 2, trash: 'Trash', users: null });
    expect(dialog().textContent).toContain('could not search the project for what uses them');
    click('Cancel');
  });
});
