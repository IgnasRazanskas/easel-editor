import type { Side } from './scene-versions/merge';

/** A file of the project that differs between two versions. Paths are relative to the project. */
export interface ChangedFile {
  path: string;
  /** `conflict` while a merge needs a decision about it. */
  status: 'added' | 'changed' | 'deleted' | 'conflict';
  /** True if it was never committed. */
  isNew?: boolean;
}

export interface Branch {
  /** As Git shows it, such as `main`, or `origin/main` for one of a server. */
  name: string;
  /** For a branch of a server, the name it gets on this computer. Null for one that is here. */
  localName: string | null;
}

/** Who makes the commits. */
export interface Author {
  name: string;
  email: string;
}

/** The branch of a server that the open branch follows. */
export interface Upstream {
  /** Such as `origin/main`. */
  name: string;
  /** Commits that are only here, and only there, as of the last time Git heard from the server. */
  ahead: number;
  behind: number;
}

export interface RepositoryState {
  kind: 'repository';
  /** The open branch. Null if a commit is open that no branch leads to. */
  branch: string | null;
  /** The open commit. Null before the first one. */
  commit: string | null;
  /** Null if the open branch follows none. */
  upstream: Upstream | null;
  /** All branches, the one that was changed last first. */
  branches: Branch[];
  /** What differs from the open commit. */
  files: ChangedFile[];
  /** A merge that is not finished. */
  merge: { branch: string; message: string } | null;
  /** Why nothing can be changed until the user did something elsewhere, or null. */
  blocked: string | null;
  /** Null if Git does not know who the user is. */
  author: Author | null;
}

export type VersionControlState =
  /** Git cannot be used, for the reason in the message. */
  | { kind: 'unavailable'; message: string }
  /** The project is not in a repository. */
  | { kind: 'none' }
  | RepositoryState;

export interface Commit {
  hash: string;
  /** The first line of the message. */
  subject: string;
  /** The rest of the message. */
  body: string;
  author: string;
  /** In milliseconds since 1970. */
  date: number;
}

/** How many commits are read at a time. */
export const HISTORY_PAGE = 50;

/** A line of a text file, or `gap` where lines that are the same were left out. */
export interface DiffLine {
  kind: 'same' | 'added' | 'removed' | 'gap';
  text: string;
}

/** Two versions of a file. */
export type FileComparison =
  /** The contents of a scene or prefab, or null where the file does not exist. */
  | { kind: 'scene'; before: string | null; after: string | null; lines: DiffLine[] }
  | { kind: 'text'; lines: DiffLine[] }
  /** Not text, or too large to show. */
  | { kind: 'binary' };

/** Versions of a file that two branches changed. Null where the file does not exist. */
export interface ConflictVersions {
  isText: boolean;
  base: string | null;
  ours: string | null;
  theirs: string | null;
}

/** What the user can do. `author` is remembered in the repository if it is given. */
export type VersionControlAction =
  /** Makes a repository of the project. */
  | { action: 'init' }
  | { action: 'commit'; message: string; paths: string[]; author?: Author }
  /** Only the branch and commit the user confirmed. Returns its original message. */
  | { action: 'uncommit'; branch: string; commit: string }
  /** Brings files back to how they were in the open commit. New ones are deleted. */
  | { action: 'discard'; paths: string[] }
  /** Makes a branch and opens it. Changes that were not committed come along. */
  | { action: 'create-branch'; name: string }
  | { action: 'switch'; branch: string }
  | { action: 'merge'; branch: string; author?: Author }
  /** Sends the commits of the open branch to its server. */
  | { action: 'push' }
  /** Gets what the server has and merges it into the open branch. */
  | { action: 'pull'; author?: Author }
  /** Settles a conflict with new contents, a side of it, or the file as it is on disk. */
  | { action: 'resolve'; path: string; contents: string }
  | { action: 'resolve'; path: string; side: Side }
  | { action: 'resolve'; path: string }
  | { action: 'finish-merge'; message: string; author?: Author }
  | { action: 'abort-merge' };

/** True if a message from the renderer is something the user can do. */
export function isVersionControlAction(value: unknown): value is VersionControlAction {
  const { action, message, paths, author, name, branch, commit, path, contents, side } = (value ??
    {}) as Record<string, unknown>;
  const isText = (text: unknown): text is string => typeof text === 'string';
  const isAuthor = author === undefined || hasAuthor(author);
  switch (action) {
    case 'init':
    case 'abort-merge':
    case 'push':
      return true;
    case 'pull':
      return isAuthor;
    case 'commit':
      return isText(message) && Array.isArray(paths) && paths.every(isText) && isAuthor;
    case 'uncommit':
      return isText(branch) && isText(commit) && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit);
    case 'discard':
      return Array.isArray(paths) && paths.every(isText);
    case 'create-branch':
      return isText(name);
    case 'switch':
      return isText(branch);
    case 'merge':
      return isText(branch) && isAuthor;
    case 'resolve': {
      const isContents = contents === undefined || isText(contents);
      return isText(path) && isContents && [undefined, 'ours', 'theirs'].includes(side as Side);
    }
    case 'finish-merge':
      return isText(message) && isAuthor;
    default:
      return false;
  }
}

function hasAuthor(value: unknown): value is Author {
  const { name, email } = (value ?? {}) as Partial<Author>;
  return typeof name === 'string' && typeof email === 'string';
}
