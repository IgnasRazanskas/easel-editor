import { resolve } from 'node:path';
import { build, type Plugin } from 'vite';

/** Package the editor's exact prefab rules for standalone Vite, without an Easel install.
 * This module runs only in Node. No editor code is shipped in the game's browser bundle. */
export function prefabBundle(): Plugin {
  const name = 'virtual:easel-prefab-bundle';
  const entry = resolve('src/renderer/src/core/prefabs/package-files.ts');
  return {
    name: 'easel-prefab-bundle',
    resolveId(id) {
      if (id === name) return '\0' + id;
      if (id === 'virtual:easel-prefab-sync') return entry;
    },
    async load(id) {
      if (id !== '\0' + name) return;
      const result = await build({
        configFile: false,
        logLevel: 'error',
        publicDir: false,
        build: {
          write: false,
          minify: false,
          rolldownOptions: { external: ['playcanvas'] },
          lib: { entry, formats: ['es'] },
        },
      });
      const chunks = (Array.isArray(result) ? result : [result]).flatMap((bundle) =>
        'output' in bundle ? bundle.output : [],
      );
      const [chunk] = chunks;
      if (
        chunks.length !== 1 ||
        chunk?.type !== 'chunk' ||
        chunk.imports.some((id) => id !== 'playcanvas')
      ) {
        throw new Error('Expected one prefab helper using only the project engine.');
      }
      for (const path of chunk.moduleIds) this.addWatchFile(path);
      return 'export default ' + JSON.stringify(chunk.code);
    },
  };
}
