import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build, createServer } from 'vite';
import { expect, it } from 'vitest';
import { PlayServer } from '../play/play-server';
import { useTestComputer, write } from './packages.test-helpers';
import packageHelper from './template/easel-packages.mjs?raw';
import { linkedPackages, ownFoldersFile, versionFolder } from './template/easel-packages.mjs';

const computer = useTestComputer();

const URL_OF_TWEEN = 'https://packages.test/tween';
const COMMITS = { first: 'a'.repeat(40), second: 'b'.repeat(40) };

/** A project with a version of the package that is on this computer already. */
function project(name: keyof typeof COMMITS): string {
  const commit = COMMITS[name];
  write(versionFolder(URL_OF_TWEEN, commit), {
    'index.js': `export const version = '${name} version';`,
    'scripts/Slide.js': "import { version } from 'tween'; export const slide = version;",
    'assets/data.json': `"${name} data"`,
  });
  const game = computer().project(name);
  write(game, {
    'easel-packages.mjs': packageHelper,
    'vite.config.mjs':
      "import { linkedPackages } from './easel-packages.mjs';\nexport default { plugins: [linkedPackages()] };",
    'index.html': '<script type="module" src="/main.js"></script>',
    'main.js': `import { version } from 'tween';
import { packageScripts } from 'virtual:easel-packages';
document.title = version;
for (const { load } of packageScripts) void load();`,
  });
  computer().writeLinks(
    { tween: { source: 'local', url: URL_OF_TWEEN, version: name, commit } },
    game,
  );
  return game;
}

async function read(origin: string, path: string): Promise<string> {
  const response = await fetch(new URL(path, origin));
  expect(response.status, path).toBe(200);
  return response.text();
}

/** What a page of a running game gets of the package. */
async function served(origin: string): Promise<string[]> {
  const index = /from\s*"([^"]*index\.js[^"]*)"/.exec(await read(origin, '/main.js'))![1]!;
  return [await read(origin, index), await read(origin, '/__packages/tween/assets/data.json')];
}

const expected = (name: string): unknown[] => [
  expect.stringContaining(`${name} version`),
  expect.stringContaining(`${name} data`),
];

it('serves two games with different versions of a package at the same time', async () => {
  const servers = await Promise.all(
    (['first', 'second'] as const).map((name) =>
      createServer({ root: project(name), server: { port: 0 }, logLevel: 'error' }),
    ),
  );
  try {
    await Promise.all(servers.map((server) => server.listen()));
    const [first, second] = servers.map((server) => server.resolvedUrls!.local[0]!);
    expect(await served(first!)).toEqual(expected('first'));
    expect(await served(second!)).toEqual(expected('second'));
  } finally {
    await Promise.all(servers.map((server) => server.close()));
  }
});

it('plays two games with different versions of a package at the same time', async () => {
  const servers = (['first', 'second'] as const).map(
    (name) => new PlayServer(project(name), join(computer().root, `cache-${name}`)),
  );
  try {
    const pages = await Promise.all(
      servers.map((server) => server.add({ project: 'game', scene: '{}', scripts: ['main.js'] })),
    );
    expect(await served(pages[0]!.url)).toEqual(expected('first'));
    expect(await served(pages[1]!.url)).toEqual(expected('second'));
  } finally {
    await Promise.all(servers.map((server) => server.close()));
  }
});

it('builds two games with different versions of a package, and one with a folder', async () => {
  const built = async (game: string): Promise<string> => {
    await build({ root: game, logLevel: 'error' });
    const files = readdirSync(join(game, 'dist'), { recursive: true, encoding: 'utf8' });
    const texts = files.filter((path) => /\.js(?:on)?$/.test(path));
    return texts.map((path) => readFileSync(join(game, 'dist', path), 'utf8')).join('\n');
  };
  const [first, second] = [project('first'), project('second')];
  const [one, two] = await Promise.all([built(first), built(second)]);
  expect(one).toMatch(/first version[^]*first data|first data[^]*first version/);
  expect(one).not.toContain('second');
  expect(two).toMatch(/second version[^]*second data|second data[^]*second version/);

  const mine = computer().project('mine');
  write(mine, { 'index.js': "export const version = 'my version';", 'assets/data.json': '"mine"' });
  mkdirSync(dirname(ownFoldersFile()), { recursive: true });
  const projects = { [first]: { tween: mine } };
  writeFileSync(ownFoldersFile(), JSON.stringify({ version: 1, projects }));
  const [own, other] = await Promise.all([built(first), built(second)]);
  expect(own).toContain('my version');
  expect(own).not.toContain('first version');
  expect(other).toContain('second version');
});

it('names the version that is missing', async () => {
  const game = project('first');
  const commit = 'c'.repeat(40);
  const link = { source: 'local', url: URL_OF_TWEEN, version: 'v1.2.0', commit };
  computer().writeLinks({ tween: link }, game);
  await expect(build({ root: game, logLevel: 'silent' })).rejects.toThrow(
    /Missing package "tween v1\.2\.0"/,
  );
});

it('finds files of a game on another drive than the package', () => {
  const { resolveId } = linkedPackages() as unknown as {
    resolveId: (id: string) => string | undefined;
  };
  // As Vite writes them in Play and in builds.
  for (const id of ['../../../C:/games/Main.json', './C:/games/Main.json']) {
    expect(resolveId(id)).toBe('C:/games/Main.json');
  }
  expect(resolveId('../games/Main.json')).toBeUndefined();
});
