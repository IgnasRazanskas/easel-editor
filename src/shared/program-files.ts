/** Files that packages have downloaded, as the main process and the window tell each other. */
import { fileNameProblem } from './project';

export interface ProgramFile {
  /** Where to get it. If this ends in `.gz` and the name does not, the file is unpacked. */
  url: string;
  /** The checksum of the finished file, in lower case. */
  sha256: string;
  /** Its size in bytes, unpacked. */
  size: number;
}

/** By the names that the files get. */
export type ProgramFiles = Readonly<Record<string, ProgramFile>>;

/** How far a download is. */
export interface ProgramDownload {
  id: string;
  /** From 0 to 1. */
  part: number;
}

/** Larger is a mistake. */
const MAX_SIZE = 2 ** 32;

/** @returns Null if a package may ask for these files, and otherwise what is wrong with them. */
export function programFilesProblem(files: unknown): string | null {
  if (typeof files !== 'object' || files === null) return 'Expected files by their names.';
  const entries = Object.entries(files);
  if (entries.length === 0) return 'There is no file to download.';
  for (const [name, file] of entries) {
    const problem = fileNameProblem(name) ?? fileProblem(file);
    if (problem !== null) return `${name}: ${problem}`;
  }
  return null;
}

function fileProblem(file: unknown): string | null {
  const { url, sha256, size } = (file ?? {}) as Partial<Record<keyof ProgramFile, unknown>>;
  if (typeof url !== 'string' || !isSafe(url)) return 'The url has to start with https://.';
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) {
    return 'sha256 has to be 64 characters, 0-9 and a-f.';
  }
  const isSize = typeof size === 'number' && Number.isInteger(size) && size > 0 && size < MAX_SIZE;
  return isSize ? null : 'size has to be the number of bytes of the finished file.';
}

/** Nobody on the way can see or change it. This computer is for tests. */
function isSafe(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === 'https:' || (protocol === 'http:' && hostname === '127.0.0.1');
}
