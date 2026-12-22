// What Play and builds give Vite, so a project works before `npm install`.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as Vite from 'vite';

export const RAPIER = '@dimforge/rapier3d-compat';
export const UI_ENTRY = 'src/ui/index.js';

const { resolve: resolvePackage } = createRequire(__filename);

/** The packages Easel stands in for, each with its folder. Null if the project has its own. */
export interface Fallbacks {
  engine: string | null;
  rapier: string | null;
  vue: string | null;
  alias: Vite.Alias[];
}

/**
 * Aliases to Easel's own packages, for those the project has not installed.
 * @param root The folder of the project.
 * @param purpose Play uses the builds that help with debugging, a finished game the small ones.
 */
export function findFallbacks(root: string, purpose: 'play' | 'build'): Fallbacks {
  const alias: Vite.Alias[] = [];
  const isMissing = (name: string): boolean => !findUp(root, `node_modules/${name}/package.json`);

  const engine = isMissing('playcanvas')
    ? dirname(dirname(resolvePackage('playcanvas')))
    : null;
  if (engine) {
    const file = purpose === 'play' ? 'playcanvas.dbg.mjs' : 'playcanvas.mjs';
    alias.push(
      // One file instead of the hundreds of modules the package normally resolves to.
      { find: /^playcanvas$/, replacement: join(engine, 'build', file) },
      { find: /^playcanvas\/(?=scripts\/|build\/)/, replacement: `${engine}/` },
    );
  }
  // Older projects may have PlayCanvas installed but no physics package yet.
  const rapier = isMissing(RAPIER) ? dirname(resolvePackage(RAPIER)) : null;
  if (rapier) alias.push({ find: RAPIER, replacement: join(rapier, 'rapier.mjs') });
  const vue =
    existsSync(join(root, UI_ENTRY)) && isMissing('vue')
      ? dirname(resolvePackage('vue/package.json'))
      : null;
  if (vue) {
    const build = purpose === 'play' ? 'esm-browser' : 'esm-bundler';
    alias.push({ find: /^vue$/, replacement: join(vue, `dist/vue.runtime.${build}.js`) });
  }
  return { engine, rapier, vue, alias };
}

/** The project's own Vite, which its config was written for, or else the one Easel comes with. */
export async function loadVite(root: string): Promise<typeof Vite> {
  const installed = findUp(root, 'node_modules/vite/dist/node/index.js');
  if (!installed) return import('vite');
  return (await import(/* @vite-ignore */ pathToFileURL(installed).href)) as typeof Vite;
}

/** Let an existing Vue plugin keep the project's own compiler options. */
export async function fallbackVuePlugin(): Promise<Vite.Plugin> {
  const { default: vue } = await import('@vitejs/plugin-vue');
  const plugin = vue();
  plugin.apply = (config) =>
    !config.plugins?.some(
      (other) => other && other !== plugin && 'name' in other && other.name === plugin.name,
    );
  return plugin;
}

/** Finds a path in a folder or the ones it is in, like Node looks for packages. */
function findUp(folder: string, path: string): string | null {
  const candidate = join(folder, path);
  if (existsSync(candidate)) return candidate;
  const parent = dirname(folder);
  return parent === folder ? null : findUp(parent, path);
}
