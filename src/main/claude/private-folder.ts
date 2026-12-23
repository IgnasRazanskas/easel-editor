import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SETTINGS_FOLDER } from '../projects/settings';

/** Where something of the user is kept in a project, such as `.easel/chats`. */
export function privateFolder(root: string, name: string): string {
  return join(root, SETTINGS_FOLDER, name);
}

/** Creates a private folder, which Git leaves out. Throws if the project cannot be written to. */
export function createPrivateFolder(root: string, name: string): void {
  const folder = privateFolder(root, name);
  // Not recursive, which would bring back a project that was deleted.
  for (const path of [join(root, SETTINGS_FOLDER), folder]) {
    if (!existsSync(path)) mkdirSync(path);
  }
  const ignore = join(folder, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n', 'utf8');
}
