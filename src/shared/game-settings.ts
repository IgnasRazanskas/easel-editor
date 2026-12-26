export {
  gameSettings,
  validImports,
  RESERVED_LAYERS,
  TICK_RATES,
  TRANSPARENT_SORTS,
  type TransparentSort,
  type GameSettings,
} from '../main/projects/template/src/easel/game-settings.js';

export const GAME_SETTINGS_FILE = 'game-settings.json';
export const GAME_SETTINGS_PATH = 'public/' + GAME_SETTINGS_FILE;

/** Source modules and public scripts, including helpers without component definitions. */
export function scriptPaths(files: readonly string[], components: readonly string[]): string[] {
  const helpers = files.filter(
    (path) =>
      /^public\/__packages\/[^/]+\/(?:scripts\/.+|index)\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) ||
      (/^src\/scripts\/.+\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.d\.[cm]?ts$/.test(path)) ||
      /^public\/scripts\/.+\.m?js$/.test(path),
  );
  return [...new Set([...components, ...helpers])].sort();
}
