import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
  packageOfType,
  readComponentTypes,
  type ComponentTypes,
} from '../../shared/component-types';
import { EASEL_API, type LocalPackage } from '../../shared/packages';
import { asRecord } from '../../shared/records';
import { isTurnedOff } from './editor-trust';
import { stateOfFolder } from './package-states';
import { readCondition } from './script-parser';
import { packageFiles } from './template/easel-packages.mjs';

/** Has a file for each type of component that a package adds. */
const COMPONENTS_FOLDER = 'components';

/**
 * Fills in the types of components and templates of scripts that packages add, and what is wrong with
 * those of the project.
 * Nothing of a package runs for that, so the user does not have to allow it.
 */
export async function describeComponents(items: readonly LocalPackage[]): Promise<void> {
  /** The packages by what their components are for scripts. */
  const owners = new Map<string, string>();
  for (const item of items) {
    const { name, folder, available, linked } = item;
    if (!available || !folder) continue;
    const { title, needs } = stateOfFolder(name, folder);
    const { api = 1 } = needs;
    const problems: string[] = [];
    try {
      if (isTurnedOff(item, realpathSync(folder))) item.off = true;
      if (api > EASEL_API) continue; // newer ones can have what looks wrong to this Easel
      if (api === 1) problems.push(...findUnread(name, folder));
      const { types, problems: mistakes } = await componentTypesIn(name, folder);
      if (types.length > 0) item.components = types;
      problems.push(...mistakes);
      const { scriptTemplates = [] } = needs;
      if (scriptTemplates.length > 0 && !item.off) item.scriptTemplates = scriptTemplates;
      for (const { title: called, file } of scriptTemplates) {
        if (existsSync(join(folder, file))) continue;
        problems.push(`The template "${called}" for scripts has no file ${file}.`);
      }
    } catch {
      continue; // opening the project tells that the package cannot be read
    }
    if (!linked) continue;
    for (const { type, property } of item.components ?? []) {
      const owner = owners.get(property);
      if (owner) {
        problems.push(
          `Its component "${type}" is entity.${property} for scripts, and so is one of ${owner}. A game can only use one of the two packages.`,
        );
      } else owners.set(property, title);
    }
    if (problems.length > 0) {
      const texts = problems.map((problem) => `${title}: ${problem}`);
      item.problems = [...(item.problems ?? []), ...texts];
    }
  }
}

/** Reads the types of components that a package in a folder adds. */
export async function componentTypesIn(name: string, folder: string): Promise<ComponentTypes> {
  const { components } = await packageFiles(folder);
  const files = components.map((path) => ({
    path,
    contents: readFileSync(join(folder, path), 'utf8'),
  }));
  return readComponentTypes(name, files, readCondition);
}

/** Files that look like types of components in a package that does not say it needs an API. */
function findUnread(name: string, folder: string): string[] {
  let names: string[];
  try {
    names = readdirSync(join(folder, COMPONENTS_FOLDER));
  } catch {
    return [];
  }
  const isType = (file: string): boolean => {
    try {
      const text = readFileSync(join(folder, COMPONENTS_FOLDER, file), 'utf8');
      const { type } = asRecord(JSON.parse(text));
      return typeof type === 'string' && packageOfType(type) === name;
    } catch {
      return false;
    }
  };
  if (!names.some((file) => file.endsWith('.json') && isType(file))) return [];
  return [
    `Its components are left out until its package.json has "easel": { "api": ${EASEL_API} }.`,
  ];
}
