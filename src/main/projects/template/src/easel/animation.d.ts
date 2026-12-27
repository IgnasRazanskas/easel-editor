import type { AnimTrack } from 'playcanvas';

/** Moves nothing, for states without a clip. */
export const NO_CLIP: AnimTrack;
/** The same among the clips of a blend tree. */
export const NO_BLEND_CLIP: AnimTrack;

/** How much of each clip there is in a mix, where the parameters of a blend tree are at a point. */
export function blendWeights(
  points: readonly { x: number; y: number }[],
  x: number,
  y: number,
): number[];
