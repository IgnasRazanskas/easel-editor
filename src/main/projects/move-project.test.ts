import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { moveOwnFolders, moveProject, moveTarget, type MoveHost } from './move-project';
import { isProjectOpen, markOpen } from './open-marks';
import { ownFoldersFile, readOwnFolders } from './template/easel-packages.mjs';

let root: string;
let from: string;
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-move-'));
  from = join(root, 'games', 'rocket');
  folder = join(root, 'work');
  mkdirSync(join(from, 'public'), { recursive: true });
  mkdirSync(folder);
  writeFileSync(join(from, 'package.json'), '{}');
  writeFileSync(join(from, 'public', 'a.txt'), 'hello');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const otherDrive = () => Promise.reject(Object.assign(new Error('other drive'), { code: 'EXDEV' }));
const host = (changes: Partial<MoveHost> = {}): MoveHost => ({
  trash: (path) => rm(path, { recursive: true, force: true }),
  check: () => Promise.resolve(),
  ...changes,
});

it('moves a project on the same drive', async () => {
  const to = await moveTarget(from, folder);
  expect(to).toBe(join(folder, 'rocket'));
  expect(await moveProject(from, to, host())).toBeNull();
  expect(existsSync(from)).toBe(false);
  expect(readFileSync(join(to, 'public', 'a.txt'), 'utf8')).toBe('hello');
});

it('refuses places where a project cannot go', async () => {
  await expect(moveTarget(from, join(root, 'games'))).rejects.toThrow(/already in this folder/);
  await expect(moveTarget(from, from)).rejects.toThrow(/into itself/);
  await expect(moveTarget(from, join(from, 'public'))).rejects.toThrow(/into itself/);
  mkdirSync(join(folder, 'rocket'));
  await expect(moveTarget(from, folder)).rejects.toThrow(/already something named rocket/);
});

it('copies a project to another drive, with its times, links and read-only files', async () => {
  const file = join(from, 'public', 'a.txt');
  const time = new Date('2026-01-02T03:04:05Z');
  utimesSync(file, time, time);
  writeFileSync(join(from, 'locked'), 'x');
  chmodSync(join(from, 'locked'), 0o444);
  mkdirSync(join(from, 'empty'));
  symlinkSync(join(from, 'public'), join(from, 'link'), 'junction');
  const to = join(folder, 'rocket');
  expect(await moveProject(from, to, host({ rename: otherDrive }))).toBeNull();
  expect(existsSync(from)).toBe(false);
  expect(readdirSync(folder)).toEqual(['rocket']);
  expect(readdirSync(to).sort()).toEqual(['empty', 'link', 'locked', 'package.json', 'public']);
  expect(statSync(join(to, 'public', 'a.txt')).mtime).toEqual(time);
  expect(readFileSync(join(to, 'link', 'a.txt'), 'utf8')).toBe('hello');
});

it('leaves the project where it is if copying fails or it was opened meanwhile', async () => {
  const check = vi.fn(() => Promise.resolve());
  check.mockResolvedValueOnce().mockRejectedValueOnce(new Error('open'));
  const trash = vi.fn(() => Promise.resolve());
  const move = moveProject(from, join(folder, 'rocket'), { rename: otherDrive, check, trash });
  await expect(move).rejects.toThrow('open');
  expect(trash).not.toHaveBeenCalled();
  expect(readdirSync(folder)).toEqual([]);
  expect(existsSync(join(from, 'package.json'))).toBe(true);
});

it('says when the old folder could not be deleted', async () => {
  const problem = new Error('in use');
  const to = join(folder, 'rocket');
  const changes = { rename: otherDrive, trash: () => Promise.reject(problem) };
  expect(await moveProject(from, to, host(changes))).toBe(problem);
  expect(existsSync(join(to, 'package.json'))).toBe(true);
});

it('keeps the package folders that were chosen for the project', () => {
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'user'));
  mkdirSync(join(root, 'user'));
  const projects = { [join(root, 'gone')]: { tween: folder } };
  writeFileSync(ownFoldersFile(), JSON.stringify({ version: 1, projects }));
  moveOwnFolders(join(root, 'gone'), from);
  const moved = Object.entries(readOwnFolders().projects);
  expect(moved).toHaveLength(1);
  expect(moved[0]?.[0].endsWith('rocket')).toBe(true);
  expect(moved[0]?.[1]).toEqual({ tween: folder });
});

it('knows whether a project is open, also after a crash', async () => {
  const marks = join(from, '.easel', 'open');
  expect(await isProjectOpen(from)).toBe(false);
  const first = await markOpen(from);
  const second = await markOpen(from);
  first();
  expect(await isProjectOpen(from)).toBe(true);
  second();
  expect(await isProjectOpen(from)).toBe(false);

  const left = '0b8f8a52-5f0c-4f0b-9a53-0d6a4a1f7c11';
  writeFileSync(join(marks, left), '');
  expect(await isProjectOpen(from)).toBe(false);
  const third = await markOpen(from);
  expect(readdirSync(marks)).not.toContain(left);
  third();
});
