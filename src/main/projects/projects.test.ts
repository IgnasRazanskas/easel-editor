import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readModel } from '../../shared/models/gltf';
import { splitModel } from '../../shared/models/split-model';
import { robotGlb } from '../../shared/models/test-model';
import { readProjectInfo } from './project-info';
import { ProjectRegistry } from './registry';
import { ProjectScanner } from './scanner';
import { ProjectSession } from './session';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-projects-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, contents: string | Uint8Array = ''): string {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
  return file;
}

const script = (name: string, body = ''): string =>
  `import { Script } from 'playcanvas';
export class Example extends Script {
  static scriptName = '${name}';
  ${body}
}`;

describe('readProjectInfo', () => {
  it('uses the package name, or the folder name if they are the same thing', async () => {
    write('client/package.json', '{ "name": "zombie-farm" }');
    write('My Game/package.json', '{ "name": "my-game" }');
    write('unnamed/package.json', '{}');
    expect((await readProjectInfo(join(root, 'client'))).name).toBe('zombie-farm');
    expect((await readProjectInfo(join(root, 'My Game'))).name).toBe('My Game');
    expect((await readProjectInfo(join(root, 'unnamed'))).name).toBe('unnamed');
  });

  it('explains why a folder is not a project', async () => {
    write('broken/package.json', '{');
    await expect(readProjectInfo(root)).rejects.toThrow(/no package\.json/);
    await expect(readProjectInfo(join(root, 'broken'))).rejects.toThrow(/not valid JSON/);
  });
});

describe('ProjectScanner', () => {
  it('updates loading paths on moves and deletion without losing external URLs', async () => {
    write('public/a/logo.png');
    write('public/a/helpers.js');
    write(
      'public/game-settings.json',
      JSON.stringify({
        preload: ['a/logo.png'],
        loadingScreen: { image: 'a/logo.png' },
        scriptOrder: ['https://example.org/init.js', 'public/a/helpers.js'],
        scriptGroups: [
          { name: 'Helpers', scripts: ['public/a/helpers.js'] },
          { name: 'Later', scripts: [], before: 'public/a/helpers.js' },
        ],
      }),
    );
    const session = new ProjectSession({ path: root, name: 'Test' });
    const moved = await session.move([{ from: 'a', to: 'b' }]);
    expect(moved.contents.gameSettings).toMatchObject({
      preload: ['b/logo.png'],
      loadingScreen: { image: 'b/logo.png' },
      scriptOrder: ['https://example.org/init.js', 'public/b/helpers.js'],
      scriptGroups: [
        { name: 'Helpers', scripts: ['public/b/helpers.js'] },
        { name: 'Later', scripts: [], before: 'public/b/helpers.js' },
      ],
    });
    await session.delete(['b'], (path) => rm(path, { recursive: true }));
    expect((await new ProjectScanner(root).scan()).gameSettings).toMatchObject({
      preload: [],
      loadingScreen: { image: '' },
      scriptOrder: ['https://example.org/init.js'],
      scriptGroups: [
        { name: 'Helpers', scripts: [] },
        { name: 'Later', scripts: [] },
      ],
    });
  });

  it('lets the editor save game settings and hides them from assets', async () => {
    const session = new ProjectSession({ path: root, name: 'Test' });
    await session.write({
      path: 'public/game-settings.json',
      contents: JSON.stringify({
        width: 0,
        height: 900,
        graphics: 'webgpu',
        input: { mouse: false },
      }),
    });
    expect(await session.refresh()).toMatchObject({
      gameSettings: {
        width: 1280,
        height: 900,
        graphics: 'webgpu',
        input: { mouse: false, touch: true },
      },
      files: [],
      assets: [],
    });
  });

  it('finds scripts and public assets, but not dependencies or build output', async () => {
    write('src/scripts/move.mjs', script('move'));
    write('src/build/wall.ts', script('wall'));
    write('public/scripts/classic.js', `pc.createScript('classic');`);
    write('public/models/zombie.glb');
    write('public/fonts/Title.TTF');
    write('public/textures/Grass.PNG');
    write('public/scenes/Main.scene.json', '{}');
    write('public/notes.xyz');
    write('src/logo.png');
    write('src/types.d.ts', script('types'));
    write('public/vendor.min.js', script('vendor'));
    write('node_modules/lib/index.js', script('dependency'));
    write('dist/bundle.js', script('bundled'));
    write('.cache/temp.js', script('cached'));

    const { scripts, assets, problems } = await new ProjectScanner(root).scan();
    expect(scripts.map((s) => [s.name, s.path])).toEqual([
      ['classic', 'public/scripts/classic.js'],
      ['move', 'src/scripts/move.mjs'],
      ['wall', 'src/build/wall.ts'],
    ]);
    expect(assets).toEqual([
      { path: 'fonts/Title.TTF', type: 'font' },
      { path: 'models/zombie.glb', type: 'container' },
      { path: 'textures/Grass.PNG', type: 'texture' },
    ]);
    expect(problems).toEqual([]);
  });

  it('leaves out what other programs mark as a cache, but nothing in public', async () => {
    for (const folder of ['old-server/target', 'public/models']) {
      write(`${folder}/CACHEDIR.TAG`);
      write(`${folder}/debug/help.js`, script('help'));
    }
    write('old-server/tool.js', script('tool'));
    const { scripts } = await new ProjectScanner(root).scan();
    expect(scripts.map(({ path }) => path)).toEqual([
      'public/models/debug/help.js',
      'old-server/tool.js',
    ]);
  });

  it('finds the folders and prefabs below public', async () => {
    mkdirSync(join(root, 'public', 'empty'), { recursive: true });
    write('public/prefabs/enemies/Orc.prefab.json', '{ "orc": true }');
    write('src/Ignored.prefab.json', '{}');
    const { assets, folders, prefabs } = await new ProjectScanner(root).scan();
    expect(folders).toEqual(['empty', 'prefabs', 'prefabs/enemies']);
    expect(prefabs).toEqual([
      { path: 'prefabs/enemies/Orc.prefab.json', contents: '{ "orc": true }' },
    ]);
    // Scripts can load a prefab like any other file.
    expect(assets).toEqual([{ path: 'prefabs/enemies/Orc.prefab.json', type: 'json' }]);
  });

  it('lists what is in the folder for scripts next to the assets', async () => {
    write('src/scripts/move.mjs', script('move'));
    write('src/scripts/ai/math.js', 'export const half = 0.5;');
    const { assets, folders, files } = await new ProjectScanner(root).scan();
    expect(assets).toEqual([]); // the game cannot load them
    expect(folders).toEqual(['../src/scripts', '../src/scripts/ai']);
    expect(files.map((f) => f.path)).toEqual(['src/scripts/ai/math.js', 'src/scripts/move.mjs']);
  });

  it('describes all public files and the files of scripts', async () => {
    write('public/notes.xyz', 'four');
    write('public/Main.scene.json', '{}');
    write('src/move.mjs', script('move'));
    write('src/main.js', 'start();');
    const { files } = await new ProjectScanner(root).scan();
    expect(files.map((f) => f.path)).toEqual([
      'public/Main.scene.json',
      'public/notes.xyz',
      'src/move.mjs',
    ]);
    expect(files[1]?.size).toBe(4);
    expect(Math.abs(Date.now() - files[1]!.modified)).toBeLessThan(60_000);
  });

  it('reads materials, graphs, meshes and the settings of images', async () => {
    const model = await readModel(robotGlb(), () => Promise.reject(new Error('no files')));
    const { files } = splitModel(model, { name: 'Robot', folder: 'robot', createId: () => 'id' });
    for (const { path, contents } of files) write(`public/${path}`, contents);
    write('public/robot/Broken.mesh.glb', 'not a mesh');
    write('public/texture-settings.json', '{ "textures": { "robot/skin.png": { "srgb": true } } }');

    const { assets, documents, files: listed, ...contents } = await new ProjectScanner(root).scan();
    expect(contents.textureSettings).toEqual({ 'robot/skin.png': { srgb: true } });
    expect(documents?.map((d) => d.path)).toEqual([
      'robot/Glass.material.json',
      'robot/Metal.material.json',
    ]);
    expect(contents.meshes?.map((mesh) => [mesh.path, mesh.slots, mesh.bones])).toEqual([
      ['robot/Body.mesh.glb', ['Metal', 'Glass'], ['Hip', 'Leg']],
      ['robot/Lamp.mesh.glb', ['Slot 1'], []],
    ]);
    expect(contents.meshes?.[0]?.bounds).toEqual({
      center: [0.5, 1, 0],
      halfExtents: [0.5, 1, 0],
    });
    const types = new Map(assets.map(({ path, type }) => [path.split('/').pop(), type]));
    expect(types.get('Body.mesh.glb')).toBe('render');
    expect(types.get('Idle.anim.glb')).toBe('animation');
    expect(types.get('Metal.material.json')).toBe('material');
    expect(listed.map((file) => file.path)).not.toContain('public/texture-settings.json');
  });

  it('reads the scenes that have prefabs in them', async () => {
    write('public/scenes/Plain.scene.json', '{ "objects": [] }');
    write('public/scenes/Camp.scene.json', '{ "objects": [{ "prefab": {} }] }');
    expect(await new ProjectScanner(root).readScenesWithPrefabs()).toEqual([
      { path: 'public/scenes/Camp.scene.json', contents: '{ "objects": [{ "prefab": {} }] }' },
    ]);
  });
});

describe('ProjectSession', () => {
  it('writes prefabs and scenes, in folders that may not exist yet', async () => {
    const session = new ProjectSession({ path: root, name: 'Game' });
    await session.write({ path: 'public/prefabs/Orc.prefab.json', contents: '{}' });
    expect((await session.refresh())?.prefabs).toEqual([
      { path: 'prefabs/Orc.prefab.json', contents: '{}' },
    ]);
  });

  it.each(['package.json', '../Other.prefab.json', 'src/main.js', join(tmpdir(), 'A.scene.json')])(
    'refuses to write %s',
    async (path) => {
      const session = new ProjectSession({ path: root, name: 'Game' });
      await expect(session.write({ path, contents: '' })).rejects.toThrow(/is not a file of/);
    },
  );

  it('notices added, changed and deleted scripts when refreshed', async () => {
    const file = write('src/move.js', script('move'));
    const session = new ProjectSession({ path: root, name: 'Game' });
    const names = async (): Promise<string[]> =>
      (await session.contents()).scripts.map((s) => s.name);
    expect(await names()).toEqual(['move']);
    expect(await session.refresh()).toBeNull();

    writeFileSync(file, script('move', '/** @attribute */\n  speed = 5;'));
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    const changed = await session.refresh();
    expect(changed?.scripts[0]?.attributes.map((a) => a.name)).toEqual(['speed']);

    write('src/jump.js', script('jump'));
    expect(await session.refresh()).not.toBeNull();
    expect(await names()).toEqual(['jump', 'move']);

    rmSync(file);
    await session.refresh();
    expect(await names()).toEqual(['jump']);
  });

  it('reports a folder that disappeared instead of failing', async () => {
    const session = new ProjectSession({ path: join(root, 'gone'), name: 'Gone' });
    const { scripts, problems } = await session.contents();
    expect(scripts).toEqual([]);
    expect(problems).toEqual([expect.stringContaining('Could not read the project')]);
  });

  it('starts scene dialogs in the folder the game can load from', () => {
    const session = new ProjectSession({ path: root, name: 'Game' });
    expect(session.sceneFolder).toBe(root);
    write('public/scenes/Main.scene.json');
    expect(session.sceneFolder).toBe(join(root, 'public', 'scenes'));
  });
});

describe('locating files of a ProjectSession', () => {
  const locate = (path: string): string =>
    new ProjectSession({ path: root, name: 'Game' }).locate(path);

  it('finds files and folders, or the closest folder that there is', () => {
    write('public/enemies/skin.png');
    expect(locate('public/enemies/skin.png')).toBe(join(root, 'public', 'enemies', 'skin.png'));
    expect(locate('public/')).toBe(join(root, 'public'));
    expect(locate('public/enemies/gone/old.png')).toBe(join(root, 'public', 'enemies'));
    expect(locate('src/scripts')).toBe(root);
  });

  it('does not reach outside of the project', () => {
    for (const path of ['..', '../other', 'public/../../other', dirname(root)]) {
      expect(() => locate(path)).toThrow(/not in this project/);
    }
  });
});

describe('changing files of a ProjectSession', () => {
  const session = (): ProjectSession => new ProjectSession({ path: root, name: 'Game' });
  const listPublic = (): string[] =>
    (readdirSync(join(root, 'public'), { recursive: true }) as string[])
      .map((path) => path.replaceAll('\\', '/'))
      .sort();

  it('creates folders, also when there is no public folder yet', async () => {
    const { contents, problem } = await session().createFolder('models/enemies');
    expect(problem).toBeNull();
    expect(contents.folders).toEqual(['models', 'models/enemies']);
    expect((await session().createFolder('models')).problem).toMatch(/already is/);
  });

  it('creates scenes, also in new folders, and never over a file', async () => {
    const project = session();
    const created = await project.createFile('levels/Arena.scene.json', '{"a":1}');
    expect(created.problem).toBeNull();
    expect(created.contents.files.map((f) => f.path)).toEqual(['public/levels/Arena.scene.json']);
    expect(readFileSync(join(root, 'public/levels/Arena.scene.json'), 'utf8')).toBe('{"a":1}');

    const again = await project.createFile('levels/Arena.scene.json', 'other');
    expect(again.problem).toMatch(/already is/);
    expect(readFileSync(join(root, 'public/levels/Arena.scene.json'), 'utf8')).toBe('{"a":1}');
  });

  it('writes assets of any kind for packages, also over a file', async () => {
    const project = session();
    const wall = { path: 'maps/wall.mesh.glb', contents: Uint8Array.of(1, 2) };
    const created = await project.writeAssets([
      wall,
      { path: '../package.json', contents: '{}' },
      { path: 'maps/door.json', contents: '{}' },
    ]);
    // The others are written also if one cannot be.
    expect(created).toMatchObject({
      problem: null,
      problems: [null, expect.stringMatching(/not in the assets/), null],
    });
    const paths = ['public/maps/door.json', 'public/maps/wall.mesh.glb'];
    expect(created.contents.files.map((f) => f.path)).toEqual(paths);
    await project.writeAssets([{ ...wall, contents: 'text' }]);
    expect(readFileSync(join(root, 'public/maps/wall.mesh.glb'), 'utf8')).toBe('text');
  });

  it.each([
    ['../src/scripts/door.mjs', /only for code/],
    ['scripts/door.json', /for code/],
    ['../package.json', /not in the assets/],
    // Only Windows has drives. Elsewhere the name is the problem.
    ['C:/Windows/a.txt', /not in the assets|cannot contain/],
    ['__packages/maps/a.json', /package folder/],
    ['.hidden/a.json', /hidden/],
    ['maps/a?.json', /cannot contain/],
  ])('does not write the asset "%s"', async (path, reason) => {
    const { problems } = await session().writeAssets([{ path, contents: '{}' }]);
    expect(problems).toEqual([expect.stringMatching(reason)]);
  });

  it('indexes sprite documents and follows a moved texture without renaming frames', async () => {
    write('public/icons.png');
    const project = session();
    const path = 'icons.sprite.json';
    const frames = [{ name: 'icons.png', source: 'icons.png' }, { name: 'grid' }];
    const data = { format: 'easel-sprite', texture: 'icons.png', frames };
    const created = await project.createFile(path, JSON.stringify(data));
    expect(created.contents.assets).toContainEqual({ path, type: 'sprite' });
    await project.write({
      path: 'public/' + path,
      contents: JSON.stringify({ ...data, mode: 'sliced' }),
    });
    const result = await project.move([{ from: 'icons.png', to: 'ui/icons.png' }]);
    expect(JSON.parse(result.contents.documents![0]!.contents)).toEqual({
      ...data,
      mode: 'sliced',
      texture: 'ui/icons.png',
      frames: [{ name: 'icons.png', source: 'ui/icons.png' }, { name: 'grid' }],
    });
  });

  it('only writes a matching new PNG with a packed sprite', async () => {
    const project = session();
    const path = 'ui/Atlas.sprite.json';
    const texture = 'ui/Atlas.png';
    const data = JSON.stringify({
      format: 'easel-sprite',
      version: 1,
      texture,
      frames: [{ name: 'a', rect: [0, 0, 1, 1] }],
    });
    const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
    expect((await project.createFile(path, data, new Uint8Array(5))).problem).toMatch(/PNG/);
    expect((await project.createFile('ui/Other.sprite.json', data, png)).problem).toMatch(
      /matching/,
    );
    const existing = write('public/' + texture, 'existing');
    expect((await project.createFile(path, data, png)).problem).toBeTruthy();
    expect(readFileSync(existing, 'utf8')).toBe('existing');
    expect(existsSync(join(root, 'public', path))).toBe(false);
  });

  it.each([
    ['Arena.json', /is named like/],
    ['../src/scripts/Arena.scene.json', /only for code/],
    ['../Arena.scene.json', /not in the assets/],
    ['a?.scene.json', /cannot contain/],
  ])('does not create the scene "%s"', async (path, reason) => {
    expect((await session().createFile(path, '{}')).problem).toMatch(reason);
    expect(existsSync(join(root, 'src/scripts'))).toBe(false);
  });

  it('follows renamed lightmaps, mesh paths and skybox faces on disk', async () => {
    const project = session();
    write('public/Wall.mesh.glb');
    write('public/East.png');
    const lightmap = 'Room.lightmap.json';
    const contents = JSON.stringify({
      format: 'easel-lightmaps',
      version: 1,
      maps: { wall: { mesh: 'Wall.mesh.glb', ambient: true, parts: [] } },
    });
    await project.write({ path: 'public/' + lightmap, contents });
    const scene = write(
      'public/Room.scene.json',
      JSON.stringify({ settings: { skybox: ['East.png'], lightmap }, objects: [] }),
    );
    await project.refresh();
    await project.move(
      [lightmap, 'Wall.mesh.glb', 'East.png'].map((from) => ({ from, to: 'level/' + from })),
    );
    expect(JSON.parse(readFileSync(scene, 'utf8'))).toMatchObject({
      settings: { skybox: ['level/East.png'], lightmap: 'level/' + lightmap },
    });
    expect(readFileSync(join(root, 'public', 'level', lightmap), 'utf8')).toContain(
      'level/Wall.mesh.glb',
    );
  });

  it('updates the paths of moved assets in materials, graphs and all components', async () => {
    write('public/wood.png');
    write('public/Idle.anim.glb');
    write('public/Crate.mesh.glb');
    const material = write('public/Wood.material.json', '{ "colorMap": "wood.png" }');
    const states = [{ clip: 'Idle.anim.glb' }];
    const graph = write('public/Crate.animgraph.json', JSON.stringify({ states }));
    const component = { type: 'mesh-renderer', mesh: 'Crate.mesh.glb', materials: [null] };
    const scene = write(
      'public/Main.scene.json',
      JSON.stringify({ objects: [{ components: [component] }] }),
    );
    write('public/texture-settings.json', '{ "textures": { "wood.png": { "mipmaps": false } } }');
    write(
      'public/anim-events.json',
      '{ "clips": { "Idle.anim.glb": [{ "time": 1, "name": "a" }] } }',
    );
    const { contents } = await session().move(
      ['wood.png', 'Idle.anim.glb', 'Crate.mesh.glb'].map((path) => ({
        from: path,
        to: `crate/${path}`,
      })),
    );
    expect(JSON.parse(readFileSync(material, 'utf8'))).toEqual({ colorMap: 'crate/wood.png' });
    expect(readFileSync(graph, 'utf8')).toContain('"crate/Idle.anim.glb"');
    expect(readFileSync(scene, 'utf8')).toContain('"crate/Crate.mesh.glb"');
    expect(contents.textureSettings).toEqual({ 'crate/wood.png': { mipmaps: false } });
    expect(contents.animEvents).toEqual({ 'crate/Idle.anim.glb': [{ time: 1, name: 'a' }] });
    expect(contents.files.map(({ path }) => path)).not.toContain('public/anim-events.json');
  });

  it('copies the events of clips, and forgets those of deleted ones', async () => {
    write('public/Walk.anim.glb', 'clip');
    const file = write(
      'public/anim-events.json',
      '{ "clips": { "Walk.anim.glb": [{ "time": 0.5, "name": "step" }] } }',
    );
    const project = session();
    const copied = await project.copy(['Walk.anim.glb'], null);
    const events = [{ time: 0.5, name: 'step' }];
    const [copy] = copied.added;
    expect(copied.contents.animEvents).toEqual({ 'Walk.anim.glb': events, [copy!]: events });
    const trash = (path: string): Promise<void> => rm(path);
    const { contents } = await project.delete(['Walk.anim.glb'], trash);
    expect(contents.animEvents).toEqual({ [copy!]: events });
    expect(readFileSync(file, 'utf8')).not.toContain('"Walk.anim.glb"');
  });

  it('copies selected files and folders once, keeping extensions and asset settings', async () => {
    write('public/source/Robot.mesh.glb', 'mesh bytes');
    write('public/source/skin.png', 'image bytes');
    write('public/target/Robot.mesh.glb', 'existing');
    const project = session();
    await project.write({
      path: 'public/asset-tags.json',
      contents: '{"tags":{"source/skin.png":["robot"]}}',
    });
    await project.write({
      path: 'public/texture-settings.json',
      contents: '{"textures":{"source/skin.png":{"mipmaps":false}}}',
    });

    const pasted = await project.copy(['source/Robot.mesh.glb', 'source/skin.png'], 'target');
    expect(pasted.problem).toBeNull();
    expect(pasted.added).toEqual(['target/Robot 1.mesh.glb', 'target/skin.png']);
    expect(pasted.moved).toEqual([]);
    expect(readFileSync(join(root, 'public/target/Robot.mesh.glb'), 'utf8')).toBe('existing');
    expect(readFileSync(join(root, 'public/target/Robot 1.mesh.glb'), 'utf8')).toBe('mesh bytes');
    expect(pasted.contents.assetTags).toEqual({
      'source/skin.png': ['robot'],
      'target/skin.png': ['robot'],
    });
    expect(pasted.contents.textureSettings?.['target/skin.png']?.mipmaps).toBe(false);

    const [first, second] = await Promise.all([
      project.copy(['source', 'source/skin.png'], null),
      project.copy(['source'], null),
    ]);
    expect(first.problem).toBeNull();
    expect(second.problem).toBeNull();
    expect(first.added).toEqual(['source 1']);
    expect(second.added).toEqual(['source 2']);
    expect(listPublic()).toContain('source 2/Robot.mesh.glb');
    expect(second.contents.assetTags?.['source 1/skin.png']).toEqual(['robot']);
    expect(second.contents.textureSettings?.['source 2/skin.png']?.mipmaps).toBe(false);
  });

  it('gives a copied prefab its own id and keeps references to its root working', async () => {
    const prefab = {
      format: 'easel-prefab',
      version: 1,
      objects: [
        { id: 'root', name: 'Root', parent: null, components: [] },
        {
          id: 'child',
          name: 'Child',
          parent: 'root',
          components: [{ type: 'script:look', attributes: { target: 'root' } }],
        },
      ],
    };
    const original = JSON.stringify(prefab);
    const path = write('public/Robot.prefab.json', original);
    const result = await session().copy(['Robot.prefab.json'], null);
    expect(result.problem).toBeNull();
    expect(result.added).toEqual(['Robot 1.prefab.json']);
    const { objects } = JSON.parse(
      readFileSync(join(root, 'public/Robot 1.prefab.json'), 'utf8'),
    ) as typeof prefab;
    expect(objects[0]!.id).not.toBe('root');
    expect(objects[1]!.parent).toBe(objects[0]!.id);
    expect(objects[1]!.components[0]!.attributes.target).toBe(objects[0]!.id);
    expect(readFileSync(path, 'utf8')).toBe(original);
  });

  it('rejects recursive copies, copies across asset roots, and undisplayed paths', async () => {
    write('public/source/inner/notes.txt', 'notes');
    write('src/scripts/logic.mjs', 'export const value = 42;');
    const project = session();
    expect((await project.copy(['source'], 'source/inner')).problem).toContain('into itself');
    expect((await project.copy(['../src/scripts/logic.mjs'], '')).problem).toContain('between');
    expect((await project.copy(['../package.json'], '')).problem).toContain('does not exist');
    const scripts = await project.copy(['../src/scripts/logic.mjs'], null);
    expect(scripts.problem).toBeNull();
    expect(scripts.added).toEqual(['../src/scripts/logic 1.mjs']);
  });

  it('reserves the project settings names when pasting assets into the root', async () => {
    write('public/source/asset-tags.json', '{}');
    write('public/source/texture-settings.json', '{}');
    const result = await session().copy(
      ['source/asset-tags.json', 'source/texture-settings.json'],
      '',
    );
    expect(result.problem).toBeNull();
    expect(result.added).toEqual(['asset-tags 1.json', 'texture-settings 1.json']);
  });

  it('forgets the settings of deleted images', async () => {
    write('public/a.png');
    write('public/b.png');
    const settings = '{ "textures": { "a.png": { "mipmaps": false }, "b.png": { "srgb": true } } }';
    const file = write('public/texture-settings.json', settings);
    const project = session();
    const trash = (path: string): Promise<void> => rm(path);
    const { contents } = await project.delete(['a.png'], trash);
    expect(contents.textureSettings).toEqual({ 'b.png': { srgb: true } });
    expect(readFileSync(file, 'utf8')).not.toContain('a.png');
    expect(await project.refresh()).toBeNull();
    expect((await project.delete(['b.png'], trash)).contents.textureSettings).toBeUndefined();
  });

  it('copies, moves and forgets the settings of fonts, also as fallbacks', async () => {
    for (const name of ['A', 'B', 'C']) write(`public/${name}.ttf`);
    const fonts = { 'A.ttf': { fallbacks: ['B.ttf', 'C.ttf'] }, 'B.ttf': { weight: 1 } };
    const file = write('public/font-settings.json', JSON.stringify({ fonts }));
    const project = session();
    const { contents: moved } = await project.move([{ from: 'B.ttf', to: 'more/B.ttf' }]);
    expect(moved.fontSettings).toEqual({
      'A.ttf': { fallbacks: ['more/B.ttf', 'C.ttf'] },
      'more/B.ttf': { weight: 1 },
    });
    expect(moved.files.map(({ path }) => path)).not.toContain('public/font-settings.json');
    const copied = await project.copy(['more/B.ttf'], null);
    expect(copied.contents.fontSettings?.[copied.added[0]!]).toEqual({ weight: 1 });
    const trash = (path: string): Promise<void> => rm(path);
    const { contents } = await project.delete(['more/B.ttf', copied.added[0]!], trash);
    expect(contents.fontSettings).toEqual({ 'A.ttf': { fallbacks: ['C.ttf'] } });
    expect(readFileSync(file, 'utf8')).not.toContain('B.ttf');
  });

  it('moves and renames files and folders', async () => {
    write('public/a.png');
    write('public/enemies/b.png');
    const project = session();
    const moves = [
      { from: 'a.png', to: 'textures/a.png' },
      { from: 'enemies', to: 'Enemies' },
    ];
    const { contents, moved, problem } = await project.move(moves);
    expect(problem).toBeNull();
    expect(moved).toEqual(moves);
    expect(contents.assets.map((a) => a.path)).toEqual(['Enemies/b.png', 'textures/a.png']);
    expect(await project.refresh()).toBeNull();
  });

  it('moves nothing if one of the files is in the way', async () => {
    write('public/a.png', 'first');
    write('public/b.png');
    write('public/textures/b.png', 'second');
    const { moved, problem } = await session().move([
      { from: 'a.png', to: 'textures/a.png' },
      { from: 'b.png', to: 'textures/b.png' },
    ]);
    expect(problem).toMatch(/already is/);
    expect(moved).toEqual([]);
    expect(listPublic()).toEqual(['a.png', 'b.png', 'textures', 'textures/b.png']);
    expect(readFileSync(join(root, 'public/textures/b.png'), 'utf8')).toBe('second');
  });

  it.each([
    ['a.png', '../a.png', /not in the assets/],
    ['../package.json', 'package.json', /not in the assets/],
    ['', 'other', /not in the assets/],
    ['a.png', 'a?.png', /cannot contain/],
    ['a.png', '.a.png', /start with a dot/],
    ['gone.png', 'b.png', /does not exist/],
    ['models', 'models/inner/models', /into itself/],
  ])('refuses to move "%s" to "%s"', async (from, to, reason) => {
    write('package.json', '{}');
    write('public/a.png');
    write('public/models/b.glb');
    expect((await session().move([{ from, to }])).problem).toMatch(reason);
    expect(listPublic()).toEqual(['a.png', 'models', 'models/b.glb']);
  });

  it('updates the paths of moved assets in scenes and prefabs', async () => {
    const file = (skin: string): string =>
      JSON.stringify({
        objects: [
          {
            id: '1',
            name: 'textures/skin.png',
            components: [
              { type: 'transform' },
              { type: 'script:npc', attributes: { looks: [{ skin }], title: 'textures' } },
            ],
          },
        ],
      });
    const scene = write('public/Main.scene.json', file('textures/skin.png'));
    const prefab = write('public/Npc.prefab.json', file('textures/skin.png'));
    const other = write('public/Other.scene.json', file('textures/else.png'));
    write('public/textures/skin.png');
    await session().move([{ from: 'textures', to: 'images' }]);

    const next = JSON.parse(file('images/skin.png')) as { objects: { name: string }[] };
    next.objects[0]!.name = 'textures/skin.png'; // the name of an object is not a reference
    expect(JSON.parse(readFileSync(scene, 'utf8'))).toEqual(next);
    expect(JSON.parse(readFileSync(prefab, 'utf8'))).toEqual(next);
    expect(readFileSync(other, 'utf8')).toBe(file('textures/else.png'));
  });

  it('changes files in the folder for scripts like those of assets', async () => {
    const project = session();
    expect((await project.createFolder('../src/scripts/enemies')).problem).toBeNull();
    write('src/scripts/walk.mjs', script('walk'));
    await project.refresh();
    const { contents, problem } = await project.move([
      { from: '../src/scripts/walk.mjs', to: '../src/scripts/enemies/run.mjs' },
    ]);
    expect(problem).toBeNull();
    expect(contents.scripts.map((s) => [s.name, s.path])).toEqual([
      ['walk', 'src/scripts/enemies/run.mjs'],
    ]);

    expect(await project.countFiles(['../src/scripts/enemies'])).toBe(1);
    const trash = (path: string): Promise<void> => rm(path, { recursive: true });
    expect((await project.delete(['../src/scripts/enemies'], trash)).problem).toBeNull();
    expect(readdirSync(join(root, 'src/scripts'))).toEqual([]);
    // The folder itself stays, and so does the code around it.
    for (const path of ['../src/scripts', '../src', '../src/main.js']) {
      expect((await project.delete([path], trash)).problem).toMatch(/not in the assets/);
    }
  });

  it('creates scripts from the template, and the editor reads them as scripts', async () => {
    const project = session();
    const { contents, problem } = await project.createScript('../src/scripts/ai/enemy-spawner.mjs');
    expect(problem).toBeNull();
    expect(contents.scripts.map((s) => [s.name, s.path])).toEqual([
      ['enemySpawner', 'src/scripts/ai/enemy-spawner.mjs'],
    ]);
    expect(contents.scripts[0]?.attributes.map((a) => [a.name, a.type, a.default])).toEqual([
      ['speed', 'number', 1],
    ]);
    expect(readFileSync(join(root, 'src/scripts/ai/enemy-spawner.mjs'), 'utf8')).toContain(
      'export class EnemySpawner extends Script',
    );

    const typed = await project.createScript('../src/scripts/Boss.ts');
    expect(typed.problem).toBeNull();
    expect(typed.contents.scripts.map((s) => s.name)).toEqual(['boss', 'enemySpawner']);
    expect(typed.contents.problems).toEqual([]);
  });

  it.each([
    ['../src/scripts/walk.mjs', /already is a scripts\/walk\.mjs/],
    ['a.mjs', /only be created in the scripts folder/],
    ['models/a.mjs', /only be created in the scripts folder/],
    ['../src/scripts/---.mjs', /needs a letter or a digit/],
    ['../src/scripts/a:b.mjs', /cannot contain/],
    ['../../outside.mjs', /not in the assets/],
  ])('does not create the script %s', async (path, reason) => {
    write('src/scripts/walk.mjs', 'export const walk = 1;');
    const { problem } = await session().createScript(path);
    expect(problem).toMatch(reason);
    expect(readFileSync(join(root, 'src/scripts/walk.mjs'), 'utf8')).toBe('export const walk = 1;');
    expect(readdirSync(join(root, 'src/scripts'))).toEqual(['walk.mjs']);
  });

  it.each([
    ['a.png', '../src/scripts/a.png', /into the scripts folder/],
    ['../src/scripts/walk.mjs', 'walk.mjs', /out of the scripts folder/],
    ['../src/scripts/walk.mjs', '../src/scripts/run.mjs', /already is a scripts\/run\.mjs/],
    ['models', 'scripts', /already is a scripts/],
  ])('keeps scripts and other assets apart: "%s" to "%s"', async (from, to, reason) => {
    write('public/a.png');
    write('public/models/b.glb');
    write('src/scripts/walk.mjs', script('walk'));
    write('src/scripts/run.mjs', script('run'));
    const { moved, problem } = await session().move([{ from, to }]);
    expect(problem).toMatch(reason);
    expect(moved).toEqual([]);
  });

  it('moves deleted files to the trash', async () => {
    write('public/enemies/a.png');
    write('public/enemies/b.png');
    write('public/c.png');
    const project = session();
    expect(await project.countFiles(['enemies', 'c.png'])).toBe(3);
    const { contents, problem } = await project.delete(['enemies'], (path) =>
      rm(path, { recursive: true }),
    );
    expect(problem).toBeNull();
    expect(contents.assets.map((a) => a.path)).toEqual(['c.png']);
  });

  it('does not delete anything outside of the assets', async () => {
    write('package.json', '{}');
    write('public/a.png');
    for (const path of ['', '..', '../package.json']) {
      const { problem } = await session().delete([path], (p) => rm(p, { recursive: true }));
      expect(problem).toMatch(/not in the assets/);
    }
    expect(existsSync(join(root, 'public', 'a.png'))).toBe(true);
  });
});

describe('ProjectRegistry', () => {
  it('lists projects by when they were last opened', () => {
    const registry = new ProjectRegistry(join(root, 'data', 'projects.json'));
    expect(registry.list()).toEqual([]);
    registry.add({ path: join(root, 'a'), name: 'A' }, 100);
    registry.add({ path: join(root, 'b'), name: 'B' }, 200);
    expect(registry.list().map((p) => p.name)).toEqual(['B', 'A']);

    // Opening a project again moves it up instead of listing it twice.
    registry.add({ path: join(root, 'a'), name: 'A2' }, 300);
    expect(registry.list().map((p) => [p.name, p.lastOpened])).toEqual([
      ['A2', 300],
      ['B', 200],
    ]);
  });

  it('marks projects whose folder is gone', async () => {
    const registry = new ProjectRegistry(join(root, 'projects.json'));
    registry.add({ path: root, name: 'Here' }, 200);
    registry.add({ path: join(root, 'gone'), name: 'Gone' }, 100);
    registry.setLastScene(root, 'main.scene.json');
    expect(await registry.recent()).toEqual([
      { path: root, name: 'Here', lastOpened: 200, missing: false },
      { path: join(root, 'gone'), name: 'Gone', lastOpened: 100, missing: true },
    ]);
  });

  it('remembers the last scene until the project is removed', () => {
    const registry = new ProjectRegistry(join(root, 'projects.json'));
    const path = join(root, 'a');
    registry.setLastScene(path, 'ignored.scene.json');
    registry.add({ path, name: 'A' }, 100);
    registry.setLastScene(path, 'main.scene.json');
    registry.add({ path, name: 'A' }, 200);
    expect(registry.find(path)).toMatchObject({ lastOpened: 200, lastScene: 'main.scene.json' });
    registry.remove(path);
    expect(registry.list()).toEqual([]);
  });

  it('keeps the place and the last scene of a project that moves', () => {
    const registry = new ProjectRegistry(join(root, 'projects.json'));
    const [from, to] = [join(root, 'a'), join(root, 'other', 'a')];
    registry.add({ path: from, name: 'A' }, 100);
    registry.setLastScene(from, join(from, 'public', 'main.scene.json'));
    registry.add({ path: join(root, 'b'), name: 'B' }, 200);
    registry.relocate(from, { path: to, name: 'A' });
    expect(registry.list().map((p) => p.name)).toEqual(['B', 'A']);
    expect(registry.find(from)).toBeUndefined();
    expect(registry.find(to)).toEqual({
      path: to,
      name: 'A',
      lastOpened: 100,
      lastScene: join(to, 'public', 'main.scene.json'),
    });
  });

  it('starts over when the file is damaged', () => {
    const registry = new ProjectRegistry(write('projects.json', '{ "projects": [1, { "path"'));
    expect(registry.list()).toEqual([]);
    registry.add({ path: root, name: 'A' });
    expect(registry.list()).toHaveLength(1);
  });

  it.runIf(process.platform === 'win32')('ignores case in Windows paths', () => {
    const registry = new ProjectRegistry(join(root, 'projects.json'));
    registry.add({ path: 'C:\\Games\\Farm', name: 'Farm' }, 1);
    registry.add({ path: 'c:\\games\\farm', name: 'Farm' }, 2);
    expect(registry.list()).toHaveLength(1);
  });
});
