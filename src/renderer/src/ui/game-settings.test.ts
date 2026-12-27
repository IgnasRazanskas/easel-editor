// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameSettings, type GameSettings } from '../../../shared/game-settings';
import { Editor } from '../core/editor';
import type { ProjectLibrary } from '../core/project-library';
import { openGameSettings } from './game-settings';

let library: ProjectLibrary;
/** What was written to the settings file, the latest last. */
let written: GameSettings[];
let fail: boolean;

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
  const editor = new Editor();
  library = editor.library;
  library.setGame(gameSettings());
  written = [];
  fail = false;
  openGameSettings(editor, {
    writeProjectFile: ({ contents }) => {
      if (fail) return Promise.reject(new Error('The disk is full.'));
      written.push(JSON.parse(contents) as GameSettings);
      return Promise.resolve();
    },
  });
});

afterEach(() => {
  document.querySelector<HTMLDialogElement>('dialog.game-settings')?.close();
  document.body.replaceChildren();
});

const dialog = (): HTMLDialogElement | null => document.querySelector('dialog.game-settings');
const question = (): HTMLElement | null => document.querySelector('.settings-confirm');
const saveButton = (): HTMLButtonElement => dialog()!.querySelector('button[type="submit"]')!;
const marked = (): (string | null)[] =>
  [...document.querySelectorAll('.changed')].map((element) => element.textContent);
const shownTab = (): string | null =>
  dialog()!.querySelector('nav [aria-pressed="true"]')!.textContent;

function click(text: string, within: Element = dialog()!): void {
  const found = [...within.querySelectorAll('button')].find(
    (b) => (b.ariaLabel ?? b.textContent) === text,
  );
  if (!found) throw new Error(`No button "${text}"`);
  found.click();
}

function control<T extends HTMLElement = HTMLInputElement>(label: string, type = 'input'): T {
  const found = [...dialog()!.querySelectorAll('label')].find(
    (element) => element.firstElementChild?.textContent === label,
  );
  if (!found) throw new Error(`No field "${label}"`);
  return found.querySelector<T>(type)!;
}

function type(label: string, value: string): void {
  const input = control(label);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A key press that can be refused, like a real one. */
function press(key: string, on: Element | null): void {
  on?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function addByName(label: string, value: string): void {
  const input = dialog()!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  input.value = value;
  press('Enter', input);
}

describe('Game Settings', () => {
  it('marks changed fields and says on Save how many there are', () => {
    expect(saveButton().textContent).toBe('Save');
    expect(saveButton().disabled).toBe(true);
    type('Width', '640');
    expect(saveButton().textContent).toBe('Save 1 change');
    control('Keyboard').click();
    expect(saveButton().textContent).toBe('Save 2 changes');
    expect(marked()).toEqual(['Width', 'Keyboard']);
    type('Width', '1280');
    control('Keyboard').click();
    expect(saveButton().disabled).toBe(true);
    expect(marked()).toEqual([]);
  });

  it('saves the tab that is shown and stays open', async () => {
    type('Width', '640');
    click('Save 1 change');
    await vi.waitFor(() => expect(saveButton().textContent).toBe('Save'));
    expect(written).toHaveLength(1);
    expect(written[0]!.width).toBe(640);
    expect(library.game.width).toBe(640);
    expect(marked()).toEqual([]);
    expect(dialog()).not.toBeNull();
  });

  it('saves how many steps physics takes', async () => {
    click('Physics');
    const rate = control<HTMLSelectElement>('Tick rate', 'select');
    expect([...rate.options].map(({ value }) => value)).toEqual(['30', '60']);
    expect(rate.value).toBe('60');
    rate.value = '30';
    rate.dispatchEvent(new Event('change', { bubbles: true }));
    expect(marked()).toEqual(['Tick rate']);
    click('Save 1 change');
    await vi.waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]!.tickRate).toBe(30);
  });

  it('writes only the settings of its tab over what is saved by then', async () => {
    library.setGame({ ...library.game, preload: ['data.json'] });
    type('Width', '640');
    click('Save 1 change');
    await vi.waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toMatchObject({ width: 640, preload: ['data.json'] });
  });

  it('asks before leaving a tab with changes, and can save, discard or stay', async () => {
    type('Width', '640');
    click('Loading');
    expect(question()!.textContent).toContain('Save the 1 change in Display & Input?');
    click('Keep editing', question()!);
    await vi.waitFor(() => expect(question()).toBeNull());
    expect(shownTab()).toBe('Display & Input');
    expect(control('Width').value).toBe('640');

    click('Loading');
    click('Discard', question()!);
    await vi.waitFor(() => expect(shownTab()).toBe('Loading'));
    expect(written).toEqual([]);
    click('Display & Input');
    expect(question()).toBeNull();
    expect(control('Width').value).toBe('1280');

    type('Height', '600');
    click('Loading');
    click('Save 1 change', question()!);
    await vi.waitFor(() => expect(shownTab()).toBe('Loading'));
    expect(written[0]!.height).toBe(600);
  });

  it('asks before closing with changes, also on Escape', async () => {
    type('Width', '640');
    press('Escape', document.activeElement);
    expect(question()).not.toBeNull();
    click('Keep editing', question()!);
    await vi.waitFor(() => expect(question()).toBeNull());
    click('Close');
    click('Discard', question()!);
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(written).toEqual([]);
  });

  it('closes without asking when nothing changed', () => {
    click('Close');
    expect(dialog()).toBeNull();
  });

  it('stays open with the changes when saving fails or a value is invalid', async () => {
    fail = true;
    type('Width', '640');
    click('Close');
    click('Save 1 change', question()!);
    await vi.waitFor(() =>
      expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe('The disk is full.'),
    );
    expect(saveButton().textContent).toBe('Save 1 change');

    fail = false;
    type('Width', '0');
    click('Save 1 change');
    await Promise.resolve();
    expect(written).toEqual([]);
    expect(dialog()).not.toBeNull();
  });

  it('keeps import map text that is not valid yet as a change', () => {
    click('Scripts');
    const map = dialog()!.querySelector('textarea')!;
    map.value = '{';
    map.dispatchEvent(new Event('input', { bubbles: true }));
    expect(saveButton().textContent).toBe('Save 1 change');
    expect(marked()).toEqual(['Import map']);
  });

  it.each([
    ['App Icon', 'Choose app icon'],
    ['Loading', 'Choose loading image'],
  ])('chooses the image of %s in the asset window', async (tab, title) => {
    click(tab);
    const image = (): HTMLButtonElement =>
      dialog()!.querySelector('section:not([hidden]) .object-field')!;
    const picker = (): HTMLDialogElement | null => document.querySelector('.asset-picker');
    expect(image().getAttribute('aria-label')).toBe('Image: None');
    image().click();
    expect(picker()!.getAttribute('aria-label')).toBe(title);

    // Escape is left to the window on top.
    press('Escape', picker());
    expect(dialog()).not.toBeNull();
    click('Close', picker()!);
    await vi.waitFor(() => expect(picker()).toBeNull());
    expect(saveButton().disabled).toBe(true);
  });

  it('marks and counts render layers and batch groups', () => {
    click('Render Layers');
    addByName('Layer name', 'Effects');
    expect(saveButton().textContent).toBe('Save 1 change');
    expect(marked()).toEqual(['Effects']);
    click('Batch Groups');
    click('Discard', question()!);
  });

  it('marks a new batch group, then the fields that change in a saved one', async () => {
    click('Batch Groups');
    addByName('Batch group name', 'Trees');
    expect(marked()).toEqual(['Trees']);
    click('Save 1 change');
    await vi.waitFor(() => expect(saveButton().textContent).toBe('Save'));

    control('Dynamic').click();
    type('Max size', '20');
    expect(saveButton().textContent).toBe('Save 2 changes');
    expect(marked()).toEqual(['Dynamic', 'Max size']);
    click('Remove');
    expect(saveButton().textContent).toBe('Save 1 change');
    expect(marked()).toEqual(['Removed: Trees']);
  });
});
