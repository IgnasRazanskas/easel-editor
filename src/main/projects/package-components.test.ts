import { mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build, createServer } from 'vite';
import { beforeEach, expect, it } from 'vitest';
import type { LocalPackage } from '../../shared/packages';
import { createProject } from './create-project';
import { link, unlink, useTestComputer, write } from './packages.test-helpers';
import { ProjectSession } from './session';

const computer = useTestComputer();
let folder: string;
const container = {
  type: 'inventory:container',
  title: 'Container',
  property: 'container',
  fields: [{ name: 'slots', type: 'number', default: 12, visibleIf: 'reach > 1' }],
};
const files = (name: string, component: object): Record<string, string> => ({
  'package.json': JSON.stringify({ name, displayName: name.toUpperCase(), easel: { api: 2 } }),
  'components/container.json': JSON.stringify(component),
});
async function add(name: string, contents: Record<string, string>): Promise<string> {
  const path = computer().project(name);
  write(path, contents);
  computer().chosenFolder = path;
  await computer().change({ action: 'register', name });
  await link(computer().game, name);
  return path;
}
async function open(): Promise<{ packages: LocalPackage[]; problems: string[]; files: string[] }> {
  const session = new ProjectSession({ path: computer().game, name: 'game' });
  const { packages = [], problems, files } = await session.contents();
  return { packages, problems, files: files.map(({ path }) => path) };
}

beforeEach(async () => {
  await createProject(computer().game);
  folder = await add('inventory', files('inventory', container));
});

it('reads the components of a package, and tells what is wrong with them', async () => {
  const { packages, problems } = await open();
  expect(problems).toEqual([]);
  expect(packages[0]!.components).toMatchObject([
    {
      type: 'inventory:container',
      fields: [{ name: 'slots', default: 12, visibleIf: { op: '>' } }],
    },
  ]);
  expect((await computer().item('inventory')).components).toEqual(packages[0]!.components);

  write(folder, { 'components/b.json': JSON.stringify({ ...container, visible: 1 }) });
  const problem = expect.stringMatching(
    /^INVENTORY: components\/b\.json: "visible" is not known/,
  ) as string;
  expect((await open()).problems).toEqual([problem]);
  expect((await open()).packages[0]!.components).toHaveLength(1);
  expect((await computer().item('inventory')).problems).toEqual([problem]);
});

it('tells about two packages with the same property', async () => {
  await add('bags', files('bags', { ...container, type: 'bags:container' }));
  expect((await open()).problems).toEqual([
    'BAGS: Its component "bags:container" is entity.container for scripts, and so is one of INVENTORY. A game can only use one of the two packages.',
  ]);
});

it('only reads the folders of packages that need the API that has them', async () => {
  write(folder, { 'package.json': '{ "name": "inventory" }', 'game/index.js': '' });
  const { packages, problems } = await open();
  expect(packages[0]!.components).toBeUndefined();
  expect(problems).toEqual([expect.stringContaining('until its package.json has "easel"')]);
  write(folder, { 'components/container.json': '{ "type": "button", "x": 1 }' });
  expect((await open()).problems).toEqual([]);
});

it('makes scripts from the templates that a package has', async () => {
  const scriptTemplates = [{ title: 'Loot', file: 'templates/loot.ts' }];
  const about = { name: 'inventory', easel: { api: 2, scriptTemplates } };
  write(folder, { 'package.json': JSON.stringify(about) });
  expect((await open()).problems).toEqual([
    'inventory: The template "Loot" for scripts has no file templates/loot.ts.',
  ]);
  write(folder, { 'templates/loot.ts': 'export class NewScript extends Script {}' });
  const { packages, problems } = await open();
  expect([packages[0]!.scriptTemplates, problems]).toEqual([scriptTemplates, []]);

  const session = new ProjectSession({ path: computer().game, name: 'game' });
  const make = async (file: string, name: string) =>
    (await session.createScript(`../src/scripts/${name}`, { package: 'inventory', file })).problem;
  expect(await make('templates/loot.ts', 'gold-coin.ts')).toBeNull();
  const made = readFileSync(join(computer().game, 'src/scripts/gold-coin.ts'), 'utf8');
  expect(made).toBe('export class GoldCoin extends Script {}');
  expect(await make('templates/loot.ts', 'gem.mjs')).toContain('has to end in .ts');
  expect(await make('index.ts', 'gem.ts')).toContain('no template index.ts');
  await computer().change({ action: 'block-editor', name: 'inventory' });
  expect((await open()).packages[0]!.scriptTemplates).toBeUndefined();
});

it('turns a package off and on, also one without code for the editor', async () => {
  const change = (action: 'ask-editor' | 'block-editor') =>
    computer().change({ action, name: 'inventory' });
  await change('block-editor');
  expect((await open()).packages[0]).toMatchObject({ off: true, components: [{}] });
  expect(await computer().item('inventory')).toMatchObject({ off: true });
  await change('ask-editor'); // nobody is asked
  expect((await open()).packages[0]!.off).toBeUndefined();
  await expect(change('ask-editor')).rejects.toThrow('does not extend');

  // Not letting code run is less than turning all of it off.
  write(folder, { 'editor/index.js': 'export function activate() {}' });
  const ask = (allowed: boolean) => ({
    ...computer().host(),
    askAboutEditor: () => Promise.resolve(allowed),
  });
  const { changePackage } = await import('../package-actions');
  await changePackage({ action: 'ask-editor', name: 'inventory' }, ask(false));
  expect((await open()).packages[0]).toMatchObject({ editor: { allowed: false } });
  expect((await open()).packages[0]!.off).toBeUndefined();
  await change('block-editor');
  expect((await open()).packages[0]).toMatchObject({ off: true, editor: { allowed: false } });
  await changePackage({ action: 'ask-editor', name: 'inventory' }, ask(true));
  expect((await open()).packages[0]).toMatchObject({ editor: { allowed: true } });
  expect((await open()).packages[0]!.off).toBeUndefined();
});

it('gives the packages to the game in the order in which they start', async () => {
  const needs = (...names: string[]) => ({
    api: 2,
    dependencies: Object.fromEntries(
      names.map((name) => [name, { url: `https://packages.test/${name}`, version: '1.0.0' }]),
    ),
  });
  write(folder, {
    'game/index.ts': "import { start } from './start'; export const setup: unknown = start;",
    'game/start.ts': "import { version } from 'zip'; export const start = version;",
    'components/broken.json': '{',
  });
  await add('zip', {
    'package.json': JSON.stringify({ name: 'zip', version: '1.0.0', easel: { api: 2 } }),
    'index.js': 'export const version = 1;',
    'game/index.js': 'export function setup() {}',
  });
  write(folder, {
    'package.json': JSON.stringify({
      ...{ name: 'inventory', version: '1.1.0', easel: needs('zip') },
    }),
  });
  await add('bags', {
    ...files('bags', { ...container, type: 'bags:bag', property: 'bag' }),
    'package.json': JSON.stringify({ name: 'bags', version: '1.0.0', easel: needs('inventory') }),
  });
  const { game } = computer();
  mkdirSync(join(game, 'node_modules'), { recursive: true });
  symlinkSync(
    resolve('node_modules/playcanvas'),
    join(game, 'node_modules/playcanvas'),
    'junction',
  );
  const warnings: string[] = [];
  const server = await createServer({
    root: game,
    server: { port: 0 },
    optimizeDeps: { noDiscovery: true },
    customLogger: {
      hasWarned: false,
      ...{ info: () => {}, error: () => {}, clearScreen: () => {}, warnOnce: () => {} },
      warn: (text) => warnings.push(text),
      hasErrorLogged: () => false,
    },
  });
  try {
    const module = await server.transformRequest('virtual:easel-packages', { ssr: true });
    const { code } = module!;
    const at = ['zip', 'inventory', 'bags'].map((name) => code.indexOf(`{"name":"${name}"`));
    expect(at.every((place) => place > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(code).toContain('"type":"inventory:container","property":"container"');
    expect(code).not.toContain('visibleIf');
    expect(warnings).toEqual([expect.stringContaining('components/broken.json')]);
    await server.listen();
    const read = async (path: string) =>
      (await fetch(new URL(path, server.resolvedUrls!.local[0]))).text();
    const start = /import\("([^"]*game\/index.ts[^"]*)"/.exec(
      await read('/@id/virtual:easel-packages'),
    );
    expect(await read(start![1]!)).toContain('game/start.ts');
  } finally {
    await server.close();
  }
  // The files of the project are the same, and the Project panel has nothing new.
  expect((await open()).files.filter((path) => path.includes('__packages'))).toEqual([
    'public/__packages/zip/index.js',
  ]);
  write(game, {
    'index.html': '<script type="module" src="/main.js"></script>',
    'main.js':
      "import { packageScripts } from 'virtual:easel-packages'; window.found = packageScripts;",
  });
  const result = await build({ root: game, logLevel: 'silent', build: { write: false } });
  const chunks = 'output' in result ? result.output : [];
  const built = chunks.map((chunk) => ('code' in chunk ? chunk.code : '')).join('\n');
  expect(built).toContain('inventory:container');
  await unlink(game, 'bags');
});
