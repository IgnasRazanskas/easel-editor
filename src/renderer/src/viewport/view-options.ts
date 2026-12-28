/**
 * How the scene view draws meshes, like the viewport shading of Blender:
 * - `wireframe`: only the edges of meshes.
 * - `solid`: lit surfaces in the engine's plain grey material, without shadows.
 * - `material`: lit surfaces with their materials, without shadows.
 * - `rendered`: lit surfaces with their materials and, with {@link ViewOptions.shadows} and
 *   {@link ViewOptions.postProcessing}, shadows and the effects of a camera.
 */
export type DrawMode = 'wireframe' | 'solid' | 'material' | 'rendered';

/** The icons that mark objects: those that were given one, and those with a component. */
export type IconKind =
  | 'objectIcons'
  | 'cameraIcons'
  | 'lightIcons'
  | 'particleIcons'
  | 'soundIcons'
  | 'audioListenerIcons';

export type GizmoKind =
  | 'transformGizmos'
  | 'parentDots'
  | IconKind
  | 'cameraFrustums'
  | 'colliders'
  | 'particleShapes'
  | 'viewGizmo';

/**
 * How the scene view shows the scene. Only the view: it is remembered for the user, but not part of
 * the scene, and does not affect the game.
 */
export interface ViewOptions extends Record<GizmoKind, boolean> {
  drawMode: DrawMode;
  /** Meshes cast shadows on each other. Only in the `rendered` draw mode. */
  shadows: boolean;
  /** The effects of a camera of the scene. Only in the `rendered` draw mode. */
  postProcessing: boolean;
  grid: boolean;
  /** Master switch. Each kind keeps its own setting while this is off. */
  gizmos: boolean;
  /** How visible the dots on the parents of selected objects are, from 0 to 1. */
  parentDotOpacity: number;
  /**
   * How visible the colliders inside selected objects are, from 0 to 1, with `colliders` on. They
   * are not looked for at 0.
   */
  childColliderOpacity: number;
}

export const DEFAULT_VIEW_OPTIONS: Readonly<ViewOptions> = {
  drawMode: 'material',
  shadows: true,
  postProcessing: true,
  grid: true,
  gizmos: true,
  transformGizmos: true,
  parentDots: true,
  parentDotOpacity: 1,
  objectIcons: true,
  cameraIcons: true,
  lightIcons: true,
  particleIcons: true,
  soundIcons: true,
  audioListenerIcons: true,
  cameraFrustums: true,
  colliders: true,
  childColliderOpacity: 0.4,
  particleShapes: true,
  viewGizmo: true,
};
