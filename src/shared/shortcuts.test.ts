import { describe, expect, it } from 'vitest';
import { acceleratorOf, isPressed, isTaken, parseShortcut } from './shortcuts';

const event = (code: string, modifiers: object = {}): Parameters<typeof isPressed>[1] => ({
  code,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...modifiers,
});

describe('shortcuts', () => {
  it('reads keys with and without modifiers', () => {
    expect(parseShortcut('b')).toEqual({ code: 'KeyB', ctrl: false, shift: false, alt: false });
    expect(parseShortcut('ctrl + Shift+3')).toEqual({
      code: 'Digit3',
      ctrl: true,
      shift: true,
      alt: false,
    });
    expect(parseShortcut('Alt+ArrowUp').code).toBe('ArrowUp');
  });

  it.each(['', '+', 'Ctrl', 'Ctrl+', 'Super+B', 'F25', 'BB', 'Space'])('refuses "%s"', (text) => {
    expect(() => parseShortcut(text)).toThrow('is not a shortcut');
  });

  it('needs exactly its modifiers', () => {
    const shortcut = parseShortcut('Shift+B');
    expect(isPressed(shortcut, event('KeyB', { shiftKey: true }))).toBe(true);
    expect(isPressed(shortcut, event('KeyB'))).toBe(false);
    expect(isPressed(shortcut, event('KeyB', { shiftKey: true, altKey: true }))).toBe(false);
    expect(isPressed(parseShortcut('Ctrl+B'), event('KeyB', { metaKey: true }))).toBe(true);
  });

  it('knows the keys of Easel, however they are written', () => {
    expect(isTaken(parseShortcut('shift+ctrl+b'))).toBe(true);
    expect(isTaken(parseShortcut('w'))).toBe(true);
    expect(isTaken(parseShortcut('V'))).toBe(true);
    expect(isTaken(parseShortcut('Shift+B'))).toBe(false);
  });

  it('writes them for menus', () => {
    expect(acceleratorOf(parseShortcut('Ctrl+Shift+Alt+b'))).toBe('CmdOrCtrl+Shift+Alt+B');
    expect(acceleratorOf(parseShortcut('ArrowLeft'))).toBe('Left');
    expect(acceleratorOf(parseShortcut('F12'))).toBe('F12');
  });
});
