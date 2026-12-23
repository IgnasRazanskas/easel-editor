import { existsSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { ProjectError } from './project-info';

/** Folder of a project with its multiplayer server, a Rust program. */
export const SERVER_FOLDER = 'server';

const TEMPLATE = './server-template/';
/** The part that belongs to Easel. The rest is for the game to change. */
const CRATES = 'crates/';

// Bundled as text, like the template of projects.
const templateFiles = import.meta.glob<string>(
  ['./server-template/**/*', '!**/target/**', '!**/Cargo.lock'],
  { query: '?raw', import: 'default', eager: true },
);

/** Whether a project has a server that {@link addServer} made. */
export function hasServer(root: string): boolean {
  return existsSync(join(root, SERVER_FOLDER, CRATES, 'easel-net'));
}

/** Adds a multiplayer server to a project, or updates the crates of Easel in the one it has. */
export async function addServer(root: string): Promise<void> {
  const folder = join(root, SERVER_FOLDER);
  const isUpdate = hasServer(root);
  if (!isUpdate && (await readdir(folder).catch(() => [])).length > 0) {
    throw new ProjectError(`${folder} already has files in it, which are not a server of Easel.`);
  }
  for (const [path, contents] of Object.entries(templateFiles)) {
    const target = path.slice(TEMPLATE.length);
    if (isUpdate && !target.startsWith(CRATES)) continue;
    // Stored without the dot, so it does not affect the editor's own repository.
    const file = join(folder, target === 'gitignore' ? '.gitignore' : target);
    await mkdir(dirname(file), { recursive: true });
    const text =
      target === 'README.md' ? contents.replace('{{name}}', () => basename(root)) : contents;
    await writeFile(file, text, 'utf8');
  }
}
