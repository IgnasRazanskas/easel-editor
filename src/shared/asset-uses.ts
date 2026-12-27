/** What the editor tells the user before it deletes assets. */

/** The kinds of files that can use an asset, in the order they are listed. */
export const ASSET_USER_KINDS = [
  'scene',
  'prefab',
  'material',
  'animation graph',
  'sprite',
  'script',
  'game settings',
  'other',
] as const;

export type AssetUserKind = (typeof ASSET_USER_KINDS)[number];

/** A file that uses something of what is about to be deleted. */
export interface AssetUser {
  /** Relative to the project. Null for the open scene if it was never saved. */
  path: string | null;
  kind: AssetUserKind;
  /** The files to be deleted that it uses, as paths like those of assets. */
  uses: string[];
}

/** The open scene, which can differ from its file. */
export interface OpenScene {
  /** Its file, relative to the project. Null if it has none there. */
  path: string | null;
  contents: string;
}

export interface DeleteQuestion {
  /** How many files would be deleted. */
  fileCount: number;
  /** What the system calls where they go. */
  trash: 'Recycle Bin' | 'Trash';
  /** Null if the project could not be searched. */
  users: AssetUser[] | null;
}
