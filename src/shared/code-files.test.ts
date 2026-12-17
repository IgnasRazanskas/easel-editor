import { describe, expect, it } from 'vitest';
import { isCodeFile } from './code-files';

describe('isCodeFile', () => {
  it.each([
    'src/scripts/walk.mjs',
    'src/scripts/Hud.vue',
    'src/main.ts',
    'public/data/levels.json',
    'public/scenes/Main.scene.json',
    'public/prefabs/Enemy.prefab.json',
    'index.html',
    'src/style.css',
    'public/shaders/water.frag',
    'public/shaders/Water.WGSL',
    'public/notes.txt',
  ])('is true for %s', (path) => {
    expect(isCodeFile(path)).toBe(true);
  });

  it('is false for images, models, sounds and files without an extension', () => {
    const others = [
      'public/skin.png',
      'public/ship.glb',
      'public/theme.ogg',
      'Makefile',
      '.gitignore',
    ];
    for (const path of others) expect(isCodeFile(path)).toBe(false);
  });
});
