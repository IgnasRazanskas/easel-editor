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
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { editorCodeUrl, editorFileUrl, editorRequestOf } from '../../shared/asset-url';
import type { PackageChange, PackageEditorCode } from '../../shared/packages';
import { changePackage, isPackageChange } from '../package-actions';
import { trustFile } from './editor-trust';
import { packageCatalog } from './package-catalog';
import { bundleEditorCode } from './package-editor';
import { registerPackage } from './packages';
import { link } from './packages.test-helpers';
import { readEditorFile } from './read-asset';
import { ProjectSession } from './session';

let root: string;
let game: string;
let folder: string;
let answer: boolean;
const asked: [string, string][] = [];

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-package-editor-'));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'registry'));
  game = join(root, 'game');
  folder = join(root, 'maps');
  mkdirSync(game);
  asked.length = 0;
  registerPackage(game, 'maps', folder, 'create');
  await link(game, 'maps');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const write = (path: string, contents: string): void => {
  mkdirSync(join(folder, path, '..'), { recursive: true });
  writeFileSync(join(folder, path), contents);
};
const change = (request: PackageChange) => {
  expect(isPackageChange(request)).toBe(true);
  return changePackage(request, {
    root: game,
    chooseFolder: () => Promise.resolve(null),
    trash: () => Promise.resolve(),
    projects: () => [game],
    ask: () => Promise.reject(new Error('Nobody asked')),
    askAboutEditor: (title, source) => {
      asked.push([title, source]);
      return Promise.resolve(answer);
    },
  });
};
const scan = async (): Promise<{ session: ProjectSession; editor?: PackageEditorCode }> => {
  const session = new ProjectSession({ path: game, name: 'game' });
  const { packages } = await session.contents();
  return { session, editor: packages?.[0]?.editor };
};
const request = async (url: string): Promise<Response> =>
  readEditorFile(editorRequestOf(url)!, (await scan()).session.packages);
const codeUrl = editorCodeUrl('maps', 'v', 1);

it('runs nothing of a package before the user allowed it', async () => {
  expect((await scan()).editor).toBeUndefined();
  await expect(change({ action: 'ask-editor', name: 'maps' })).rejects.toThrow(/does not extend/);
  write('editor/index.js', 'export function activate() {}');
  write('images/a.png', 'pixels');
  const imageUrl = editorFileUrl('maps', 'images/a.png', 'v');

  expect((await scan()).editor).toMatchObject({ allowed: null });
  expect((await request(codeUrl)).status).toBe(403);
  expect((await request(imageUrl)).status).toBe(403);

  answer = false;
  await change({ action: 'ask-editor', name: 'maps' });
  expect(asked).toEqual([['Maps', folder]]);
  expect((await scan()).editor).toMatchObject({ allowed: false });
  expect((await request(codeUrl)).status).toBe(403);

  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  expect((await scan()).editor).toMatchObject({ allowed: true });
  const response = await request(codeUrl);
  expect(response.headers.get('Content-Type')).toBe('text/javascript');
  expect(await response.text()).toContain('function activate()');
  expect(await (await request(imageUrl)).text()).toBe('pixels');
  expect((await request(editorFileUrl('maps', '../game/package.json', 'v'))).status).toBe(403);
  expect((await request(editorFileUrl('maps', 'gone.png', 'v'))).status).toBe(404);
  expect((await request(editorCodeUrl('other', 'v', 1))).status).toBe(403);

  await change({ action: 'block-editor', name: 'maps' });
  expect((await request(codeUrl)).status).toBe(403);
});

it('asks again for a package of the same name from another place', async () => {
  write('editor/index.js', 'export function activate() {}');
  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  const other = join(root, 'other');
  mkdirSync(join(other, 'editor'), { recursive: true });
  writeFileSync(join(other, 'editor/index.js'), 'export function activate() {}');
  registerPackage(game, 'maps', other, 'locate');
  expect((await scan()).editor).toMatchObject({ allowed: null });
  registerPackage(game, 'maps', folder, 'locate');
  expect((await scan()).editor).toMatchObject({ allowed: true });
  writeFileSync(trustFile(), 'damaged');
  expect((await scan()).editor).toMatchObject({ allowed: null });
});

it('gives the code another version when a file that it can import changes', async () => {
  write('editor/index.ts', 'export {};');
  const { version } = (await scan()).editor!;
  expect((await scan()).editor!.version).toBe(version);
  write('editor/tools/block.ts', 'export {};');
  const next = (await scan()).editor!.version;
  expect(next).not.toBe(version);
  write('editor/node_modules/x/index.js', 'export {};');
  expect((await scan()).editor!.version).toBe(next);
});

it('keeps a package working in the game if its editor code cannot be used', async () => {
  write('editor/index.js', '');
  write('editor/index.ts', '');
  const contents = await new ProjectSession({ path: game, name: 'game' }).contents();
  expect(contents.problems).toEqual([expect.stringContaining('Use one index module in editor/.')]);
  expect(contents.folders).toContain('__packages/maps/scripts');
});

it('bundles the code with its styles and the PlayCanvas of the editor', async () => {
  write('editor/style.css', '.maps { color: red }');
  write('editor/sizes.ts', 'export const size: number = 3;');
  write(
    'editor/index.ts',
    `import { Vec3 } from 'playcanvas';
     import type { Easel } from './easel';
     import { size } from './sizes';
     import './style.css';
     export function activate(easel: Easel): void { easel.notify(String(new Vec3(size))); }`,
  );
  // Nothing of the package may run in the main process.
  for (const name of ['vite.config.js', 'postcss.config.js']) write(name, 'throw new Error("ran")');
  vi.stubEnv('NODE_ENV', undefined);
  const code = await bundleEditorCode(folder);
  expect(process.env['NODE_ENV']).toBe('development'); // Play serves games from this process

  class Vec3 {
    constructor(readonly x: number) {}
    toString = (): string => `x ${this.x}`;
  }
  vi.stubGlobal('__easelModules', { playcanvas: { Vec3 } });
  const url = `data:text/javascript,${encodeURIComponent(code)}`;
  const module = (await import(/* @vite-ignore */ url)) as {
    activate: (easel: unknown) => void;
    __easelStyles: string;
  };
  vi.unstubAllGlobals();
  const notify = vi.fn();
  module.activate({ notify });
  expect(notify).toHaveBeenCalledWith('x 3');
  expect(module.__easelStyles).toContain('.maps');
});

it('tells what is wrong with code that cannot be bundled', async () => {
  answer = true;
  write('editor/index.js', `import x from 'not-installed';\nexport const activate = x;`);
  await change({ action: 'ask-editor', name: 'maps' });
  const code = await (await request(codeUrl)).text();
  expect(code).toMatch(/^throw new Error\(".*not-installed/s);
  expect(code).not.toContain('\\u001b'); // the colors of a terminal
});

it('writes a first module for the editor, and its types again', async () => {
  await change({ action: 'add-editor', name: 'maps' });
  expect(asked).toEqual([]);
  expect((await scan()).editor).toMatchObject({ allowed: true });
  const types = join(folder, 'editor/easel.d.ts');
  expect(readFileSync(types, 'utf8')).toContain('export interface Easel');
  expect(await bundleEditorCode(folder)).toContain('function activate(easel)');

  write('editor/index.js', 'export const activate = () => {};');
  await change({ action: 'block-editor', name: 'maps' });
  rmSync(types);
  await change({ action: 'add-editor', name: 'maps' });
  expect(existsSync(types)).toBe(true);
  expect(readFileSync(join(folder, 'editor/index.js'), 'utf8')).toContain('=> {}');
  // It is not the code of Easel anymore, so writing the types does not allow it.
  expect((await scan()).editor).toMatchObject({ allowed: false });
});

it('lists what packages do in the editor, and forgets the answer with the package', async () => {
  write('editor/index.js', 'export function activate() {}');
  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  const listed = async () => (await packageCatalog(game)).find(({ name }) => name === 'maps');
  expect(await listed()).toMatchObject({ extendsEditor: true, editor: { allowed: true } });
  await change({ action: 'remove', name: 'maps' });
  await change({ action: 'unregister', name: 'maps' });
  registerPackage(game, 'maps', folder, 'register');
  expect(await listed()).toMatchObject({ editor: { allowed: null } });
});

it.each([
  ['let a = ;', /^editor\/index\.js:2: Unexpected token$/],
  ["import './b';", /^editor\/index\.js:2: Could not resolve '\.\/b' in editor\/index\.js$/],
  ["import a from 'lodash'; a();", /^editor\/index\.js: lodash cannot be found\. This code can/],
])('says in one line what is wrong with %s', async (code, message) => {
  write('editor/index.js', `// first line\n${code}\n`);
  await expect(bundleEditorCode(folder)).rejects.toThrow(message);
});
