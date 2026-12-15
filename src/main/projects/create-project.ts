import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import manifest from '../../../package.json';
import type { ProjectInfo } from '../../shared/project';
import { ProjectError, readProjectInfo, toPackageName } from './project-info';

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
  files.set('package.json', `${JSON.stringify(packageJson(name), null, 2)}\n`);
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
    dependencies: { playcanvas: manifest.dependencies.playcanvas },
    devDependencies: { vite: manifest.devDependencies.vite },
  };
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
}
