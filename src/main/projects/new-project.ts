import { existsSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import {
  isProjectTemplate,
  type NewProjectPackage,
  type NewProjectPlace,
  type NewProjectRequest,
} from '../../shared/new-project';
import { asRecord } from '../../shared/records';
import { readJson, writeJson } from './json-file';
import { previewFolder, readOnline } from './online-packages';
import { readPackageInfo } from './package-info';
import { fileNameOf } from './project-info';
import { readRegistry } from './template/easel-packages.mjs';

const DEFAULT_NAME = 'My Game';
/** Leaves room for the paths of the files in the folder, which Windows limits. */
const MAX_NAME = 100;

/** Remembers for the user where the last new project was made. */
export class NewProjectFolder {
  constructor(private readonly file: string) {}

  /** Null if no project was made yet, or the folder is gone. */
  read(): string | null {
    const { folder } = asRecord(readJson(this.file));
    return typeof folder === 'string' && isFolder(folder) ? folder : null;
  }

  save(folder: string): void {
    try {
      writeJson(this.file, { folder: resolve(folder) });
    } catch (error) {
      console.error('The folder for new projects could not be saved', error);
    }
  }
}

/** Where a new project would be: in a folder with its name. Tells why it cannot be there, if so. */
export async function checkNewProject(name: string, folder: string): Promise<NewProjectPlace> {
  const title = name.trim();
  const place = folder.trim();
  const path = join(place, title);
  const problem = nameProblem(title) ?? folderProblem(place);
  if (problem !== null) return { path, problem };
  try {
    if ((await readdir(path)).length === 0) return { path, problem: null };
    return { path, problem: `There is already a folder named ${title} here, with files in it.` };
  } catch (error) {
    const isFree = (error as NodeJS.ErrnoException).code === 'ENOENT';
    return { path, problem: isFree ? null : `There is already something named ${title} here.` };
  }
}

function nameProblem(name: string): string | null {
  if (name === '') return 'Type a name for the project.';
  if (name.length > MAX_NAME) return `The name can have at most ${MAX_NAME} characters.`;
  if (/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) return 'Windows does not allow this name.';
  if (fileNameOf(name) === name.replace(/\s+/g, ' ')) return null;
  return 'The name cannot start or end with a dot, or have any of < > : " / \\ | ? * in it.';
}

function folderProblem(folder: string): string | null {
  if (folder === '') return 'Choose where to make the project.';
  if (!isAbsolute(folder)) return 'The location has to be a full path, such as one from Browse.';
  return isFolder(folder) ? null : 'The location does not exist. Choose another folder.';
}

/** `My Game`, or the first of `My Game 2`, `My Game 3`… that the folder does not have. */
export function freeName(folder: string): string {
  let name = DEFAULT_NAME;
  for (let i = 2; existsSync(join(folder, name)); i++) name = `${DEFAULT_NAME} ${i}`;
  return name;
}

/** The packages of this computer: folders of the user, and those listed from repositories. */
export function packagesForNew(): NewProjectPackage[] {
  try {
    const folders = Object.entries(readRegistry().packages).filter(([, path]) => isFolder(path));
    const places = new Map(Object.keys(readOnline()).map((name) => [name, previewFolder(name)]));
    for (const [name, path] of folders) places.set(name, path);
    return [...places]
      .map(([name, path]) => describe(name, path))
      .sort((a, b) => a.title.localeCompare(b.title));
  } catch (error) {
    console.error(error); // the Package Manager says what is wrong with the list
    return [];
  }
}

function describe(name: string, folder: string): NewProjectPackage {
  try {
    const { title = name, description } = readPackageInfo(folder) ?? {};
    return { name, title, ...(description ? { description } : {}) };
  } catch {
    return { name, title: name };
  }
}

export function isNewProjectRequest(value: unknown): value is NewProjectRequest {
  const { name, folder, template, packages } = asRecord(value);
  return (
    typeof name === 'string' &&
    typeof folder === 'string' &&
    isProjectTemplate(template) &&
    Array.isArray(packages) &&
    packages.every((item) => typeof item === 'string')
  );
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
