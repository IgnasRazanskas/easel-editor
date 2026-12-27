// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpriteData } from '../../../shared/sprites';
import { frame } from '../core/atlas';
import { Editor } from '../core/editor';
import { editSprite } from './sprite-editor';

const path = 'ui/buttons.sprite.json';
const sprite: SpriteData = {
  texture: 'ui/buttons.png',
  pixelsPerUnit: 100,
  mode: 'simple',
  frames: [frame('Frame 0', [0, 0, 16, 16])],
};

let editor: Editor;
const change = vi.fn<Editor['library']['sprites']['change']>();

beforeAll(() => {
  // jsdom has the element, but not the methods that open and close it.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});

beforeEach(() => {
  editor = new Editor();
  vi.spyOn(editor.library.sprites, 'get').mockReturnValue(sprite);
  change.mockReset();
  vi.spyOn(editor.library.sprites, 'change').mockImplementation(change);
  editSprite(editor, path);
  // jsdom loads no images, so the texture is said to have loaded.
  const apply = find('Apply');
  apply.disabled = false;
});

afterEach(() => {
  dialog()?.close();
  document.body.replaceChildren();
});

const dialog = (): HTMLDialogElement | null => document.querySelector('dialog.sprite-editor');
const question = (): HTMLElement | null => document.querySelector('.settings-confirm');

function find(text: string, within: Element = dialog()!): HTMLButtonElement {
  const found = [...within.querySelectorAll('button')].find(
    (b) => (b.ariaLabel ?? b.textContent) === text,
  );
  if (!found) throw new Error(`No button "${text}"`);
  return found;
}

function choose(mode: string): void {
  const select = dialog()!.querySelector('select')!;
  select.value = mode;
  select.dispatchEvent(new Event('change'));
}

const escape = (): boolean =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));

describe('Sprite Editor', () => {
  it('closes without asking when nothing differs', () => {
    choose('sliced');
    choose('simple');
    find('Close').click();
    expect(dialog()).toBeNull();
  });

  it('asks on Close and Escape, and can keep editing or discard', async () => {
    choose('sliced');
    find('Close').click();
    expect(question()!.textContent).toContain(`Save the changes to ${path}?`);
    find('Keep editing', question()!).click();
    await vi.waitFor(() => expect(question()).toBeNull());
    expect(dialog()).not.toBeNull();

    escape();
    find('Discard', question()!).click();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(change).not.toHaveBeenCalled();
  });

  it('stays open and says why when the changes cannot be saved', async () => {
    choose('sliced');
    find('Close').click();
    find('Save changes', question()!).click();
    // The image has no size in jsdom, so every frame is outside the texture.
    await vi.waitFor(() =>
      expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('beyond'),
    );
    expect(change).not.toHaveBeenCalled();
  });

  it('saves the changes and closes', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(64);
    vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(16);
    // jsdom cannot draw on a canvas; with no room for it, nothing is drawn.
    choose('sliced');
    find('Close').click();
    find('Save changes', question()!).click();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(change).toHaveBeenCalledWith(
      path,
      expect.objectContaining({ mode: 'sliced' }),
      editor.history,
    );
  });
});
