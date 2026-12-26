import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NtExecutable } from 'resedit';
import type { BuildOptions, BuildStepChoice } from '../../shared/build';
import { createProject } from '../projects/create-project';
import { registerPackage } from '../projects/packages';
import { link } from '../projects/packages.test-helpers';
import { ProjectScanner } from '../projects/scanner';
import { buildGame, checkBuild, listScenes, type BuildHost, type BuildJob } from './build-game';
import { readBuilds } from './build-history';

const MAIN = 'public/scenes/Main.scene.json';
const LEVEL = 'public/scenes/Level.scene.json';
const UNUSED = 'public/scenes/Unused.scene.json';
const SLOW = { timeout: 60_000 };

let temporary: string;
let game: string;

function write(path: string, contents: string): void {
  mkdirSync(dirname(join(game, path)), { recursive: true });
  writeFileSync(join(game, path), contents);
}

/** All JavaScript of a build, to look for what the game starts with. */
function code(folder: string): string {
  const assets = join(folder, 'assets');
  return readdirSync(assets)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(join(assets, name), 'utf8'))
    .join('\n');
}

/** The files of a zip by name, read from its central directory. */
function unzip(path: string): Map<string, Buffer> {
  const zip = readFileSync(path);
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const files = new Map<string, Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    files.set(name, method === 8 ? inflateRawSync(data) : data);
    at += 46 + nameLength;
  }
  return files;
}

const beforePlacing = vi.fn<BuildHost['beforePlacing']>();
const progress = vi.fn();
const runSteps = vi.fn<BuildHost['runSteps']>();

function jobOf(options: Partial<BuildJob>): BuildJob {
  return {
    root: game,
    temporary: mkdtempSync(join(temporary, 'work-')),
    version: '0.0.1',
    overwrite: true,
    scenes: [MAIN, LEVEL],
    startScene: LEVEL,
    format: 'folder',
    destination: 'dist',
    minify: true,
    steps: [],
    needed: [],
    ...options,
  };
}
const build = (options: Partial<BuildJob> = {}) =>
  buildGame(jobOf(options), { progress, beforePlacing, runSteps });

beforeEach(async () => {
  vi.resetAllMocks();
  beforePlacing.mockResolvedValue();
  runSteps.mockResolvedValue([]);
  // What the editor sets for the process that builds. Vitest has `test`.
  vi.stubEnv('NODE_ENV', 'production');
  temporary = mkdtempSync(join(realpathSync(tmpdir()), 'easel-build-test-'));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(temporary, 'registry'));
  game = join(temporary, 'game');
  await createProject(game);
  const scene = readFileSync(join(game, MAIN), 'utf8');
  write(LEVEL, scene);
  write(UNUSED, scene);
  write('public/notes/Ünïcode name.txt', 'kept '.repeat(100));
  write('public/asset-tags.json', JSON.stringify({ tags: { 'notes/Ünïcode name.txt': ['note'] } }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
});

it('lists the scenes that a game can load', async () => {
  write('public/.hidden/Old.scene.json', '{}');
  write('src/Source.scene.json', '{}');
  expect(await listScenes(game)).toEqual([LEVEL, MAIN, UNUSED]);
});

it('builds a new project, without installed packages, into a folder', SLOW, async () => {
  const result = await build();
  const dist = join(game, 'dist');
  expect(result.path).toBe(realpathSync(dist));
  expect(result.bytes).toBeGreaterThan(100_000);
  const page = readFileSync(join(dist, 'index.html'), 'utf8');
  // Relative addresses, so the game runs in any folder of a web server.
  expect(page).toMatch(/src="\.\/assets\/[^"]+\.js"/);
  expect(code(dist)).toContain('scenes/Level.scene.json');
  expect(code(dist)).not.toContain('scenes/Main.scene.json');
  expect(existsSync(join(dist, 'scenes/Main.scene.json'))).toBe(true);
  expect(existsSync(join(dist, 'scenes/Level.scene.json'))).toBe(true);
  expect(existsSync(join(dist, 'scenes/Unused.scene.json'))).toBe(false);
  expect(existsSync(join(dist, 'game-settings.json'))).toBe(true);
  expect(result.unused).toEqual({ files: [], bytes: 0 });
  expect(JSON.parse(readFileSync(join(dist, 'easel-build.json'), 'utf8'))).toEqual({
    format: 'easel-build',
    version: 1,
    gameVersion: '0.0.1',
    startScene: 'scenes/Level.scene.json',
    scenes: ['scenes/Main.scene.json', 'scenes/Level.scene.json'],
  });

  // The project keeps a copy, which is only replaced if that was asked for.
  expect(await readBuilds(realpathSync(game))).toEqual([result.stored]);
  expect(result.stored.game).toEqual({ files: result.files, bytes: result.bytes });
  expect(existsSync(join(game, '.easel/builds/0.0.1/game/index.html'))).toBe(true);
  await expect(build({ overwrite: false })).rejects.toThrow('0.0.1 is built already');
});

it('does not build a game whose files would ignore the tick rate', async () => {
  const settings = 'public/game-settings.json';
  const check = async (): Promise<unknown> => checkBuild(jobOf({}));
  write('src/easel/api.json', '{ "api": 3 }');
  await check();
  write(settings, '{ "tickRate": 30 }');
  await expect(check()).rejects.toThrow(
    'too old for a tick rate of 30. Replace the folder src/easel',
  );
  write('src/easel/api.json', '{ "api": 4 }');
  await check();
});

it('leaves out the assets that the scenes and code in the build do not use', SLOW, async () => {
  const sprite = (image: string): string =>
    JSON.stringify({
      objects: [{ id: 'a', components: [{ type: 'element', image, spriteFrame: 'coin' }] }],
    });
  write(LEVEL, sprite('ui/Atlas.sprite.json'));
  write(UNUSED, sprite('ui/other.png'));
  write(
    'public/ui/Atlas.sprite.json',
    JSON.stringify({ texture: 'ui/Atlas.png', frames: [{ name: 'coin', source: 'ui/coin.png' }] }),
  );
  const used = ['ui/Atlas.png', 'levels/1.json', 'vue/logo.png', 'styles/paper.png', 'enemy.glb'];
  const unused = ['a.png', 'b.webp', 'c.json', 'd.material.json', 'e.ttf', 'f.mesh.glb', 'g.ogg'];
  const left = ['ui/coin.png', 'ui/other.png', ...unused.map((name) => `empty/below/${name}`)];
  for (const path of [...used, ...left]) write(`public/${path}`, '{}');
  write('src/scripts/spawn.ts', 'const load = (n: number) => fetch(`levels/${n}.json`); load(1);');
  write('public/scripts/enemy.mjs', "export const model = 'enemy.glb';");
  write('src/ui/App.vue', '<template><img src="/vue/logo.png" /></template>');
  write('src/style.css', "body { background: url('/styles/paper.png'); }");

  const result = await build();
  expect(result.unused.files).toEqual(left.sort());
  expect(result.unused.bytes).toBe(2 * left.length);
  const dist = join(game, 'dist');
  for (const path of ['ui/Atlas.sprite.json', 'scripts/enemy.mjs', ...used]) {
    expect(existsSync(join(dist, path)), path).toBe(true);
  }
  for (const path of ['ui/coin.png', 'empty']) {
    expect(existsSync(join(dist, path)), path).toBe(false);
  }
  expect(existsSync(join(game, 'public/ui/coin.png'))).toBe(true);
});

it('makes everything small without comments, or keeps it readable', SLOW, async () => {
  const script = (name: string): string =>
    `/*! A license */
import { Script } from 'playcanvas';
export class ${name} extends Script {
  update(deltaTime) {
    // A note
    this.entity.rotate(0, deltaTime, 0);
  }
}
`;
  write('src/scripts/bundled.mjs', script('BundledSpinner'));
  write('public/scripts/copied.mjs', script('CopiedSpinner'));
  const dist = join(game, 'dist');
  const read = (path: string): string => readFileSync(join(dist, path), 'utf8');

  // A project can have turned it off for `npm run build`.
  const config = readFileSync(join(game, 'vite.config.js'), 'utf8');
  write(
    'vite.config.js',
    config.replace('return { plugins,', 'return { build: { minify: false }, plugins,'),
  );
  const small = await build();
  for (const [text, name] of [
    [code(dist), 'BundledSpinner'],
    [read('scripts/copied.mjs'), 'CopiedSpinner'],
  ] as const) {
    expect(text).not.toMatch(/A license|A note|deltaTime\b/);
    // The name of the class is that of the script.
    expect(text).toMatch(new RegExp(`class ${name} |\\b${name}=class `));
  }
  expect(read('scenes/Main.scene.json')).not.toContain('\n');
  expect(JSON.parse(read('scenes/Main.scene.json'))).toEqual(
    JSON.parse(readFileSync(join(game, MAIN), 'utf8')),
  );

  const readable = await build({ minify: false });
  expect(readable.bytes).toBeGreaterThan(small.bytes + 1_000_000);
  expect(code(dist)).toMatch(/deltaTime/);
  expect(read('scripts/copied.mjs')).toBe(script('CopiedSpinner'));
});

it('leaves out what is only for the editor', SLOW, async () => {
  const scene = JSON.parse(readFileSync(join(game, MAIN), 'utf8')) as { objects: object[] };
  const [first, ...rest] = scene.objects;
  const marked = [{ ...first, sceneIcon: { icon: 'flag', color: 'red' } }, ...rest];
  write(LEVEL, JSON.stringify({ ...scene, objects: marked }));
  await build({ minify: false });
  expect(JSON.parse(readFileSync(join(game, 'dist/scenes/Level.scene.json'), 'utf8'))).toEqual(
    scene,
  );
  expect(readFileSync(join(game, LEVEL), 'utf8')).toContain('sceneIcon');
});

it('gives the page the favicon of the app icon, instead of its own', SLOW, async () => {
  const page = readFileSync(join(game, 'index.html'), 'utf8');
  write('index.html', page.replace('<title>', '<link rel="icon" href="data:," />\n    <title>'));
  await build({ favicon: new Uint8Array([1, 2, 3]) });
  const dist = join(game, 'dist');
  expect([...readFileSync(join(dist, 'favicon.ico'))]).toEqual([1, 2, 3]);
  const built = readFileSync(join(dist, 'index.html'), 'utf8');
  expect(built.match(/rel="icon"[^>]*/g)).toEqual(['rel="icon" href="./favicon.ico" /']);
});

it('puts the start scene into a game that loads a fixed one', SLOW, async () => {
  const main = readFileSync(join(game, 'src/main.js'), 'utf8')
    .replace(/const startScene = .*\n/, '')
    .replace('loadScene(app, startScene)', "loadScene(app, 'scenes/Main.scene.json')");
  write('src/main.js', main);
  await build();
  expect(code(join(game, 'dist'))).toContain('scenes/Level.scene.json');
  expect(code(join(game, 'dist'))).not.toContain('scenes/Main.scene.json');
  expect(readFileSync(join(game, 'src/main.js'), 'utf8')).toBe(main);
});

it('says so when the game has no place for the start scene', SLOW, async () => {
  write('src/main.js', "console.log('a game of its own');");
  await expect(build()).rejects.toThrow(/VITE_EASEL_START_SCENE/);
  expect(existsSync(join(game, 'dist'))).toBe(false);
});

it('keeps a build in the project out of what the editor finds there', SLOW, async () => {
  await build({ destination: 'web' });
  const { files } = await new ProjectScanner(game).scan();
  expect(files.filter(({ path }) => path.startsWith('web/'))).toEqual([]);
  expect(files.map(({ path }) => path)).toContain('src/scripts/rotate.mjs');
});

it('includes the linked packages of a game', SLOW, async () => {
  const library = join(temporary, 'tween');
  registerPackage(game, 'tween', library, 'create');
  await link(game, 'tween');
  writeFileSync(
    join(library, 'index.js'),
    "import { Vec3 } from 'playcanvas'; export const origin = () => new Vec3();",
  );
  writeFileSync(
    join(library, 'scripts/slide.mjs'),
    "import { origin } from 'tween'; console.log('sliding from', origin());" +
      "fetch('__packages/tween/assets/track.txt');",
  );
  writeFileSync(join(library, 'assets/track.txt'), 'track');
  writeFileSync(join(library, 'assets/unused.txt'), 'unused');
  const { unused } = await build();
  expect(unused.files).toEqual(['__packages/tween/assets/unused.txt']);
  const dist = join(game, 'dist');
  expect(code(dist)).toContain('sliding from');
  expect(readFileSync(join(dist, '__packages/tween/assets/track.txt'), 'utf8')).toBe('track');
  expect(existsSync(join(dist, '__packages/tween/index.js'))).toBe(true);
});

it('leaves out functions that a package wants to keep out of the game', SLOW, async () => {
  const bots = join(temporary, 'bots');
  registerPackage(game, 'bots', bots, 'create');
  await link(game, 'bots');
  const easel = { uses: ['programs'], prepare: 'prepare.mjs', scriptTags: ['hidden'], api: 2 };
  const answer = { extends: 'Bot', without: ['think', '@hidden'] };
  const files = {
    'package.json': JSON.stringify({ name: 'bots', version: '1.0.0', easel }),
    'index.js': "export { Script as Bot } from 'playcanvas';",
    'prepare.mjs': `export const prepare = ({ command }) => (command === 'build' ? ${JSON.stringify(answer)} : undefined);`,
    'scripts/helper.mjs':
      "import { Bot } from 'bots'; export class Helper extends Bot { static scriptName = 'helper'; think() { return 'secret helper'; } }",
    'game/index.js':
      "import { Wing } from './wing.js'; export const setup = (app) => { app.wing = Wing; };",
    'game/wing.js':
      "import { Bot } from 'bots'; export class Wing extends Bot { think() { return 'secret wing'; } }",
  };
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(bots, path)), { recursive: true });
    writeFileSync(join(bots, path), contents);
  }
  const allowed = { source: realpathSync(bots), allowed: true, can: ['editor', 'programs'] };
  const packages = { version: 1, packages: { bots: allowed } };
  writeFileSync(join(temporary, 'registry/editor-packages.json'), JSON.stringify(packages));
  // Every file in src/scripts is in the game.
  write('src/plan.ts', "export const plan = 'secret plan';");
  write(
    'src/scripts/guard.ts',
    `import { Script } from 'playcanvas';
     import { Bot } from 'bots';
     import { plan } from '../plan';
     class Base extends Bot { static scriptName = 'base'; think(): unknown { return 'secret base'; } }
     export class Guard extends Base {
       static scriptName = 'guard';
       think() { return [plan, this.app.easel.loadPrefab('notes/Ünïcode name.txt')]; }
       /** @hidden */
       tell(to: string) { return 'secret tale' + to; }
       shout() { return 'shown'; }
     }
     export class Clock extends Script { static scriptName = 'clock'; think() { return 'other'; } }`,
  );
  await build();
  const built = code(join(game, 'dist'));
  expect(built).toContain('shown');
  expect(built).toContain('other');
  expect(built.match(/secret \w+/g)).toBeNull();
  // So that the code of the package can tell.
  expect(built).toMatch(/leftOut\s*=\s*\[["'`]think["'`]/);
  // Whoever runs these functions can still name files that the game has to have.
  expect(existsSync(join(game, 'dist/notes/Ünïcode name.txt'))).toBe(true);

  const wrong = { ...easel, prepare: 'wrong.mjs' };
  writeFileSync(join(bots, 'package.json'), JSON.stringify({ name: 'bots', easel: wrong }));
  writeFileSync(join(bots, 'wrong.mjs'), 'export const prepare = () => ({ without: true });');
  await expect(build()).rejects.toThrow('Its prepare has to return');
});

it('has the components of packages, with the assets that they use', SLOW, async () => {
  const library = join(temporary, 'inventory');
  registerPackage(game, 'inventory', library, 'create');
  const files = {
    'package.json': '{ "name": "inventory", "easel": { "api": 2 } }',
    'components/box.json': JSON.stringify({
      ...{ type: 'inventory:box', title: 'Box', property: 'box' },
      fields: [
        { name: 'sound', type: 'asset', default: '__packages/inventory/assets/default.txt' },
      ],
    }),
    'game/index.ts': `import { open } from './open';
      export function setup(_app: unknown, game: { addComponent(...of: unknown[]): void }) {
        game.addComponent('inventory:box', { add: open });
      }`,
    'game/open.ts': `export const open = () => 'opened the box';`,
    'assets/Box.prefab.json': JSON.stringify({
      ...{ format: 'easel-prefab', version: 1 },
      objects: [
        {
          ...{ id: 'box', name: 'Box', parent: null },
          components: [{ type: 'transform' }, { type: 'inventory:box' }],
        },
      ],
    }),
    'assets/default.txt': 'default',
    'assets/chosen.txt': 'chosen',
    'assets/unused.txt': 'unused',
  };
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(library, path)), { recursive: true });
    writeFileSync(join(library, path), contents);
  }
  await link(game, 'inventory');
  const scene = JSON.parse(readFileSync(join(game, LEVEL), 'utf8')) as {
    objects: { components: object[] }[];
  };
  const box = { type: 'inventory:box', sound: '__packages/inventory/assets/chosen.txt' };
  scene.objects[0]!.components.push(box);
  write(LEVEL, JSON.stringify(scene));
  const { unused } = await build();
  expect(unused.files).toEqual([
    '__packages/inventory/assets/Box.prefab.json',
    '__packages/inventory/assets/unused.txt',
  ]);
  const built = code(join(game, 'dist'));
  expect(built).toContain('opened the box');
  expect(built).toContain('inventory:box');
  expect(readFileSync(join(game, 'dist/scenes/Level.scene.json'), 'utf8')).toContain('chosen.txt');
});

it('makes a zip with the page at its top', SLOW, async () => {
  const result = await build({ format: 'zip', destination: 'build/game.zip' });
  const files = unzip(result.path);
  expect(files.size).toBe(result.files);
  expect(files.get('index.html')!.toString()).toContain('<canvas id="app">');
  expect(files.get('notes/Ünïcode name.txt')!.toString()).toBe('kept '.repeat(100));
  expect(files.has('scenes/Level.scene.json')).toBe(true);
  expect(files.has('scenes/Unused.scene.json')).toBe(false);
  expect(existsSync(`${result.path}.partial`)).toBe(false);
  expect(existsSync(join(game, 'dist'))).toBe(false);
});

it('replaces an earlier build, but not after a build that failed', SLOW, async () => {
  const destination = join(temporary, 'site');
  await build({ destination });
  writeFileSync(join(destination, 'stale.txt'), '');
  mkdirSync(join(destination, '.git'));
  const main = readFileSync(join(game, 'src/main.js'), 'utf8');
  write('src/main.js', 'this is not JavaScript (');
  await expect(build({ destination })).rejects.toThrow();
  expect(existsSync(join(destination, 'stale.txt'))).toBe(true);
  write('src/main.js', main);
  // Cancelled at the last moment.
  beforePlacing.mockRejectedValueOnce(new Error('Not anymore'));
  await expect(build({ destination, version: '0.0.2' })).rejects.toThrow('Not anymore');
  expect(progress).toHaveBeenLastCalledWith('Building the game');
  expect(existsSync(join(destination, 'stale.txt'))).toBe(true);
  expect(await readBuilds(game)).toHaveLength(1);
  await build({ destination });
  expect(existsSync(join(destination, 'stale.txt'))).toBe(false);
  expect(existsSync(join(destination, '.git'))).toBe(true);
  expect(existsSync(join(destination, 'index.html'))).toBe(true);
});

it('adds what packages make, and keeps the earlier build if one fails', SLOW, async () => {
  write('public/trees/oak.png', 'an oak');
  const choice = (id: string, destination: string | null): BuildStepChoice => ({
    ...{ key: `trees/${id}`, title: id, isOn: true, options: {}, destination, app: null },
  });
  /** Has the packages make files, by the ids of their steps. */
  const make = (files: Record<string, Record<string, string>>, warnings: string[] = []): void => {
    runSteps.mockImplementation((_game, output) =>
      Promise.resolve(
        Object.entries(files).map(([id, contents]) => {
          const step = choice(id, id === 'List' ? 'build/list' : null);
          const folder = join(output, step.key);
          mkdirSync(folder, { recursive: true });
          for (const [name, text] of Object.entries(contents)) {
            writeFileSync(join(folder, name), text);
          }
          return { ...step, packageTitle: 'Trees', folder, details: 'Oaks', warnings };
        }),
      ),
    );
  };
  const steps = [choice('List', 'build/list'), choice('About', null)];
  make({ List: { 'list.json': '["oak"]' }, About: { 'about.txt': 'Oaks' } }, ['One is ill.']);
  const result = await build({ steps, needed: ['trees/oak.png'] });
  expect(readFileSync(join(game, 'build/list/list.json'), 'utf8')).toBe('["oak"]');
  expect(readFileSync(join(game, 'dist/about.txt'), 'utf8')).toBe('Oaks');
  expect(existsSync(join(game, 'dist/trees/oak.png'))).toBe(true); // no scene names it
  expect(result.steps).toEqual([
    {
      ...{ key: 'trees/List', title: 'List', path: join(realpathSync(game), 'build', 'list') },
      ...{ files: 1, bytes: 7, details: 'Oaks', warnings: ['One is ill.'] },
    },
    {
      key: 'trees/About',
      title: 'About',
      path: null,
      files: 1,
      bytes: 4,
      details: 'Oaks',
      warnings: ['One is ill.'],
    },
  ]);
  const kept = join(game, '.easel/builds/0.0.1');
  expect(readFileSync(join(kept, 'steps/trees/List/list.json'), 'utf8')).toBe('["oak"]');
  expect(readFileSync(join(kept, 'game/about.txt'), 'utf8')).toBe('Oaks');

  const next = { steps, version: '0.0.2' };
  runSteps.mockRejectedValue(new Error('No trees.'));
  await expect(build(next)).rejects.toThrow('No trees.');
  make({ List: {}, About: {} });
  await expect(build(next)).rejects.toThrow('“List” of Trees made no files.');
  make({ About: { 'index.html': 'mine' } });
  await expect(build(next)).rejects.toThrow('made index.html, which the game has already.');
  const inGame = { ...next, steps: [choice('List', 'dist/list')] };
  await expect(build(inGame)).rejects.toThrow('Build the game and List into separate folders');
  expect(beforePlacing).toHaveBeenCalledOnce();
  expect(readFileSync(join(game, 'build/list/list.json'), 'utf8')).toBe('["oak"]');
  expect(readFileSync(join(game, 'dist/about.txt'), 'utf8')).toBe('Oaks');
  expect(await readBuilds(game)).toHaveLength(1);
});

it('makes a desktop app with the game and what packages add for apps', SLOW, async () => {
  const electron = join(temporary, 'electron/electron.exe');
  mkdirSync(dirname(electron));
  writeFileSync(electron, Buffer.from(NtExecutable.createEmpty(false, false).generate()));
  const program = { program: 'server', args: ['--port', '{port}'] };
  let made: Record<string, string> = { 'server.exe': 'a program' };
  runSteps.mockImplementation((_game, output) => {
    const folder = join(output, 'net/host');
    mkdirSync(folder, { recursive: true });
    for (const [name, text] of Object.entries(made)) writeFileSync(join(folder, name), text);
    const step = { key: 'net/host', title: 'Host', packageTitle: 'Net', details: '', warnings: [] };
    return Promise.resolve([{ ...step, destination: null, app: program, folder }]);
  });
  const destination = 'build/windows/Orbit';
  const options = {
    ...({ format: 'windows', destination } as const),
    app: { name: 'Orbit: 2', electron, width: 800, height: 600 },
  };
  const result = await build(options);
  const app = join(game, destination);
  expect(existsSync(join(app, 'Orbit 2.exe'))).toBe(true);
  const inside = join(app, 'resources/app');
  expect(JSON.parse(readFileSync(join(inside, 'package.json'), 'utf8'))).toMatchObject({
    ...{ productName: 'Orbit 2', version: '0.0.1' },
    easel: { width: 800, programs: [{ key: 'net/host', ...program, program: 'server.exe' }] },
  });
  expect(existsSync(join(inside, 'game/index.html'))).toBe(true);
  // Not among the files of the game, which its page can load.
  expect(existsSync(join(inside, 'game/server.exe'))).toBe(false);
  expect(existsSync(join(inside, 'programs/net/host/server.exe'))).toBe(true);
  expect(result.files).toBeGreaterThan(result.stored.game!.files);
  expect(result.steps).toMatchObject([{ key: 'net/host', path: null, files: 1 }]);
  const kept = join(game, '.easel/builds/0.0.1');
  expect(existsSync(join(kept, 'game/index.html'))).toBe(true);
  expect(existsSync(join(kept, 'steps/net/host/server.exe'))).toBe(true);

  // Again into the same folder, which has to be a build for that.
  await build({ ...options, version: '0.0.2' });
  made = { 'server.txt': 'no program' };
  await expect(build({ ...options, version: '0.0.3' })).rejects.toThrow(
    '“Host” of Net made no server.exe.',
  );
  expect(existsSync(join(inside, 'programs/net/host/server.exe'))).toBe(true);
  expect(existsSync(join(app, '.easel-new'))).toBe(false);
});

describe('refuses, before building', () => {
  it('a destination with other files or among the files of the project', async () => {
    write('notes/keep.txt', 'mine');
    const cases: [Partial<BuildOptions>, RegExp][] = [
      [{ destination: 'notes' }, /not a build/],
      [{ destination: '.' }, /have the project in it/],
      [{ destination: '..' }, /have the project in it/],
      [{ destination: 'public/build' }, /outside of public/],
      [{ destination: 'public/game.zip', format: 'zip' }, /outside of public/],
      [{ destination: 'src/build' }, /Do not build into/],
      [{ destination: 'package.json' }, /is a file/],
      [{ destination: 'game', format: 'zip' }, /end with \.zip/],
    ];
    for (const [options, message] of cases) {
      await expect(build(options), options.destination).rejects.toThrow(message);
    }
    expect(readFileSync(join(game, 'notes/keep.txt'), 'utf8')).toBe('mine');
  });

  it('a start scene that is left out, and scenes that do not exist', async () => {
    await expect(build({ startScene: UNUSED })).rejects.toThrow(/one of the scenes/);
    await expect(build({ startScene: null })).rejects.toThrow(/Choose a start scene/);
    await expect(build({ scenes: ['public/Gone.scene.json'] })).rejects.toThrow(/Gone/);
  });
});
