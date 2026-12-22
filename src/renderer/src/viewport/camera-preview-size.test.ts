import { expect, it } from 'vitest';
import { flipRows, previewSize } from './camera-preview-size';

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
