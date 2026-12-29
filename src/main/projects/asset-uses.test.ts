import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findAssetUses } from './asset-uses';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'easel-uses-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function write(path: string, contents: unknown): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  const text = typeof contents === 'string' ? contents : JSON.stringify(contents);
  await writeFile(join(root, path), text);
}

const scene = (components: object[], more: object = {}) => ({
  objects: [{ id: 'o', name: 'textures/wood.png', parent: null, components, ...more }],
});

const pathsOf = async (
  assets: string[],
  ...rest: [
    scripts?: Parameters<typeof findAssetUses>[2],
    open?: Parameters<typeof findAssetUses>[3],
  ]
) => {
  const users = await findAssetUses(root, assets, rest[0] ?? [], rest[1]);
  return users.map((user) => user.path);
};

describe('findAssetUses', () => {
  it('finds materials, sprites, code and settings that name an image', async () => {
    await write('public/textures/wood.png', '');
    await write('public/Wood.material.json', { colorMap: 'textures/wood.png' });
    await write('public/Icons.sprite.json', {
      format: 'easel-sprite',
      texture: 'textures/wood.png',
    });
    await write('public/game-settings.json', { icon: 'textures/wood.png' });
    await write('src/ui/Menu.vue', '<img src="/textures/wood.png">');
    await write('src/style.css', 'body { background: url(../public/textures/wood.png); }');
    // Neither names it: a name of an object, other files, and settings of the image itself.
    await write('public/Main.scene.json', scene([]));
    await write('src/scripts/other.mjs', "load('old-textures/wood.png'); // textures/wood.png");
    await write('public/texture-settings.json', { textures: { 'textures/wood.png': {} } });

    expect(await pathsOf(['textures/wood.png'])).toEqual([
      'public/Wood.material.json',
      'public/Icons.sprite.json',
      'src/ui/Menu.vue',
      'public/game-settings.json',
      'src/style.css',
    ]);
  });

  it('finds fonts that others fall back to, but not the settings of a font', async () => {
    const fonts = { 'Title.ttf': { fallbacks: ['Thai.ttf'] }, 'Thai.ttf': { weight: 1 } };
    await write('public/font-settings.json', { fonts });
    expect(await pathsOf(['Thai.ttf'])).toEqual(['public/font-settings.json']);
    expect(await pathsOf(['Title.ttf'])).toEqual([]);
    expect(await pathsOf(['Title.ttf', 'Thai.ttf'])).toEqual([]); // both are deleted
  });

  it('finds instances of prefabs, sprites and components of scripts', async () => {
    await write('public/Enemy.prefab.json', { objects: [{ id: 'root', parent: null }] });
    await write(
      'public/Main.scene.json',
      scene([{ type: 'script:fly' }], { prefab: { id: 'root' } }),
    );
    await write(
      'public/Hud.scene.json',
      scene([{ type: 'sprite', asset: 'Icons.sprite.json', frame: 'a' }]),
    );
    await write('src/scripts/boss.mjs', "import { Fly } from './fly';");
    const scripts = [{ name: 'fly', path: 'src/scripts/fly.mjs', attributes: [] }];

    const users = await findAssetUses(
      root,
      ['Enemy.prefab.json', '../src/scripts/fly.mjs', 'Icons.sprite.json'],
      scripts,
    );
    expect(users).toEqual([
      { path: 'public/Hud.scene.json', kind: 'scene', uses: ['Icons.sprite.json'] },
      {
        path: 'public/Main.scene.json',
        kind: 'scene',
        uses: ['../src/scripts/fly.mjs', 'Enemy.prefab.json'],
      },
      { path: 'src/scripts/boss.mjs', kind: 'script', uses: ['../src/scripts/fly.mjs'] },
    ]);
  });

  it('leaves out what is deleted too, and searches the open scene as it is', async () => {
    const used = scene([{ type: 'mesh-renderer', materials: ['a/Red.material.json'] }]);
    await write('public/a/Box.prefab.json', used);
    await write('public/Main.scene.json', used);
    const deleted = ['a/Box.prefab.json', 'a/Red.material.json'];

    expect(await pathsOf(deleted)).toEqual(['public/Main.scene.json']);
    const open = { path: 'public/Main.scene.json', contents: JSON.stringify(scene([])) };
    expect(await pathsOf(deleted, [], open)).toEqual([]);
    expect(await pathsOf(deleted, [], { path: null, contents: JSON.stringify(used) })).toEqual([
      null,
      'public/Main.scene.json',
    ]);
  });
});
