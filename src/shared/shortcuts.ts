/** Keys to press together. */
export interface Shortcut {
  /** Of `KeyboardEvent`, so letters are where they are on an English keyboard. */
  code: string;
  /** Ctrl, or Cmd on macOS. */
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

/** Keys that are not letters or digits, by their names in `KeyboardEvent.code`. */
const NAMED =
  /^(?:F(?:[1-9]|1\d|2[0-4])|Enter|Tab|Backspace|Delete|Insert|Home|End|Page(?:Up|Down)|Arrow(?:Up|Down|Left|Right))$/;

/** Reads keys such as `B`, `Shift+B` or `Ctrl+Alt+F5`. Throws if they are written another way. */
export function parseShortcut(text: string): Shortcut {
  const parts = text.split('+').map((part) => part.trim());
  const key = parts.pop() ?? '';
  let code = NAMED.test(key) ? key : null;
  if (/^[a-z]$/i.test(key)) code = `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) code = `Digit${key}`;
  const modifiers = parts.map((part) => part.toLowerCase());
  if (code === null || !modifiers.every((part) => ['ctrl', 'shift', 'alt'].includes(part))) {
    throw new Error(`"${text}" is not a shortcut. Write it like B, Shift+B or Ctrl+Alt+F5.`);
  }
  return {
    code,
    ctrl: modifiers.includes('ctrl'),
    shift: modifiers.includes('shift'),
    alt: modifiers.includes('alt'),
  };
}

/** The keys that Easel uses itself, and those that the system's menu takes before a page does. */
const TAKEN = new Set(
  [
    'W, E, R, F, X, N, V, Delete, F2, F11, Shift+S',
    'Ctrl+A, Ctrl+C, Ctrl+D, Ctrl+M, Ctrl+N, Ctrl+O, Ctrl+P, Ctrl+Q, Ctrl+R, Ctrl+S, Ctrl+T',
    'Ctrl+V, Ctrl+W, Ctrl+X, Ctrl+Y, Ctrl+Z, Ctrl+0, Ctrl+Shift+B, Ctrl+Shift+C, Ctrl+Shift+G',
    'Ctrl+Shift+I, Ctrl+Shift+L, Ctrl+Shift+N, Ctrl+Shift+P, Ctrl+Shift+R, Ctrl+Shift+S',
    'Ctrl+Shift+Z, Alt+F4',
  ]
    .flatMap((line) => line.split(', '))
    .map((text) => acceleratorOf(parseShortcut(text))),
);

/** Whether Easel uses these keys for something else. */
export function isTaken(shortcut: Shortcut): boolean {
  return TAKEN.has(acceleratorOf(shortcut));
}

/** Whether these are the keys of an event, which is a `KeyboardEvent`. */
export function isPressed(
  { code, ctrl, shift, alt }: Shortcut,
  event: Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean> & { code: string },
): boolean {
  return (
    event.code === code &&
    (event.ctrlKey || event.metaKey) === ctrl &&
    event.shiftKey === shift &&
    event.altKey === alt
  );
}

/** The way that menus of the system write a shortcut. */
export function acceleratorOf({ code, ctrl, shift, alt }: Shortcut): string {
  const key = code.replace(/^(?:Key|Digit|Arrow)/, '');
  return [ctrl && 'CmdOrCtrl', shift && 'Shift', alt && 'Alt', key].filter(Boolean).join('+');
}
