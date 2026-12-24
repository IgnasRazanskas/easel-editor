import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import packageHelper from './template/easel-packages.mjs?raw';
import { checkPackageHelper, codeOf, PACKAGE_HELPER, updateGameFiles } from './game-files';
import history from './game-files-history.json';

vi.mock('./game-files-history.json', async (importOriginal) => {
  const { default: codes } = await importOriginal<{ default: Record<string, string[]> }>();
  // As if Easel once wrote this.
  const old = createHash('sha256').update('// old\n').digest('hex').slice(0, 16);
  return { default: { ...codes, 'easel-packages.mjs': [...codes['easel-packages.mjs']!, old] } };
});

let game: string;
let trashed: string[];
beforeEach(() => {
  game = mkdtempSync(join(realpathSync(tmpdir()), 'easel-game-files-'));
  trashed = [];
});
afterEach(() => rmSync(game, { recursive: true, force: true }));

const helper = () => join(game, PACKAGE_HELPER);
const update = (): Promise<string | undefined> =>
  updateGameFiles(game, checkPackageHelper(game), (path) => {
    trashed.push(path);
    rmSync(path);
    return Promise.resolve();
  });

it('replaces a file that Easel wrote before, with the line endings of any system', async () => {
  for (const text of ['// old\n', '// old\r\n']) {
    writeFileSync(helper(), text);
    expect(checkPackageHelper(game)).toEqual({
      files: [PACKAGE_HELPER],
      changed: [],
      hasRuntime: false,
    });
    await update();
    expect(readFileSync(helper(), 'utf8')).toBe(packageHelper);
  }
  expect(trashed).toEqual([]);
  expect(checkPackageHelper(game)).toEqual({ files: [], changed: [], hasRuntime: false });
});

it('tells which files someone changed, and keeps them in the trash', async () => {
  writeFileSync(helper(), '// old\n// and mine');
  writeFileSync(join(game, 'easel-packages.d.mts'), '// mine');
  const files = [PACKAGE_HELPER, 'easel-packages.d.mts'];
  expect(checkPackageHelper(game)).toEqual({ files, changed: files, hasRuntime: false });
  await update();
  expect(trashed).toEqual(files.map((name) => join(game, name)));
  expect(readFileSync(helper(), 'utf8')).toBe(packageHelper);
});

it('adds what is missing', async () => {
  mkdirSync(join(game, 'src'));
  expect(checkPackageHelper(game)).toEqual({
    files: [PACKAGE_HELPER],
    changed: [],
    hasRuntime: false,
  });
  await update();
  expect(readFileSync(helper(), 'utf8')).toBe(packageHelper);
});

it('knows every file that this Easel writes', () => {
  // Without it, the next Easel would take the files of games made today for changed ones.
  const files = import.meta.glob<string>(
    ['./template/easel-packages.{mjs,d.mts}', './template/src/easel/**'],
    { query: '?raw', import: 'default', eager: true },
  );
  for (const [path, contents] of Object.entries(files)) {
    const name = path.replace('./template/', '');
    const codes = (history as Record<string, string[]>)[name] ?? [];
    const isKnown = codes.includes(codeOf(contents));
    expect(isKnown, `Run "node scripts/game-files-history.mjs" for ${name}`).toBe(true);
  }
});
