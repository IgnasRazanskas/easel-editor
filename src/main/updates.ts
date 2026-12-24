import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareVersions, isVersionName } from '../shared/packages';
import { asRecord, isRecord } from '../shared/records';
import type { Changelog, Release } from '../shared/updates';
import { git, GitError } from './projects/git';
import { readJson, writeJson } from './projects/json-file';

/** Where Easel is released. */
export const REPOSITORY = 'https://github.com/IgnasRazanskas/easel-editor';

const REQUEST_TIMEOUT = 20_000;

/** Asks for a page, like `fetch`. */
export type Request = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Finds out which versions of Easel there are, for users who only installed it. GitHub lists the
 * releases of a public repository to anyone. For one that is not public, the user's own Git reads
 * the tags instead, which have the same changelogs as their messages, see `scripts/release.mjs`.
 */
export class Updates {
  private checking: Promise<Changelog> | null = null;

  /**
   * @param file Keeps what was found, to show it at once the next time and without internet.
   * @param current The version of Easel that is running.
   */
  constructor(
    private readonly file: string,
    private readonly current: string,
    private readonly repository: string,
    private readonly request: Request,
  ) {}

  /** What was found the last time. */
  read(): Changelog {
    const { releases } = asRecord(readJson(this.file));
    return this.changelog(Array.isArray(releases) ? releases.filter(isRelease) : []);
  }

  /** Looks for new versions. Rejects with a message for the user if that is not possible. */
  check(): Promise<Changelog> {
    this.checking ??= this.fetch().finally(() => (this.checking = null));
    return this.checking;
  }

  private async fetch(): Promise<Changelog> {
    const releases =
      (await listReleases(this.repository, this.request)) ?? (await fetchTags(this.repository));
    releases.sort((a, b) => compareVersions(b.version, a.version));
    writeJson(this.file, { version: 1, releases });
    return this.changelog(releases);
  }

  private changelog(releases: Release[]): Changelog {
    return { current: this.current, releases, downloads: `${this.repository}/releases` };
  }
}

/** Reads the list of releases on GitHub. Null for a repository that is elsewhere or not public. */
async function listReleases(repository: string, request: Request): Promise<Release[] | null> {
  const [, name] = /^https:\/\/github\.com\/([^/]+\/[^/]+)$/.exec(repository) ?? [];
  if (!name) return null;
  let response: Response;
  let list: unknown;
  try {
    response = await request(`https://api.github.com/repos/${name}/releases?per_page=100`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });
    list = response.ok ? await response.json() : null;
  } catch (error) {
    throw new Error('Could not reach GitHub. Check your internet connection.', { cause: error });
  }
  if (response.status === 404) return null;
  if (!Array.isArray(list)) {
    throw new Error(`GitHub did not list the releases (${response.status}). Try again later.`);
  }
  return list.flatMap((item: unknown): Release[] => {
    const { tag_name: tag, published_at: date, body, draft, prerelease } = asRecord(item);
    if (typeof tag !== 'string' || !isVersionName(tag) || typeof date !== 'string') return [];
    if (draft === true || prerelease === true) return [];
    const notes = typeof body === 'string' ? body.trim() : '';
    return [{ version: tag.replace(/^v/, ''), date, notes }];
  });
}

/** Reads the tags of a repository, without its files or the commits in between. */
async function fetchTags(repository: string): Promise<Release[]> {
  const folder = await mkdtemp(join(tmpdir(), 'easel-releases-'));
  try {
    await git(['init', '--quiet', '--bare', folder], folder);
    const only = ['--quiet', '--no-tags', '--depth=1', '--filter=tree:0'];
    // Git fails if there is nothing to fetch, as before the first release, so it gets HEAD too.
    const refs = ['HEAD', 'refs/tags/v*:refs/tags/v*'];
    await git(['-C', folder, 'fetch', ...only, '--', repository, ...refs], folder);
    const fields = ['objecttype', 'refname:strip=2', 'creatordate:iso-strict', 'contents:body'];
    const format = fields.map((field) => `%(${field})%00`).join('');
    const args = ['-C', folder, 'for-each-ref', `--format=${format}`, 'refs/tags'];
    return parseTags((await git(args, folder)).toString('utf8'));
  } catch (error) {
    const { cause } = error as Error;
    if (!(cause instanceof GitError && cause.isMissing)) throw error;
    const message =
      'The releases of Easel are not public. To see them, install Git from https://git-scm.com, ' +
      'sign in to an account with access, and restart Easel.';
    throw new Error(message, { cause: error });
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(console.error);
  }
}

function parseTags(output: string): Release[] {
  const values = output.split('\0');
  const releases: Release[] = [];
  for (let i = 0; i + 4 < values.length; i += 4) {
    const [type = '', name = '', date = '', notes = ''] = values.slice(i, i + 4);
    // A tag without a message of its own would show that of its commit.
    if (type.trim() !== 'tag' || !isVersionName(name)) continue;
    releases.push({ version: name.replace(/^v/, ''), date, notes: notes.trim() });
  }
  return releases;
}

function isRelease(value: unknown): value is Release {
  if (!isRecord(value)) return false;
  const { version, date, notes } = value;
  return [version, date, notes].every((text) => typeof text === 'string');
}
