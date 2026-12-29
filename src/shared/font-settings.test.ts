import { describe, expect, it } from 'vitest';
import {
  fontSettingsOf,
  fontSettingsToJson,
  moveFontSettings,
  parseFontSettings,
  pruneFontSettings,
  updateFontSettings,
} from './font-settings';

describe('font settings', () => {
  it('round-trip through the file, with the paths sorted', () => {
    const settings = {
      'b.ttf': { letterSpacing: 0.05, kerning: false },
      'a.ttf': { weight: -0.5, fallbacks: ['b.ttf', 'c.ttf'] },
    };
    const text = fontSettingsToJson(settings);
    const file = JSON.parse(text) as { fonts: object };
    expect(file).toMatchObject({ format: 'easel-font-settings', version: 1 });
    expect(Object.keys(file.fonts)).toEqual(['a.ttf', 'b.ttf']);
    expect(parseFontSettings(text)).toEqual(settings);
  });

  it('read what is valid and ignore the rest', () => {
    expect(parseFontSettings('not json')).toEqual({});
    const fonts = {
      'a.ttf': { letterSpacing: 3, lineSpacing: 0, weight: '1', kerning: 0, verticalOffset: 0.1 },
      'b.ttf': { fallbacks: ['b.ttf', 'c.png', 4, 'c.ttf', 'c.ttf'] },
      'c.ttf': { lineSpacing: 1, kerning: true, fallbacks: 'a.ttf' },
      'd.ttf': 4,
    };
    expect(parseFontSettings(JSON.stringify({ fonts }))).toEqual({
      'a.ttf': { verticalOffset: 0.1 },
      'b.ttf': { fallbacks: ['c.ttf'] },
    });
  });

  it('leave out what is the default', () => {
    const changed = updateFontSettings({}, ['a.ttf', 'b.ttf'], { weight: 1, kerning: true });
    expect(changed).toEqual({ 'a.ttf': { weight: 1 }, 'b.ttf': { weight: 1 } });
    expect(updateFontSettings(changed, ['a.ttf'], { weight: 0 })).toEqual({
      'b.ttf': { weight: 1 },
    });
    expect(fontSettingsOf(changed, 'a.ttf')).toMatchObject({ weight: 1, lineSpacing: 1 });
  });

  it('follow moved files and forget deleted ones, also as fallbacks', () => {
    const settings = { 'a.ttf': { fallbacks: ['b.ttf', 'c.ttf'] }, 'b.ttf': { weight: 1 } };
    const moved = moveFontSettings(settings, new Map([['b.ttf', 'new/b.ttf']]));
    expect(moved).toEqual({
      'a.ttf': { fallbacks: ['new/b.ttf', 'c.ttf'] },
      'new/b.ttf': { weight: 1 },
    });
    expect(pruneFontSettings(moved, (path) => path !== 'new/b.ttf')).toEqual({
      'a.ttf': { fallbacks: ['c.ttf'] },
    });
    expect(pruneFontSettings(moved, (path) => path === 'a.ttf')).toEqual({});
  });
});
