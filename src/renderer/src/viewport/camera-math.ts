import { isVec3, type Vec3 } from '../core/math';

/**
 * Scene-view camera described as a point it orbits around (the pivot), a direction and a distance.
 * Angles are in degrees, matching PlayCanvas `setEulerAngles(pitch, yaw, 0)`:
 * yaw 0 looks down -Z, positive yaw turns left, positive pitch looks up.
 */
export interface OrbitState {
  pivot: Vec3;
  yaw: number;
  pitch: number;
  distance: number;
}

export const MIN_DISTANCE = 0.05;
export const MAX_DISTANCE = 5000;
const MAX_PITCH = 89.9;
const MIN_SPEED_MULTIPLIER = 0.1;
const MAX_SPEED_MULTIPLIER = 10;

/** Keeps a multiple of the normal fly speed within what the scene view allows. */
export const clampSpeed = (multiplier: number): number =>
  Math.max(MIN_SPEED_MULTIPLIER, Math.min(MAX_SPEED_MULTIPLIER, multiplier));
const DEG = Math.PI / 180;

export const defaultOrbit = (): OrbitState => ({
  pivot: [0, 0, 0],
  yaw: 35,
  pitch: -25,
  distance: 12,
});

/** A fixed direction to look along. The name is the side of the scene the camera looks at. */
export type ViewAngle = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

export const VIEW_ANGLES: readonly ViewAngle[] = [
  'top',
  'bottom',
  'front',
  'back',
  'left',
  'right',
];

/**
 * Where each angle looks. Front looks along -Z, like a new camera, so +X is to the right; Back
 * looks along +Z. Right is seen from the +X side, Left from the -X side. Top and bottom look
 * straight down and up, with -Z at the top of the screen.
 */
const ANGLE_ORBITS: Record<ViewAngle, { yaw: number; pitch: number }> = {
  top: { yaw: 0, pitch: -90 },
  bottom: { yaw: 0, pitch: 90 },
  front: { yaw: 0, pitch: 0 },
  back: { yaw: 180, pitch: 0 },
  right: { yaw: 90, pitch: 0 },
  left: { yaw: -90, pitch: 0 },
};

/** Turns the camera to a fixed angle, still looking at the same pivot from the same distance. */
export function alignTo(s: OrbitState, angle: ViewAngle): OrbitState {
  return { ...s, ...ANGLE_ORBITS[angle] };
}

/** The same turn as `degrees`, between -180 and 180, so it goes the shorter way round. */
export function wrapDegrees(degrees: number): number {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}

/** Reads a view that was saved as JSON. Null if it is not one. */
export function parseOrbit(value: unknown): OrbitState | null {
  const { pivot, yaw, pitch, distance } = (value ?? {}) as Record<string, unknown>;
  if (!isVec3(pivot) || !isFiniteNumber(yaw)) return null;
  if (!isFiniteNumber(pitch) || !isFiniteNumber(distance)) return null;
  return { pivot, yaw, pitch: clampPitch(pitch), distance: clampDistance(distance) };
}

export function forward(yaw: number, pitch: number): Vec3 {
  const y = yaw * DEG;
  const p = pitch * DEG;
  return [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
}

export function right(yaw: number): Vec3 {
  const y = yaw * DEG;
  return [Math.cos(y), 0, -Math.sin(y)];
}

export function up(yaw: number, pitch: number): Vec3 {
  const y = yaw * DEG;
  const p = pitch * DEG;
  return [Math.sin(p) * Math.sin(y), Math.cos(p), Math.sin(p) * Math.cos(y)];
}

export function cameraPosition(s: OrbitState, distance = s.distance): Vec3 {
  return add(s.pivot, scale(forward(s.yaw, s.pitch), -distance));
}

const clampPitch = (pitch: number): number => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
const clampDistance = (distance: number): number =>
  Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, distance));
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);

/**
 * The view from `position` along `forward`, which has length 1, keeping the distance to the pivot.
 * Roll is lost: `up` only matters when looking straight up or down.
 */
export function lookingFrom(
  s: OrbitState,
  position: Readonly<Vec3>,
  forward: Readonly<Vec3>,
  up: Readonly<Vec3>,
): OrbitState {
  const [x, y, z] = forward;
  const isVertical = Math.hypot(x, z) < 1e-4;
  // Looking straight down, the top of the screen is ahead; straight up, it is behind.
  const [aheadX, aheadZ] = isVertical ? [-up[0] * Math.sign(y), -up[2] * Math.sign(y)] : [x, z];
  return {
    pivot: add(position, scale(forward, s.distance)),
    yaw: Math.atan2(-aheadX, -aheadZ) / DEG,
    pitch: Math.asin(Math.max(-1, Math.min(1, y))) / DEG,
    distance: s.distance,
  };
}

/** Rotates around the pivot (Alt + left drag). */
export function orbit(s: OrbitState, dYaw: number, dPitch: number): OrbitState {
  return { ...s, yaw: s.yaw + dYaw, pitch: clampPitch(s.pitch + dPitch) };
}

/** Turns the camera in place, moving the pivot instead (right drag). */
export function look(
  s: OrbitState,
  dYaw: number,
  dPitch: number,
  distance = s.distance,
): OrbitState {
  const position = cameraPosition(s, distance);
  const yaw = s.yaw + dYaw;
  const pitch = clampPitch(s.pitch + dPitch);
  return { ...s, yaw, pitch, pivot: add(position, scale(forward(yaw, pitch), distance)) };
}

/**
 * Slides the camera against the pointer movement, parallel to the view (middle drag).
 * @param dx Pointer movement in CSS pixels.
 * @param unitsPerPixel How far the camera slides for each of those pixels.
 */
export function pan(s: OrbitState, dx: number, dy: number, unitsPerPixel: number): OrbitState {
  const offset = add(
    scale(right(s.yaw), -dx * unitsPerPixel),
    scale(up(s.yaw, s.pitch), dy * unitsPerPixel),
  );
  return { ...s, pivot: add(s.pivot, offset) };
}

/** How much of the scene at the pivot one CSS pixel of the viewport covers. */
export function unitsPerPixel(distance: number, viewportHeight: number, fov: number): number {
  return (2 * distance * Math.tan((fov * DEG) / 2)) / Math.max(1, viewportHeight);
}

/** Moves towards (factor < 1) or away from (factor > 1) the pivot. */
export function zoom(s: OrbitState, factor: number): OrbitState {
  return { ...s, distance: clampDistance(s.distance * factor) };
}

/**
 * Zooms like {@link zoom}, but keeps what is at a point of the view where it is.
 * @param x CSS pixels to the right of the middle of the view.
 * @param y CSS pixels below the middle.
 * @param unitsPerPixel How much one of them covers before.
 */
export function zoomAt(
  s: OrbitState,
  factor: number,
  x: number,
  y: number,
  unitsPerPixel: number,
): OrbitState {
  const next = zoom(s, factor);
  return pan(next, -x, -y, unitsPerPixel * (1 - next.distance / s.distance));
}

/** How much larger than what it is for a flat view is, so that there is some room around that. */
const FLAT_ROOM = 1.15;

/**
 * Looks straight at a flat rectangle, from the front, so that all of it is in a view of this shape.
 * @param aspect The width of the view divided by its height.
 */
export function facing(
  center: Readonly<Vec3>,
  width: number,
  height: number,
  aspect: number,
  fov: number,
): OrbitState {
  const halfHeight = (Math.max(height, width / aspect) / 2) * FLAT_ROOM;
  const distance = clampDistance(halfHeight / Math.tan((fov * DEG) / 2));
  return { pivot: [...center], yaw: 0, pitch: 0, distance };
}

/** Moves camera and pivot together, in camera-relative directions (right drag + WASDQE). */
export function fly(
  s: OrbitState,
  move: { forward: number; right: number; up: number },
): OrbitState {
  const offset = add(
    add(scale(forward(s.yaw, s.pitch), move.forward), scale(right(s.yaw), move.right)),
    [0, move.up, 0],
  );
  return { ...s, pivot: add(s.pivot, offset) };
}

/** Points the camera at a sphere so it fills the view, keeping the viewing direction. */
export function frame(s: OrbitState, center: Vec3, radius: number, fov: number): OrbitState {
  const r = Math.max(radius, 0.1);
  const distance = (r / Math.sin((fov * DEG) / 2)) * 1.1;
  return { ...s, pivot: [...center], distance: Math.max(MIN_DISTANCE, distance) };
}

/** Where a ray hits the horizontal plane at height `planeY`, or null if it never does. */
export function intersectGround(origin: Vec3, direction: Vec3, planeY = 0): Vec3 | null {
  if (Math.abs(direction[1]) < 1e-6) return null;
  const t = (planeY - origin[1]) / direction[1];
  if (t < 0) return null;
  return add(origin, scale(direction, t));
}

const add = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Readonly<Vec3>, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
