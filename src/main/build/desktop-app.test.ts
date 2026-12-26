import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { favicon, type IconImage } from '../projects/app-icon';
import { fileNameOf } from '../projects/project-info';
import mainSource from './app/main.js?raw';
import preloadSource from './app/preload.js?raw';
import { brand, writeDesktopApp } from './desktop-app';

let folder: string;
const program = Buffer.from(NtExecutable.createEmpty(false, false).generate());

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'easel-app-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

const write = (path: string, contents: string | Uint8Array = path): void => {
  mkdirSync(join(folder, path, '..'), { recursive: true });
  writeFileSync(join(folder, path), contents);
};

it('names files as Windows can have them', () => {
  expect(fileNameOf('Orbit: The "Game"?')).toBe('Orbit The Game');
  expect(fileNameOf('Größe…')).toBe('Größe…');
  expect(fileNameOf(' .hidden. ')).toBe('hidden');
  for (const name of ['', '???', 'con', 'COM1']) expect(fileNameOf(name)).toBe('Game');
});

it('gives the program the name, version and icon of the game', () => {
  const image: IconImage = {
    isEmpty: () => false,
    getSize: () => ({ width: 256, height: 256 }),
    crop: () => image,
    resize: ({ width }) => ({ ...image, toPNG: () => new Uint8Array(width).fill(width % 251) }),
    toPNG: () => new Uint8Array(),
  };
  const icon = favicon(image, [16, 256]);
  const read = (file: Uint8Array) => NtExecutableResource.from(NtExecutable.from(file)).entries;
  const icons = (file: Uint8Array) => Resource.IconGroupEntry.fromEntries(read(file));
  const first = brand(program, { name: 'Old', icon }, '1.0.0', 'Old.exe');
  // Easel is a program with a name and an icon of its own.
  const second = brand(first, { name: 'Größe 2', icon }, '1.2.70000', 'Größe 2.exe');
  const abouts = Resource.VersionInfo.fromEntries(read(second));
  expect(abouts).toHaveLength(1);
  const language = { lang: 1033, codepage: 1200 };
  expect(abouts[0]!.getStringValues(language)).toMatchObject({
    ...{ ProductName: 'Größe 2', FileDescription: 'Größe 2', ProductVersion: '1.2.70000' },
  });
  expect(icons(second)).toHaveLength(1);
  const images = icons(second)[0]!.getIconItemsFromEntries(read(second));
  expect(images.map((item) => (item as Data.RawIconItem).bin.byteLength)).toEqual([16, 256]);
  expect(icons(brand(second, { name: 'Plain' }, '1.0.0', 'Plain.exe'))).toEqual([]);
});

it('copies what Electron needs, and nothing of Easel', async () => {
  for (const path of ['ffmpeg.dll', 'icudtl.dat', 'locales/de.pak', 'LICENSES.chromium.html']) {
    write(`easel/${path}`);
  }
  for (const path of ['debug.log', 'Uninstall Easel.exe', 'resources/app/easel.js']) {
    write(`easel/${path}`);
  }
  write('easel/Easel.exe', program);
  write('game/index.html');
  mkdirSync(join(folder, 'app'));
  const app = { name: 'Orbit', electron: join(folder, 'easel/Easel.exe'), width: 1, height: 1 };
  await writeDesktopApp(join(folder, 'app'), app, '1.0.0', join(folder, 'game'), []);
  expect(readdirSync(join(folder, 'app')).sort()).toEqual(
    [
      'ffmpeg.dll',
      'icudtl.dat',
      'locales',
      'LICENSES.chromium.html',
      'Orbit.exe',
      'resources',
    ].sort(),
  );
  expect(existsSync(join(folder, 'app/locales/de.pak'))).toBe(true);
  expect(readdirSync(join(folder, 'app/resources/app')).sort()).toEqual([
    ...['game', 'main.js', 'package.json', 'preload.js'],
  ]);
});

/** Runs the program of the app without Electron, and starts it. */
async function startApp(programs: object[] = []) {
  const quit = vi.fn();
  const spawn = vi.fn(() =>
    Object.assign(new EventEmitter(), {
      ...{ stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: new EventEmitter() },
    }),
  );
  let serve!: (request: Request) => Promise<Response>;
  let options!: { webPreferences: { additionalArguments: string[] } };
  const app = Object.assign(new EventEmitter(), {
    ...{ quit, whenReady: () => Promise.resolve(), getPath: () => folder },
    commandLine: { appendSwitch: vi.fn() },
  });
  const loaded = new Promise<string>((resolve) => {
    class BrowserWindow extends EventEmitter {
      webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() });
      loadURL = (url: string): Promise<void> => (resolve(url), Promise.resolve());
      constructor(given: typeof options) {
        super();
        options = given;
      }
    }
    const electron = {
      ...{ app, BrowserWindow, Menu: { setApplicationMenu: vi.fn() }, shell: {} },
      screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1040 } }) },
      protocol: {
        registerSchemesAsPrivileged: vi.fn(),
        handle: (_: string, handler: typeof serve) => (serve = handler),
      },
    };
    const easel = { title: 'Orbit: 2', width: 800, height: 600, programs };
    const known: Record<string, unknown> = {
      ...{ electron, 'node:child_process': { spawn } },
      './package.json': { productName: 'Orbit 2', version: '1.0.0', easel },
    };
    const own = createRequire(import.meta.url);
    const require = (name: string): unknown => known[name] ?? own(name);
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    new Function('require', '__dirname', mainSource)(require, folder);
  });
  return { app, quit, spawn, url: await loaded, serve, options };
}

it('serves the files of the game to its page, also in parts, and no others', async () => {
  write('game/index.html', '<p>Orbit</p>');
  write('game/sounds/a b.ogg', '0123456789');
  write('secret.txt');
  const { url, serve } = await startApp();
  const get = (path: string, range?: string): Promise<Response> =>
    serve(new Request(new URL(path, url), range ? { headers: { Range: range } } : {}));
  const page = await get('/');
  expect(page.headers.get('Content-Type')).toContain('text/html');
  expect(await page.text()).toBe('<p>Orbit</p>');
  expect(await (await get('/sounds/a%20b.ogg?1')).text()).toBe('0123456789');
  const part = await get('/sounds/a%20b.ogg', 'bytes=2-4');
  expect([part.status, part.headers.get('Content-Range')]).toEqual([206, 'bytes 2-4/10']);
  expect(await part.text()).toBe('234');
  expect(await (await get('/sounds/a%20b.ogg', 'bytes=7-')).text()).toBe('789');
  expect(await (await get('/sounds/a%20b.ogg', 'bytes=-2')).text()).toBe('89');
  expect((await get('/sounds/a%20b.ogg', 'bytes=10-')).status).toBe(416);
  for (const path of ['/gone.png', '/sounds', '/..%2fsecret.txt', '/%2e%2e%5csecret.txt']) {
    expect((await get(path)).status, path).toBe(404);
  }
  expect((await get('/%')).status).toBe(400);
});

it('starts the programs with a free port, which the game gets to know, and gives them time to end', async () => {
  const args = ['companion', '--port', '{port}', '--allow-origin', '{origin}'];
  const { app, quit, spawn, options } = await startApp([
    { key: 'net/host', program: 'server.exe', args },
  ]);
  const [file, given, about] = spawn.mock.calls[0] as unknown as [string, string[], object];
  const home = join(folder, 'programs/net/host');
  expect([file, about]).toEqual([join(home, 'server.exe'), { cwd: home, windowsHide: true }]);
  expect(given).toEqual([
    'companion',
    '--port',
    expect.any(String),
    '--allow-origin',
    'app://game',
  ]);

  // The other half of it, in the page.
  const exposeInMainWorld = vi.fn();
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
  new Function('require', 'process', preloadSource)(
    () => ({ contextBridge: { exposeInMainWorld } }),
    {
      argv: ['Orbit.exe', ...options.webPreferences.additionalArguments],
    },
  );
  expect(exposeInMainWorld).toHaveBeenCalledWith('easelApp', {
    ...{ name: 'Orbit: 2', version: '1.0.0', arguments: expect.any(Array) as string[] },
    programs: { 'net/host': { port: Number(given[2]) } },
  });

  vi.useFakeTimers();
  app.emit('window-all-closed');
  expect(quit).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(quit).toHaveBeenCalled();
  vi.useRealTimers();
});
