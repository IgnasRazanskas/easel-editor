import type { ESTree, Plugin } from 'vite';

interface SourceFile {
  path: string;
  contents: string;
}
/** A type of component of a package, as Easel reads it. */
interface ComponentType {
  type: string;
  property: string;
  fields: object[];
}

export const packageManifest: string;
export const packageMount: '__packages';
export const packageApi: number;
export function gameApi(root: string): number;
export function linkedPackages(
  play?: () => Promise<{
    packageDocuments(files: SourceFile[], types?: ComponentType[]): Map<string, string>;
    readComponentTypes(
      name: string,
      files: SourceFile[],
    ): { types: ComponentType[]; problems: string[] };
  }>,
): Plugin;
/** The files that games load scripts from, also those of packages. */
export function listScripts(root: string): Promise<string[]>;
/** A class at the top level of a file. */
export interface ScriptClass {
  name: string;
  /** The same, or null if it has none and the name is that of the file. */
  id: string | null;
  /** What imports call it, or null if it is not exported. */
  exported: string | null;
  base: string;
}
/** The files with classes that extend one of a package, directly or through others. */
export function findScripts(
  paths: readonly string[],
  name: string,
  base: string,
  parse: (path: string, code: string) => ESTree.Program,
): Promise<{ path: string; classes: ScriptClass[] }[]>;
/** Writes what comments say with these tags into the classes. Undefined if there is nothing to write. */
export function addScriptTags(
  code: string,
  known: ReadonlySet<string>,
  parse: (code: string) => ESTree.Program,
): string | undefined;
/** Leaves out what is in some functions of classes. Everything else stays in its place. */
export function emptyFunctions(
  code: string,
  program: ESTree.Program,
  without: readonly string[],
  ids: readonly (string | null)[],
): string;
export function registryFile(): string;
export function ownFoldersFile(): string;
export function versionsFolder(): string;
export function versionFolder(url: string, commit: string): string;
export function checkPackageName(name: string): void;
export function isPrepareModule(path: unknown): path is string;
export function isScriptTag(name: unknown): name is string;
export function checkPackageFolder(root: string, folder: string): void;
export function readRegistry(): { version: number; packages: Record<string, string> };
export interface PackageLink {
  source: 'local';
  /** Where the package can be downloaded, and the name of the version the project uses. */
  url?: string;
  version?: string;
  /** The version itself. Without it, the project uses the one copy of this computer. */
  commit?: string;
  /** True if the project only has it because another package needs it. */
  auto?: boolean;
}
export function readLinks(root: string): {
  version: number;
  packages: Record<string, PackageLink>;
};
export function readOwnFolders(): {
  version: number;
  projects: Record<string, Record<string, string>>;
};
export function ownFoldersKey(
  root: string,
  list: { projects: Record<string, unknown> },
): string | undefined;
export function packageList(
  root: string,
  includeUnused?: boolean,
): {
  name: string;
  folder: string | null;
  linked: boolean;
  available: boolean;
  /** Set for a folder that the user works on in this project only. */
  own?: true;
  /** The repository of the version that the project uses. Its files are not to be changed. */
  url?: string;
}[];
export function packageFiles(folder: string): Promise<{
  entry?: string;
  scripts: string[];
  assets: string[];
  /** Those with scripts and assets. */
  folders: string[];
  /** The files that describe types of components. */
  components: string[];
  /** The module that runs when a game starts, and all that it can import from its folder. */
  gameEntry?: string;
  gameScripts: string[];
}>;
