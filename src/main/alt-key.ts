/** The parts of Electron's `Input` this check needs. */
export interface KeyInput {
  type: string;
  key: string;
}

/**
 * True for the Alt key itself (down or up) while menu-bar activation is suppressed. Only the
 * bare key is swallowed: mouse events still report Alt as held, so Alt+drag keeps working.
 */
export function isBareAltKey(input: KeyInput, suppressed: boolean): boolean {
  return suppressed && (input.type === 'keyDown' || input.type === 'keyUp') && input.key === 'Alt';
}
