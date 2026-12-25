import type { Plugin } from 'vite';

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
