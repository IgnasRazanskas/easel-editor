import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { mergeScenes } from '../../shared/scene-versions/merge';
import { hasObjects, parseSavedScene } from '../../shared/scene-versions/saved-scene';
import {
  HISTORY_PAGE,
  type Author,
  type ChangedFile,
  type Commit,
  type ConflictVersions,
  type FileComparison,
  type RepositoryState,
  type VersionControlAction,
  type VersionControlState,
} from '../../shared/version-control';
import { GitError, runGit } from '../projects/git';
import { resolveInside } from '../projects/paths';
import {
  BRANCH_FORMAT,
  COMMIT_FORMAT,
  explain,
  parseBranches,
  parseCommits,
  parseDiff,
  parseNameStatus,
  parseStatus,
  toText,
  wholeFile,
} from './git-output';

/** On top of the settings of the user, whose own repository this is. */
const CONFIG = [
  // A program that a project from someone else could start just by being looked at.
  'core.fsmonitor=false',
  'core.longpaths=true',
  'color.ui=false',
  'log.showSignature=false',
  'merge.autoStash=false',
  'rerere.enabled=false',
];

/** Larger files are not compared. */
const MAX_BYTES = 16_000_000;

/** For a project that does not have a `.gitignore`. */
const IGNORED = 'node_modules/\ndist/\n';

/** Keeps Git from merging these line by line, so all that both sides changed is left to Easel. */
const ATTRIBUTES = '\n*.scene.json merge=binary\n*.prefab.json merge=binary\n';

/** What only one of the commands that Git can be in the middle of leaves behind. */
const OPERATIONS = {
  'rebase-merge': 'A rebase',
  'rebase-apply': 'A rebase',
  CHERRY_PICK_HEAD: 'A cherry-pick',
  REVERT_HEAD: 'A revert',
};

/** Has a command read the files that it is about from its input, however many there are. */
const FROM_INPUT = ['--pathspec-from-file=-', '--pathspec-file-nul'];

/** Where the project is in Git. */
interface Location {
  gitFolder: string;
  /** From the top of the repository to the project, ending with a slash. Empty at the top. */
  prefix: string;
}

/** The project in Git. Paths are relative to the project, which can be a part of a repository. */
export class Repository {
  /** @param root The folder of the project. */
  constructor(private readonly root: string) {}

  read(): Promise<VersionControlState> {
    return this.explained(async () => {
      let location: Location | null;
      try {
        location = await this.locate();
      } catch (error) {
        if (!(error instanceof GitError)) throw error;
        return { kind: 'unavailable', message: explain(error) };
      }
      return location ? this.readState(location) : { kind: 'none' };
    });
  }

  /** Commits that changed the project, the latest first. @param skip How many are known. */
  history(skip: number): Promise<Commit[]> {
    return this.explained(async () => {
      const prefix = (await this.locate())?.prefix;
      const range = [`--skip=${skip}`, `--max-count=${HISTORY_PAGE}`];
      try {
        const output = await this.text(
          ['log', '-z', `--format=${COMMIT_FORMAT}`, ...range].concat(prefix ? ['--', '.'] : []),
        );
        return parseCommits(output);
      } catch (error) {
        if (/does not have any commits/.test((error as GitError).output)) return [];
        throw error;
      }
    });
  }

  /** What a commit changed. For a merge, that is what it brought into the branch. */
  commitFiles(hash: string): Promise<ChangedFile[]> {
    return this.explained(async () => {
      const parent = await this.parentOf(hash);
      const versions = parent ? [parent, hash] : ['--root', hash];
      const options = ['-r', '-z', '--name-status', '--no-renames', '--no-commit-id', '--relative'];
      return parseNameStatus(await this.text(['diff-tree', ...options, ...versions]));
    });
  }

  /**
   * Compares a file with the version before it.
   * @param commit The commit that changed it, or null for changes that are not committed.
   */
  compare(path: string, commit: string | null): Promise<FileComparison> {
    return this.explained(async () => {
      const old = commit === null ? await this.resolve('HEAD') : await this.parentOf(commit);
      let contents: (Buffer | null)[];
      try {
        contents = await Promise.all([
          old === null ? null : this.contentsIn(old, path),
          commit === null ? this.contentsOnDisk(path) : this.contentsIn(commit, path),
        ]);
      } catch (error) {
        if (error instanceof GitError && error.isTooLarge) return { kind: 'binary' };
        throw error;
      }
      const [before = null, after = null] = contents.map((data) => data && toText(data));
      if (contents.some((data, i) => data !== null && [before, after][i] === null)) {
        return { kind: 'binary' };
      }
      let lines = wholeFile(after ?? before ?? '', after === null ? 'removed' : 'added');
      if (before !== null && after !== null) {
        const options = ['--no-ext-diff', '--no-textconv', '--no-renames', '--unified=3'];
        const versions = commit === null ? [old!] : [old!, commit];
        lines = parseDiff(await this.text(['diff', ...options, ...versions, '--', path]));
      }
      return hasObjects(path) ? { kind: 'scene', before, after, lines } : { kind: 'text', lines };
    });
  }

  /** The versions of a file that a merge needs a decision about. */
  conflict(path: string): Promise<ConflictVersions> {
    return this.explained(() => this.readConflict(path));
  }

  /** Does something the user asked for. Resolves to what to tell them. */
  run(action: VersionControlAction): Promise<string> {
    return this.explained(async () => {
      if (action.action === 'init') return this.init();
      const state = await this.read();
      if (state.kind !== 'repository') throw new Error('This project is not in a repository.');
      if (state.blocked !== null) throw new Error(state.blocked);
      switch (action.action) {
        case 'commit':
          return this.commit(state, action.message, action.paths, action.author);
        case 'discard':
          return this.discard(state, action.paths);
        case 'create-branch':
          return this.createBranch(state, action.name.trim());
        case 'switch':
          return this.switchTo(state, action.branch);
        case 'merge':
          return this.merge(state, action.branch, action.author);
        case 'resolve':
          return this.settle(state, action);
        case 'finish-merge':
          return this.finishMerge(state, action.message, action.author);
        case 'abort-merge':
          if (!state.merge) throw new Error('There is no merge to abort.');
          await this.git(['merge', '--abort']);
          return 'Aborted the merge. Everything is as it was before it.';
      }
    });
  }

  // --- Running Git -------------------------------------------------------------------------------

  private git(
    args: readonly string[],
    { input, config = [] }: { input?: string; config?: string[] } = {},
  ): Promise<Buffer> {
    // Names of files are taken as they are, also with characters that mean something to Git. Only
    // `check-ignore` cannot do that.
    const literal = args.includes('check-ignore') ? [] : ['--literal-pathspecs'];
    return runGit(['-C', this.root, ...literal, ...args], {
      cwd: dirname(process.execPath),
      config: [...CONFIG, ...config],
      maxBytes: MAX_BYTES,
      ...(input === undefined ? {} : { input }),
    });
  }

  /** For commands that only read, which stay out of the way of what others do with Git. */
  private async text(args: readonly string[]): Promise<string> {
    return (await this.git(['--no-optional-locks', ...args])).toString('utf8');
  }

  /** For commands that end with 1 to say that there is no such thing. */
  private async find(args: readonly string[]): Promise<string | null> {
    try {
      return (await this.text(args)).trimEnd();
    } catch (error) {
      if (error instanceof GitError && error.code === 1) return null;
      throw error;
    }
  }

  private async explained<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof GitError) throw new Error(explain(error), { cause: error });
      throw error;
    }
  }

  // --- Reading -----------------------------------------------------------------------------------

  /** Null if the project is not in a repository. */
  private async locate(): Promise<Location | null> {
    const wanted = ['--is-inside-work-tree', '--absolute-git-dir', '--show-prefix'];
    let output: string;
    try {
      output = await this.text(['rev-parse', ...wanted]);
    } catch (error) {
      if (/not a git repository/i.test((error as GitError).output)) return null;
      throw error;
    }
    const [isInside, gitFolder = '', prefix = ''] = output.split('\n');
    if (isInside !== 'true') return null;
    // In a folder that a repository around it does not want to know about.
    if (prefix && (await this.find(['check-ignore', '--quiet', '.'])) !== null) return null;
    return { gitFolder, prefix };
  }

  private async readState({ gitFolder, prefix }: Location): Promise<RepositoryState> {
    const options = ['--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--no-renames'];
    const refs = ['--sort=-committerdate', 'refs/heads', 'refs/remotes'];
    const [status, branches, name, email] = await Promise.all([
      this.text(['status', ...options, '--', '.']),
      this.text(['for-each-ref', `--format=${BRANCH_FORMAT}`, ...refs]),
      this.config('user.name'),
      this.config('user.email'),
    ]);
    const { branch, commit, files } = parseStatus(status, prefix);
    const isThere = (file: string): boolean => existsSync(join(gitFolder, file));
    const operation = Object.entries(OPERATIONS).find(([file]) => isThere(file))?.[1];
    return {
      kind: 'repository',
      branch,
      commit,
      branches: parseBranches(branches),
      files,
      merge: isThere('MERGE_HEAD') ? await readMerge(gitFolder) : null,
      blocked: operation ? `${operation} is not finished. Finish it with Git first.` : null,
      author: name && email ? { name, email } : null,
    };
  }

  private config(name: string): Promise<string | null> {
    return this.find(['config', '--get', name]);
  }

  /** The hash of a commit or file, or null if there is none. */
  private resolve(revision: string): Promise<string | null> {
    return this.find(['rev-parse', '--verify', '--quiet', revision]);
  }

  /** The commit before another. For a merge, the one that was open then. */
  private parentOf(hash: string): Promise<string | null> {
    if (!/^[0-9a-f]{40,64}$/.test(hash)) throw new Error(`${hash} is not a commit`);
    return this.resolve(`${hash}^`);
  }

  /** A file as it was in a commit, or null if it was not there. */
  private async contentsIn(commit: string, path: string): Promise<Buffer | null> {
    const revision = `${commit}:./${path}`;
    if ((await this.resolve(revision)) === null) return null;
    // As it would be on disk.
    return this.git(['cat-file', '--filters', revision]);
  }

  private async contentsOnDisk(path: string): Promise<Buffer | null> {
    const file = this.locateFile(path);
    if (!existsSync(file)) return null;
    const info = await stat(file);
    // Another repository in this one is a folder. Neither can be shown, like what is not text.
    if (info.isDirectory() || info.size > MAX_BYTES) return Buffer.alloc(1);
    return readFile(file);
  }

  private locateFile(path: string): string {
    const file = resolveInside(this.root, path);
    if (file === null) throw new Error(`${path} is not in this project`);
    return file;
  }

  private async readConflict(path: string): Promise<ConflictVersions> {
    const output = await this.text(['ls-files', '--unmerged', '-z', '--', path]);
    const stages = new Map<string, string>();
    for (const item of output.split('\0')) {
      const match = /^\d+ ([0-9a-f]+) ([123])\t/.exec(item);
      if (match) stages.set(match[2]!, match[1]!);
    }
    if (stages.size === 0) throw new Error(`${path} has no conflict anymore.`);
    const read = async (stage: string): Promise<Buffer | null> => {
      const hash = stages.get(stage);
      return hash === undefined ? null : this.git(['cat-file', 'blob', hash]);
    };
    const contents = await Promise.all(['1', '2', '3'].map(read));
    const [base = null, ours = null, theirs = null] = contents.map((data) => data && toText(data));
    const isText = contents.every((data) => data === null || toText(data) !== null);
    return { isText, base, ours, theirs };
  }

  // --- Changing ----------------------------------------------------------------------------------

  private async init(): Promise<string> {
    if (await this.locate()) throw new Error('This project is in a repository already.');
    const hasName = (await this.config('init.defaultBranch')) !== null;
    await this.git(['init', '--quiet', ...(hasName ? [] : ['--initial-branch=main'])]);
    const ignore = join(this.root, '.gitignore');
    if (!existsSync(ignore)) await writeFile(ignore, IGNORED, 'utf8');
    return 'Made a repository of this project. Commit its files to save the first version.';
  }

  private async commit(
    state: RepositoryState,
    message: string,
    paths: readonly string[],
    author?: Author,
  ): Promise<string> {
    requireNoMerge(state);
    const files = state.files.filter(({ path }) => paths.includes(path));
    if (files.length === 0) throw new Error('Choose at least one changed file.');
    if (files.some(({ status }) => status === 'conflict')) {
      throw new Error('Settle the conflicts first.');
    }
    const text = requireMessage(message);
    await this.identify(state, author);
    const added = files.filter(({ isNew }) => isNew);
    if (added.length > 0) await this.git(['add', ...FROM_INPUT], listInput(added));
    // Only these files, also if others were staged with another program.
    const options = ['--quiet', '--only', `--message=${text}`];
    await this.git(['commit', ...options, ...FROM_INPUT], listInput(files));
    return `Committed ${files.length === 1 ? files[0]!.path : `${files.length} files`}.`;
  }

  private async discard(state: RepositoryState, paths: readonly string[]): Promise<string> {
    requireNoMerge(state);
    const files = state.files.filter(({ path }) => paths.includes(path));
    if (files.length === 0) throw new Error('Choose at least one changed file.');
    // Those that the open commit does not have are deleted, the others come back from it.
    const added = files.filter(({ status }) => status === 'added');
    const others = files.filter(({ status }) => status !== 'added');
    const staged = added.filter(({ isNew }) => !isNew);
    if (staged.length > 0) {
      const options = ['--quiet', '--cached', '--force', '--ignore-unmatch'];
      await this.git(['rm', ...options, ...FROM_INPUT], listInput(staged));
    }
    // First, since one of them can be in the way of a file that comes back.
    for (const { path } of added) await rm(this.locateFile(path), { force: true });
    if (others.length > 0) {
      // Git would delete all that is in a folder that now has the name of a file.
      for (const { path } of others) {
        const inside = await readdir(this.locateFile(path)).catch(() => []);
        if (inside.length > 0) throw new Error(`${path} is a folder now. Move it away first.`);
      }
      const options = ['--quiet', '--source=HEAD', '--staged', '--worktree'];
      await this.git(['restore', ...options, ...FROM_INPUT], listInput(others));
    }
    const what = files.length === 1 ? files[0]!.path : `${files.length} files`;
    return `Discarded the changes to ${what}.`;
  }

  private async createBranch(state: RepositoryState, name: string): Promise<string> {
    requireNoMerge(state);
    const isValid = name !== '' && (await this.isBranchName(name));
    if (!isValid) throw new Error(`"${name}" cannot be the name of a branch.`);
    if (state.branches.some((b) => b.localName === null && b.name === name)) {
      throw new Error(`There is a branch ${name} already.`);
    }
    await this.git(['switch', '--quiet', '--create', name]);
    return `Made the branch ${name} and switched to it.`;
  }

  private async isBranchName(name: string): Promise<boolean> {
    try {
      await this.text(['check-ref-format', '--branch', name]);
      // Which also takes a name for an earlier branch, such as `@{-1}`.
      return !name.startsWith('@{');
    } catch (error) {
      if (error instanceof GitError && error.code !== null) return false;
      throw error;
    }
  }

  private async switchTo(state: RepositoryState, name: string): Promise<string> {
    requireNoMerge(state);
    const { localName } = findBranch(state, name);
    const target = localName ?? name;
    const isHere = state.branches.some((b) => b.localName === null && b.name === target);
    const branch = isHere ? [target] : ['--create', target, '--track', name];
    await this.git(['switch', '--quiet', '--no-guess', ...branch]);
    return `Switched to ${target}.`;
  }

  private async merge(state: RepositoryState, name: string, author?: Author): Promise<string> {
    requireNoMerge(state);
    const { localName } = findBranch(state, name);
    const into = state.branch ?? 'the open commit';
    if (state.commit === null) throw new Error('Commit something first.');
    if (state.files.some(({ isNew }) => !isNew)) {
      throw new Error('Commit your changes before merging, so the merge can be aborted safely.');
    }
    const ref = `refs/${localName === null ? 'heads' : 'remotes'}/${name}`;
    const isPart = async (a: string, b: string): Promise<boolean> =>
      (await this.find(['merge-base', '--is-ancestor', a, b])) !== null;
    if (await isPart(ref, 'HEAD')) return `${into} has everything of ${name} already.`;
    if (await isPart('HEAD', ref)) {
      await this.git(['merge', '--quiet', '--ff-only', ref]);
      return `Merged ${name} into ${into}.`;
    }

    await this.identify(state, author);
    const message = `Merge branch '${name}'${state.branch ? ` into ${state.branch}` : ''}`;
    await this.withAttributes(async (config) => {
      const options = ['--quiet', '--no-commit', '--no-ff', `--message=${message}`];
      try {
        await this.git(['merge', ...options, ref], { config: [config] });
      } catch (error) {
        // It also ends with an error if there are conflicts, which is no reason to give up.
        if ((await this.resolve('MERGE_HEAD')) === null) throw error;
      }
    });
    const warnings = await this.mergeByObject();
    const unmerged = await this.text(['diff', '--name-only', '--diff-filter=U', '-z']);
    const count = unmerged.split('\0').filter(Boolean).length;
    if (count > 0) {
      const files = count === 1 ? '1 file needs a decision' : `${count} files need a decision`;
      return [`${files} to merge ${name}.`, ...warnings].join('\n');
    }
    await this.git(['commit', '--quiet', `--message=${message}`]);
    return [`Merged ${name} into ${into}.`, ...warnings].join('\n');
  }

  /** Has Git leave scenes and prefabs to {@link mergeByObject}, next to what the user set up. */
  private async withAttributes(action: (config: string) => Promise<void>): Promise<void> {
    const folder = await mkdtemp(join(tmpdir(), 'easel-merge-'));
    try {
      const settings = process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config');
      const own =
        (await this.find(['config', '--type=path', '--get', 'core.attributesFile'])) ??
        join(settings, 'git', 'attributes');
      const file = join(folder, 'attributes');
      await writeFile(file, (await readFile(own, 'utf8').catch(() => '')) + ATTRIBUTES, 'utf8');
      await action(`core.attributesFile=${file}`);
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(console.error);
    }
  }

  /**
   * Merges the scenes and prefabs that both branches changed, as far as that needs no decision.
   * Resolves to what the user should know about it.
   */
  private async mergeByObject(): Promise<string[]> {
    const warnings: string[] = [];
    const output = await this.text(['diff', '--name-only', '--diff-filter=U', '-z', '--relative']);
    for (const path of output.split('\0').filter(hasObjects)) {
      const { base, ours, theirs } = await this.readConflict(path);
      const scenes = [base, ours, theirs].map((text) => text && parseSavedScene(text));
      const [old, own, other] = scenes;
      const merged = old && own && other && mergeScenes(old, own, other);
      if (!merged || merged.conflicts.length > 0) continue;
      await writeFile(this.locateFile(path), merged.text, 'utf8');
      await this.git(['add', '--', path]);
      warnings.push(...merged.warnings);
    }
    return warnings;
  }

  private async settle(
    state: RepositoryState,
    action: Extract<VersionControlAction, { action: 'resolve' }>,
  ): Promise<string> {
    const { path } = action;
    if (!state.files.some((file) => file.path === path && file.status === 'conflict')) {
      throw new Error(`${path} has no conflict anymore.`);
    }
    const file = this.locateFile(path);
    if ('side' in action && action.side !== undefined) {
      const versions = await this.text(['ls-files', '--unmerged', '-z', '--', path]);
      const stage = action.side === 'ours' ? 2 : 3;
      if (!new RegExp(` ${stage}\t`).test(versions)) {
        await this.git(['rm', '--quiet', '--force', '--', path]);
        return `Deleted ${path}.`;
      }
      await this.git(['checkout', '--quiet', `--${action.side}`, '--', path]);
    } else if ('contents' in action && action.contents !== undefined) {
      if (!hasObjects(path) || !parseSavedScene(action.contents)) {
        throw new Error(`These are not the contents of ${path}.`);
      }
      await writeFile(file, action.contents, 'utf8');
    } else if (existsSync(file)) {
      const text = toText(await readFile(file));
      if (text !== null && /^(?:<{7}|>{7}) /m.test(text)) {
        throw new Error(`${path} still has the marks of a conflict (<<<<<<< and >>>>>>>).`);
      }
      if (text !== null && hasObjects(path) && !parseSavedScene(text)) {
        throw new Error(`${path} is not a valid file of Easel.`);
      }
    }
    await this.git(['add', '--all', '--', path]);
    return `Settled ${path}.`;
  }

  private async finishMerge(
    state: RepositoryState,
    message: string,
    author?: Author,
  ): Promise<string> {
    if (!state.merge) throw new Error('There is no merge to finish.');
    if (state.files.some(({ status }) => status === 'conflict')) {
      throw new Error('Settle the conflicts first.');
    }
    const text = requireMessage(message);
    await this.identify(state, author);
    // Also what was changed since, except for new files, which nobody chose.
    await this.git(['add', '--update', '--', '.']);
    await this.git(['commit', '--quiet', `--message=${text}`]);
    return `Merged ${state.merge.branch} into ${state.branch ?? 'the open commit'}.`;
  }

  /** Makes sure that Git knows who makes a commit. */
  private async identify({ author: known }: RepositoryState, author?: Author): Promise<void> {
    const [name = '', email = ''] = author ? [author.name.trim(), author.email.trim()] : [];
    if (!author && known) return;
    if (![name, email].every((text) => /^[^\s<>-][^<>\n]*$/.test(text))) {
      throw new Error('Enter your name and email address first. They are saved in the commits.');
    }
    await this.git(['config', '--local', 'user.name', name]);
    await this.git(['config', '--local', 'user.email', email]);
  }
}

/** What is being merged, from what Git prepared for the commit. */
async function readMerge(gitFolder: string): Promise<{ branch: string; message: string }> {
  const read = (file: string): Promise<string> =>
    readFile(join(gitFolder, file), 'utf8').catch(() => '');
  const lines = (await read('MERGE_MSG')).split(/\r?\n/).filter((line) => !line.startsWith('#'));
  const message = lines.join('\n').trim();
  const named = /^Merge (?:remote-tracking )?branch '([^']+)'/.exec(message)?.[1];
  const branch = named ?? (await read('MERGE_HEAD')).slice(0, 7);
  return { branch, message: message || `Merge ${branch}` };
}

function requireNoMerge({ merge }: RepositoryState): void {
  if (merge) throw new Error('Finish or abort the merge first.');
}

function listInput(files: readonly ChangedFile[]): { input: string } {
  return { input: files.map(({ path }) => path).join('\0') };
}

function requireMessage(message: string): string {
  const text = message.trim();
  if (text === '') throw new Error('Describe the changes in a message first.');
  return text;
}

function findBranch({ branches }: RepositoryState, name: string): { localName: string | null } {
  const branch = branches.find((b) => b.name === name);
  if (!branch) throw new Error(`There is no branch ${name} anymore.`);
  return branch;
}
