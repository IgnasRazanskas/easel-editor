import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { ModelError, readModel, type Model } from '../../shared/models/gltf';
import { isInside } from './file-changes';

/** A model as it was read from a `.glb` or `.gltf` file. */
export interface ModelFileContents {
  model: Model;
  /** The hash of the file and those it refers to. */
  hash: string;
  /** See {@link stampOf}. It is from before the files were read. */
  stamp: string;
}

/**
 * Reads a model with the files that it refers to, which have to be in its folder.
 * @param parts Gets the absolute paths of those files, also if one cannot be read.
 */
export async function readModelFile(
  path: string,
  parts = new Set<string>(),
): Promise<ModelFileContents> {
  const folder = dirname(path);
  const hash = createHash('sha256');
  const stamps = [await stampOfFile(path)];
  const contents = await readFile(path);
  // Git can change the line endings of text.
  hash.update(/\.gltf$/i.test(path) ? contents.filter((byte) => byte !== 13) : contents);
  const model = await readModel(contents, async (name) => {
    const part = resolve(folder, name);
    if (!isInside(folder, part)) throw new ModelError(`${name}, which it uses, is elsewhere.`);
    try {
      const stamp = await stampOfFile(part);
      const contents = await readFile(part);
      if (!parts.has(part)) stamps.push(stamp);
      parts.add(part);
      hash.update(contents);
      return contents;
    } catch {
      throw new ModelError(`${name}, which it uses, is not next to it.`);
    }
  });
  return { model, hash: hash.digest('hex'), stamp: stamps.join(' ') };
}

/** Changes when a model or a file that it refers to is saved. Null if the model is not there. */
export async function stampOf(path: string, parts: readonly string[]): Promise<string | null> {
  try {
    const stamps = [await stampOfFile(path)];
    for (const part of parts) stamps.push(await stampOfFile(part).catch(() => 'gone'));
    return stamps.join(' ');
  } catch {
    return null;
  }
}

async function stampOfFile(path: string): Promise<string> {
  const { mtimeMs, size } = await stat(path);
  return `${mtimeMs}:${size}`;
}

/** Why a model could not be read, for the user. */
export function whyNotRead(error: unknown): string {
  const isKnown = error instanceof ModelError || (error as NodeJS.ErrnoException).code;
  return isKnown ? (error as Error).message : 'It is damaged.';
}
