import type { Branch, ChangedFile, Commit, DiffLine } from '../../shared/version-control';
import type { GitError } from '../projects/git';

/*
 * Reads what Git prints. The commands ask for lists that end each item with a NUL, so names can
 * have any characters in them.
 */

export interface Status {
  branch: string | null;
  commit: string | null;
  files: ChangedFile[];
}

/** Reads `git status --porcelain=v2 --branch -z`. @param prefix The project in the repository. */
export function parseStatus(output: string, prefix: string): Status {
  const status: Status = { branch: null, commit: null, files: [] };
  const files = new Map<string, ChangedFile>();
  for (const line of output.split('\0')) {
    const [kind = '', ...fields] = line.split(' ');
    if (kind === '#') {
      const [name, value = ''] = fields;
      if (name === 'branch.oid' && value !== '(initial)') status.commit = value;
      if (name === 'branch.head' && value !== '(detached)') status.branch = value;
      continue;
    }
    // How many fields there are before the path, which can have spaces.
    const skipped = { '1': 7, u: 9, '?': 0 }[kind];
    if (skipped === undefined) continue;
    const full = fields.slice(skipped).join(' ');
    // A name that ends like this is another repository in this one.
    if (!full.startsWith(prefix) || full.endsWith('/')) continue;
    const path = full.slice(prefix.length);
    const file = changedFile(kind, fields[0] ?? '', path);
    // Taken out of Git and still there: it is listed as deleted, and again as new.
    if (file) files.set(path, files.has(path) ? { path, status: 'changed' } : file);
  }
  status.files = [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
  return status;
}

/** @param codes What happened to it in the index and then in the folder, such as `.M`. */
function changedFile(kind: string, codes: string, path: string): ChangedFile | null {
  if (kind === '?') return { path, status: 'added', isNew: true };
  if (kind === 'u') return { path, status: 'conflict' };
  const [index, folder] = codes;
  if (index === 'A' && folder === 'D') return null; // it is in neither
  if (index === 'D' || folder === 'D') return { path, status: 'deleted' };
  return { path, status: index === 'A' || folder === 'A' ? 'added' : 'changed' };
}

export const BRANCH_FORMAT = '%(refname)%00%(refname:lstrip=2)%00%(refname:lstrip=3)%00%(symref)';

/** Reads `git for-each-ref` with {@link BRANCH_FORMAT}. */
export function parseBranches(output: string): Branch[] {
  return output.split('\n').flatMap((line) => {
    const [ref = '', name = '', localName = '', target = ''] = line.split('\0');
    // `origin/HEAD` only says which branch of the server is the main one.
    if (name === '' || target !== '') return [];
    return [{ name, localName: ref.startsWith('refs/remotes/') ? localName : null }];
  });
}

export const COMMIT_FORMAT = '%H%x1f%an%x1f%aI%x1f%s%x1f%b';

/** Reads `git log -z` with {@link COMMIT_FORMAT}. */
export function parseCommits(output: string): Commit[] {
  return output.split('\0').flatMap((item) => {
    const [hash = '', author = '', date = '', subject = '', body = ''] = item.split('\x1f');
    if (hash === '') return [];
    return [{ hash, author, date: Date.parse(date), subject, body: body.trim() }];
  });
}

/** Reads `git diff-tree --name-status -z`. */
export function parseNameStatus(output: string): ChangedFile[] {
  const items = output.split('\0');
  const files: ChangedFile[] = [];
  for (let i = 0; i + 1 < items.length; i += 2) {
    const status = { A: 'added', D: 'deleted' }[items[i]!] ?? 'changed';
    files.push({ path: items[i + 1]!, status: status as ChangedFile['status'] });
  }
  return files;
}

/** More of a file is not shown. */
const MAX_LINES = 2000;

/** Reads the changes of one file from `git diff`. */
export function parseDiff(output: string): DiffLine[] {
  const kinds = { ' ': 'same', '+': 'added', '-': 'removed' } as const;
  const lines: DiffLine[] = [];
  let isInside = false;
  for (const line of splitLines(output)) {
    const header = /^@@ (.+?) @@/.exec(line);
    if (header) {
      isInside = true;
      lines.push({ kind: 'gap', text: header[1]! });
    } else if (isInside) {
      const kind = kinds[line[0] as keyof typeof kinds] as DiffLine['kind'] | undefined;
      if (kind) lines.push({ kind, text: line.slice(1) });
    }
  }
  return limit(lines);
}

/** All lines of a file that was added or removed. */
export function wholeFile(text: string, kind: 'added' | 'removed'): DiffLine[] {
  const lines = splitLines(text);
  if (lines.at(-1) === '') lines.pop();
  return limit(lines.map((line) => ({ kind, text: line })));
}

function limit(lines: DiffLine[]): DiffLine[] {
  if (lines.length <= MAX_LINES) return lines;
  const text = `${lines.length - MAX_LINES} more lines are not shown`;
  return [...lines.slice(0, MAX_LINES), { kind: 'gap', text }];
}

function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

/** Null if it is not text. */
export function toText(contents: Buffer): string | null {
  if (contents.subarray(0, 8000).includes(0)) return null;
  return contents.toString('utf8').replace(/^\uFEFF/, '');
}

/** What went wrong, for the user. */
export function explain(error: GitError): string {
  const { output } = error;
  if (error.isMissing) {
    return 'Version control needs Git. Install it from https://git-scm.com and restart Easel.';
  }
  if (error.isTooSlow) return 'Git took too long. Try again.';
  if (/index\.lock/.test(output)) {
    return 'Another program is using Git in this project. Try again when it is done.';
  }
  const overwritten = /would be overwritten by \w+:\n((?:\t.+\n?)+)/.exec(output)?.[1];
  if (overwritten) {
    const files = overwritten.trim().split(/\n\t/);
    return `Commit your changes to ${listed(files)} first, because the other branch has another version.`;
  }
  if (/unrelated histories/.test(output)) {
    return 'These branches have no commit in common, so they cannot be merged.';
  }
  if (/dubious ownership/.test(output)) {
    return 'Git does not trust this folder, because it belongs to another user of this computer. Add it to safe.directory in the settings of Git.';
  }
  // Without words of Git itself, it is most likely what a hook of the repository says.
  const lines = splitLines(output).filter((line) => line.trim() !== '');
  return error.reason ?? (lines.slice(-8).join('\n') || error.message);
}

const MAX_LISTED = 3;

function listed(files: readonly string[]): string {
  const rest = files.length - MAX_LISTED;
  return files.slice(0, MAX_LISTED).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
}
