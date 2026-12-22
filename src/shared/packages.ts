/** What a package says about itself, in the `package.json` of its folder. */
export interface PackageInfo {
  /** `displayName` in the file. */
  title?: string;
  description?: string;
  version?: string;
  author?: string;
  /** When its image was last changed, in milliseconds since 1970. Left out if it has none. */
  thumbnail?: number;
}

/** A package that projects can link by its name. */
export interface LocalPackage {
  name: string;
  folder: string | null;
  linked: boolean;
  available: boolean;
  /** Left out if the package does not describe itself. */
  info?: PackageInfo;
}

/** What to call a package: its title, or else the name that code imports it by. */
export function packageTitle({ name, info }: Pick<LocalPackage, 'name' | 'info'>): string {
  return info?.title ?? name;
}
