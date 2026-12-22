import type { GameSettings } from '../../../shared/game-settings';
import type { Vec3 } from '../core/math';

/** Width over height of the window the game is played in, which sets how wide a camera sees. */
export const GAME_ASPECT = 16 / 9;

/**
 * Width over height of the game's picture: that of its resolution, or {@link GAME_ASPECT} if it
 * takes the shape of whatever window it fills.
 */
export function gameAspect({ width, height, resolution, fillMode }: GameSettings): number {
  return resolution === 'auto' && fillMode === 'fill-window' ? GAME_ASPECT : width / height;
}

/**
 * How far past the near plane the lines go at most. The far plane is usually hundreds of units
 * away, where its outline would be out of sight and say little about the camera.
 */
export const FRUSTUM_REACH = 5;

/**
 * The edges of what a camera sees, as pairs of points, in the camera's own space: it is at the
 * origin and looks down -Z.
 * @param fov Vertical field of view in degrees.
 * @param orthoHeight Half of the height seen, in units. Given, it makes the lines of an
 * orthographic camera: a box, whatever the fov.
 */
export function frustumLines(
  fov: number,
  near: number,
  far: number,
  aspect = GAME_ASPECT,
  orthoHeight?: number,
): Vec3[] {
  const slope = Math.tan((fov * Math.PI) / 360);
  const corners = (distance: number): Vec3[] => {
    const y = orthoHeight ?? slope * distance;
    const x = y * aspect;
    return [
      [-x, -y, -distance],
      [x, -y, -distance],
      [x, y, -distance],
      [-x, y, -distance],
    ];
  };
  const front = corners(near);
  const back = corners(Math.min(far, near + FRUSTUM_REACH));
  return front.flatMap((corner, i) => {
    const next = (i + 1) % front.length;
    // One side of the near outline, one of the far outline, and the edge joining the two.
    return [corner, front[next]!, back[i]!, back[next]!, corner, back[i]!];
  });
}
