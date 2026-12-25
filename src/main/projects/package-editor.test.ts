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
import { requirePackage } from './package-permission';
import type { Question } from './package-question';
import { registerPackage } from './packages';
import { link } from './packages.test-helpers';
import { readEditorFile } from './read-asset';
import { ProjectSession } from './session';

let root: string;
let game: string;
let folder: string;
let answer: boolean;
const asked: Question[] = [];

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
    askAboutEditor: (question) => {
      asked.push(question);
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
  expect(asked).toMatchObject([{ message: 'Let “Maps” extend the editor?' }]);
  expect(asked[0]!.detail).toContain(`It comes from ${folder}`);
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

it('asks about what a package does outside of the window, and again only about more', async () => {
  const uses = (...uses: string[]): void =>
    write('package.json', JSON.stringify({ name: 'maps', easel: { api: 2, uses } }));
  write('editor/index.js', 'export function activate() {}');
  // An answer from before packages could do more than that.
  const old = { maps: { source: folder, allowed: true } };
  writeFileSync(trustFile(), JSON.stringify({ version: 1, packages: old }));
  expect((await scan()).editor).toEqual({ version: expect.any(String) as string, allowed: true });

  uses('programs');
  expect((await scan()).editor).toMatchObject({ allowed: true, uses: ['programs'], asks: true });
  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  expect(asked[0]!.message).toBe('Let “maps” do more in the editor?');
  expect(asked[0]!.detail).toContain('• run programs on this computer');
  expect(asked[0]!.detail).not.toContain('add panels');
  const allowed = (await scan()).editor!;
  expect(allowed).toMatchObject({ allowed: true, can: ['programs'] });
  expect(allowed.asks).toBeUndefined();

  // It goes on with what it can when the user wants no more, and does not ask each time.
  uses('build', 'programs');
  expect((await scan()).editor).toMatchObject({ can: ['programs'], asks: true });
  answer = false;
  await change({ action: 'ask-editor', name: 'maps' });
  const refused = (await scan()).editor!;
  expect(refused).toMatchObject({ allowed: true, uses: ['programs', 'build'], can: ['programs'] });
  expect(refused.asks).toBeUndefined();
  answer = true;
  await change({ action: 'ask-editor', name: 'maps' }); // Allow in Editor…
  expect(asked.at(-1)!.detail).toContain('• add to Build Game');
  expect((await scan()).editor).toMatchObject({ can: ['programs', 'build'] });
});

it('asks about instructions for the AI, and again when code comes with them', async () => {
  write('package.json', JSON.stringify({ name: 'maps', easel: { api: 2, uses: ['ai', 'files'] } }));
  expect((await scan()).editor).toEqual({
    version: '',
    noCode: true,
    allowed: null,
    uses: ['ai'],
    asks: undefined,
  });
  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  expect(asked[0]!.message).toBe('Let “maps” give instructions to the AI?');
  expect(asked[0]!.detail).toContain('• give the AI Code panel instructions and docs');
  expect(asked[0]!.detail).not.toContain('This code runs in Easel');
  expect((await scan()).editor).toMatchObject({ noCode: true, allowed: true, can: ['ai'] });

  // Nobody said that code may run.
  write('editor/index.js', 'export function activate() {}');
  const { editor, session } = await scan();
  expect(editor).toMatchObject({ allowed: null, uses: ['files', 'ai'] });
  expect(editor).not.toHaveProperty('can');
  expect((await readEditorFile(editorRequestOf(codeUrl)!, session.packages)).status).toBe(403);
  await change({ action: 'ask-editor', name: 'maps' });
  expect(asked[1]!.message).toBe('Let “maps” extend the editor?');
  expect((await scan()).editor).toMatchObject({ allowed: true, can: ['files', 'ai'] });
  expect((await request(codeUrl)).status).toBe(200);
});

it('asks about code for other programs without code for the editor', async () => {
  const uses = (...list: string[]): void =>
    write('package.json', JSON.stringify({ name: 'maps', easel: { api: 2, uses: list } }));
  uses('ai');
  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  uses('ai', 'programs', 'build');
  // Only code of its own could add to a build.
  expect((await scan()).editor).toMatchObject({
    ...{ noCode: true, uses: ['programs', 'ai'], can: ['ai'], asks: true },
  });
  await change({ action: 'ask-editor', name: 'maps' });
  expect(asked[1]!.message).toBe('Let “maps” run code on this computer?');
  expect(asked[1]!.detail).toContain('• add code to programs that run on this computer');
  expect(asked[1]!.detail).toContain('it can read and change everything on this computer');
  const { editor, session } = await scan();
  expect(editor).toMatchObject({ allowed: true, can: ['programs', 'ai'] });
  expect(requirePackage(session.packages, 'maps', 'programs').name).toBe('maps');
  expect(() => requirePackage(session.packages, 'maps', 'files')).toThrow('not allowed');
});

it('goes on telling the AI something after Easel wrote code to the package', async () => {
  write('package.json', JSON.stringify({ name: 'maps', easel: { api: 2, uses: ['ai'] } }));
  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  await change({ action: 'add-editor', name: 'maps' });
  const { editor } = await scan();
  expect(editor).toMatchObject({ allowed: true, can: ['ai'] });
  expect(editor).not.toHaveProperty('noCode');
});

it('asks once for a package and those that come with it', async () => {
  const other = join(root, 'paint');
  registerPackage(game, 'paint', other, 'create');
  await link(game, 'paint');
  const packageJson = (name: string, easel: object): string =>
    JSON.stringify({ name, displayName: name.toUpperCase(), easel: { api: 2, ...easel } });
  const paint = { url: 'https://packages.test/paint', version: '1.0.0' };
  write('package.json', packageJson('maps', { dependencies: { paint } }));
  write('editor/index.js', 'export function activate() {}');
  mkdirSync(join(other, 'editor'));
  writeFileSync(join(other, 'package.json'), packageJson('paint', { uses: ['files'] }));
  writeFileSync(join(other, 'editor/index.js'), 'export function activate() {}');

  answer = true;
  await change({ action: 'ask-editor', name: 'maps' });
  expect(asked).toHaveLength(1);
  expect(asked[0]!.detail).toContain('“PAINT” comes with it, and wants to:');
  expect(asked[0]!.detail).toContain('• change files of the project outside of public/');
  expect(asked[0]!.detail).toContain(`• “MAPS” from ${folder}\n• “PAINT” from ${other}`);
  const { packages } = await new ProjectSession({ path: game, name: 'game' }).contents();
  expect(packages?.map(({ name, editor }) => [name, editor?.allowed, editor?.can])).toEqual([
    ['maps', true, undefined],
    ['paint', true, ['files']],
  ]);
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
