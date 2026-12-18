import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEXTURE_SETTINGS,
  moveTextureSettings,
  parseTextureSettings,
  pruneTextureSettings,
  textureSettingsOf,
  textureSettingsToJson,
  updateTextureSettings,
} from './texture-settings';

describe('texture settings', () => {
  it('round-trip through the file, with the paths sorted', () => {
    const settings = {
      'b.png': { filter: 'nearest' as const, mipmaps: false },
      'a.png': { srgb: false },
    };
    const text = textureSettingsToJson(settings);
    const file = JSON.parse(text) as { textures: object };
    expect(file).toMatchObject({ format: 'easel-texture-settings', version: 1 });
    expect(Object.keys(file.textures)).toEqual(['a.png', 'b.png']);
    expect(parseTextureSettings(text)).toEqual(settings);
  });

  it('read what is valid and ignore the rest', () => {
    expect(parseTextureSettings('not json')).toEqual({});
    const textures = {
      'a.png': { filter: 'blurry', wrapU: 'clamp', anisotropy: 32, srgb: 'no' },
      'b.png': { filter: 'trilinear' },
      'c.png': 4,
    };
    expect(parseTextureSettings(JSON.stringify({ textures }))).toEqual({
      'a.png': { wrapU: 'clamp' },
    });
  });

  it('leave out what is the default', () => {
    const change = { wrapU: 'clamp', srgb: 'auto' } as const;
    const changed = updateTextureSettings({}, ['a.png', 'b.png'], change);
    expect(changed).toEqual({ 'a.png': { wrapU: 'clamp' }, 'b.png': { wrapU: 'clamp' } });
    expect(updateTextureSettings(changed, ['a.png'], { wrapU: 'repeat' })).toEqual({
      'b.png': { wrapU: 'clamp' },
    });
    expect(textureSettingsOf(changed, 'a.png').wrapU).toBe('clamp');
    expect(textureSettingsOf(undefined, 'a.png')).toEqual(DEFAULT_TEXTURE_SETTINGS);
  });

  it('follow moved files and forget deleted ones', () => {
    const settings = { 'old/a.png': { srgb: false }, 'b.png': { mipmaps: false } };
    const moved = moveTextureSettings(settings, new Map([['old/a.png', 'new/a.png']]));
    expect(moved).toEqual({ 'new/a.png': { srgb: false }, 'b.png': { mipmaps: false } });
    expect(Object.keys(pruneTextureSettings(moved, (path) => path === 'b.png'))).toEqual(['b.png']);
  });
});
