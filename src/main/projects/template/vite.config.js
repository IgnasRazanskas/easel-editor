import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { linkedPackages } from './easel-packages.mjs';
import { gameSettings } from './src/easel/game-settings.js';

/** What programs make in the project. Easel does not look for scripts there either. */
const OUTPUT_FOLDERS = ['dist', 'build', 'out', 'coverage'];

/**
 * Whether changes in a folder do not matter for the game. Vite watches each file on its own, so
 * thousands of them stop the server for many seconds when it starts.
 */
function isUnwatched(root, folder) {
  const has = (name) => existsSync(join(folder, name));
  const path = relative(root, folder).replaceAll('\\', '/');
  if (path === '') return false;
  // Programs such as Rust mark folders that they can fill again.
  const isCache = has('CACHEDIR.TAG');
  // Linked packages can be anywhere, also in folders that are left out in the project.
  if (path.split('/')[0] === '..' || isAbsolute(path)) return isCache;
  // The game can load everything in public.
  if (path === 'public' || path.startsWith('public/')) return false;
  if (path === '.easel') return false; // It lists the linked packages.
  const isOther = path.startsWith('.easel/') || path.split('/').at(-1).startsWith('.');
  return isOther || OUTPUT_FOLDERS.includes(path) || isCache || has('easel-build.json');
}

// The browser applies the import map to unbundled modules. Let the same names
// through Vite's import analysis in src/scripts, both in development and builds.
export function gameScripts() {
  let root;
  let server;
  let imports = {};
  const read = () => {
    const file = join(root, 'public/game-settings.json');
    try {
      const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
      imports = gameSettings(data).importMap.imports;
    } catch {
      // Another program may be writing the file. Startup reports invalid JSON.
    }
  };
  return {
    name: 'easel-game-scripts',
    enforce: 'pre',
    config: ({ root = process.cwd() }) => ({
      server: {
        watch: {
          ignored: [
            '**/server/target/**',
            (path, stats) => stats?.isDirectory() === true && isUnwatched(root, path),
          ],
        },
      },
    }),
    configResolved(config) {
      root = config.root;
      read();
    },
    configureServer(dev) {
      server = dev;
      dev.watcher.on('all', (_, path) => {
        if (path.endsWith('game-settings.json')) {
          read();
          dev.moduleGraph.invalidateAll();
        }
      });
    },
    resolveId(id, importer) {
      if (id === 'virtual:public-scripts') return id;
      if (!importer || id === 'playcanvas' || id.startsWith('.') || id.startsWith('/')) return;
      const key = Object.keys(imports)
        .filter((key) => key === id || (key.endsWith('/') && id.startsWith(key)))
        .sort((a, b) => b.length - a.length)[0];
      if (!key) return;
      // Leave bare names in the build. During development Vite needs an external URL.
      if (!server) return { id, external: true };
      const target = imports[key] + id.slice(key.length);
      const origin = server.resolvedUrls?.local[0];
      if (!origin && target.startsWith('/')) return;
      return { id: new URL(target, origin).href, external: true };
    },
    load(id) {
      if (id !== 'virtual:public-scripts') return;
      // Public files are served verbatim. Only expose their names to the bundle.
      const folder = join(root, 'public/scripts');
      const files = existsSync(folder)
        ? readdirSync(folder, { recursive: true, encoding: 'utf8' })
        : [];
      const paths = files
        .map((file) => file.replaceAll('\\', '/'))
        .filter(
          (file) =>
            /\.m?js$/.test(file) &&
            !file.split('/').some((part) => part.startsWith('.') || part === 'node_modules'),
        )
        .map((file) => 'public/scripts/' + file);
      return 'export default ' + JSON.stringify(paths);
    },
  };
}

export default async function () {
  const plugins = [linkedPackages(), gameScripts()];
  // Play supplies the Vue plugin until the project's packages are installed.
  const plugin = '@vitejs/plugin-vue';
  if (existsSync(new URL(`./node_modules/${plugin}/package.json`, import.meta.url))) {
    const { default: vue } = await import(plugin);
    plugins.push(vue());
  }
  return { plugins };
}
