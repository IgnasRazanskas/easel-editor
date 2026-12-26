import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Keeps a file that Easel generates for code editors up to date. It is only written if its contents
 * change. A file of the user in its place, without the first line that marks it as Easel's, stays.
 * @param path Relative to the project.
 * @param marker The first line of the file.
 * @param body What follows it, or null to delete the file.
 */
export function updateGeneratedFile(
  root: string,
  path: string,
  marker: string,
  body: string | null,
): void {
  const file = join(root, path);
  // Git can have changed the line endings.
  const existing = readText(file)?.replaceAll('\r\n', '\n');
  if (existing !== undefined && !existing.startsWith(marker)) return;
  if (body === null) {
    if (existing !== undefined) rmSync(file);
    return;
  }
  const contents = `${marker}\n${body}`;
  if (existing === contents) return;
  // Not in a project that is gone, or that keeps its code elsewhere.
  if (!existsSync(join(root, 'src'))) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

export function readText(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}
