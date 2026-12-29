import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { writeGlb } from '../../shared/models/gltf';
import { findUsedAssets, type BuiltGame } from './used-files';

const SCENE = 'scenes/Main.scene.json';

let folder: string;
let assets: string[];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'easel-used-files-'));
  assets = [];
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Adds assets to the game. Those with an object are JSON, and those without contents empty. */
function add(files: Record<string, unknown>): void {
  for (const [path, contents] of Object.entries(files)) {
    const isRaw = typeof contents === 'string' || contents instanceof Uint8Array;
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), isRaw ? contents : JSON.stringify(contents));
    assets.push(path);
  }
}

function addEmpty(...paths: string[]): void {
  add(Object.fromEntries(paths.map((path) => [path, ''])));
}

function addScene(components: object[], settings = {}): void {
  add({ [SCENE]: { format: 'easel-scene', settings, objects: [{ id: 'a', components }] } });
}

async function used(game: Partial<BuiltGame> = {}): Promise<string[]> {
  const found = await findUsedAssets({
    ...{ folder, assets, scenes: [SCENE], others: [], code: [], needed: [] },
    ...game,
  });
  return [...found].filter((path) => path !== SCENE).sort();
}

it('follows a scene to the images of its materials and the clips of its graphs', async () => {
  addScene(
    [
      { type: 'mesh-renderer', mesh: 'models/Robot.mesh.glb', materials: ['Metal.material.json'] },
      // The loader plays the graph, and leaves a clip that was chosen before alone.
      { type: 'anim', graph: 'Robot.animgraph.json', clip: 'Old.anim.glb' },
      { type: 'sound', slots: { step: { audio: 'step.ogg' } } },
      { type: 'camera', postProcessing: 'Night.postprocessing.json' },
      { type: 'light', lightType: 'spot', cookie: 'cookie.png', cookieFaces: ['face.png'] },
      { type: 'script:door', attributes: { rooms: [{ sign: 'sign.png' }] } },
    ],
    { lightmap: 'Main.lightmap.json', skybox: ['1.png', '2.png', '3.png', '4.png', '5.png', null] },
  );
  add({
    'Metal.material.json': { format: 'easel-material', colorMap: 'metal.png' },
    'Robot.animgraph.json': {
      states: [
        { name: 'Idle', clip: 'Idle.anim.glb' },
        { name: 'Move', blend: { x: 'speed', clips: [{ clip: 'Walk.anim.glb', x: 1 }] } },
      ],
      layers: [{ name: 'Arms', states: [{ name: 'Shoot', clip: 'Shoot.anim.glb' }] }],
    },
    // The mesh was in the scene when it was baked.
    'Main.lightmap.json': { maps: { a: { mesh: 'models/Gone.mesh.glb' } } },
    'Unused.material.json': { colorMap: 'unused.png' },
    'Night.postprocessing.json': { format: 'easel-post-processing', version: 1 },
    'Unused.postprocessing.json': { format: 'easel-post-processing', version: 1 },
  });
  const files = ['models/Robot.mesh.glb', 'metal.png', 'Idle.anim.glb', 'step.ogg', 'cookie.png'];
  files.push('Walk.anim.glb', 'Shoot.anim.glb');
  addEmpty(...files, 'sign.png');
  addEmpty('models/Gone.mesh.glb', 'Old.anim.glb', 'face.png', '1.png', 'unused.png');
  addEmpty('old/metal.png');
  expect(await used()).toEqual(
    [
      ...['Metal.material.json', 'Robot.animgraph.json', 'Main.lightmap.json', 'sign.png'],
      'Night.postprocessing.json',
      ...files,
    ].sort(),
  );
});

it('keeps an atlas without the images that were packed into it', async () => {
  addScene([
    { type: 'element', image: 'ui/Atlas.sprite.json', spriteFrame: 'coin' },
    { type: 'element', kind: 'image', image: 'ui/logo.png' },
    { type: 'element', kind: 'text', font: 'ui/Title.ttf', image: 'ui/before.png', text: 'heart' },
    { type: 'sprite', asset: 'ui/Run.sprite.json', frame: 'run1' },
  ]);
  add({
    'ui/Atlas.sprite.json': {
      format: 'easel-sprite',
      texture: 'ui/Atlas.png',
      frames: ['coin', 'heart', 'logo'].map((name) => ({ name, source: `ui/${name}.png` })),
    },
    'ui/Run.sprite.json': { texture: 'ui/Run.png', frames: [{ name: 'run1' }] },
  });
  addEmpty('ui/Atlas.png', 'ui/Run.png', 'ui/coin.png', 'ui/heart.png', 'ui/logo.png');
  addEmpty('ui/Title.ttf', 'ui/before.png');
  expect(await used()).toEqual([
    'ui/Atlas.png',
    'ui/Atlas.sprite.json',
    'ui/Run.png',
    'ui/Run.sprite.json',
    'ui/Title.ttf',
    'ui/logo.png', // packed, but also used by itself
  ]);
});

it('does not need the prefab that an instance comes from', async () => {
  add({
    [SCENE]: {
      objects: [
        { id: 'a', name: 'Crate.png', prefab: { id: 'Crate.prefab.json' }, components: [] },
      ],
    },
    'Crate.prefab.json': { objects: [] },
  });
  addEmpty('Crate.png');
  expect(await used()).toEqual([]);
});

it('keeps what the settings of the game load, and assets with tags', async () => {
  addScene([]);
  add({
    'game-settings.json': {
      preload: ['fonts/Title.ttf'],
      loadingScreen: { title: 'title.png', image: 'ui/logo.png' },
    },
    'asset-tags.json': { tags: { 'enemies/Bat.prefab.json': ['enemy'] } },
    'texture-settings.json': { textures: { 'title.png': { filter: 'nearest' } } },
    'anim-events.json': { clips: { 'Unused.anim.glb': [{ time: 0, name: 'step' }] } },
    'enemies/Bat.prefab.json': {
      objects: [{ components: [{ type: 'mesh-renderer', mesh: 'enemies/Bat.mesh.glb' }] }],
    },
  });
  addEmpty('fonts/Title.ttf', 'ui/logo.png', 'title.png', 'enemies/Bat.mesh.glb');
  addEmpty('Unused.anim.glb');
  expect(await used()).toEqual([
    'anim-events.json',
    'asset-tags.json',
    'enemies/Bat.mesh.glb',
    'enemies/Bat.prefab.json',
    'fonts/Title.ttf',
    'game-settings.json',
    'texture-settings.json',
    'ui/logo.png',
  ]);
});

it('brings the fonts that a used one falls back to', async () => {
  addScene([{ type: 'element', kind: 'text', font: 'Title.ttf' }]);
  const fonts = {
    'Title.ttf': { fallbacks: ['Chinese.ttf'] },
    'Unused.ttf': { fallbacks: ['Thai.ttf'] },
  };
  add({ 'font-settings.json': { fonts } });
  addEmpty('Title.ttf', 'Chinese.ttf', 'Unused.ttf', 'Thai.ttf');
  expect(await used()).toEqual(['Chinese.ttf', 'Title.ttf', 'font-settings.json']);
});

it('finds the assets that code names or puts together', async () => {
  addScene([]);
  add({ 'levels/3.json': { music: 'music/cave.ogg', tiles: ['tiles/rock'] } });
  addEmpty('levels/list.txt', 'music/cave.ogg', 'music/menu.ogg', 'tiles/rock.png');
  addEmpty('a.png', 'icons/key 1.png', 'icons/door.png', 'icons/door.webp', 'hud/bar.png');
  addEmpty('sounds/step1.wav', 'sounds/hit.wav', 'skins/red/body.png', 'skins/base.jpg');
  addEmpty('html/a.png', 'html/b.png', 'comment.png', 'b.png');
  const code = [
    "load(import.meta.env.BASE_URL + 'a.png?v=2'); // or comment.png",
    "load(new URL('/public/icons/key%201.png', location.href));",
    'load(`levels/${n}.json`);',
    'load("icons/" + (isOpen ? "a" : "b") + ".webp");',
    "const file = 'step' + (i + 1) + '.wav'; load(folder + file);",
    "const HUD = 'hud/'; load(HUD + name);",
    'box.innerHTML = `<img src="html/a.png"><b title="${n}">Level ${n} / ${count}</b>`;',
  ];
  expect(await used({ code })).toEqual([
    'a.png',
    'html/a.png',
    'hud/bar.png',
    'icons/door.webp',
    'icons/key 1.png',
    'levels/3.json',
    'music/cave.ogg',
    'sounds/step1.wav',
    'tiles/rock.png',
  ]);
});

it('reads public scripts, pages, styles and models, with paths next to them', async () => {
  addScene([]);
  const glb = writeGlb({ asset: { version: '2.0' }, images: [{ uri: 'skin%20a.png' }] }, []);
  add({
    'libs/plugin.js': "fetch('models/Car.glb')",
    'models/Car.glb': glb,
    'site/page.css': '@font-face { src: url(../fonts/Page.woff2); }',
    'credits.html': '<link href="site/page.css"><img src="logo.svg">',
    'notes.txt': 'unused.png',
  });
  addEmpty('models/skin a.png', 'fonts/Page.woff2', 'logo.svg', 'unused.png', 'libs/draco.wasm');
  addEmpty('robots.txt', 'favicon.ico', '.nojekyll', '.DS_Store', 'icon.png');
  writeFileSync(join(folder, 'index.html'), '<link rel="icon" href="./icon.png">');
  expect(await used({ others: ['index.html'] })).toEqual(
    assets.filter((path) => ![SCENE, 'notes.txt', 'unused.png', '.DS_Store'].includes(path)).sort(),
  );
});

it('keeps what packages say that they need, also if they only know a part of the path', async () => {
  addScene([]);
  const names = ['Player', 'items/Sword', 'Unused'];
  addEmpty(...names.map((name) => `prefabs/${name}.prefab.json`));
  const needed = ['prefabs/Player.prefab.json', 'prefabs/items/\uffff.prefab.json'];
  expect(await used({ needed })).toEqual([
    'prefabs/Player.prefab.json',
    'prefabs/items/Sword.prefab.json',
  ]);
});
