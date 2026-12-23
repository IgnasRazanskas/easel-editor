// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { closeContextMenu, isMenuOpen } from './context-menu';
import { showObjectRadialMenu } from './object-actions';
import { directionOf, showRadialMenu } from './radial-menu';

let chosen: ReturnType<typeof vi.fn<(label: string) => void>>;

beforeEach(() => {
  chosen = vi.fn<(label: string) => void>();
});

afterEach(closeContextMenu);

/** Opens a menu in the middle of the window, with "Right" disabled. */
function open(): { x: number; y: number } {
  const x = window.innerWidth / 2;
  const y = window.innerHeight / 2;
  const items = ['Up', 'Up Right', 'Right', 'Down Right', 'Down'].map((label) => ({
    label,
    disabled: label === 'Right',
    action: () => chosen(label),
  }));
  showRadialMenu(x, y, 'Cube', items, 'KeyS');
  return { x, y };
}

function mouse(type: string, x: number, y: number): void {
  document
    .querySelector('.radial-menu')
    ?.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
}

const release = (): void => void window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyS' }));

describe('radial menu', () => {
  it('knows the eight directions', () => {
    expect(directionOf(0, -50)).toBe(0);
    expect(directionOf(50, 0)).toBe(2);
    expect(directionOf(-50, -50)).toBe(7);
    expect(directionOf(5, 5)).toBeNull();
  });

  it('chooses by a click anywhere in the direction of an item', () => {
    const { x, y } = open();
    mouse('click', x, y + 300);
    expect(chosen).toHaveBeenCalledWith('Down');
    expect(isMenuOpen()).toBe(false);
  });

  it('chooses by letting go of the key after pointing', () => {
    const { x, y } = open();
    release();
    expect(isMenuOpen()).toBe(true);
    mouse('pointermove', x, y - 60);
    release();
    expect(chosen).toHaveBeenCalledWith('Up');
    release();
    expect(chosen).toHaveBeenCalledTimes(1);
  });

  it('stays open towards a disabled item and closes from the middle', () => {
    const { x, y } = open();
    mouse('click', x + 200, y);
    expect(isMenuOpen()).toBe(true);
    mouse('click', x, y);
    expect(isMenuOpen()).toBe(false);
    expect(chosen).not.toHaveBeenCalled();
  });

  it('opens only with a selection, and acts on it', () => {
    const editor = new Editor();
    expect(showObjectRadialMenu(editor, null, 0, 0)).toBe(false);
    const object = editor.createEmpty();
    object.transform.setPosition([3, 3, 3]);
    expect(showObjectRadialMenu(editor, null, 0, 0)).toBe(true);
    const items = [...document.querySelectorAll<HTMLButtonElement>('.radial-item')];
    expect(items).toHaveLength(8);
    items.find((item) => item.textContent === 'Move to World Origin')?.click();
    expect(object.transform.position).toEqual([0, 0, 0]);
  });
});
