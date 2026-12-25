import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { FORMER_PARTS, type FormerPart } from '../../shared/former-parts';
import { PUBLIC_FOLDER } from '../../shared/project';
import { packageMount, readLinks } from './template/easel-packages.mjs';

const CODE = /\.(?:[cm]?[jt]sx?|vue)$/;
const DOCUMENT = /\.(?:scene|prefab)\.json$/;
/** Files that Easel wrote there have every part of their time, whether the game uses it or not. */
const OTHERS = ['src/easel/', `${PUBLIC_FOLDER}${packageMount}/`];

/**
 * The parts of Easel that a project uses though they are packages now, which it does not have.
 * @param linked The names of the packages that it has, or will have.
 */
export async function findFormerUse(
  root: string,
  linked = Object.keys(readLinks(root).packages),
): Promise<FormerPart[]> {
  const missing = FORMER_PARTS.filter((part) => !linked.includes(part.package));
  const used = missing.filter(({ folders }) =>
    folders.some((path) => existsSync(join(root, path))),
  );
  const unsure = new Set(missing.filter((part) => !used.includes(part)));
  for (const folder of ['src', PUBLIC_FOLDER]) {
    if (unsure.size === 0) break;
    const files = await readdir(join(root, folder), { recursive: true, withFileTypes: true }).catch(
      () => [],
    );
    for (const file of files) {
      if (!file.isFile() || !(CODE.test(file.name) || DOCUMENT.test(file.name))) continue;
      const path = join(file.parentPath, file.name);
      const name = relative(root, path).split(sep).join('/');
      if (OTHERS.some((other) => name.startsWith(other))) continue;
      const text = await readFile(path, 'utf8').catch(() => '');
      for (const part of unsure) {
        const isUsed = DOCUMENT.test(name)
          ? part.components.some((type) => text.includes(JSON.stringify(type)))
          : part.code.test(text);
        if (!isUsed) continue;
        used.push(part);
        unsure.delete(part);
      }
    }
  }
  return used;
}
