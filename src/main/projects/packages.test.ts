import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerPackage } from './packages';
import { link, unlink } from './packages.test-helpers';
import { ProjectSession } from './session';
import { readAsset } from './read-asset';
import { assetUrl } from '../../shared/asset-url';
import {
  packageFiles,
  packageList,
  packageManifest,
  registryFile,
} from './template/easel-packages.mjs';

let root: string;
let game: string;
let folder: string;
beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-packages-'));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'registry'));
  game = join(root, 'project');
  folder = join(root, 'Tween library');
  mkdirSync(game);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it('links two projects by name and repairs both with one location change', async () => {
  const other = join(root, 'second');
  mkdirSync(other);
  registerPackage(game, 'tween', folder, 'create');
  expect(packageList(game)).toEqual([]);
  expect(packageList(other, true)).toMatchObject([
    { name: 'tween', linked: false, available: true },
  ]);
  for (const project of [game, other]) {
    await link(project, 'tween');
    expect(JSON.parse(readFileSync(join(project, packageManifest), 'utf8'))).toEqual({
      version: 1,
      packages: { tween: { source: 'local' } },
    });
  }
  const moved = join(root, 'new name');
  renameSync(folder, moved);
  expect(packageList(game)).toMatchObject([{ name: 'tween', linked: true, available: false }]);
  registerPackage(game, 'tween', moved, 'locate');
  expect(packageList(other)[0]).toMatchObject({ folder: moved, available: true });
  await unlink(game, 'tween');
  expect(packageList(game)).toEqual([]);
  expect(existsSync(join(moved, 'index.js'))).toBe(true);
  expect(packageList(other)).toHaveLength(1);
});

it('treats a valid name inherited from Object like any other package', async () => {
  registerPackage(game, 'constructor', folder, 'create');
  await link(game, 'constructor');
  expect(packageList(game)).toMatchObject([{ name: 'constructor', linked: true, available: true }]);
});

it('registers existing code and assets without writing to them or including private files', async () => {
  mkdirSync(join(folder, 'scripts'), { recursive: true });
  mkdirSync(join(folder, 'assets', 'node_modules'), { recursive: true });
  for (const file of [
    'index.ts',
    'scripts/Walk.mjs',
    'scripts/types.d.ts',
    '.env',
    'assets/.env',
    'assets/node_modules/private',
    'assets/One.prefab.json',
  ]) {
    writeFileSync(join(folder, file), 'existing');
  }
  expect(() => registerPackage(game, 'tween', folder, 'create')).toThrow(/empty/);
  registerPackage(game, 'tween', folder, 'register');
  expect(await packageFiles(folder)).toEqual({
    entry: 'index.ts',
    scripts: ['index.ts', 'scripts/Walk.mjs'],
    assets: ['assets/One.prefab.json'],
    folders: ['assets', 'scripts'],
    components: [],
    gameScripts: [],
  });
  expect(readFileSync(join(folder, 'index.ts'), 'utf8')).toBe('existing');
  expect(() => registerPackage(game, 'tween', game, 'register')).toThrow(/registered/);
  expect(() => registerPackage(game, 'duplicate', folder, 'register')).toThrow(/registered/);
});

it('rejects invalid names, overlapping folders and damaged lists without overwriting them', async () => {
  for (const name of ['../oops', 'x/y', 'playcanvas', 'bad name', '__proto__']) {
    expect(() => registerPackage(game, name, folder, 'create')).toThrow(/reserved/);
  }
  expect(() => registerPackage(game, 'tween', root, 'register')).toThrow(/separate/);
  expect(() => registerPackage(game, 'tween', join(game, 'pkg'), 'create')).toThrow(/separate/);
  registerPackage(game, 'tween', folder, 'create');
  await link(game, 'tween');
  writeFileSync(registryFile(), '{');
  expect(() => registerPackage(game, 'other', folder, 'register')).toThrow(/Cannot read/);
  expect(readFileSync(registryFile(), 'utf8')).toBe('{');
  writeFileSync(join(game, packageManifest), '{"version":2}');
  await expect(unlink(game, 'tween')).rejects.toThrow(/unsupported/);
});

it('upgrades earlier Easel scripts once and leaves custom Vite configs intact', async () => {
  registerPackage(game, 'tween', folder, 'create');
  const config = join(game, 'vite.config.js');
  const main = join(game, 'src/main.js');
  mkdirSync(join(game, 'src'));
  writeFileSync(config, '// virtual:public-scripts\nconst plugins = [gameScripts()];');
  writeFileSync(
    main,
    "import publicScripts from 'virtual:public-scripts';\nconst settings = await readGameSettings();\nconst scripts = [myScript];",
  );
  await link(game, 'tween');
  await link(game, 'tween');
  expect(readFileSync(config, 'utf8').match(/linkedPackages\(\)/g)).toHaveLength(1);
  expect(readFileSync(main, 'utf8')).toContain('...packageScripts,myScript');
  expect(readFileSync(join(game, 'easel-packages.mjs'), 'utf8')).toContain(
    'function linkedPackages',
  );
  const custom = 'export default { plugins: [custom()] };';
  writeFileSync(config, custom);
  expect(await link(game, 'tween')).toContain('vite.config.js');
  expect(readFileSync(config, 'utf8')).toBe(custom);
});

it('finds scripts that extend a class which a package has in another file', async () => {
  registerPackage(game, 'tween', folder, 'create');
  await link(game, 'tween');
  mkdirSync(join(folder, 'src'));
  const motion = join(folder, 'src/motion.js');
  const motionWith = (field: string): void =>
    writeFileSync(
      motion,
      `import { Script } from 'playcanvas';
      export class Motion extends Script {
        /** @attribute */
        ${field}
      }
      export class Hidden extends Script {}`,
    );
  motionWith('speed = 5;');
  const slide = `import { Motion } from 'tween'; export class Slide extends Motion {}`;
  writeFileSync(join(game, 'custom.js'), slide);
  // Outside of the package, where its code cannot reach.
  writeFileSync(join(root, 'secret.js'), readFileSync(motion));
  const escape = `export { Motion as Escaped } from './../secret.js';`;
  writeFileSync(
    join(folder, 'index.js'),
    `${escape} import { Motion } from './src/motion.js'; export { Motion };`,
  );
  const other = `import { Escaped } from 'tween'; export class Other extends Escaped {}`;
  writeFileSync(join(game, 'other.js'), other);

  const session = new ProjectSession({ path: game, name: 'game' });
  const { scripts, problems, files } = await session.contents();
  expect(problems).toEqual([]);
  expect(scripts).toMatchObject([
    { name: 'slide', path: 'custom.js', attributes: [{ default: 5 }] },
  ]);
  expect(files.some(({ path }) => path.includes('motion'))).toBe(false);

  motionWith('speed = 7.5;');
  const changed = await session.refresh();
  expect(changed?.scripts).toMatchObject([{ name: 'slide', attributes: [{ default: 7.5 }] }]);
});

it('indexes and edits real files, including inherited attributes and assets with spaced names', async () => {
  registerPackage(game, 'tween', folder, 'create');
  await link(game, 'tween');
  const index = join(folder, 'index.js');
  writeFileSync(
    index,
    `import { Script } from 'playcanvas';
    export class Motion extends Script {
      static scriptName = 'motion';
      /** @attribute */
      speed = 5;
    }`,
  );
  writeFileSync(
    join(game, 'custom.js'),
    `import { Motion } from 'tween';
    export class Slide extends Motion { static scriptName = 'slide'; }`,
  );
  const prefix = '__packages/tween/';
  const prefab = 'public/' + prefix + 'assets/Box.prefab.json';
  writeFileSync(join(folder, 'assets', 'Box.prefab.json'), 'first');
  writeFileSync(join(folder, 'assets', 'Box.material.json'), '{}');
  writeFileSync(join(folder, 'assets', 'Box image.png'), 'pixels');
  const session = new ProjectSession({ path: game, name: 'game' });
  const contents = await session.contents();
  expect(contents.problems).toEqual([]);
  expect(contents.folders).toContain(prefix + 'scripts');
  expect(contents.scripts.map((s) => s.name).sort()).toEqual(['motion', 'slide']);
  expect(contents.scripts.find((s) => s.name === 'slide')?.attributes[0]).toMatchObject({
    name: 'speed',
    default: 5,
  });
  expect(contents.documents).toEqual([
    { path: prefix + 'assets/Box.material.json', contents: '{}' },
  ]);
  expect(contents.prefabs).toEqual([
    { path: prefix + 'assets/Box.prefab.json', contents: 'first' },
  ]);
  expect(session.locate('public/' + prefix + 'index.js')).toBe(index);
  const read = (path: string) =>
    readAsset(assetUrl(prefix + path, 1), session.publicFolder, session.packageFiles);
  expect(await (await read('assets/Box image.png')).text()).toBe('pixels');
  expect((await read('assets/../index.js')).ok).toBe(false);
  expect((await read('index.js')).ok).toBe(false);
  expect(() => session.locate('public/' + prefix + '../custom.js')).toThrow();
  await expect(
    session.write({ path: prefab.replace('assets/', 'scripts/'), contents: 'bad' }),
  ).rejects.toThrow();
  await session.write({ path: prefab, contents: 'updated' });
  expect(readFileSync(join(folder, 'assets/Box.prefab.json'), 'utf8')).toBe('updated');
  await session.write({ path: prefab.replace('Box', 'Cube'), contents: 'new' });
  expect(readFileSync(join(folder, 'assets/Cube.prefab.json'), 'utf8')).toBe('new');
  expect(existsSync(join(game, 'public/__packages'))).toBe(false);
  writeFileSync(index, 'export {};');
  expect((await session.refresh())?.scripts).toHaveLength(0);
  renameSync(folder, join(root, 'moved'));
  expect(await session.refresh()).toMatchObject({
    packages: [{ name: 'tween', available: false }],
    prefabs: [],
  });
  await expect(session.write({ path: prefab, contents: 'stale' })).rejects.toThrow();
  expect(existsSync(folder)).toBe(false);
});
