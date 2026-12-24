import { dirname, join } from 'node:path';
import { asRecord } from '../../shared/records';
import { readJson, writeJson } from './json-file';
import { findOnline, isDownload } from './online-packages';
import { registryFile } from './template/easel-packages.mjs';

/**
 * Which packages the user lets run code in the editor, on this computer. That code can do all that
 * Easel can, so a project cannot decide it: it can come from anyone.
 */
export function trustFile(): string {
  return join(dirname(registryFile()), 'editor-packages.json');
}

/** Where a package comes from: a repository, or a folder that the user chose. */
export function packageSource(name: string, folder: string): string {
  const online = findOnline(name);
  return online?.downloaded && isDownload(folder) ? online.url : folder;
}

/**
 * Null if the user did not decide yet, or did for a package of the same name from elsewhere.
 * @param folder Its real path.
 */
export function editorAllowed(name: string, folder: string): boolean | null {
  const { source, allowed } = asRecord(new Map(Object.entries(readAnswers())).get(name));
  if (typeof allowed !== 'boolean') return null;
  return source === packageSource(name, folder) ? allowed : null;
}

export function setEditorAllowed(name: string, folder: string, allowed: boolean): void {
  const answer = { source: packageSource(name, folder), allowed };
  writeAnswers({ ...readAnswers(), [name]: answer });
}

/** Asks again if a package of this name is added later. */
export function forgetEditorAnswer(name: string): void {
  const { [name]: answer, ...others } = readAnswers();
  if (answer !== undefined) writeAnswers(others);
}

/** Without a file, or with a damaged one, nothing is allowed. */
function readAnswers(): Record<string, unknown> {
  return asRecord(asRecord(readJson(trustFile()))['packages']);
}

function writeAnswers(packages: Record<string, unknown>): void {
  writeJson(trustFile(), { version: 1, packages });
}
