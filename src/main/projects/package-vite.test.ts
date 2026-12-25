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
import { dirname, join, parse } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, createServer } from 'vite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PlayServer } from '../play/play-server';
import { createProject } from './create-project';
import { registerPackage } from './packages';
import { link } from './packages.test-helpers';

let root: string;
let library: string;
let game: string;
let folder: string;
const file = '__packages/tween/assets/Button 1.prefab.json';
const transform = { type: 'transform', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
const prefab = JSON.stringify({
  format: 'easel-prefab',
  version: 1,
  objects: [
    {
      id: 'button',
      name: 'Button',
      parent: null,
      components: [{ ...transform, scale: [2, 2, 2] }],
    },
    { id: 'label', name: 'Updated label', parent: 'button', components: [transform] },
  ],
});
const scene = JSON.stringify({
  format: 'easel-scene',
  version: 1,
  name: 'Menu',
  objects: [
    {
      id: 'placed',
      parent: null,
      name: 'Start',
      components: [{ ...transform, position: [4, 0, 0] }],
      prefab: { id: 'button', object: 'button', overrides: [] },
    },
  ],
});

function expectUpdated(contents: string): void {
  expect(JSON.parse(contents)).toMatchObject({
    objects: [
      { id: 'placed', name: 'Start', components: [{ position: [4, 0, 0], scale: [2, 2, 2] }] },
      { parent: 'placed', name: 'Updated label' },
    ],
  });
  expect(readFileSync(join(game, 'public/Menu.scene.json'), 'utf8')).toBe(scene);
}

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

beforeEach(async () => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'easel-vite-'));
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, 'registry'));
  game = join(root, 'game');
  // Exercise different Windows drives when the checkout and temp directory allow it.
  const drive = parse(root).root === parse(process.cwd()).root ? root : process.cwd();
  library = mkdtempSync(join(drive, 'my packages-'));
  folder = join(library, 'tween');
  await createProject(game);
  registerPackage(game, 'tween', folder, 'create');
  await link(game, 'tween');
  write(
    folder,
    'index.js',
    "import { engine } from 'playcanvas'; export const tween = () => engine;",
  );
  write(
    folder,
    'scripts/Slide.ts',
    "import { tween } from 'tween'; export const slide: string = tween();",
  );
  write(folder, 'assets/Button 1.prefab.json', prefab);
  write(game, 'public/Menu.scene.json', scene);
  write(folder, 'private.txt', 'private');
  write(
    game,
    'src/test.js',
    "import { tween } from 'tween'; import { engine } from 'playcanvas'; console.log(tween() === engine);",
  );
  for (const [dir, value] of [
    [game, 'project'],
    [folder, 'wrong'],
  ] as const) {
    write(
      dir,
      'node_modules/playcanvas/package.json',
      '{"name":"playcanvas","main":"index.js","type":"module"}',
    );
    write(
      dir,
      'node_modules/playcanvas/index.js',
      'export class Mat4 {} export class Quat {} export class Vec3 {} export const engine = { name: "' +
        value +
        '" };',
    );
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(library, { recursive: true, force: true, maxRetries: 5 });
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

async function checkServer(origin: string): Promise<void> {
  const read = async (path: string): Promise<string> => {
    const response = await fetch(new URL(path, origin));
    expect(response.status, path).toBe(200);
    return response.text();
  };
  const entry = await read('/src/test.js');
  const index = /from\s*"([^"]*tween\/index.js[^"]*)"/.exec(entry)?.[1];
  expect(index, entry).toBeDefined();
  const code = await read(index!);
  const engine = /from\s*"([^"]*playcanvas[^"]*)"/.exec(entry)?.[1];
  expect(engine, entry).toBeDefined();
  expect(code).toContain(engine);
  const startup = await read('/@id/virtual:easel-packages');
  expect(startup).toContain('public/__packages/tween/scripts/Slide.ts');
  const slide = /import\("([^"]*Slide.ts[^"]*)"\)/.exec(startup)?.[1];
  expect(slide, startup).toBeDefined();
  expect(await read(slide!)).toContain(index);
  expect(await read('/' + file)).toBe(prefab);
  expectUpdated(await read('/Menu.scene.json'));
  expect((await fetch(new URL('/__packages/tween/private.txt', origin))).status).toBe(404);
}

it('serves linked modules and raw assets through the generated Vite config', async () => {
  write(folder, 'assets/rules.wasm', 'code');
  const server = await createServer({
    root: game,
    server: { port: 0 },
    logLevel: 'error',
    optimizeDeps: { entries: ['src/test.js'] },
  });
  try {
    await server.listen();
    const origin = server.resolvedUrls!.local[0]!;
    await checkServer(origin);
    const { headers } = await fetch(new URL('/__packages/tween/assets/rules.wasm', origin));
    expect(headers.get('content-type')).toBe('application/wasm'); // or browsers cannot stream it
  } finally {
    await server.close();
  }
});

// A cold Play server also loads the editor's prefab library and PlayCanvas.
it(
  'loads the same linked package in Play alongside the project config',
  { timeout: 20_000 },
  async () => {
    const server = new PlayServer(game, join(root, 'cache'));
    try {
      const { url } = await server.add({ project: 'game', scene: '{}', scripts: ['src/test.js'] });
      await checkServer(url);
    } finally {
      await server.close();
    }
  },
);

it('builds a standalone graph using the project engine and includes only runtime files', async () => {
  write(
    game,
    'src/main.js',
    `
    import { packageScripts, packageImports } from 'virtual:easel-packages';
    import { tween } from 'tween';
    import { engine } from 'playcanvas';
    export async function check() {
      const component = await packageScripts.find(s => s.path.endsWith('Slide.ts')).load();
      return [tween() === engine, component.slide === engine, engine.name, packageImports.tween];
    }
  `,
  );
  await build({
    root: game,
    logLevel: 'error',
    base: '/game/',
    build: {
      modulePreload: false,
      rolldownOptions: {
        input: join(game, 'src/main.js'),
        preserveEntrySignatures: 'strict',
        output: { entryFileNames: 'app.js' },
      },
    },
  });
  const dist = join(game, 'dist');
  expect(readFileSync(join(dist, file), 'utf8')).toBe(prefab);
  expectUpdated(readFileSync(join(dist, 'Menu.scene.json'), 'utf8'));
  expect(existsSync(join(dist, '__packages/tween/private.txt'))).toBe(false);
  expect(existsSync(join(dist, '__packages/tween/index.js'))).toBe(true);
  rmSync(folder, { recursive: true });
  const built = (await import(/* @vite-ignore */ pathToFileURL(join(dist, 'app.js')).href)) as {
    check(): Promise<unknown[]>;
  };
  expect(await built.check()).toEqual([true, true, 'project', '/game/__packages/tween/index.js']);
  await expect(build({ root: game, logLevel: 'silent' })).rejects.toThrow(
    /Missing package "tween".*Locate/,
  );
});

it('tells a package what scripts say with its tags, in npm run dev, Play and builds', async () => {
  const easel = { api: 2, scriptTags: ['server', 'synced'] };
  write(folder, 'package.json', JSON.stringify({ name: 'tween', version: '1.0.0', easel }));
  const code = `// Sessel 🪑
    import { engine } from 'playcanvas';
    class Base {}
    export class Chair extends Base {
      /** Who sits here. @server is not meant. */
      seats = 2;
      /** @synced */
      sitter = -1;
      /**
       * Sits down.
       * @server anyone @synced
       */
      sit(seat: number, name?: string, force = false, ...more: { a: 1 }[]): void {}
      // @server
      stand() {}
      /** @other */
      jump() {}
      /**
       * @param {number} seat
       * @param {string} [name]
       * @server
       */
      static #old(seat, name) {}
    }
    export class Empty extends Base {}
    export class Alone {
      /** @server */
      run() {}
    }`;
  write(folder, 'scripts/Slide.ts', code);
  const members = [
    { name: 'sitter', kind: 'field', tags: { synced: '' } },
    {
      name: 'sit',
      kind: 'function',
      tags: { server: 'anyone', synced: '' },
      parameters: [
        { name: 'seat', type: 'number' },
        { name: 'name', type: 'string', optional: true },
        { name: 'force', type: 'boolean', optional: true },
        { name: 'more', type: '{ a: 1 }[]', rest: true },
      ],
    },
    {
      name: '#old',
      kind: 'function',
      static: true,
      tags: { server: '' },
      parameters: [
        { name: 'seat', type: 'number' },
        { name: 'name', type: 'string', optional: true },
      ],
    },
  ];
  write(
    game,
    'src/main.js',
    `import { packageScripts } from 'virtual:easel-packages';
     export const load = () => packageScripts.find(s => s.path.endsWith('Slide.ts')).load();`,
  );
  interface Loaded {
    Chair: { scriptTags: unknown };
    Empty: { scriptTags: unknown };
    Alone: object;
  }
  const check = ({ Chair, Empty, Alone }: Loaded): void => {
    expect(Chair.scriptTags).toEqual(members);
    expect(Empty.scriptTags).toEqual([]);
    expect(Alone).not.toHaveProperty('scriptTags');
  };

  const dev = await createServer({ root: game, server: { port: 0 }, logLevel: 'error' });
  try {
    const slide = join(folder, 'scripts/Slide.ts').replaceAll('\\', '/');
    check((await dev.ssrLoadModule(slide)) as Loaded);
  } finally {
    await dev.close();
  }

  const play = new PlayServer(game, join(root, 'cache'));
  try {
    const { url } = await play.add({ project: 'game', scene: '{}', scripts: [] });
    const startup = await (await fetch(new URL('/@id/virtual:easel-packages', url))).text();
    const slide = /import\("([^"]*Slide.ts[^"]*)"\)/.exec(startup)![1]!;
    expect(await (await fetch(new URL(slide, url))).text()).toContain('static scriptTags = [');
  } finally {
    await play.close();
  }

  await build({
    ...{ root: game, logLevel: 'error' },
    build: {
      modulePreload: false,
      rolldownOptions: {
        input: join(game, 'src/main.js'),
        preserveEntrySignatures: 'strict',
        output: { entryFileNames: 'app.js' },
      },
    },
  });
  const built = (await import(
    /* @vite-ignore */ pathToFileURL(join(game, 'dist/app.js')).href
  )) as { load(): Promise<Loaded> };
  check(await built.load());
});

it('lets a package that may run programs prepare the game, but not in Play', async () => {
  const easel = { api: 2, uses: ['programs'], prepare: 'tools/prepare.js' };
  write(folder, 'package.json', JSON.stringify({ name: 'tween', version: '1.0.0', easel }));
  write(
    folder,
    'tools/prepare.js',
    `import { writeFileSync } from 'node:fs';
     export async function prepare({ root, command, packages, warn }) {
       if (command === 'build' && process.env.EASEL_TEST_FAILS) throw new Error('No compiler.');
       writeFileSync(root + '/public/made.json', JSON.stringify({ command, packages }));
       warn('It took a while.');
     }`,
  );
  const made = join(game, 'public/made.json');
  const warnings: string[] = [];
  const nothing = (): void => undefined;
  const customLogger = {
    ...{ hasWarned: false, info: nothing, warnOnce: nothing, error: nothing },
    ...{ clearScreen: nothing, hasErrorLogged: () => false },
    warn: (text: string) => void warnings.push(text),
  };
  const serve = async (): Promise<void> => {
    const server = await createServer({ root: game, server: { port: 0 }, customLogger });
    await server.close();
  };
  await serve();
  expect(existsSync(made)).toBe(false);
  expect(warnings).toEqual([expect.stringContaining('may not run programs')]);

  const answer = (source: string): void => {
    const packages = { tween: { source, allowed: true, can: ['editor', 'programs'] } };
    write(root, 'registry/editor-packages.json', JSON.stringify({ version: 1, packages }));
  };
  answer('https://github.com/ada/tween'); // that was another one
  await serve();
  expect(existsSync(made)).toBe(false);

  answer(realpathSync(folder));
  warnings.length = 0;
  await serve();
  const packages = [{ name: 'tween', folder: realpathSync(folder).replaceAll('\\', '/') }];
  expect(JSON.parse(readFileSync(made, 'utf8'))).toEqual({ command: 'serve', packages });
  expect(warnings).toEqual(['tween: It took a while.']);

  rmSync(made);
  const play = new PlayServer(game, join(root, 'cache'));
  await play.add({ project: 'game', scene: '{}', scripts: [] });
  await play.close();
  expect(existsSync(made)).toBe(false);

  vi.stubEnv('EASEL_TEST_FAILS', '1');
  await expect(build({ root: game, logLevel: 'silent' })).rejects.toThrow('tween: No compiler.');
});
