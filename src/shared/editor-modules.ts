/** Names that the bundled editor code of packages and the editor itself agree on. */
export const EDITOR_MODULES = {
  /** On `globalThis` in the editor: the libraries that packages share with it. */
  global: '__easelModules',
  /** The export of a bundled module with its stylesheets. */
  styles: '__easelStyles',
} as const;
