// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { openSceneSettings } from './scene-settings';

let editor: Editor;
const bake = vi.fn(() => Promise.resolve('lightmaps/new.lightmap.json'));

beforeAll(() => {
  // jsdom has the element, but not the methods that open and close it.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  editor = new Editor();
  bake.mockClear();
  openSceneSettings(editor, bake);
});

afterEach(() => {
  document.querySelector<HTMLDialogElement>('dialog.game-settings')?.close();
  document.body.replaceChildren();
});

const dialog = (): HTMLDialogElement => document.querySelector('dialog.game-settings')!;
const question = (): HTMLElement | null => document.querySelector('.settings-confirm');
const saveButton = (): HTMLButtonElement => dialog().querySelector('footer button[type="submit"]')!;
const marked = (): (string | null)[] =>
  [...document.querySelectorAll('.changed')].map((element) => element.textContent);

function click(text: string, within: Element = dialog()): void {
  const found = [...within.querySelectorAll('button')].find(
    (b) => (b.ariaLabel ?? b.textContent) === text,
  );
  if (!found) throw new Error(`No button "${text}"`);
  found.click();
}

function type(label: string, value: string): void {
  const found = [...dialog().querySelectorAll('label, .color-setting')].find(
    (element) => element.firstElementChild?.textContent === label,
  );
  if (!found) throw new Error(`No field "${label}"`);
  const input =
    found.querySelector<HTMLInputElement>('[aria-label="Hex"]') ?? found.querySelector('input')!;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Scene Settings', () => {
  it('marks and counts changed fields, and unmarks what is changed back', () => {
    expect(saveButton().disabled).toBe(true);
    type('Exposure', '2');
    type('Fog Color', '#ff0000');
    expect(saveButton().textContent).toBe('Save 2 changes');
    expect(marked()).toEqual(['Exposure', 'Fog Color']);
    type('Exposure', '1');
    type('Fog Color', '#000000');
    expect(saveButton().disabled).toBe(true);
    expect(marked()).toEqual([]);
  });

  it('has the color picker of the Inspector, where Enter does not save', async () => {
    const picker = dialog().querySelector('[aria-label="Fog Color color picker"]')!;
    const press = (element: Element, key: string): boolean =>
      element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    press(picker.querySelector('.color-plane')!, 'ArrowUp');
    expect(marked()).toEqual(['Fog Color']);
    press(picker.querySelector('.color-hue')!, 'Enter');
    expect(editor.scene.settings.fogColor).toEqual([0, 0, 0]);
    click('Save 1 change');
    await vi.waitFor(() => expect(saveButton().textContent).toBe('Save'));
    expect(editor.scene.settings.fogColor).toEqual([0.012, 0.012, 0.012]);
    editor.history.undo();
    expect(editor.scene.settings.fogColor).toEqual([0, 0, 0]);
  });

  it('saves the shown tab as one undoable change and stays open', async () => {
    type('Exposure', '2');
    click('Save 1 change');
    await vi.waitFor(() => expect(saveButton().textContent).toBe('Save'));
    expect(editor.scene.settings.exposure).toBe(2);
    expect(marked()).toEqual([]);
    expect(document.querySelector('dialog.game-settings')).not.toBeNull();
    editor.history.undo();
    expect(editor.scene.settings.exposure).toBe(1);
  });

  it('asks before leaving a tab or closing with changes', async () => {
    type('Exposure', '2');
    click('Physics');
    expect(question()!.textContent).toContain('Save the 1 change in Lighting?');
    click('Discard', question()!);
    await vi.waitFor(() => expect(question()).toBeNull());
    expect(editor.scene.settings.exposure).toBe(1);

    type('Gravity X', '5');
    expect(marked()).toEqual(['Gravity X']);
    click('Close');
    click('Keep editing', question()!);
    await vi.waitFor(() => expect(question()).toBeNull());
    click('Close');
    click('Save 1 change', question()!);
    await vi.waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(editor.scene.settings.gravity[0]).toBe(5);
  });

  it('bakes with the settings of the tab and saves them, also without changes', async () => {
    click('Baking');
    click('Bake Lightmaps');
    await vi.waitFor(() =>
      expect(editor.scene.settings.lightmap).toBe('lightmaps/new.lightmap.json'),
    );

    await vi.waitFor(() => expect(dialog().querySelector('form')!.inert).toBeFalsy());
    click('Clear Lightmaps');
    expect(saveButton().textContent).toBe('Save 1 change');
    type('Texels per Unit', '32');
    click('Bake Lightmaps');
    await vi.waitFor(() => expect(saveButton().textContent).toBe('Save'));
    expect(bake).toHaveBeenLastCalledWith(expect.objectContaining({ lightmapSizeMultiplier: 32 }));
    expect(editor.scene.settings.lightmapSizeMultiplier).toBe(32);
    expect(editor.scene.settings.lightmap).toBe('lightmaps/new.lightmap.json');
  });
});
