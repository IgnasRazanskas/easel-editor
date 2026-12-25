import { FORMER_PARTS } from '../../shared/former-parts';
import {
  isVersionName,
  PACKAGE_USES,
  type PackageScriptTemplate,
  type PackageUse,
} from '../../shared/packages';
import { isRecord } from '../../shared/records';
import { isScriptFile } from '../../shared/script-template';
import { repositoryUrl } from './repository-url';
import { checkPackageName, isPrepareModule, isScriptTag } from './template/easel-packages.mjs';

/** Another package that a package uses. */
export interface PackageDependency {
  /** The name that code imports it by. */
  name: string;
  /** The address of its repository. */
  url: string;
  /** The oldest version that works. Newer ones do too, until the first number changes. */
  version: string;
  /** True if the package also works without it. */
  optional: boolean;
}

/** What a package needs, from the object `easel` in its `package.json`. */
export interface PackageNeeds {
  /** The oldest version of the API for packages. Undefined for a package that says nothing. */
  api?: number;
  /**
   * What the package is always called. Only with `api`: its name is then in saved scenes and in
   * other packages, so it has to be the same everywhere.
   */
  name?: string;
  dependencies: PackageDependency[];
  /** What its code for the editor wants to do outside of the window. Left out if it is nothing. */
  uses?: PackageUse[];
  /** The scripts that it offers to start from. Left out if there are none. */
  scriptTemplates?: PackageScriptTemplate[];
  /** What is wrong with the object, in words for the author of the package. */
  problems: string[];
}

/**
 * Reads what a package needs. A package without `easel` needs nothing and works as it always did:
 * npm's own `dependencies` and `peerDependencies` have no meaning for Easel.
 * @param data What is in the `package.json`. Anything can be in there.
 */
export function readPackageNeeds(data: Readonly<Record<string, unknown>>): PackageNeeds {
  const { easel } = data;
  const needs: PackageNeeds = { dependencies: [], problems: [] };
  if (easel === undefined) return needs;
  if (!isRecord(easel)) {
    needs.problems.push('"easel" has to be an object.');
    return needs;
  }
  const { api, dependencies, prepare, scriptTags, scriptTemplates, uses } = easel;
  if (typeof api === 'number' && Number.isInteger(api) && api >= 2) needs.api = api;
  else needs.problems.push('"easel.api" has to be a whole number of 2 or more.');
  const own = ownName(data);
  if (own === null) {
    needs.problems.push('"name" has to be what code imports the package by, such as "inventory".');
  } else if (isReserved(own)) {
    needs.problems.push(`The name "${own}" is reserved. Choose another "name".`);
  } else if (needs.api !== undefined) needs.name = own;
  if (uses !== undefined) {
    if (!Array.isArray(uses) || !uses.every(isUse)) {
      needs.problems.push(`"easel.uses" has to be a list with ${PACKAGE_USES.join(', ')} in it.`);
    } else if (uses.length > 0) needs.uses = PACKAGE_USES.filter((use) => uses.includes(use));
  }
  if (prepare !== undefined) {
    if (!isPrepareModule(prepare)) {
      needs.problems.push(
        '"easel.prepare" has to be a module of the package, such as "prepare.js".',
      );
    } else if (!needs.uses?.includes('programs')) {
      needs.problems.push('"easel.prepare" only runs with "programs" in "easel.uses".');
    }
  }
  if (scriptTags !== undefined && !(Array.isArray(scriptTags) && scriptTags.every(isScriptTag))) {
    needs.problems.push('"easel.scriptTags" has to be a list of names, such as ["server"].');
  }
  if (scriptTemplates !== undefined) {
    if (!Array.isArray(scriptTemplates) || !scriptTemplates.every(isScriptTemplate)) {
      needs.problems.push(
        '"easel.scriptTemplates" has to be a list such as [{ "title": "Bot", "file": "templates/bot.ts" }].',
      );
    } else if (scriptTemplates.length > 0) {
      needs.scriptTemplates = scriptTemplates.map(({ title, file }) => ({ title, file }));
    }
  }
  if (dependencies === undefined) return needs;
  if (!isRecord(dependencies)) {
    needs.problems.push('"easel.dependencies" has to be an object.');
    return needs;
  }
  for (const [name, value] of Object.entries(dependencies)) {
    try {
      needs.dependencies.push(readDependency(name, value, own));
    } catch (error) {
      needs.problems.push(`"easel.dependencies.${name}": ${(error as Error).message}`);
    }
  }
  return needs;
}

function isUse(value: unknown): value is PackageUse {
  return PACKAGE_USES.includes(value as PackageUse);
}

function isScriptTemplate(value: unknown): value is PackageScriptTemplate {
  const { title, file } = isRecord(value) ? value : {};
  if (typeof title !== 'string' || title.trim() === '' || typeof file !== 'string') return false;
  return /^(?!\.\.?\/)[\w-][\w ./-]*$/.test(file) && !file.includes('..') && isScriptFile(file);
}

/** The name of a package without the scope that npm has. Null if it cannot be used in Easel. */
export function ownName(data: Readonly<Record<string, unknown>>): string | null {
  const { name: full } = data;
  if (typeof full !== 'string') return null;
  const name = full.replace(/^@[^/]*\//, '');
  try {
    checkPackageName(name);
    return name;
  } catch {
    return null;
  }
}

/** Names that only packages of Easel itself get, and what its own component types start with. */
function isReserved(name: string): boolean {
  if (FORMER_PARTS.some((part) => part.package === name)) return false;
  return name === 'script' || name.startsWith('easel');
}

/** Throws for a package that always has another name. */
export function checkFixedName({ name: fixed }: PackageNeeds, name: string): void {
  if (fixed === undefined || fixed === name) return;
  throw new Error(
    `This package is always called "${fixed}", because scenes and other packages use that name. It cannot be "${name}".`,
  );
}

function readDependency(name: string, value: unknown, own: unknown): PackageDependency {
  checkPackageName(name);
  if (name === own) throw new Error('A package cannot need itself.');
  const { url, version, optional = false } = isRecord(value) ? value : {};
  if (typeof url !== 'string') throw new Error('It needs "url", the address of its repository.');
  if (typeof version !== 'string' || !isVersionName(version)) {
    throw new Error('It needs "version", the oldest one that works, such as "1.0.0".');
  }
  if (typeof optional !== 'boolean') throw new Error('"optional" has to be true or false.');
  return { name, url: repositoryUrl(url), version: version.replace(/^v/i, ''), optional };
}
