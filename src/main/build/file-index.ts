import { posix } from 'node:path';
import { UNKNOWN } from './code-texts';

/**
 * Finds the files that a text in a game can mean. Scripts put paths together in many ways, so where
 * it is not clear which file is meant, all that it could be are found.
 */
export class FileIndex {
  /** Files by their path in lower case, since Windows and macOS find them in any case. */
  private readonly exact = new Map<string, string[]>();
  /** Files by each end of their path: `ui/icons/a.png`, `icons/a.png` and `a.png`. */
  private readonly ends = new Map<string, string[]>();
  /** The same without extension, only for ends with a folder. */
  private readonly stems = new Map<string, string[]>();
  private readonly matches = new Map<string, string[]>();

  /** @param paths Relative to the top of the game, with forward slashes. */
  constructor(private readonly paths: readonly string[]) {
    for (const path of paths) {
      const lower = path.toLowerCase();
      add(this.exact, lower, path);
      const parts = lower.split('/');
      for (let i = 0; i < parts.length; i++) {
        const end = parts.slice(i).join('/');
        add(this.ends, end, path);
        if (i === parts.length - 1) continue;
        const name = end.lastIndexOf('/') + 1;
        for (let dot = end.indexOf('.', name); dot !== -1; dot = end.indexOf('.', dot + 1)) {
          if (dot > name) add(this.stems, end.slice(0, dot), path);
        }
      }
    }
  }

  /**
   * @param text A path, address, folder or name, with {@link UNKNOWN} for what is not known.
   * @param folder Where the file is that has the text, for a path that is relative to it.
   */
  find(text: string, folder = ''): readonly string[] {
    if (text.length > 1000) return [];
    const bare = text.replace(/[?#].*$/s, '');
    for (const variant of new Set([text, bare, decoded(text), decoded(bare)])) {
      const found = this.lookUp(variant, folder);
      if (found.length > 0) return found;
    }
    return [];
  }

  private lookUp(text: string, folder: string): readonly string[] {
    const lower = text.trim().toLowerCase();
    // The game can be in any folder of a server, and scripts name some files from the project.
    const path = lower.replace(/^(?:\.{0,2}\/)+/, '').replace(/^public\//, '');
    if (path === '') return [];
    if (path.includes(UNKNOWN)) return this.matching(path);
    const beside = lower.startsWith('/') ? path : posix.join(folder.toLowerCase(), lower);
    const exact = [...(this.exact.get(beside) ?? []), ...(this.exact.get(path) ?? [])];
    if (exact.length > 0) return exact;
    if (path.endsWith('/')) return this.matching(path + UNKNOWN);
    return this.ends.get(path) ?? this.stems.get(path) ?? [];
  }

  /** The files that a path with unknown parts can be. */
  private matching(path: string): readonly string[] {
    const known = this.matches.get(path);
    if (known) return known;
    const parts = path.split(UNKNOWN);
    // `Level 1` or `3/4` are not paths. One has a folder with a name in it, or an extension.
    const isPath =
      parts.some((part) => /\/.*[\p{L}\p{N}]|[\p{L}\p{N}].*\//u.test(part)) ||
      /\.[\p{L}\p{N}]+$/u.test(parts.at(-1) ?? '');
    const rest = parts.map((part) => part.replaceAll(/[\\^$.*+?()[\]{}|]/g, '\\$&')).join('.*');
    const end = path.endsWith('/') ? '' : '$';
    const matching = (start: string): string[] => {
      const pattern = new RegExp(start + rest + end, 's');
      return this.paths.filter((file) => pattern.test(file.toLowerCase()));
    };
    let found = isPath ? matching('^') : [];
    // The folder may be put before it somewhere else.
    if (isPath && found.length === 0) found = matching('/');
    this.matches.set(path, found);
    return found;
  }
}

function add(map: Map<string, string[]>, key: string, path: string): void {
  const list = map.get(key);
  if (list) list.push(path);
  else map.set(key, [path]);
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text; // a stray percent sign
  }
}
