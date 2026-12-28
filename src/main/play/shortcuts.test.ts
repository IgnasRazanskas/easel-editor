import { describe, expect, it } from 'vitest';
import { gameShortcut, type ShortcutInput } from './shortcuts';

function press(key: string, modifiers: Partial<ShortcutInput> = {}): ShortcutInput {
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key;
  return {
    type: 'keyDown',
    key,
    code,
    control: false,
    shift: false,
    alt: false,
    meta: false,
    ...modifiers,
  };
}

const CTRL_SHIFT = { control: true, shift: true };

describe('gameShortcut', () => {
  it('has the function keys of a browser', () => {
    expect(gameShortcut(press('F5'), 'win32')).toBe('reload');
    expect(gameShortcut(press('F11'), 'win32')).toBe('fullScreen');
    expect(gameShortcut(press('F12'), 'darwin')).toBe('devTools');
  });

  it('opens the developer tools with Ctrl+Shift+I, J or C', () => {
    for (const key of ['I', 'J', 'C']) {
      expect(gameShortcut(press(key, CTRL_SHIFT), 'win32')).toBe('devTools');
      expect(gameShortcut(press(key, CTRL_SHIFT), 'linux')).toBe('devTools');
    }
  });

  it('uses Cmd+Option on a Mac', () => {
    // With Option held, a Mac reports another character, so the physical key counts.
    const input = { ...press('I', { meta: true, alt: true }), key: 'ˆ' };
    expect(gameShortcut(input, 'darwin')).toBe('devTools');
    expect(gameShortcut(press('I', CTRL_SHIFT), 'darwin')).toBeNull();
  });

  it('puts the window back with Ctrl+R', () => {
    expect(gameShortcut(press('r', { control: true }), 'win32')).toBe('resetWindow');
    expect(gameShortcut(press('r', { meta: true }), 'darwin')).toBe('resetWindow');
    expect(gameShortcut(press('r'), 'win32')).toBeNull();
    expect(gameShortcut(press('R', CTRL_SHIFT), 'win32')).toBeNull();
  });

  it('leaves other keys to the game', () => {
    expect(gameShortcut(press('I', { control: true }), 'win32')).toBeNull();
    expect(gameShortcut(press('I', { shift: true }), 'win32')).toBeNull();
    expect(gameShortcut(press('I', { ...CTRL_SHIFT, alt: true }), 'win32')).toBeNull();
    expect(gameShortcut(press('K', CTRL_SHIFT), 'win32')).toBeNull();
    expect(gameShortcut(press('w'), 'win32')).toBeNull();
    expect(gameShortcut({ ...press('F12'), type: 'keyUp' }, 'win32')).toBeNull();
  });
});
