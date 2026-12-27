import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { FORMER_PARTS } from '../../shared/former-parts';
import { CodeChecker } from './check-code';
import { createProject } from './create-project';
import { findFormerUse } from './former-use';
import { ensurePackageTypings } from './package-typings';
import { useTestComputer, write } from './packages.test-helpers';

const computer = useTestComputer();
const [net] = FORMER_PARTS;
let game: string;
const read = (path: string): string => readFileSync(join(game, path), 'utf8');
const used = async (): Promise<string[]> => (await findFormerUse(game)).map((part) => part.package);

async function register(name: string): Promise<void> {
  const folder = computer().project(name);
  write(folder, { 'package.json': JSON.stringify({ name, easel: { api: 2 } }), 'index.js': '' });
  computer().chosenFolder = folder;
  await computer().change({ action: 'register', name });
}

const add = (name: string) => computer().change({ action: 'add', name }, game);

beforeEach(async () => {
  ({ game } = computer());
  await createProject(game);
});

it('finds what a project uses in scenes, prefabs, scripts and folders', async () => {
  // Every game had this file, and packages can have what they want in theirs.
  write(game, {
    'src/easel/network.js': 'app.network = 1;',
    'src/easel/load-scene.js': 'app.network.start();',
    'public/__packages/maps/code.js': 'app.network.start();',
    'src/scripts/own.mjs': 'const network = 1; this.app.networks = "network-object";',
  });
  expect(await used()).toEqual([]);

  const uses = {
    'public/scenes/Arena.scene.json': '{ "components": [{ "type": "network-object" }] }',
    'public/Player.prefab.json': '{"components":[{"type":"network-object"}]}',
    'src/scripts/a.mjs': 'if (this.entity.network?.isOwner) move();',
    'src/scripts/b.ts': 'const { network } = this.app;',
    'src/scripts/c.mjs': "import { NetworkClient } from '../easel/network.js';",
    'src/main.js': 'await app.network.connect(address);',
  };
  for (const [path, text] of Object.entries(uses)) {
    const before = path === 'src/main.js' ? read(path) : null;
    write(game, { [path]: text });
    expect(await used(), path).toEqual([net!.package]);
    if (before === null) rmSync(join(game, path));
    else write(game, { [path]: before });
  }
  expect(await used()).toEqual([]);
  mkdirSync(join(game, 'server/crates/easel-net'), { recursive: true });
  expect(await used()).toEqual([net!.package]);
});

it('takes the part out of the files of Easel in a game that gets the package', async () => {
  const scene = '{ "components": [{ "type": "network-object" }] }';
  const own = "import { NetworkClient } from '../easel/network.js';\n";
  const startup = read('src/easel/startup.js');
  write(game, {
    'public/scenes/Arena.scene.json': scene,
    'src/scripts/own.mjs': own,
    'src/easel/startup.js': `import { initNetwork } from './network.js';\ninitNetwork(app);\n`,
    'src/easel/network.js': 'export class NetworkClient {}\n',
    'src/easel/network-play.js': '// old\n',
  });
  await register(net!.package);
  computer().answer = 0;
  await add(net!.package);
  expect(read('src/easel/startup.js')).toBe(startup);
  expect(read('src/easel/network.js')).toContain(`export * from '${net!.package}';`);
  expect(read('public/scenes/Arena.scene.json')).toBe(scene);
  expect(read('src/scripts/own.mjs')).toBe(own);
  expect(await used()).toEqual([]);

  // A game without the module does not get it.
  rmSync(join(game, 'src/easel/network.js'));
  await computer().change({ action: 'remove', name: net!.package }, game);
  await add(net!.package);
  expect(() => read('src/easel/network.js')).toThrow();
});

it(
  'knows the types of what scripts still import from the old file',
  { timeout: 30_000 },
  async () => {
    write(game, {
      'src/easel/network.js': 'export class Network {}\n',
      'src/easel/network.d.ts': 'export class Network { connect(): void }\n',
      'src/scripts/js.mjs':
        "import { Network } from '../easel/network.js';\nnew Network().connect();\n",
      'src/scripts/ts.ts':
        "import { Network, Player } from '../easel/network.js';\nnew Network().connect(1);\n",
    });
    const folder = computer().project(net!.package);
    write(folder, {
      'package.json': JSON.stringify({ name: net!.package, easel: { api: 2 } }),
      'index.js': 'export class Network {}\n',
      'index.d.ts': 'export class Network { connect(): void }\n',
    });
    computer().chosenFolder = folder;
    computer().answer = 0;
    await computer().change({ action: 'register', name: net!.package });
    await add(net!.package);
    ensurePackageTypings(game);
    expect(new CodeChecker(game).check().map(({ path, message }) => `${path}: ${message}`)).toEqual(
      [
        `src/scripts/ts.ts: Module '"../easel/network.js"' has no exported member 'Player'.`,
        'src/scripts/ts.ts: Expected 0 arguments, but got 1.',
      ],
    );
  },
);

it('does not take the part away from a game for another package', async () => {
  write(game, {
    'src/easel/api.json': '{ "api": 1 }',
    'src/easel/startup.js': 'initNetwork(app);\n',
    'src/scripts/own.mjs': 'this.app.network.connect();',
  });
  await register('maps');
  computer().answer = 0;
  await expect(add('maps')).rejects.toThrow(`in the Package Manager, from ${net!.url}`);
  expect(read('src/easel/startup.js')).toBe('initNetwork(app);\n');
  await register(net!.package);
  await add(net!.package);
  await add('maps');
  expect(read('src/easel/startup.js')).not.toContain('initNetwork');
});
