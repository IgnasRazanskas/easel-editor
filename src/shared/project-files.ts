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
  /** Files that are newer now: nobody changed them, or the package replaces them anyway. */
  updated: string[];
  /** Files that were left alone, because someone made or changed them. */
  kept: string[];
}
