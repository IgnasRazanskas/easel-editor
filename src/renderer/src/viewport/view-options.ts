/** How the scene view draws meshes. */
export type DrawMode = 'shaded' | 'wireframe';

/** How the scene view shows the scene. Only the view: none of it is saved or affects the game. */
export interface ViewOptions {
  drawMode: DrawMode;
  /** Meshes cast shadows on each other. Only in the shaded draw mode. */
  shadows: boolean;
}

export const DEFAULT_VIEW_OPTIONS: Readonly<ViewOptions> = {
  drawMode: 'shaded',
  shadows: false,
};
