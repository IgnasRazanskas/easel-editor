import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isVersionControlAction,
  type RepositoryState,
  type VersionControlAction,
} from '../../shared/version-control';
import { parseStatus } from './git-output';
import { Repository } from './repository';

// Each step starts Git a few times, which is slow on some computers.
vi.setConfig({ testTimeout: 60_000 });

const ADA = { name: 'Ada', email: 'ada@example.com' };
const MAIN = 'public/scenes/Main.scene.json';

let root: string;
let project: string;
let repository: Repository;

beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-versions-'));
  project = join(root, 'My Game');
  mkdirSync(project);
  repository = new Repository(project);
  // Not the settings of who runs the tests.
  writeFileSync(join(root, 'gitconfig'), '[core]\n\tautocrlf = false\n');
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(root, 'gitconfig'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

function write(files: Record<string, string | null>, folder = project): void {
  for (const [path, contents] of Object.entries(files)) {
    const file = join(folder, path);
    mkdirSync(dirname(file), { recursive: true });
    if (contents === null) rmSync(file);
    else writeFileSync(file, contents);
  }
}
const read = (path: string): string => readFileSync(join(project, path), 'utf8');
const git = (...args: string[]): string =>
  execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim();
const run = (action: VersionControlAction): Promise<string> => {
  expect(isVersionControlAction(action)).toBe(true);
  return repository.run(action);
};
async function state(): Promise<RepositoryState> {
  const current = await repository.read();
  if (current.kind !== 'repository') throw new Error(`It is ${current.kind}`);
  return current;
}
async function commitAll(message: string): Promise<void> {
  const paths = (await state()).files.map(({ path }) => path);
  await run({ action: 'commit', message, paths, author: ADA });
}

/** A scene with an object for each name, at a position along X. */
function scene(objects: Record<string, number>): string {
  const data = {
    format: 'easel-scene',
    version: 1,
    name: 'Main',
    objects: Object.entries(objects).map(([name, x]) => ({
      id: name,
      name,
      parent: null,
      components: [{ type: 'transform', position: [x, 0, 0] }],
    })),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** Makes a repository, a branch `feature` with some changes, and then others on `main`. */
async function branches(
  base: Record<string, string>,
  feature: Record<string, string | null>,
  main: Record<string, string | null>,
): Promise<void> {
  await run({ action: 'init' });
  write(base);
  await commitAll('Base');
  await run({ action: 'create-branch', name: 'feature' });
  write(feature);
  await commitAll('Feature');
  await run({ action: 'switch', branch: 'main' });
  write(main);
  if (Object.keys(main).length > 0) await commitAll('Ours');
}

it('makes a repository and commits the chosen files', async () => {
  expect(await repository.read()).toEqual({ kind: 'none' });
  write({ 'package.json': '{}', 'src/a b.js': '1\n', 'src/[x].js': '1\n', 'node_modules/x': '' });
  await run({ action: 'init' });
  expect(await state()).toMatchObject({ branch: 'main', commit: null, author: null, merge: null });
  expect((await state()).files).toEqual(
    ['.gitignore', 'package.json', 'src/[x].js', 'src/a b.js'].map((path) => ({
      path,
      status: 'added',
      isNew: true,
    })),
  );
  expect(await repository.history(0)).toEqual([]);

  const first: VersionControlAction = {
    action: 'commit',
    message: ' First\n\nWith a body. ',
    paths: ['package.json', 'src/a b.js', 'src/[x].js'],
  };
  await expect(run(first)).rejects.toThrow('Enter your name');
  await expect(run({ ...first, author: ADA, message: ' ' })).rejects.toThrow('message');
  expect(await run({ ...first, author: ADA })).toBe('Committed 3 files.');
  expect(await state()).toMatchObject({ author: ADA, files: [{ path: '.gitignore' }] });
  const [commit] = await repository.history(0);
  expect(commit).toMatchObject({ subject: 'First', body: 'With a body.', author: 'Ada' });
  expect(commit?.date).toBeGreaterThan(Date.now() - 60_000);
});

describe('uncommit', () => {
  const last = () =>
    ({ action: 'uncommit', branch: 'main', commit: git('rev-parse', 'HEAD') }) as const;

  it('restores a full message and keeps unchecked additions and deletions for later', async () => {
    await run({ action: 'init' });
    write({ 'a.txt': 'before', 'old.txt': 'old' });
    await commitAll('Base');
    const base = last().commit;
    write({ 'a.txt': 'after', 'old.txt': null, 'new.txt': 'new' });
    const message = 'Change the level\n\nMove the door.\nKeep the stairs.';
    await commitAll(message);
    expect(await run(last())).toBe(message);
    expect((await state()).commit).toBe(base);
    expect(read('a.txt')).toBe('after');
    expect(read('new.txt')).toBe('new');
    expect(existsSync(join(project, 'old.txt'))).toBe(false);
    await run({ action: 'commit', paths: ['a.txt'], message: 'Move the door' });
    expect((await repository.history(0)).map(({ subject }) => subject)).toEqual([
      'Move the door',
      'Base',
    ]);
    expect((await state()).files).toEqual([
      { path: 'new.txt', status: 'added' },
      { path: 'old.txt', status: 'deleted' },
    ]);
    await commitAll('Remaining files');
    expect((await state()).files).toEqual([]);
  });

  it('can redo the first commit on the same branch', async () => {
    await run({ action: 'init' });
    write({ 'start.txt': 'start' });
    await commitAll('Initial');
    expect(await run(last())).toBe('Initial');
    expect(await state()).toMatchObject({ branch: 'main', commit: null });
    expect(read('start.txt')).toBe('start');
    await run({ action: 'commit', paths: ['start.txt'], message: 'Start here' });
    expect(await repository.history(0)).toMatchObject([{ subject: 'Start here' }]);
    expect((await state()).files).toEqual([{ path: '.gitignore', status: 'added' }]);
  });

  it('rejects stale confirmations, new, modified and staged files and published commits', async () => {
    await run({ action: 'init' });
    write({ 'a.txt': 'before' });
    await commitAll('Base');
    const old = last();
    expect(isVersionControlAction({ ...old, commit: 'HEAD' })).toBe(false);
    write({ 'a.txt': 'after' });
    await expect(run(old)).rejects.toThrow('changes');
    git('add', 'a.txt');
    await expect(run(old)).rejects.toThrow('changes');
    await commitAll('After');
    const current = last();
    await expect(run(old)).rejects.toThrow('changed');
    await expect(run({ ...current, branch: 'other' })).rejects.toThrow('changed');
    write({ 'new.txt': 'keep me' });
    await expect(run(current)).rejects.toThrow('changes');
    expect(read('new.txt')).toBe('keep me');
    write({ 'new.txt': null });
    git('update-ref', 'refs/remotes/origin/main', current.commit);
    await expect(run(current)).rejects.toThrow('already on origin/main');
    expect(last()).toEqual(current);
  });

  it('does not uncommit changes outside a nested project or mix in other work there', async () => {
    execFileSync('git', ['init', '--quiet', '--initial-branch=main', root]);
    write({ '.gitignore': 'gitconfig\n', 'outside.txt': 'outside' }, root);
    write({ 'a.txt': 'before' });
    git('add', '-A');
    git('-c', 'user.name=Ada', '-c', 'user.email=a@example.com', 'commit', '-m', 'Both');
    await expect(run(last())).rejects.toThrow('outside the project');
    write({ 'a.txt': 'after' });
    await commitAll('Inside');
    write({ 'outside.txt': 'new' }, root);
    await expect(run(last())).rejects.toThrow('whole repository');
    write({ 'outside.txt': 'outside' }, root);
    expect(await run(last())).toBe('Inside');
  });
});

it('describes only checked changes on disk, including untracked files, without staging', async () => {
  await run({ action: 'init' });
  write({ 'src/[x].js': 'oldSpeed', 'src/x.js': 'unchanged', 'gone.txt': 'bye' });
  await commitAll('Base');
  write({ 'src/[x].js': 'stagedSpeed', 'src/x.js': 'unchecked' });
  git('add', 'src');
  write({ 'src/[x].js': 'newSpeed', 'gone.txt': null, 'notes.txt': 'new level' });
  const before = git('diff', '--cached');
  const changes = await repository.describeChanges(['src/[x].js', 'gone.txt', 'notes.txt']);
  expect(changes).toContain('-oldSpeed');
  expect(changes).toContain('+newSpeed');
  expect(changes).toContain('deleted text "gone.txt"');
  expect(changes).toContain('new level');
  expect(changes).not.toContain('unchecked');
  expect(changes).not.toContain('stagedSpeed');
  expect(git('diff', '--cached')).toBe(before);
  await expect(repository.describeChanges(['../outside', 'notes.txt'])).rejects.toThrow('Check');
});

it('bounds commit prompts before the first commit and skips binary, large and sensitive contents', async () => {
  await run({ action: 'init' });
  const files = {
    'large.txt': 'large file'.repeat(20_000),
    'binary.txt': 'binary data\0',
    '.env.local': 'PASSWORD=password',
    'credentials.json': 'private information',
    'package-lock.json': 'lock data',
    'world.scene.json': 'raw scene data',
    'hero.png.meta': 'raw sidecar',
    'hero.meta.json': 'raw sidecar',
    'hero.gltf': 'raw model',
    'hero.png': 'raw image',
    'src/walk.mjs': 'function walk() {}',
  };
  write(files);
  const summary = await repository.describeChanges(Object.keys(files));
  expect(summary).toContain('function walk() {}');
  expect(summary).not.toMatch(/large file|binary data|password|private information|lock data|raw /);
  const many = Object.fromEntries(
    Array.from({ length: 100 }, (_, i) => [`notes-${i}.txt`, 'a'.repeat(500)]),
  );
  write(many);
  const total = await repository.describeChanges(Object.keys(many));
  expect(total.length).toBeLessThanOrEqual(4000);
  expect(total).toContain('100 selected files');
});

it('leaves what another program staged alone, and commits deleted files', async () => {
  await run({ action: 'init' });
  write({ 'a.txt': '1\n', 'b.txt': '1\n', 'c.txt': '1\n' });
  await commitAll('Base');
  write({ 'a.txt': '2\n', 'b.txt': null, 'c.txt': '2\n', 'd.txt': '2\n' });
  git('add', 'c.txt');
  git('rm', '--quiet', '--cached', 'b.txt');
  await run({ action: 'commit', message: 'Two', paths: ['a.txt', 'b.txt'] });
  expect((await state()).files).toEqual([
    { path: 'c.txt', status: 'changed' },
    { path: 'd.txt', status: 'added', isNew: true },
  ]);
  const [commit] = await repository.history(0);
  expect(await repository.commitFiles(commit!.hash)).toEqual([
    { path: 'a.txt', status: 'changed' },
    { path: 'b.txt', status: 'deleted' },
  ]);
});

it('discards changes to the chosen files, and deletes new ones', async () => {
  await run({ action: 'init' });
  write({ 'a.txt': '1\n', 'gone.txt': '1\n', 'kept.txt': '1\n' });
  await commitAll('Base');
  write({ 'a.txt': '2\n', 'gone.txt': null, 'kept.txt': '2\n' });
  write({ 'new/[x].txt': '1\n', 'staged.txt': '1\n' });
  git('add', 'a.txt', 'staged.txt');
  const paths = ['a.txt', 'gone.txt', 'new/[x].txt', 'staged.txt'];
  expect(await run({ action: 'discard', paths })).toBe('Discarded the changes to 4 files.');
  expect([read('a.txt'), read('gone.txt'), read('kept.txt')]).toEqual(['1\n', '1\n', '2\n']);
  expect((await state()).files).toEqual([{ path: 'kept.txt', status: 'changed' }]);
  expect(existsSync(join(project, 'staged.txt'))).toBe(false);
  await expect(run({ action: 'discard', paths })).rejects.toThrow('at least one');

  write({ 'kept.txt': null, 'kept.txt/inside.txt': '1\n' });
  await expect(run({ action: 'discard', paths: ['kept.txt'] })).rejects.toThrow('is a folder now');
  expect(read('kept.txt/inside.txt')).toBe('1\n');
});

it('discards files before the first commit', async () => {
  await run({ action: 'init' });
  write({ 'a.txt': '1\n', 'b.txt': '1\n' });
  git('add', 'b.txt');
  await run({ action: 'discard', paths: ['a.txt', 'b.txt'] });
  expect((await state()).files.map(({ path }) => path)).toEqual(['.gitignore']);
});

it('says what a hook says when it refuses a commit', async () => {
  await run({ action: 'init' });
  write({ '.git/hooks/pre-commit': '#!/bin/sh\necho "No tabs please."\nexit 1\n' });
  execFileSync('git', ['-C', project, 'update-index', '--refresh']);
  if (process.platform !== 'win32') {
    execFileSync('chmod', ['+x', join(project, '.git/hooks/pre-commit')]);
  }
  await expect(commitAll('Base')).rejects.toThrow('No tabs please.');
});

it('compares files on disk and in commits', async () => {
  await run({ action: 'init' });
  write({ 'a.txt': 'one\ntwo\n', 'gone.txt': 'x\n', [MAIN]: scene({ A: 0 }), 'b.bin': 'a\0b' });
  await commitAll('Base');
  write({ 'a.txt': 'one\nthree\n', 'gone.txt': null, [MAIN]: scene({ A: 1 }), 'b.bin': 'a\0c' });
  const changed = [
    { kind: 'gap', text: '-1,2 +1,2' },
    { kind: 'same', text: 'one' },
    { kind: 'removed', text: 'two' },
    { kind: 'added', text: 'three' },
  ];
  expect(await repository.compare('a.txt', null)).toEqual({ kind: 'text', lines: changed });
  expect(await repository.compare('gone.txt', null)).toEqual({
    kind: 'text',
    lines: [{ kind: 'removed', text: 'x' }],
  });
  expect(await repository.compare('b.bin', null)).toEqual({ kind: 'binary' });
  const versions = { before: scene({ A: 0 }), after: scene({ A: 1 }) };
  expect(await repository.compare(MAIN, null)).toMatchObject({ kind: 'scene', ...versions });

  await commitAll('Second');
  const [second, first] = await repository.history(0);
  expect(await repository.history(1)).toEqual([first]);
  expect(await repository.compare('a.txt', second!.hash)).toEqual({ kind: 'text', lines: changed });
  expect(await repository.compare(MAIN, first!.hash)).toMatchObject({
    before: null,
    after: scene({ A: 0 }),
  });
  await expect(repository.compare('../../x', null)).rejects.toThrow('not in this project');
  await expect(repository.commitFiles('--output=x')).rejects.toThrow('not a commit');
});

describe('branches', () => {
  it('are made and switched, and take changes along that do not get in the way', async () => {
    await branches({ 'a.txt': '1\n', 'b.txt': '1\n' }, { 'a.txt': '2\n' }, {});
    expect((await state()).branches.map(({ name }) => name).sort()).toEqual(['feature', 'main']);
    expect(read('a.txt')).toBe('1\n');
    write({ 'b.txt': '3\n' });
    await run({ action: 'switch', branch: 'feature' });
    expect([read('a.txt'), read('b.txt')]).toEqual(['2\n', '3\n']);

    write({ 'a.txt': '4\n' });
    await expect(run({ action: 'switch', branch: 'main' })).rejects.toThrow(
      'Commit your changes to a.txt first',
    );
    expect((await state()).branch).toBe('feature');
    await expect(run({ action: 'switch', branch: '--detach' })).rejects.toThrow('no branch');
    for (const name of ['', 'a b', '-x', '@{-1}']) {
      await expect(run({ action: 'create-branch', name })).rejects.toThrow('cannot be the name');
    }
    await expect(run({ action: 'create-branch', name: 'main' })).rejects.toThrow('already');
  });

  it('of a server are opened as a branch of this computer', async () => {
    await run({ action: 'init' });
    write({ 'a.txt': '1\n' });
    await commitAll('Base');
    git('branch', 'ui/menu');
    const copy = join(root, 'copy');
    execFileSync('git', ['clone', '--quiet', project, copy]);
    repository = new Repository(copy);
    expect((await state()).branches).toContainEqual({
      name: 'origin/ui/menu',
      localName: 'ui/menu',
    });
    expect((await state()).branches).toHaveLength(3); // without origin/HEAD
    await run({ action: 'switch', branch: 'origin/ui/menu' });
    expect((await state()).branch).toBe('ui/menu');
    await run({ action: 'switch', branch: 'origin/main' });
    expect((await state()).branch).toBe('main');
  });
});

describe('merging', () => {
  it('only moves on if nothing changed here', async () => {
    await branches({ 'a.txt': '1\n' }, { 'a.txt': '2\n' }, {});
    expect(await run({ action: 'merge', branch: 'feature' })).toBe('Merged feature into main.');
    expect(await repository.history(0)).toHaveLength(2);
    expect(await run({ action: 'merge', branch: 'feature' })).toContain('already');
  });

  it('merges scenes by object, also where Git sees a conflict', async () => {
    await branches(
      { [MAIN]: scene({ A: 0, B: 0 }) },
      { [MAIN]: scene({ A: 0, B: 2, D: 0 }) },
      { [MAIN]: scene({ A: 1, B: 0, C: 0 }) },
    );
    expect(await run({ action: 'merge', branch: 'feature' })).toBe('Merged feature into main.');
    expect(read(MAIN)).toBe(scene({ A: 1, B: 2, C: 0, D: 0 }));
    expect(await state()).toMatchObject({ files: [], merge: null });
    const [merge] = await repository.history(0);
    expect(merge?.subject).toBe("Merge branch 'feature' into main");
    await expect(run({ action: 'uncommit', branch: 'main', commit: merge!.hash })).rejects.toThrow(
      'merge commit',
    );
    // What it brought into main.
    expect(await repository.commitFiles(merge!.hash)).toEqual([{ path: MAIN, status: 'changed' }]);
  });

  it('asks about what both changed, and keeps the scene usable meanwhile', async () => {
    await branches(
      { [MAIN]: scene({ A: 0 }), 'a.txt': '1\n', 'b.txt': '1\n', 'c.txt': '1\n' },
      { [MAIN]: scene({ A: 2 }), 'a.txt': '2\n', 'b.txt': null, 'c.txt': '2\n' },
      { [MAIN]: scene({ A: 1 }), 'a.txt': '3\n', 'b.txt': '3\n', 'c.txt': '3\n' },
    );
    expect(await run({ action: 'merge', branch: 'feature' })).toBe(
      '4 files need a decision to merge feature.',
    );
    expect(read(MAIN)).toBe(scene({ A: 1 }));
    const merging = await state();
    expect(merging.merge).toEqual({
      branch: 'feature',
      message: "Merge branch 'feature' into main",
    });
    expect(merging.files.map(({ status }) => status)).toEqual(Array(4).fill('conflict'));
    expect(await repository.conflict(MAIN)).toEqual({
      isText: true,
      base: scene({ A: 0 }),
      ours: scene({ A: 1 }),
      theirs: scene({ A: 2 }),
    });
    expect(await repository.conflict('b.txt')).toMatchObject({ ours: '3\n', theirs: null });

    const finish: VersionControlAction = { action: 'finish-merge', message: 'Done' };
    await expect(run(finish)).rejects.toThrow('Settle the conflicts');
    await expect(run({ action: 'switch', branch: 'feature' })).rejects.toThrow('merge first');
    await expect(run({ action: 'resolve', path: MAIN, contents: '{}' })).rejects.toThrow();
    await run({ action: 'resolve', path: MAIN, contents: scene({ A: 7 }) });
    await run({ action: 'resolve', path: 'a.txt', side: 'theirs' });
    await run({ action: 'resolve', path: 'b.txt', side: 'theirs' });
    expect(existsSync(join(project, 'b.txt'))).toBe(false);
    await expect(run({ action: 'resolve', path: 'c.txt' })).rejects.toThrow('marks');
    write({ 'c.txt': '5\n' });
    await run({ action: 'resolve', path: 'c.txt' });
    await expect(run({ action: 'resolve', path: 'c.txt' })).rejects.toThrow('anymore');
    expect(await run(finish)).toBe('Merged feature into main.');
    expect([read(MAIN), read('a.txt'), read('c.txt')]).toEqual([scene({ A: 7 }), '2\n', '5\n']);
    expect(await state()).toMatchObject({ files: [], merge: null });
    expect(git('rev-list', '--parents', '-1', 'HEAD').split(' ')).toHaveLength(3);
  });

  it('can be aborted, and needs committed changes for that', async () => {
    await branches({ 'a.txt': '1\n' }, { 'a.txt': '2\n' }, { 'a.txt': '3\n' });
    write({ 'a.txt': '4\n' });
    await expect(run({ action: 'merge', branch: 'feature' })).rejects.toThrow('Commit your');
    write({ 'a.txt': '3\n' });
    await run({ action: 'merge', branch: 'feature' });
    await run({ action: 'abort-merge' });
    expect(read('a.txt')).toBe('3\n');
    expect(await state()).toMatchObject({ files: [], merge: null });
  });
});

describe('a server', () => {
  let server: string;
  /** Another computer that pushes to the same server. */
  let other: string;

  const inOther = (...args: string[]): string =>
    execFileSync('git', ['-C', other, ...args], { encoding: 'utf8' }).trim();
  function pushFromOther(files: Record<string, string>, message = 'Theirs'): void {
    write(files, other);
    inOther('add', '--all');
    inOther('-c', 'user.name=Bo', '-c', 'user.email=bo@x.com', 'commit', '--quiet', '-m', message);
    inOther('push', '--quiet');
  }
  /** Makes a project with a commit, a server that has it, and another copy of that. */
  async function share(files: Record<string, string>): Promise<void> {
    server = join(root, 'server.git');
    other = join(root, 'other');
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', server]);
    await run({ action: 'init' });
    write(files);
    await commitAll('Base');
    git('remote', 'add', 'origin', server);
    expect(await run({ action: 'push' })).toBe('Pushed main to origin.');
    execFileSync('git', ['clone', '--quiet', server, other]);
  }

  it('gets the commits that are pushed, and gives those of others', async () => {
    await share({ 'a.txt': '1\n', 'b.txt': '1\n' });
    expect((await state()).upstream).toEqual({ name: 'origin/main', ahead: 0, behind: 0 });
    expect(await run({ action: 'pull' })).toContain('Nothing to pull');

    pushFromOther({ 'a.txt': '2\n' });
    // A change that is not committed comes along, unless it is in the way.
    write({ 'a.txt': '3\n' });
    await expect(run({ action: 'pull' })).rejects.toThrow(
      'Pull failed. Commit your changes to a.txt first',
    );
    write({ 'a.txt': '1\n', 'b.txt': '3\n' });
    expect(await run({ action: 'pull' })).toBe('Pulled origin/main into main.');
    expect([read('a.txt'), read('b.txt')]).toEqual(['2\n', '3\n']);
  });

  it('merges by object when both have new commits', async () => {
    await share({ [MAIN]: scene({ A: 0, B: 0 }) });
    pushFromOther({ [MAIN]: scene({ A: 0, B: 2 }) });
    write({ [MAIN]: scene({ A: 1, B: 0 }) });
    await expect(run({ action: 'pull' })).rejects.toThrow('Commit your changes to');
    await commitAll('Ours');
    await expect(run({ action: 'push' })).rejects.toThrow(
      'Push failed. The server has commits that are not on this computer yet. Pull first',
    );
    expect((await state()).upstream).toMatchObject({ ahead: 1 });

    expect(await run({ action: 'pull' })).toBe('Pulled and merged origin/main into main.');
    expect(read(MAIN)).toBe(scene({ A: 1, B: 2 }));
    expect((await state()).upstream).toMatchObject({ ahead: 2, behind: 0 });
    await run({ action: 'push' });
    expect((await state()).upstream).toMatchObject({ ahead: 0, behind: 0 });
  });

  it('leaves conflicts of a pull to the user', async () => {
    await share({ 'a.txt': '1\n' });
    pushFromOther({ 'a.txt': '2\n' });
    write({ 'a.txt': '3\n' });
    await commitAll('Ours');
    write({ 'a.txt': '4\n' });
    await expect(run({ action: 'pull' })).rejects.toThrow('Commit your changes first');
    await run({ action: 'discard', paths: ['a.txt'] });

    expect(await run({ action: 'pull' })).toContain('Conflicts: 1 file was changed both here');
    expect((await state()).merge).toMatchObject({ branch: 'origin/main' });
    await expect(run({ action: 'pull' })).rejects.toThrow('Pull failed. Finish or abort');
    await run({ action: 'abort-merge' });
    expect(read('a.txt')).toBe('3\n');
  });

  it('that is missing or refuses is named as the reason', async () => {
    await run({ action: 'init' });
    write({ 'a.txt': '1\n' });
    await expect(run({ action: 'push' })).rejects.toThrow('Push failed. Commit something first.');
    await commitAll('Base');
    await expect(run({ action: 'push' })).rejects.toThrow('This project has no server yet');
    await expect(run({ action: 'pull' })).rejects.toThrow('Pull failed. This project has no');

    git('remote', 'add', 'origin', join(root, 'nowhere.git'));
    await expect(run({ action: 'pull' })).rejects.toThrow('There is no repository at the address');
    await expect(run({ action: 'push' })).rejects.toThrow('There is no repository at the address');
  });

  it('can refuse a push with a hook', async () => {
    await run({ action: 'init' });
    write({ 'a.txt': '1\n' });
    await commitAll('Base');
    const locked = join(root, 'locked.git');
    execFileSync('git', ['init', '--quiet', '--bare', locked]);
    write({ 'hooks/pre-receive': '#!/bin/sh\necho "Main is locked."\nexit 1\n' }, locked);
    if (process.platform !== 'win32') {
      execFileSync('chmod', ['+x', join(locked, 'hooks/pre-receive')]);
    }
    git('remote', 'add', 'origin', locked);
    await expect(run({ action: 'pull' })).rejects.toThrow('has no branch for main. Push it first.');
    await expect(run({ action: 'push' })).rejects.toThrow(
      /The server refused it \(pre-receive hook declined\)\.\nMain is locked\./,
    );
  });
});

it('only looks at the project in a larger repository', async () => {
  execFileSync('git', ['init', '--quiet', root]);
  write({ 'other.txt': '1\n', '.gitignore': 'gitconfig\n' }, root);
  write({ [MAIN]: scene({ A: 0 }) });
  expect((await state()).files.map(({ path }) => path)).toEqual([MAIN]);
  await commitAll('Base');
  const [commit] = await repository.history(0);
  expect(await repository.commitFiles(commit!.hash)).toEqual([{ path: MAIN, status: 'added' }]);
  expect(await repository.compare(MAIN, commit!.hash)).toMatchObject({ after: scene({ A: 0 }) });
  write({ 'other.txt': '2\n' }, root);
  execFileSync('git', ['-C', root, 'add', 'other.txt']);
  expect((await state()).files).toEqual([]);

  write({ '.gitignore': 'My Game/\n' }, root);
  git('rm', '--quiet', '-r', '--cached', '.');
  expect(await repository.read()).toEqual({ kind: 'none' });
});

it('leaves a rebase to who started it', async () => {
  await branches({ 'a.txt': '1\n' }, { 'a.txt': '2\n' }, { 'a.txt': '3\n' });
  expect(() => git('rebase', '--quiet', 'feature')).toThrow();
  expect((await state()).blocked).toBe('A rebase is not finished. Finish it with Git first.');
  await expect(run({ action: 'switch', branch: 'feature' })).rejects.toThrow('A rebase');
});

it('says so if there is no Git', async () => {
  vi.stubEnv('PATH', root);
  vi.stubEnv('Path', root);
  expect(await repository.read()).toMatchObject({
    kind: 'unavailable',
    message: expect.stringContaining('git-scm.com') as string,
  });
});

it('reads files that are in several states', () => {
  const entry = (codes: string, path: string) => `1 ${codes} N... 1 2 3 a b ${path}`;
  const output = [
    '# branch.oid abc',
    '# branch.head (detached)',
    entry('AD', 'game/nowhere'),
    entry('D.', 'game/kept'),
    entry('.A', 'game/planned'),
    '? game/kept',
    '? game/nested/',
    '',
  ].join('\0');
  expect(parseStatus(output, 'game/')).toEqual({
    branch: null,
    commit: 'abc',
    upstream: null,
    files: [
      { path: 'kept', status: 'changed' },
      { path: 'planned', status: 'added' },
    ],
  });
});
