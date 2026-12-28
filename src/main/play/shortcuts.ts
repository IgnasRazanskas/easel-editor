/** The parts of Electron's `Input` the shortcuts of a game window look at. */
export interface ShortcutInput {
  type: string;
  key: string;
  /** The physical key, such as `KeyI`, which does not change with Shift or the keyboard layout. */
  code: string;
  control: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}

export type GameShortcut = 'reload' | 'fullScreen' | 'devTools' | 'resetWindow';

/** Letters that open the developer tools with Ctrl+Shift (Cmd+Option on a Mac) in a browser. */
const DEV_TOOLS_KEYS = new Set(['KeyI', 'KeyJ', 'KeyC']);

/**
 * The keys a game has in a browser too: `F5` starts over, `F11` is full screen, and `F12` or
 * Ctrl+Shift+I, J or C (Cmd+Option+I, J or C on a Mac) open the developer tools. Ctrl+R (Cmd+R)
 * puts the window back.
 */
export function gameShortcut(input: ShortcutInput, platform: string): GameShortcut | null {
  if (input.type !== 'keyDown') return null;
  if (input.key === 'F5') return 'reload';
  if (input.key === 'F11') return 'fullScreen';
  if (input.key === 'F12') return 'devTools';
  const { control, shift, alt, meta } = input;
  const isMac = platform === 'darwin';
  if (input.code === 'KeyR' && !shift && !alt) {
    return (isMac ? meta && !control : control && !meta) ? 'resetWindow' : null;
  }
  if (!DEV_TOOLS_KEYS.has(input.code)) return null;
  const isChord = isMac ? meta && alt && !control && !shift : control && shift && !alt && !meta;
  return isChord ? 'devTools' : null;
}
