import { expect, it } from 'vitest';
import { gameSettings } from '../../../shared/game-settings';
import { areaInPicture, flipRows, gamePictureSize, previewSize } from './camera-preview-size';

it('gives the picture of the game the size that the game would have in the panel', () => {
  const settings = gameSettings({ width: 1280, height: 720 });
  const size = (changes: object, ratio = 1) =>
    gamePictureSize(600, 600, { ...settings, ...changes }, ratio);
  const full = { width: 600, height: 600 };
  expect(size({})).toEqual({ css: full, pixels: full });
  expect(size({ maxPixelRatio: 1 }, 2)?.pixels).toEqual(full);
  expect(size({}, 1.5)?.pixels).toEqual({ width: 900, height: 900 });
  // A fixed resolution is stretched to the panel.
  expect(size({ resolution: 'fixed' })).toEqual({
    css: full,
    pixels: { width: 1280, height: 720 },
  });
  expect(size({ fillMode: 'keep-aspect' })?.css).toEqual({ width: 600, height: 338 });
  expect(size({ fillMode: 'none', width: 320, height: 180 })?.css).toEqual({
    width: 320,
    height: 180,
  });
  expect(size({ fillMode: 'none' })?.css).toEqual({ width: 600, height: 338 });
  expect(size({ resolution: 'fixed', width: 8000, height: 4000 })?.pixels).toEqual({
    width: 2560,
    height: 1280,
  });
  expect(gamePictureSize(20, 600, settings, 1)).toBeNull();
});

it("finds a camera's part of the picture, whose rect counts from the bottom", () => {
  const picture = { width: 800, height: 600 };
  expect(areaInPicture({ x: 0, y: 0, z: 0.5, w: 0.25 }, picture)).toEqual({
    x: 0,
    y: 450,
    width: 400,
    height: 150,
  });
});

it('keeps what is see-through for a picture that goes over another', () => {
  const pixels = new Uint8Array([100, 50, 0, 128, 9, 9, 9, 0]);
  expect([...flipRows(pixels, 2, 1, false)]).toEqual([199, 100, 0, 128, 9, 9, 9, 0]);
});

it('fits the preview into its share of the view, keeping the shape', () => {
  expect(previewSize(1200, 800, 16 / 9)).toEqual({ width: 320, height: 180 });
  expect(previewSize(500, 800, 2)).toEqual({ width: 200, height: 100 });
  expect(previewSize(1200, 400, 0.5)).toEqual({ width: 70, height: 140 });
  expect(previewSize(60, 800, 16 / 9)).toBeNull();
});

it('turns the rows the right way up and makes every pixel opaque', () => {
  const pixels = new Uint8Array([1, 2, 3, 0, 4, 5, 6, 7]);
  expect([...flipRows(pixels, 1, 2)]).toEqual([4, 5, 6, 255, 1, 2, 3, 255]);
});
