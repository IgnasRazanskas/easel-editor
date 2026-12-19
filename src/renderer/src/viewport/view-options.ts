/** How the scene view draws meshes. */
export type DrawMode = 'shaded' | 'wireframe';

export type GizmoKind = 'transformGizmos' | 'cameraIcons' | 'cameraFrustums' | 'viewGizmo';

/**
 * How the scene view shows the scene. Only the view: it is remembered for the user, but not part of
 * the scene, and does not affect the game.
 */
export interface ViewOptions extends Record<GizmoKind, boolean> {
  drawMode: DrawMode;
  /** Meshes cast shadows on each other. Only in the shaded draw mode. */
  shadows: boolean;
  grid: boolean;
  /** Master switch. Each kind keeps its own setting while this is off. */
  gizmos: boolean;
}

export const DEFAULT_VIEW_OPTIONS: Readonly<ViewOptions> = {
  drawMode: 'shaded',
  shadows: false,
  grid: true,
  gizmos: true,
  transformGizmos: true,
  cameraIcons: true,
  cameraFrustums: true,
  viewGizmo: true,
};
