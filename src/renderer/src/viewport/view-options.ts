/** How the scene view draws meshes. */
export type DrawMode = 'shaded' | 'wireframe';

/**
 * How the scene view shows the scene. Only the view: it is remembered for the user, but not part of
 * the scene, and does not affect the game.
 */
export interface ViewOptions {
  drawMode: DrawMode;
  /** Meshes cast shadows on each other. Only in the shaded draw mode. */
  shadows: boolean;
}

export const DEFAULT_VIEW_OPTIONS: Readonly<ViewOptions> = {
  drawMode: 'shaded',
  shadows: false,
};
