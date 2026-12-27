import { expect, it } from 'vitest';
import { clipTiming } from './clip-timing';
import { clipGlb } from './test-model';

it('finds out how long a clip is, and its frame rate', async () => {
  const frames = (rate: number, ...list: number[]): Uint8Array =>
    clipGlb(list.map((frame) => frame / rate));
  expect(await clipTiming(frames(24, 0, 7, 48))).toEqual({ duration: 2, frameRate: 24 });
  expect(await clipTiming(frames(60, 0, 1, 90))).toEqual({ duration: 1.5, frameRate: 60 });
  // Fits 24, 25 and 30, of which 30 is the most usual.
  expect(await clipTiming(frames(1, 0, 1))).toEqual({ duration: 1, frameRate: 30 });
  expect(await clipTiming(clipGlb([0, 0.7123]))).toMatchObject({ frameRate: 30 });
  await expect(clipTiming(new Uint8Array(30))).rejects.toThrow();
});
