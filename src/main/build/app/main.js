// The desktop app of a game that Build Game made: a window with the game, and the programs that
// packages added, which run hidden next to it. Easel copies this file into the app as it is.
const { app, BrowserWindow, Menu, protocol, screen, shell } = require('electron');
const { spawn } = require('node:child_process');
const { createReadStream, createWriteStream } = require('node:fs');
const { stat } = require('node:fs/promises');
const { createServer } = require('node:net');
const { extname, join, resolve, sep } = require('node:path');
const { Readable } = require('node:stream');

const { version, easel } = require('./package.json');

const { title } = easel;

/** Always the same, as a browser keeps saved games for each address. */
const ORIGIN = 'app://game';
const GAME = join(__dirname, 'game');
/** How long programs get to end what they do for the game, such as telling others that it ended. */
const TIME_TO_END = 1000;
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.ogg': 'audio/ogg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      ...{ standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
      ...{ stream: true, codeCache: true },
    },
  },
]);
// Laptops have a second, faster graphics card.
app.commandLine.appendSwitch('force_high_performance_gpu');
Menu.setApplicationMenu(null);

/** Answers the page with a file of the game, or the part of it that it asks for, as videos do. */
async function serve(request) {
  let file;
  try {
    const path = decodeURIComponent(new URL(request.url).pathname);
    file = resolve(GAME, `.${path.endsWith('/') ? `${path}index.html` : path}`);
  } catch {
    return new Response(null, { status: 400 });
  }
  const info = file.startsWith(GAME + sep) ? await stat(file).catch(() => null) : null;
  if (!info?.isFile()) return new Response(null, { status: 404 });
  const headers = {
    'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  };
  const { size } = info;
  if (size === 0) return new Response('', { headers });
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '') ?? [];
  const isPart = Boolean(first || last);
  const start = first ? Number(first) : last ? Math.max(0, size - Number(last)) : 0;
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  if (start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  headers['Content-Length'] = String(end - start + 1);
  if (isPart) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  const contents = Readable.toWeb(createReadStream(file, { start, end }));
  return new Response(contents, { status: isPart ? 206 : 200, headers });
}

/** A port of this computer that nothing uses, so that several games can run at once. */
function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

/** Starts a program of a package. It ends when its input closes, so also if the app breaks down. */
async function run({ key, program, args }, log) {
  const port = await freePort();
  const folder = join(__dirname, 'programs', key);
  const filled = args.map((arg) => arg.replaceAll('{port}', port).replaceAll('{origin}', ORIGIN));
  const child = spawn(join(folder, program), filled, { cwd: folder, windowsHide: true });
  const tell = (text) => log.write(`[${key}] ${String(text).trimEnd()}\n`);
  child.stdout.on('data', tell);
  child.stderr.on('data', tell);
  child.stdin.on('error', () => undefined);
  child.on('error', (error) => tell(`It did not start. ${error.message}`));
  child.on('exit', (code) => tell(`It ended with the code ${code}.`));
  return { key, port };
}

/** Shows web pages in the browser of the player, and never in place of the game. */
function openOutside(url) {
  if (/^https?:/i.test(url)) void shell.openExternal(url);
}

function openWindow(programs, log) {
  const about = {
    ...{ name: title, version, arguments: process.argv.slice(1) },
    programs: Object.fromEntries(programs.map(({ key, port }) => [key, { port }])),
  };
  const window = new BrowserWindow({
    ...{ title, width: easel.width, height: easel.height, useContentSize: true },
    ...{ minWidth: 320, minHeight: 240, show: false, backgroundColor: '#000000' },
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      additionalArguments: [`--easel-app=${encodeURIComponent(JSON.stringify(about))}`],
      // Others may play on while the window is behind another one.
      backgroundThrottling: false,
    },
  });
  const { webContents } = window;
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const isTooLarge = easel.width > width || easel.height > height;
  window.once('ready-to-show', () => (isTooLarge ? window.maximize() : window.show()));
  webContents.on('before-input-event', (event, { type, key, alt }) => {
    if (type !== 'keyDown' || !(key === 'F11' || (key === 'Enter' && alt))) return;
    event.preventDefault();
    window.setFullScreen(!window.isFullScreen());
  });
  webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(`${ORIGIN}/`)) return;
    event.preventDefault();
    openOutside(url);
  });
  webContents.on('console-message', ({ level, message, sourceId, lineNumber }) => {
    if (level !== 'warning' && level !== 'error') return;
    log.write(`[game] ${level}: ${message} (${sourceId}:${lineNumber})\n`);
  });
  webContents.on('render-process-gone', (_, { reason }) => {
    log.write(`[game] It stopped: ${reason}\n`);
    app.quit();
  });
  void window.loadURL(`${ORIGIN}/`);
}

void app.whenReady().then(async () => {
  // For when a player says that something does not work.
  const log = createWriteStream(join(app.getPath('userData'), 'log.txt'));
  log.on('error', () => undefined);
  log.write(`${title} ${version}\n`);
  protocol.handle('app', serve);
  openWindow(await Promise.all(easel.programs.map((program) => run(program, log))), log);
});

app.on('window-all-closed', () => {
  setTimeout(() => app.quit(), easel.programs.length > 0 ? TIME_TO_END : 0);
});
