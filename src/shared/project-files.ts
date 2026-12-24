/** Files of the project outside of `public/`, as packages that extend the editor use them. */

export interface ListedFile {
  /** Relative to the project, with forward slashes. */
  path: string;
  size: number;
}

/** What happened to the files of a project when a package put a folder of its own there. */
export interface InstallResult {
  /** Files that were not there. All are relative to the project. */
  added: string[];
  /** Files that nobody changed since the package put them there, and that are newer now. */
  updated: string[];
  /** Files that were left alone, because someone made or changed them. */
  kept: string[];
}
