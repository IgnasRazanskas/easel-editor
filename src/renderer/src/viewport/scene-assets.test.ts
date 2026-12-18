// @vitest-environment jsdom
import {
  Application,
  Asset,
  Entity,
  NullGraphicsDevice,
  type AppBase,
  type StandardMaterial,
} from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assetPathOf } from '../../../shared/asset-url';
import { materialToJson } from '../../../shared/materials';
import { readModel } from '../../../shared/models/gltf';
import { splitModel } from '../../../shared/models/split-model';
import { robotGlb } from '../../../shared/models/test-model';
import type { TextureSettingsByPath } from '../../../shared/texture-settings';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { SceneAssets } from './scene-assets';
import { SceneSync } from './scene-sync';

const ROBOT = 'models/Robot.prefab.json';
const BODY = 'models/Body.mesh.glb';
const METAL = 'models/Metal.material.json';
const SKIN = 'models/skin.png';

/** The files of the project, below `public`. */
const files = new Map<string, string | Uint8Array>();
let textureSettings: TextureSettingsByPath;
let time = 1;
let app: AppBase;
let editor: Editor;
let assets: SceneAssets;
let sync: SceneSync;

/** Tells the editor what is on disk, as it does when files change. */
function readProject(): void {
  const documents = [...files].flatMap(([path, contents]) =>
    typeof contents === 'string' ? [{ path, contents }] : [],
  );
  editor.library.setContents({
    scripts: [],
    assets: [],
    files: [...files.keys()].map((path) => ({ path: `public/${path}`, size: 1, modified: time })),
    documents,
    textureSettings,
  });
}

beforeEach(async () => {
  files.clear();
  time = 1;
  let ids = 0;
  const model = await readModel(robotGlb(), () => Promise.reject(new Error('no files')));
  const createId = (): string => `id-${++ids}`;
  const split = splitModel(model, { name: 'Robot', folder: 'models', createId });
  for (const { path, contents } of split.files) files.set(path, contents);
  textureSettings = split.textures;

  vi.spyOn(Asset, 'fetchArrayBuffer').mockImplementation((url, callback) => {
    const contents = files.get(assetPathOf(url) ?? '') as Uint8Array | undefined;
    if (contents) callback(null, contents.slice().buffer);
    else callback('404');
  });
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  app.loader.getHandler('texture')!.load = (url, callback) => {
    const { original } = url as unknown as { original: string };
    if (!files.has(assetPathOf(original) ?? '')) return callback('404', null);
    callback(null, Object.assign(document.createElement('canvas'), { width: 4, height: 4 }));
  };

  editor = new Editor();
  readProject();
  editor.prefabs.load([{ path: ROBOT, contents: files.get(ROBOT) as string }]);
  const root = new Entity('Scene');
  app.root.addChild(root);
  assets = new SceneAssets(app, editor.library);
  sync = new SceneSync(root, null, () => false, assets);
  sync.setScene(editor.scene);
});

afterEach(() => {
  sync.dispose();
  assets.dispose();
  app.destroy();
  vi.restoreAllMocks();
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

async function placeRobot(): Promise<GameObject> {
  const robot = editor.prefabs.instantiate(editor.library.prefabs.all[0]!);
  await settle();
  sync.updateSkins();
  return robot;
}

const find = (root: GameObject, name: string): GameObject =>
  [...root.walk()].find((object) => object.name === name)!;

const render = (object: GameObject) => sync.entityFor(object)!.render!;

const materialsOf = (object: GameObject): StandardMaterial[] =>
  render(object).meshInstances.map(({ material }) => material as StandardMaterial);

const bonesIn = (object: GameObject): Entity[] => {
  const { skinInstance } = render(object).meshInstances[0]!;
  return (skinInstance as unknown as { bones: Entity[] }).bones;
};

describe('the scene view', () => {
  it('shows meshes of the project with their materials and images', async () => {
    const body = find(await placeRobot(), 'Body');
    expect(render(body).meshInstances.length).toBe(2);
    const [metal, glass] = materialsOf(body);
    expect(metal?.diffuseMap?.width).toBe(4);
    expect(metal?.diffuseMap?.srgb).toBe(true);
    expect(glass?.opacity).toBe(0.5);
  });

  it('follows materials that are edited', async () => {
    const body = find(await placeRobot(), 'Body');
    const [metal] = materialsOf(body);
    editor.library.materials.change(METAL, { metalness: 0.25, colorMap: null }, editor.history);
    expect(materialsOf(body)[0]).toBe(metal);
    expect(metal).toMatchObject({ metalness: 0.25, diffuseMap: null });
    editor.history.undo();
    expect(metal?.metalness).toBe(1);
    expect(metal?.diffuseMap?.width).toBe(4);
  });

  it('uses the standard material without one, and when it is deleted', async () => {
    const body = find(await placeRobot(), 'Body');
    const { defaultMaterial } = app.systems.render!;
    body.getComponent(MeshRendererComponent)!.setMaterial(1, null);
    expect(materialsOf(body)[1]).toBe(defaultMaterial);

    const contents = files.get(METAL)!;
    files.delete(METAL);
    readProject();
    expect(materialsOf(body)[0]).toBe(defaultMaterial);
    files.set(METAL, contents);
    readProject();
    expect(materialsOf(body)[0]?.metalness).toBe(1);
  });

  it('gives built-in shapes materials too', () => {
    files.set('Red.material.json', materialToJson({ color: [1, 0, 0] }));
    readProject();
    const cube = editor.createMesh('builtin:cube');
    cube.getComponent(MeshRendererComponent)!.setMaterial(0, 'Red.material.json');
    expect(materialsOf(cube)[0]?.diffuse.g).toBe(0);
  });

  it('loads meshes again when their file changes or comes back', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const body = find(await placeRobot(), 'Body');
    const before = render(body).meshInstances[0]?.mesh;
    time = 2;
    readProject();
    await settle();
    expect(render(body).meshInstances.length).toBe(2);
    expect(render(body).meshInstances[0]?.mesh).not.toBe(before);

    const contents = files.get(BODY)!;
    files.delete(BODY);
    readProject();
    await settle();
    expect(sync.entityFor(body)?.render).toBeUndefined();
    files.set(BODY, contents);
    readProject();
    await settle();
    expect(render(body).meshInstances.length).toBe(2);
    expect(error).not.toHaveBeenCalled(); // a missing file is not asked for
  });

  it('loads images again when their file or settings change', async () => {
    const body = find(await placeRobot(), 'Body');
    const metal = materialsOf(body)[0]!;
    const before = metal.diffuseMap;
    editor.library.changeTextureSettings([SKIN], { wrapU: 'mirror', srgb: false }, editor.history);
    expect(metal.diffuseMap).toBe(before);
    expect(before?.srgb).toBe(false);
    editor.history.undo();
    expect(before?.srgb).toBe(true);

    time = 2;
    readProject();
    await settle();
    expect(metal.diffuseMap?.width).toBe(4);
    expect(metal.diffuseMap).not.toBe(before);
    files.delete(SKIN);
    readProject();
    await settle();
    expect(metal.diffuseMap).toBeNull();
  });

  it('deforms skinned meshes with the objects that are their bones', async () => {
    const robot = await placeRobot();
    const other = await placeRobot();
    for (const copy of [robot, other]) {
      const bones = ['Hip', 'Leg'].map((name) => sync.entityFor(find(copy, name)));
      expect(bonesIn(find(copy, 'Body'))).toEqual(bones);
    }
    // Without its root bone, the closest object with all bones in it.
    find(robot, 'Body').getComponent(MeshRendererComponent)!.setProperties({ rootBone: null });
    sync.updateSkins();
    expect(bonesIn(find(robot, 'Body'))[1]).toBe(sync.entityFor(find(robot, 'Leg')));
  });

  it('draws a skinned mesh without bones as it was modelled', async () => {
    const mesh = editor.createMesh(BODY);
    await settle();
    sync.updateSkins();
    expect(render(mesh).meshInstances[0]?.skinInstance).toBeFalsy();
  });

  it('uses the bounds of the Mesh Renderer', async () => {
    const body = find(await placeRobot(), 'Body');
    const mesh = body.getComponent(MeshRendererComponent)!;
    mesh.setProperties({ bounds: { center: [0, 1, 0], halfExtents: [2, 3, 4] } });
    const scale = sync.entityFor(body)!.getWorldTransform().getScale().y;
    expect(render(body).meshInstances[0]?.aabb.halfExtents.y).toBeCloseTo(3 * scale);
    mesh.setProperties({ bounds: null });
    expect(render(body).customAabb).toBeNull();
  });
});
