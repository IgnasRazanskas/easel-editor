import type { Plugin } from 'vite';

export const packageManifest: string;
export const packageMount: '__packages';
export function linkedPackages(
  play?: () => Promise<{
    packageDocuments(files: { path: string; contents: string }[]): Map<string, string>;
  }>,
): Plugin;
export function registryFile(): string;
export function checkPackageName(name: string): void;
export function checkPackageFolder(root: string, folder: string): void;
export function readRegistry(): { version: number; packages: Record<string, string> };
export function readLinks(root: string): {
  version: number;
  packages: Record<string, { source: 'local' }>;
};
export function packageList(
  root: string,
  includeUnused?: boolean,
): {
  name: string;
  folder: string | null;
  linked: boolean;
  available: boolean;
}[];
export function packageFiles(folder: string): Promise<{
  entry?: string;
  scripts: string[];
  assets: string[];
  folders: string[];
}>;
