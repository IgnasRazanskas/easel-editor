import { describe, expect, it } from 'vitest';
import { parseSprite, spriteToJson } from './sprites';

const frame = { name: 'star', rect: [0, 0, 8, 7] };
const file = { format: 'easel-sprite', version: 1, texture: 'icons.png', frames: [frame] };
describe('sprite files', () => {
  it('fills in the defaults and preserves the frame order on disk', () => {
    const data = parseSprite(JSON.stringify(file));
    expect(data).toEqual({
      texture: file.texture,
      mode: 'simple',
      pixelsPerUnit: 100,
      frames: [{ ...frame, pivot: [0.5, 0.5], border: [0, 0, 0, 0] }],
    });
    expect(parseSprite(spriteToJson(data))).toEqual(data);
  });
  it.each([
    { version: 2 },
    { texture: '../x.png' },
    { texture: 'x.sprite.json' },
    { frames: [] },
    { pixelsPerUnit: 0 },
    { mode: 'bad' },
    { frames: [frame, frame] },
    { frames: [{ ...frame, rect: [0, 0, -1, 8] }] },
    { frames: [{ ...frame, pivot: [0, 2] }] },
    { frames: [{ ...frame, border: [4, 0, 4, 0] }] },
  ])('rejects %j', (change) => {
    expect(() => parseSprite(JSON.stringify({ ...file, ...change }))).toThrow();
  });
});
