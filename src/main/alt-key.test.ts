import { describe, expect, it } from 'vitest';
import { isBareAltKey } from './alt-key';

describe('isBareAltKey', () => {
  it('swallows Alt down and up only while suppressed', () => {
    expect(isBareAltKey({ type: 'keyDown', key: 'Alt' }, true)).toBe(true);
    expect(isBareAltKey({ type: 'keyUp', key: 'Alt' }, true)).toBe(true);
    expect(isBareAltKey({ type: 'keyUp', key: 'Alt' }, false)).toBe(false);
  });

  it('lets other keys through', () => {
    expect(isBareAltKey({ type: 'keyDown', key: 'w' }, true)).toBe(false);
    expect(isBareAltKey({ type: 'keyDown', key: 'Control' }, true)).toBe(false);
  });
});
