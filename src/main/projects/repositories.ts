import { mkdirSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  compareVersions,
  isVersionName,
  suggestedVersion,
  type PackageVersion,
} from '../../shared/packages';
import { git } from './git';
import { registryFile } from './template/easel-packages.mjs';

const MAX_VERSIONS = 200;
/** For the names of all commits of a branch, which is about two million of them. */
const MAX_HISTORY_BYTES = 100_000_000;
/** What Git calls all of the history. */
const EVERYTHING = '--depth=2147483647';

/** A repository that is looked at. Its files are only fetched when they are asked for. */
export interface Repository {
  readonly url: string;
  /** The tags that name a version, newest first, and then the default branch. */
  readonly versions: PackageVersion[];
  /** The version to use when none is chosen. */
  readonly suggested: PackageVersion;
  /** The names of the files and folders at the top of a version. */
  names(commit: string): Promise<string[]>;
  /** Rejects if the version has no such file, or if it is too large. */
  read(commit: string, path: string, maxBytes?: number): Promise<Buffer>;
  /**
   * Whether a commit belongs to the repository: a version, or in the history of the default branch.
   * A site also gives out the commits that strangers propose, under the same address.
   */
  has(commit: string): Promise<boolean>;
  /** Writes the files of a commit into an empty folder. */
  checkOut(commit: string, folder: string): Promise<void>;
}

export type OpenRepository = (url: string) => Promise<Repository>;

/** Has a folder for each online package, with one for its description and one for its files. */
export function downloadsFolder(): string {
  return join(dirname(registryFile()), 'package-downloads');
}

/** Looks at repositories until the action is done, each of which is fetched once. */
export async function withRepositories<T>(
  action: (open: OpenRepository) => Promise<T>,
): Promise<T> {
  const opened = new Map<string, { folder: string; repository: Promise<Repository> }>();
  const open: OpenRepository = (url) => {
    const known = opened.get(url);
    if (known) return known.repository;
    mkdirSync(downloadsFolder(), { recursive: true });
    const folder = mkdtempSync(join(downloadsFolder(), '.check-'));
    const repository = openRepository(url, folder);
    opened.set(url, { folder, repository });
    return repository;
  };
  try {
    return await action(open);
  } finally {
    for (const { folder, repository } of opened.values()) {
      await repository.catch(() => undefined); // Git may still write to it
      await removeFolder(folder);
    }
  }
}

export async function removeFolder(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(console.error);
}

async function openRepository(url: string, folder: string): Promise<Repository> {
  const cwd = downloadsFolder();
  const run = async (args: readonly string[], maxBytes?: number): Promise<string> =>
    (await git(['-C', folder, ...args], cwd, maxBytes)).toString('utf8').trim();
  // Only the commits that have a name. What else is needed is fetched when asked for.
  const partial = ['--depth=1', '--no-single-branch', '--filter=tree:0'];
  await git(['clone', '--bare', '--quiet', ...partial, '--', url, folder], cwd);

  const format = '%(refname:strip=2)%09%(objectname)%09%(*objectname)%09%(creatordate:iso-strict)';
  const tags = await run(['for-each-ref', `--format=${format}`, 'refs/tags']);
  const versions = tags
    .split('\n')
    .map((line): PackageVersion => {
      const [name = '', object = '', commit = '', date = ''] = line.split('\t');
      return { name, commit: commit || object, date };
    })
    .filter(({ name }) => isVersionName(name))
    .sort((a, b) => compareVersions(b.name, a.name))
    .slice(0, MAX_VERSIONS);
  let branch: PackageVersion | undefined;
  try {
    const name = await run(['symbolic-ref', '--short', 'HEAD']);
    const latest = await run(['log', '-1', '--format=%H%x09%cI', 'HEAD']);
    const [commit = '', date = ''] = latest.split('\t');
    branch = { name, commit, date, branch: true };
    versions.push(branch);
  } catch {
    // It has no default branch.
  }
  const suggested = suggestedVersion(versions);
  if (!suggested) throw new Error('The repository is empty.');

  let history: Promise<ReadonlySet<string>> | undefined;
  const readHistory = async (): Promise<ReadonlySet<string>> => {
    if (!branch) return new Set();
    await run(['fetch', '--quiet', EVERYTHING, 'origin', `refs/heads/${branch.name}`]);
    // A list, because asking about one commit would fetch it, wherever it is from.
    return new Set((await run(['rev-list', branch.commit], MAX_HISTORY_BYTES)).split('\n'));
  };

  return {
    url,
    versions,
    suggested,
    names: async (commit) => (await run(['ls-tree', '--name-only', '-z', commit])).split('\0'),
    read: (commit, path, maxBytes) =>
      git(['-C', folder, 'show', `${commit}:${path}`], cwd, maxBytes),
    has: async (commit) =>
      versions.some((version) => version.commit === commit) ||
      (await (history ??= readHistory())).has(commit),
    checkOut: async (commit, target) => {
      // What it wrote elsewhere before is not there.
      await rm(join(folder, 'index'), { force: true });
      const places = [`--git-dir=${folder}`, `--work-tree=${target}`];
      await git([...places, 'read-tree', '--reset', '-u', commit], cwd);
    },
  };
}

/** Clones a repository with all of its history, so that the user can change it and publish that. */
export async function cloneRepository(url: string, commit: string, folder: string): Promise<void> {
  const cwd = downloadsFolder();
  mkdirSync(cwd, { recursive: true });
  await git(['clone', '--quiet', '--', url, folder], cwd);
  const head = (await git(['-C', folder, 'rev-parse', 'HEAD'], cwd)).toString('utf8').trim();
  // Stay on the branch if that is the version, as commits belong on one.
  if (head !== commit) await git(['-C', folder, 'checkout', '--quiet', '--detach', commit], cwd);
}
