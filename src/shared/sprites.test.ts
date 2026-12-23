import { describe, expect, it } from 'vitest';
import { mapComponentReferences } from './scripts';
import { frameRef, parseSprite, spriteToJson } from './sprites';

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
  it('keeps the image that a frame was packed from', () => {
    const packed = { ...file, frames: [{ ...frame, source: 'ui/star.png' }] };
    const data = parseSprite(JSON.stringify(packed));
    expect(data.frames[0]?.source).toBe('ui/star.png');
    expect(parseSprite(spriteToJson(data))).toEqual(data);
  });
  it('gives pieces of atlases by name, which is never taken for a path or an id', () => {
    const [plain] = parseSprite(JSON.stringify(file)).frames;
    expect(frameRef(plain, 3)).toBe(3);
    expect(frameRef({ ...plain!, source: 'ui/star.png' }, 3)).toBe('star');
    const props = { asset: 'star', frame: 'star' };
    const moved = mapComponentReferences('sprite', props, () => 'new');
    expect(moved).toEqual({ asset: 'new', frame: 'star' });
  });
  it.each([
    { frames: [{ ...frame, source: '../star.png' }] },
    { frames: [{ ...frame, source: 1 }] },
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
