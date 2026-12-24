import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { belowPublic } from './paths';

it('says how a game finds a file', () => {
  const root = resolve('game');
  const file = join(root, 'public', 'scenes', 'Main.scene.json');
  expect(belowPublic(root, file)).toBe('scenes/Main.scene.json');
  expect(belowPublic(root, join(root, 'Main.scene.json'))).toBeNull();
  expect(belowPublic(root, join(root, 'public-old', 'Main.scene.json'))).toBeNull();
});
