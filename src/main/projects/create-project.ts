import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import manifest from '../../../package.json';
import prefabSupport from 'virtual:easel-prefab-bundle';
import { GAME_SETTINGS_PATH, gameSettings } from '../../shared/game-settings';
import type { ProjectInfo } from '../../shared/project';
import { ProjectError, readProjectInfo, toPackageName } from './project-info';
import { SCRIPT_SNIPPETS_FILE, scriptSnippetsFile } from './script-snippets';
import { PROJECT_SETTINGS_FILE, type SharedSettings } from './settings';
import {
  ensureEngineTypings,
  RECOMMENDED_EXTENSIONS,
  RECOMMENDED_EXTENSIONS_FILE,
  toJson,
  TSCONFIG,
  TSCONFIG_FILE,
} from './typings';

/** Scene a new project starts with. */
export const STARTER_SCENE = 'public/scenes/Main.scene.json';

const TEMPLATE = './template/';

// Bundled as text, so the template does not have to be found on disk at runtime.
const templateFiles = import.meta.glob<string>('./template/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Creates a Vite + PlayCanvas project in a new or empty folder, named after the folder. */
export async function createProject(folder: string): Promise<ProjectInfo> {
  const existing = await readdir(folder).catch(() => []);
  if (existing.length > 0) {
    throw new ProjectError(`${folder} already has files in it. Choose a new or empty folder.`);
  }
  for (const [path, contents] of projectFiles(basename(folder))) {
    const file = join(folder, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, contents, 'utf8');
  }
  // Autocomplete in the code editor before `npm install`, which Play does not need.
  await ensureEngineTypings(folder);
  return readProjectInfo(folder);
}

function projectFiles(name: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const [path, contents] of Object.entries(templateFiles)) {
    const target = path.slice(TEMPLATE.length);
    const title = target.endsWith('.html') ? escapeHtml(name) : name;
    const text = contents.replace('{{name}}', () => title);
    // Stored without the dot, so it does not affect the editor's own repository.
    files.set(target === 'gitignore' ? '.gitignore' : target, text);
  }
  files.set(GAME_SETTINGS_PATH, toJson(gameSettings()));
  files.set('package.json', toJson(packageJson(name)));
  const settings: SharedSettings = { startScene: STARTER_SCENE };
  files.set(PROJECT_SETTINGS_FILE, toJson(settings));
  files.set('.easel/refresh-prefabs.mjs', prefabSupport);
  // For the code editor, which completes the PlayCanvas API with them.
  files.set(TSCONFIG_FILE, toJson(TSCONFIG));
  files.set(RECOMMENDED_EXTENSIONS_FILE, toJson(RECOMMENDED_EXTENSIONS));
  files.set(SCRIPT_SNIPPETS_FILE, scriptSnippetsFile());
  return files;
}

function packageJson(name: string): object {
  return {
    name: toPackageName(name),
    private: true,
    version: '0.0.0',
    type: 'module',
    scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
    // The versions the editor itself is built with and tested against.
    dependencies: {
      playcanvas: manifest.dependencies.playcanvas,
      vue: manifest.dependencies.vue,
      '@dimforge/rapier3d-compat': manifest.dependencies['@dimforge/rapier3d-compat'],
    },
    devDependencies: {
      vite: manifest.dependencies.vite,
      '@vitejs/plugin-vue': manifest.dependencies['@vitejs/plugin-vue'],
    },
  };
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
}
