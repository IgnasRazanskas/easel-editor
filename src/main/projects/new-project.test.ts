import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { checkNewProject, freeName, NewProjectFolder } from './new-project';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-new-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const problem = async (name: string, folder = root): Promise<string | null> =>
  (await checkNewProject(name, folder)).problem;

it('makes the folder of a project from its name', async () => {
  expect(await checkNewProject(' Cats & Dogs ', root)).toEqual({
    path: join(root, 'Cats & Dogs'),
    problem: null,
  });
  mkdirSync(join(root, 'Empty'));
  expect(await problem('Empty')).toBeNull();
});

it('says why a project cannot be made', async () => {
  for (const name of ['a/b', 'a\\b', '..', 'what?', 'Game.', '.hidden']) {
    expect(await problem(name)).toContain('cannot');
  }
  expect(await problem('NUL')).toContain('Windows');
  expect(await problem('  ')).toContain('Type a name');
  expect(await problem('Game', 'games')).toContain('full path');
  expect(await problem('Game', join(root, 'gone'))).toContain('does not exist');
  mkdirSync(join(root, 'Taken'));
  writeFileSync(join(root, 'Taken/file.txt'), '');
  writeFileSync(join(root, 'File'), '');
  expect(await problem('Taken')).toContain('already a folder');
  expect(await problem('File')).toContain('already something');
});

it('suggests a name that is free', () => {
  expect(freeName(root)).toBe('My Game');
  mkdirSync(join(root, 'My Game'));
  expect(freeName(root)).toBe('My Game 2');
});

it('remembers where the last project was made, while that folder is there', () => {
  const file = join(root, 'new-project.json');
  const games = join(root, 'games');
  mkdirSync(games);
  expect(new NewProjectFolder(file).read()).toBeNull();
  new NewProjectFolder(file).save(games);
  expect(new NewProjectFolder(file).read()).toBe(games);
  rmSync(games, { recursive: true });
  expect(new NewProjectFolder(file).read()).toBeNull();
});
