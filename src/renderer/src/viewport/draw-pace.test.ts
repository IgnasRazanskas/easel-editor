import { beforeEach, expect, it } from 'vitest';
import { DrawPace } from './draw-pace';

const FRAME_MS = 1000 / 60;
let now: number;
let isInUse: boolean;
let pace: DrawPace;

beforeEach(() => {
  now = 0;
  isInUse = true;
  pace = new DrawPace(() => isInUse);
});

/** How many frames are drawn in this time, at 60 per second. */
function drawnIn(seconds: number, isMoving = false): number {
  let drawn = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    now += FRAME_MS;
    if (pace.next(isMoving, now)) drawn++;
  }
  return drawn;
}

it('draws every frame while Easel is in use', () => {
  expect(drawnIn(10)).toBe(600);
});

it('draws every frame for 2 seconds more, and then about 4 per second', () => {
  drawnIn(1);
  isInUse = false;
  expect(drawnIn(1.9)).toBe(114);
  drawnIn(0.2);
  const drawn = drawnIn(10);
  expect(drawn).toBeGreaterThanOrEqual(37);
  expect(drawn).toBeLessThanOrEqual(41);
});

it('draws the very next frame when Easel is used again', () => {
  drawnIn(1);
  isInUse = false;
  drawnIn(5);
  while (!pace.next(false, (now += FRAME_MS))); // until a picture, when the next is furthest away
  isInUse = true;
  expect(drawnIn(1)).toBe(60);
});

it('draws every frame while something moves by itself, or after it is asked to', () => {
  isInUse = false;
  expect(drawnIn(5, true)).toBe(300);
  drawnIn(5);
  pace.keepUp(now);
  expect(drawnIn(1.9)).toBe(114);
});

it('draws every frame when the user turned this off', () => {
  isInUse = false;
  pace.drawsLessInBackground = false;
  expect(drawnIn(10)).toBe(600);
});
