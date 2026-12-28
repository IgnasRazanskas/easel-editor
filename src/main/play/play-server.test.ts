import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameMessage } from '../../shared/problems';
import { storeBuild } from '../build/build-history';
import { PlayServer, type ServedGame } from './play-server';

let root: string;
let server: PlayServer;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-play-'));
  server = new PlayServer(join(root, 'game'), join(root, 'cache'));
  write('package.json', '{ "name": "game" }');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await server.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

function write(path: string, contents: string): void {
  const file = join(root, 'game', path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

const script = `import { Script } from 'playcanvas';
export class Spin extends Script {
  speed: number = 3;
}`;

const scene = JSON.stringify({ name: `"Quotes" and 'more'`, objects: [] });

function add(scripts: string[] = []): Promise<ServedGame> {
  return server.add({ project: 'Game', scene, scripts });
}

async function read(url: string, base?: string): Promise<string> {
  const response = await fetch(new URL(url, base));
  expect(response.status, url).toBe(200);
  return response.text();
}

it('gives games what is not saved, instead of the file', async () => {
  const path = 'old wood/Wood.material.json';
  write(`public/${path}`, 'saved');
  const unsaved = new Map([[path, 'not saved']]);
  await server.close();
  server = new PlayServer(join(root, 'game'), join(root, 'cache'), false, undefined, (file) =>
    unsaved.get(file),
  );
  const { url } = await add();
  expect(await read(`/${encodeURI(path)}?v=1`, url)).toBe('not saved');
  unsaved.clear();
  expect(await read(`/${encodeURI(path)}`, url)).toBe('saved');
});

/** The address of the module that starts the game. */
async function entryOf(game: ServedGame): Promise<string> {
  const [, entry] = /src="([^"]*\/game\/[^"]*)"/.exec(await read(game.url)) ?? [];
  return new URL(entry!, game.url).href;
}

/** The address a served module imports the engine from. */
function engineIn(code: string): string {
  const [, url] = /from\s*"([^"]*playcanvas[^"]*)"/.exec(code) ?? [];
  expect(url, code.slice(0, 500)).toBeDefined();
  return url!;
}

it('serves scripts that use the same engine as the game, without installed packages', async () => {
  write('src/spin.ts', script);
  const game = await add(['src/spin.ts']);
  const entry = await read(await entryOf(game));
  expect(entry).not.toContain('loadUi');
  expect(entry).toContain('import("/src/spin.ts")');

  const spin = await read('/src/spin.ts', game.url);
  expect(spin).not.toContain(': number');
  const engine = engineIn(spin);
  expect(engine).toContain('playcanvas.dbg.mjs');
  expect(engineIn(await read('/@id/virtual:easel/startup', game.url))).toBe(engine);
  const loader = await read('/@id/virtual:easel/load-scene', game.url);
  expect(engineIn(loader)).toBe(engine);
  expect(loader).toContain('"/@id/virtual:easel/load-assets"');
  expect(loader).toContain('"/@id/virtual:easel/physics"');
  const physics = await read('/@id/virtual:easel/physics', game.url);
  const [, rapier] = /from\s*"([^"]*rapier\.mjs[^"]*)"/.exec(physics) ?? [];
  expect(rapier).toBeDefined();
  expect((await read(rapier!, game.url)).includes('WebAssembly')).toBe(true);
  expect(engineIn(await read('/@id/virtual:easel/load-assets', game.url))).toBe(engine);
  expect(engineIn(await read('/@id/virtual:easel/playcanvas', game.url))).toBe(engine);
  expect((await read(engine, game.url)).includes('PlayCanvas Engine')).toBe(true);
});

it('tells the game which file its scene is from', async () => {
  const entry = async (path?: string | null): Promise<string> =>
    read(await entryOf(await server.add({ project: 'Game', scene, path, scripts: [] })));
  expect(await entry('scenes/Main.scene.json')).toContain('path: "scenes/Main.scene.json"');
  expect(await entry()).toContain('path: null');
});

it('serves a Vue interface with hot updates before npm install', async () => {
  write('src/ui/index.js', "import App from './App.vue'; export function mountUi() {}");
  write('src/ui/App.vue', '<template><button>Play</button></template>');
  const game = await add();
  expect(await read(await entryOf(game))).toContain('/src/ui/index.js');
  expect(await read('/src/ui/index.js', game.url)).toContain('/src/ui/App.vue');
  const component = await read('/src/ui/App.vue', game.url);
  expect(component).toContain('import.meta.hot');
  const [, vue] = /from\s*"([^"]*vue\.runtime\.esm-browser\.js[^"]*)"/.exec(component) ?? [];
  expect(vue).toBeDefined();
  expect((await read(vue!, game.url)).includes('createApp')).toBe(true);
});

it('starts the game with the console of the play window', async () => {
  const game = await add();
  const entry = await read(await entryOf(game));
  expect(entry).toContain('/@id/virtual:easel/console');
  expect(entry).toContain('console: installConsole()');
  const source = await read('/@id/virtual:easel/console', game.url);
  expect(source).toContain('export function installConsole');
});

it('uses the engine and the Vite config of the project if there are any', async () => {
  write('src/spin.ts', `${script}\nimport 'greeting';`);
  write('src/hello.ts', `console.log('hello');`);
  const config = { base: '/sub/', resolve: { alias: { greeting: '/src/hello.ts' } } };
  write('vite.config.mjs', `export default ${JSON.stringify(config)};`);
  write('node_modules/playcanvas/package.json', '{ "name": "playcanvas", "main": "index.js" }');
  write('node_modules/playcanvas/index.js', 'export class Script {}');

  const game = await add(['src/spin.ts']);
  const spin = await read('/src/spin.ts', game.url);
  expect(spin).toContain('import "/src/hello.ts"');
  expect(await read(engineIn(spin), game.url)).toContain('/game/node_modules/playcanvas/index.js');
  expect(engineIn(await read('/@id/virtual:easel/playcanvas', game.url))).toBe(engineIn(spin));
});

it('serves scripts in the public folder as they are', async () => {
  write('public/scripts/old one.js', `pc.createScript('old');`);
  const game = await add(['public/scripts/old one.js']);
  expect(await read(await entryOf(game))).toContain('loadPublicScript("/scripts/old%20one.js")');
  expect(await read('/scripts/old%20one.js', game.url)).toBe(`pc.createScript('old');`);
});

it('serves several games at once, until they are removed', async () => {
  const [first, second] = [await add(), await add()];
  expect(first.url).not.toBe(second.url);
  expect(new URL(first.url).host).toBe(new URL(second.url).host);
  expect(await read(await entryOf(first))).toContain(JSON.stringify(scene));

  first.remove();
  expect((await fetch(first.url)).status).toBe(404);
  await read(second.url);
});

it('tells a running game about changes, and starts it with them after a reload', async () => {
  const [first, second] = [await add(), await add()];
  const entry = await entryOf(first);
  const source = await read(entry);
  const [, id] = /\/play\/([^/]+)$/.exec(first.url)!;
  expect(source).toContain(`url: "/__easel/play/${id}/state"`);
  expect(source).toContain('createHotContext');
  // All modules that the page needs are there.
  const link = await read('/@id/virtual:easel/editor-link', first.url);
  expect(link).toContain('"/@id/virtual:easel/load-assets"');
  const live = await read('/@id/virtual:easel/live', first.url);
  for (const name of ['lighting', 'load-scene', 'live-components', 'live-physics']) {
    expect(live).toContain(`"/@id/virtual:easel/${name}"`);
    await read(`/@id/virtual:easel/${name}`, first.url);
  }

  const [, token] = /wsToken = "([^"]+)"/.exec(await read('/@vite/client', first.url))!;
  const socket = new WebSocket(`ws://${new URL(first.url).host}/?token=${token}`, 'vite-hmr');
  const events: { type: string; event?: string; data?: object }[] = [];
  const connected = new Promise((resolve) => {
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data as string) as (typeof events)[number];
      if (message.type === 'custom') events.push(message);
      if (message.type === 'connected') resolve(null);
    });
  });
  await connected;
  const changed = JSON.stringify({ name: 'Changed', objects: [] });
  first.update({ scene: changed });
  first.update({ scene: changed, paused: false });
  await server.updateAsset('materials/Red.material.json');
  await expect
    .poll(() => events.map(({ event, data }) => [event, data]))
    .toEqual([
      ['easel:play', { id, paused: false }],
      ['easel:asset', { path: 'materials/Red.material.json' }],
    ]);
  first.update({ paused: true });
  first.step();
  await expect.poll(() => events.length).toBe(4);
  expect(events.slice(2).map(({ event, data }) => [event, data])).toEqual([
    ['easel:play', { id, paused: true }],
    ['easel:step', { id }],
  ]);
  socket.close();
  expect(await read(`${first.url}/state`)).toBe(`{"paused":true,"scene":${changed}}`);
  expect(await read(`${second.url}/state`)).toBe(`{"paused":false,"scene":${scene}}`);
  expect(await read(entry)).toContain(JSON.stringify(changed));

  first.remove();
  first.update({ scene });
  expect((await fetch(`${first.url}/state`)).status).toBe(404);
});

it('starts the game of Play in Editor paused again if it was', async () => {
  const game = await server.add({ project: 'Game', scene, scripts: [], inEditor: true });
  // It is in a page with room for the picture of the Scene view beside it.
  expect(await read(game.url)).toContain('<canvas id="scene"');
  const entry = await entryOf({ ...game, url: `${game.url}/game` });
  expect(await read(entry)).toContain('inEditor: { paused: false }');
  game.update({ paused: true });
  expect(await read(entry)).toContain('inEditor: { paused: true }');
  expect(await read(await entryOf(await add()))).not.toContain('inEditor');
});

it('asks the page of Play in Editor what is in the game, and passes on what it tells', async () => {
  server = new PlayServer(join(root, 'game'), join(root, 'cache'), false, {
    onSkip: vi.fn(),
    onMessages: vi.fn(),
    openFile: vi.fn(),
  });
  const onLive = vi.fn();
  const onMouseLock = vi.fn();
  const game = await server.add({
    project: 'Game',
    scene,
    scripts: [],
    inEditor: true,
    onLive,
    onMouseLock,
  });
  const [, id] = /\/play\/([^/]+)$/.exec(game.url)!;
  for (const name of ['live-view', 'read-objects', 'scene-view']) {
    await read(`/@id/virtual:easel/${name}`, game.url);
  }
  const [, token] = /wsToken = "([^"]+)"/.exec(await read('/@vite/client', game.url))!;
  const asked: object[] = [];
  const connect = async (): Promise<WebSocket> => {
    const socket = new WebSocket(`ws://${new URL(game.url).host}/?token=${token}`, 'vite-hmr');
    await new Promise((resolve) => socket.addEventListener('open', resolve));
    return socket;
  };
  const other = await connect();
  const page = await connect();
  for (const socket of [other, page]) {
    socket.addEventListener('message', ({ data }) => {
      const { event, data: request } = JSON.parse(data as string) as {
        event?: string;
        data: object;
      };
      if (event === 'easel:live' || event === 'easel:look') {
        asked.push({ isPage: socket === page, ...request });
      }
    });
  }
  const tell = (data: object, event = 'easel:live'): void =>
    page.send(JSON.stringify({ type: 'custom', event, data }));

  tell({ id: 'unknown', isLocked: true }, 'easel:mouse-lock');
  tell({ id, isLocked: true }, 'easel:mouse-lock');
  await expect.poll(() => game.isMouseLocked()).toBe(true);
  tell({ id }, 'easel:mouse-lock');
  await expect.poll(() => onMouseLock.mock.calls).toEqual([[true], [false]]);

  game.ask('s', { watch: [] }); // nobody is there yet
  tell({ id: 'unknown', session: 's' });
  tell({ id });
  tell({ id, session: 's' });
  await expect.poll(() => onLive.mock.calls).toEqual([[{ session: 's' }]]);
  game.ask('s', { watch: ['a'] });
  await expect.poll(() => asked).toEqual([{ isPage: true, id, session: 's', watch: ['a'] }]);
  const object = { id: 'a', name: 'A', parent: null, components: [] };
  tell({ id, session: 's', reply: { name: 'Main', objects: [object, { id: 5 }], removed: 'x' } });
  await expect.poll(() => onLive.mock.calls.length).toBe(2);
  expect(onLive).toHaveBeenLastCalledWith({
    session: 's',
    reply: { name: 'Main', objects: [object], orders: [], removed: [], cost: 0 },
  });

  game.look('s', { look: { effects: true } });
  await expect
    .poll(() => asked.at(-1))
    .toEqual({ isPage: true, id, session: 's', look: { effects: true } });
  const place = ['a', 1, 2, 3, 0, 0, 0, 1, 1, 1, 1];
  tell({
    id,
    session: 's',
    picture: { moved: [place, ['b', 1]], answers: [{ number: 1, ids: ['a'] }, 5] },
  });
  await expect.poll(() => onLive.mock.calls.length).toBe(3);
  expect(onLive).toHaveBeenLastCalledWith({
    session: 's',
    picture: { moved: [place], answers: [{ number: 1, ids: ['a'] }] },
  });
  other.close();
  page.close();
});

it('passes on what games print, with the lines of the files', async () => {
  const lines = ['interface Removed {', '  a: number;', '}', 'export const f = () => {'];
  write('src/f.ts', [...lines, `  throw new Error('marker');`, '};'].join('\n'));
  write('public/old.js', 'pc;');
  const received: GameMessage[] = [];
  const opened: object[] = [];
  const onSkip = vi.fn();
  server = new PlayServer(join(root, 'game'), join(root, 'cache'), false, {
    onSkip,
    onMessages: (messages) => received.push(...messages),
    openFile: (position) => {
      opened.push(position);
      return Promise.reject(new Error('No code editor'));
    },
  });
  const game = await add(['src/f.ts']);
  const [, id] = /\/play\/([^/]+)$/.exec(game.url)!;
  const served = (await read('/src/f.ts', game.url)).split('\n');
  const line = served.findIndex((text) => text.includes('marker')) + 1;
  const column = served[line - 1]!.indexOf('throw') + 1;
  expect(line).not.toBe(5);

  const [, token] = /wsToken = "([^"]+)"/.exec(await read('/@vite/client', game.url))!;
  const socket = new WebSocket(`ws://${new URL(game.url).host}/?token=${token}`, 'vite-hmr');
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  const send = (gameId: string, ...messages: object[]): void => {
    const data = { id: gameId, messages };
    socket.send(JSON.stringify({ type: 'custom', event: 'easel:console', data }));
  };
  const message = { type: 'error', text: 'x', source: 'f', time: 5, count: 2, frames: [] };
  send('unknown', message);
  send(
    id!,
    {
      ...message,
      text: `Error: marker\n    at f (/src/f.ts:${line}:${column})\n    at /gone.js:1:2`,
      frames: [
        { path: '/@id/none', line: 1, column: 1 },
        { path: '/src/f.ts', line, column },
      ],
    },
    { ...message, type: 'warn', frames: [{ path: '/old.js', line: 1, column: 2 }] },
    { type: 'bad' },
    { ...message, type: 'info', frames: [{ path: '/../cache/x', line: 1, column: 2 }] },
    // From a package, which names files by their paths.
    { ...message, text: 'At src/gone.ts:1:1 and f (src/f.ts:4:1)' },
  );
  await expect.poll(() => received.length).toBe(4);

  // The console of the game itself asks for the same, and opens a place.
  const answers: { event?: string; data?: object }[] = [];
  socket.addEventListener('message', ({ data }) => {
    const answer = JSON.parse(data as string) as { event?: string; data?: object };
    if (answer.event?.startsWith('easel:')) answers.push(answer);
  });
  const ask = (event: string, data: object): void =>
    socket.send(JSON.stringify({ type: 'custom', event, data }));
  const frames = [
    { path: '/src/f.ts', line, column, name: 'f' },
    { path: '/src/f.ts', line, column, name: 'f' },
    { path: '/old.js', line: 1, column: 2, name: 'Old.update' },
  ];
  const place = { path: 'src/f.ts', line: 5, column: 3 };
  ask('easel:locate', { id: 'unknown', request: 1, messages: [{ text: '', frames }] });
  ask('easel:locate', { id, request: 2, messages: [{ text: '', frames }, { frames: 'bad' }] });
  await expect.poll(() => answers.length).toBe(1);
  const stack = [
    { ...place, name: 'f' },
    { path: 'public/old.js', line: 1, column: 2, name: 'Old.update' },
  ];
  expect(answers[0]!.data).toEqual({
    request: 2,
    messages: [
      { text: '', position: place, stack },
      { text: '', position: null, stack: [] },
    ],
  });
  ask('easel:open', { id: 'unknown', ...place });
  ask('easel:open', { id, path: 'src/f.ts', line: 0, column: 1 });
  ask('easel:open', { id, ...place });
  await expect.poll(() => answers.length).toBe(2);
  expect(answers[1]).toMatchObject({
    event: 'easel:open-failed',
    data: { message: 'No code editor' },
  });
  expect(opened).toEqual([place]);
  ask('easel:skip', { id: 'unknown' });
  ask('easel:skip', { id });
  await expect.poll(() => onSkip.mock.calls.length).toBe(1);
  socket.close();
  expect(received).toEqual([
    {
      severity: 'error',
      text: 'Error: marker\n    at f (src/f.ts:5:3)\n    at /gone.js:1:2',
      source: 'f',
      player: 1,
      count: 2,
      time: 5,
      position: place,
      stack: [{ ...place, name: '' }],
    },
    expect.objectContaining({
      severity: 'warning',
      position: { path: 'public/old.js', line: 1, column: 2 },
    }),
    expect.objectContaining({ severity: 'log', position: null }),
    expect.objectContaining({
      position: { path: 'src/f.ts', line: 4, column: 1 },
      stack: [{ path: 'src/f.ts', line: 4, column: 1, name: '' }],
    }),
  ]);
});

it('tells games what packages print', async () => {
  const game = await add();
  const [, id] = /\/play\/([^/]+)$/.exec(game.url)!;
  expect(await read(await entryOf(game))).toContain(`packagesUrl: "/__easel/play/${id}/packages"`);
  const nothing = { waiting: null, problems: [], consoles: [] };
  expect(JSON.parse(await read(`${game.url}/packages`))).toEqual(nothing);
  server.showPackages({ ...nothing, problems: ['Bake: No tree'] });
  expect(JSON.parse(await read(`${game.url}/packages`))).toMatchObject({
    problems: ['Bake: No tree'],
  });
});

it('gives concurrent players separate profiles and reuses holes in order', async () => {
  const [first, second] = await Promise.all([add(), add()]);
  expect(first.partition).toMatch(/^persist:play-\w+-1$/);
  expect(second.partition).toMatch(/-2$/);
  first.remove();
  expect((await add()).partition).toBe(first.partition);
  first.remove(); // A second cleanup cannot release the new occupant.
  expect((await add()).partition).toMatch(/-3$/);
});

it('keeps the profile and storage origin across restarts, scoped by project folder', async () => {
  const first = await add();
  await server.close();
  server = new PlayServer(join(root, 'game'), join(root, 'cache'));
  const reopened = await add();
  expect(reopened.partition).toBe(first.partition);
  expect(new URL(reopened.url).origin).toBe(new URL(first.url).origin);

  await server.close();
  mkdirSync(join(root, 'other'));
  server = new PlayServer(join(root, 'other'), join(root, 'cache'));
  expect((await add()).partition).not.toBe(first.partition);
});

it('lets a build finish, which Windows would not rename while it is watched', async () => {
  await add();
  write('built/index.html', '');
  const project = join(root, 'game');
  const build = {
    version: '1.0.0',
    date: 0,
    minified: true,
    scenes: [],
    startScene: null,
    game: { files: 1, bytes: 0 },
    steps: [],
  };
  const parts = { game: join(project, 'built'), steps: [] };
  // Long enough for the server to notice the new folders.
  await storeBuild(project, build, parts, async (keep) => {
    await wait(500);
    await keep();
  });
  expect(existsSync(join(project, '.easel/builds/1.0.0/game/index.html'))).toBe(true);
});

/** What the server watches in the project, and in the folder that it is in. */
async function watched(): Promise<string[]> {
  const { watcher } = (await server['server'])!;
  return Object.entries(watcher.getWatched()).flatMap(([folder, names]) =>
    names.map((name) => relative(join(root, 'game'), join(folder, name)).replaceAll('\\', '/')),
  );
}

it('watches what a game can load, but not what other programs keep in the project', async () => {
  vi.stubEnv('EASEL_USER_DATA_DIR', join(root, '.easel'));
  const downloaded = join(root, '.easel/package-downloads/tween');
  write('../.easel/packages.json', JSON.stringify({ version: 1, packages: { tween: downloaded } }));
  write(
    '../.easel/package-downloads/tween/package.json',
    '{ "name": "tween", "version": "1.0.0" }',
  );
  write('.easel/packages.json', '{ "version": 1, "packages": { "tween": { "source": "local" } } }');
  const loaded = ['src/build/house.js', 'public/models/CACHEDIR.TAG', 'public/out/car.glb', '.env'];
  for (const path of loaded) write(path, '');
  const skipped = ['.easel/snapshots/contents/abc.gz', '.easel/builds/1.0.0/game/index.html'];
  skipped.push('.claude/worktrees/other/src/house.js', 'out/house.js', 'old/easel-build.json');
  skipped.push('old-server/target/CACHEDIR.TAG', 'old-server/target/debug/server.o');
  for (const path of skipped) write(path, '');
  await add();
  const expected = [...loaded, '.easel/packages.json'];
  expected.push('../.easel/package-downloads/tween/package.json');
  await vi.waitFor(
    async () => expect(await watched()).toEqual(expect.arrayContaining(expected)),
    5000,
  );
  await wait(200); // for the others, if they were watched
  const paths = await watched();
  expect(paths.filter((path) => skipped.some((file) => file === path))).toEqual([]);
  expect(
    paths.filter((path) => /^(out|old|\.claude|\.easel\/\w+|old-server\/target)\//.test(path)),
  ).toEqual([]);
});

it('has scripts as they are now, also those that changed while no game was open', async () => {
  write('src/spin.ts', script);
  const first = await add(['src/spin.ts']);
  expect(await read('/src/spin.ts', first.url)).toContain('speed = 3');
  await vi.waitFor(async () => expect(await watched()).toContain('src/spin.ts'), 5000);
  const send = vi.spyOn((await server['server'])!.ws, 'send');
  write('src/spin.ts', script.replace('3', '4'));
  await vi.waitFor(() => expect(JSON.stringify(send.mock.calls)).toContain('full-reload'), 5000);

  first.remove();
  write('src/spin.ts', script.replace('3', '5'));
  await vi.waitFor(async () => {
    const next = await add(['src/spin.ts']);
    expect(await read('/src/spin.ts', next.url)).toContain('speed = 5');
  }, 5000);
});

it('reports a broken Vite config, and works once that is fixed', async () => {
  write('vite.config.mjs', `throw new Error('broken config');`);
  await expect(add()).rejects.toThrow('broken config');
  rmSync(join(root, 'game', 'vite.config.mjs'));
  await read((await add()).url);
});
