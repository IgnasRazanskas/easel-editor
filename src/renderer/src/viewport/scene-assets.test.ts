// @vitest-environment jsdom
import {
  Application,
  Asset,
  Entity,
  LAYERID_UI,
  NullGraphicsDevice,
  MeshInstance,
  MASK_AFFECT_DYNAMIC,
  MASK_AFFECT_LIGHTMAPPED,
  type AppBase,
  type StandardMaterial,
  Vec3 as PcVec3,
  RENDERSTYLE_SOLID,
  RENDERSTYLE_WIREFRAME,
} from 'playcanvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assetPathOf } from '../../../shared/asset-url';
import { materialToJson } from '../../../shared/materials';
import { readModel } from '../../../shared/models/gltf';
import { splitModel } from '../../../shared/models/split-model';
import { robotGlb } from '../../../shared/models/test-model';
import type { TextureSettingsByPath } from '../../../shared/texture-settings';
import { LightComponent } from '../core/components/light';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { SpriteComponent } from '../core/components/sprite';
import { overlayUi } from '../../../main/projects/template/src/easel/world-ui.js';
import { WorldUiComponent } from '../core/components/world-ui';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { worldPosition } from '../core/world-transform';
import {
  MATERIAL_DRAG_TYPE,
  OBJECT_DRAG_TYPE,
  PREFAB_DRAG_TYPE,
  SPRITE_DRAG_TYPE,
} from '../ui/drag-types';
import { SceneAssets } from './scene-assets';
import { SceneDrag } from './scene-drag';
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
  sync = new SceneSync(root, null, (object) => editor.isHiddenInView(object), assets);
  sync.setScene(editor.scene);
});

afterEach(() => {
  sync.dispose();
  assets.dispose();
  app.destroy();
  vi.restoreAllMocks();
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

it('previews layout changes without writing computed positions into the scene', () => {
  const parent = editor.createEmpty();
  editor.addComponent(parent, new WorldUiComponent('element'));
  const child = editor.createEmpty({ parent });
  const element = new WorldUiComponent('element');
  element.setProperty('width', 40);
  editor.addComponent(child, element);
  const target = sync.entityFor(child)!;
  const layout = new WorldUiComponent('layout-group');
  editor.addComponent(parent, layout);
  app.systems.fire('postUpdate');
  expect(target.getLocalPosition().x).toBe(20);
  expect(child.transform.position).toEqual([0, 0, 0]);
  layout.setProperty('enabled', false);
  expect(target.getLocalPosition().x).toBe(0);
  expect(target.element?.anchor.x).toBe(0.5);
});

it('previews world screens, updates anchors on resize and follows image edits and undo', async () => {
  const parent = editor.createEmpty();
  const screen = new WorldUiComponent('screen');
  editor.addComponent(parent, screen);
  const child = editor.createEmpty({ parent });
  const source = new WorldUiComponent('element');
  source.setProperties({ image: SKIN, anchor: [0, 0.5, 1, 0.5] });
  editor.addComponent(child, source);
  await settle();
  const entity = sync.entityFor(child)!;
  expect(entity.element?.texture?.width).toBe(4);
  expect(entity.element?.calculatedWidth).toBe(320);
  screen.setProperty('resolution', [100, 80]);
  expect(entity.element?.calculatedWidth).toBe(100);
  source.setProperty('kind', 'group');
  expect(entity.element?.type).toBe('group');
  editor.undo();
  await settle();
  expect(entity.element?.texture?.width).toBe(4);
  editor.setHidden([parent], true);
  sync.refreshVisibility();
  expect(entity.element?.enabled).toBe(false);
});

it('shares sprite previews, follows frame and texture edits, and ignores stale loads', async () => {
  const path = 'run.sprite.json';
  const sheet = {
    format: 'easel-sprite',
    version: 1,
    texture: SKIN,
    frames: [
      { name: 'a', rect: [0, 0, 2, 4] },
      { name: 'b', rect: [2, 0, 2, 4] },
    ],
  };
  files.set(path, JSON.stringify(sheet));
  readProject();
  const object = editor.createSprite(path);
  const source = object.getComponent(SpriteComponent)!;
  const entity = sync.entityFor(object)!;
  const second = sync.entityFor(editor.createSprite(path))!;
  source.setProperties({ animated: true, fps: 4 });
  await settle();
  expect(entity.sprite?.sprite).toBe(second.sprite?.sprite);
  app.systems.fire('update', 0.3);
  expect(entity.sprite?.frame).toBe(1);
  expect(second.sprite?.frame).toBe(0);
  const first = entity.sprite!.sprite;
  time++;
  files.set(path, JSON.stringify({ ...sheet, mode: 'sliced' }));
  readProject();
  await settle();
  expect(entity.sprite!.sprite).not.toBe(first);
  expect(entity.sprite!.sprite.atlas.texture).not.toBe(first.atlas.texture);
  source.setProperties({ width: 4, height: 3 });
  expect(entity.sprite?.aabb.halfExtents.x).toBeCloseTo(2);
  editor.setHidden([object], true);
  sync.refreshVisibility();
  expect(entity.sprite?.enabled).toBe(false);
  files.delete(SKIN);
  readProject();
  expect(entity.sprite).toBeUndefined();
  files.set(SKIN, new Uint8Array(1));
  readProject();
  source.setProperty('asset', null);
  await settle();
  expect(entity.sprite).toBeUndefined();
  expect(second.sprite?.sprite).toBeTruthy();
  files.delete(path);
  readProject();
  expect(second.sprite).toBeUndefined();
});

it('keeps particle previews alive on moves and follows edits, hiding, removal and undo', async () => {
  const object = editor.createParticleSystem();
  const particles = object.getComponent(ParticleSystemComponent)!;
  const entity = sync.entityFor(object)!;
  const first = entity.particlesystem!;
  expect(first.numParticles).toBe(64);
  const hidden = editor.createEmpty();
  editor.setHidden([hidden], true);
  editor.reparent([object], hidden);
  expect(first.enabled).toBe(false);
  editor.reparent([object], null);
  expect(first.enabled).toBe(true);
  object.transform.setPosition([1, 2, 3]);
  expect(entity.particlesystem).toBe(first);
  particles.setProperties({
    autoplay: false,
    scaleGraph: { type: 0, keys: [0, 1, 1, 2] },
    colorMap: SKIN,
  });
  await settle();
  expect(entity.particlesystem?.scaleGraph?.value(0.5)).toBe(1.5);
  expect(entity.particlesystem?.colorMap?.width).toBe(4);
  expect(entity.particlesystem?.autoPlay).toBe(true);
  editor.setHidden([object], true);
  sync.refreshVisibility();
  expect(entity.particlesystem?.enabled).toBe(false);
  editor.setHidden([object], false);
  sync.refreshVisibility();
  expect(entity.particlesystem?.enabled).toBe(true);
  const play = vi.spyOn(entity.particlesystem!, 'play');
  sync.restartParticles([object]);
  expect(play).toHaveBeenCalledOnce();
  particles.setProperty('enabled', false);
  expect(entity.particlesystem?.enabled).toBe(false);
  editor.removeComponent(object, particles);
  expect(entity.particlesystem).toBeUndefined();
  editor.undo();
  expect(entity.particlesystem?.enabled).toBe(false);
  sync.setScene(editor.scene);
  expect(entity.particlesystem).toBeUndefined();
  expect(sync.entityFor(object)?.particlesystem?.enabled).toBe(false);
});

it('simulates only the particle systems that are live, and leaves running ones alone', () => {
  const first = editor.createParticleSystem();
  const second = editor.createParticleSystem();
  const system = (object: typeof first) => sync.entityFor(object)!.particlesystem;
  sync.setLiveParticles(new Set([first]));
  const running = system(first);
  expect(running).toBeDefined();
  expect(system(second)).toBeUndefined();
  // Edits of one that is not live do not start it.
  second.getComponent(ParticleSystemComponent)!.setProperty('lifetime', 2);
  expect(system(second)).toBeUndefined();
  sync.setLiveParticles(new Set([first, second]));
  expect(system(first)).toBe(running);
  expect(system(second)?.lifetime).toBe(2);
  sync.setLiveParticles(new Set());
  expect(system(first)).toBeUndefined();
  expect(system(second)).toBeUndefined();
});

it('resizes a running effect in place for the shape handles, and restarts it otherwise', () => {
  const object = editor.createParticleSystem();
  const particles = object.getComponent(ParticleSystemComponent)!;
  const entity = sync.entityFor(object)!;
  const running = entity.particlesystem!;
  // This sync was made with null as the source whose changes its entities already have.
  particles.setProperties({ emitterRadius: 3, emitterExtents: [1, 2, 3] }, null);
  expect(entity.particlesystem).toBe(running);
  expect(running.emitterRadius).toBe(3);
  expect(running.emitterExtents.equals(new PcVec3(1, 2, 3))).toBe(true);
  particles.setProperty('emitterRadius', 1);
  expect(entity.particlesystem).not.toBe(running);
});

it('stops, plays and loops the live effects without editing them', () => {
  const object = editor.createParticleSystem();
  const particles = object.getComponent(ParticleSystemComponent)!;
  const entity = sync.entityFor(object)!;
  sync.setLiveParticles(new Set());
  expect(sync.particleStatus()).toBeNull();
  sync.setLiveParticles(new Set([object]));
  expect(sync.particleStatus()).toMatchObject({ transport: 'playing', loop: true });

  sync.pauseParticles();
  expect(sync.particleStatus()?.transport).toBe('paused');
  sync.stopParticles();
  expect(entity.particlesystem).toBeUndefined();
  // An edit does not start it again.
  particles.setProperty('lifetime', 2);
  expect(entity.particlesystem).toBeUndefined();
  sync.playParticles();
  expect(entity.particlesystem?.lifetime).toBe(2);

  sync.setParticleLoop(false);
  expect(entity.particlesystem?.loop).toBe(false);
  expect(particles.getProperty('loop')).toBe(true);
  particles.setProperty('lifetime', 3);
  expect(entity.particlesystem?.loop).toBe(false);

  // Another object in the selection keeps the state; another choice of effects does not.
  sync.stopParticles();
  sync.setLiveParticles(new Set([object, editor.createEmpty()]));
  expect(sync.particleStatus()?.transport).toBe('stopped');
  sync.setLiveParticles(new Set([object, editor.createParticleSystem()]));
  expect(sync.particleStatus()).toMatchObject({ transport: 'playing', loop: true });
  expect(entity.particlesystem?.loop).toBe(true);
});

it('shows the scene as the game does for a picture, and puts the view back', () => {
  const cube = editor.createMesh('builtin:cube');
  const effect = editor.createParticleSystem();
  const later = editor.createParticleSystem();
  later.getComponent(ParticleSystemComponent)!.setProperty('autoplay', false);
  const mesh = cube.getComponent(MeshRendererComponent)!;
  sync.setLiveParticles(new Set());
  sync.setWireframe(true);
  editor.setHidden([cube, effect], true);
  sync.refreshVisibility();
  const render = sync.entityFor(cube)!.render!;
  const system = (object: typeof effect) => sync.entityFor(object)!.particlesystem;
  const drawn = (layers: string[]) => {
    let seen: unknown[] = [];
    sync.drawAsGame(new Set(layers), () => {
      seen = [render.enabled, render.renderStyle, !!system(effect), !!system(later)];
    });
    return seen;
  };
  expect(drawn([...mesh.getProperty('layers')])).toEqual([true, RENDERSTYLE_SOLID, true, false]);
  expect(drawn(['Other'])).toEqual([false, RENDERSTYLE_SOLID, false, false]);
  expect([render.enabled, render.renderStyle]).toEqual([false, RENDERSTYLE_WIREFRAME]);
  expect(system(effect)).toBeUndefined();
});

it('has UI cover the window only in its own picture, and stand in the world before and after', () => {
  const overlay = editor.createUi('overlay-screen');
  const bar = editor.createUi('image', { parent: overlay });
  bar
    .getComponentByType('element')!
    .setProperties({ anchor: [0, 0, 1, 0], margin: [10, 0, 30, 0] });
  const row = editor.createUi('layout-group', { parent: overlay });
  editor.createUi('image', { parent: row });
  const sign = editor.createUi('image', { parent: editor.createUi('screen') });
  app.systems.fire('postUpdate');
  const look = (object: typeof bar) => {
    const { element } = sync.entityFor(object)!;
    app.root.syncHierarchy();
    const { enabled, layers, calculatedWidth: width, margin } = element!;
    const place = sync.entityFor(object)!.getPosition().toArray();
    return { enabled, layers, width, margin: margin.toArray(), place };
  };
  const all = [bar, row, row.children[0]!, sign];
  const before = all.map(look);
  expect(before[0]).toMatchObject({ enabled: true, layers: [LAYERID_UI], width: 1240 });
  expect(sync.hasOverlays()).toBe(true);

  const { layer } = overlayUi(app);
  sync.drawAsGame(new Set(['World']), () => {
    expect(look(bar).enabled).toBe(false);
    expect(look(sign)).toEqual(before[3]);
  });
  const draw = vi.fn(() => {
    // Twice as wide as it was made for: half of that makes it larger, the rest gives it more room.
    const scale = Math.SQRT2;
    expect(sync.entityFor(overlay)!.screen!.scale).toBeCloseTo(scale);
    expect(look(bar)).toMatchObject({ enabled: true, layers: [layer.id] });
    expect(look(bar).width).toBeCloseTo(2560 / scale - 40);
    expect(look(sign)).toEqual(before[3]);
  });
  sync.drawAsGame(new Set(), draw, { width: 2560, height: 720 });
  expect(draw).toHaveBeenCalledOnce();
  expect(all.map(look)).toEqual(before);

  overlay.setEnabled(false);
  expect(sync.hasOverlays()).toBe(false);
});

it('ignores a late particle texture when its component has been replaced', async () => {
  const object = editor.createParticleSystem();
  const particles = object.getComponent(ParticleSystemComponent)!;
  const texture = await assets.texture(SKIN);
  expect(texture).toBeTruthy();
  particles.setProperty('colorMap', SKIN);
  particles.setProperty('colorMap', null);
  await settle();
  expect(sync.entityFor(object)?.particlesystem?.colorMap).toBeNull();
});

it('assembles point cookies from six images and releases just the cube on a type change or removal', async () => {
  const object = editor.createEmpty();
  const source = new LightComponent({
    lightType: 'point',
    cookieFaces: Array<string>(6).fill(SKIN),
    cookie: SKIN,
  });
  editor.addComponent(object, source);
  const entity = sync.entityFor(object)!;
  await sync.loadCookie(object);
  const cube = entity.light!.cookie!;
  expect(cube.cubemap).toBe(true);
  const destroy = vi.spyOn(cube, 'destroy');
  source.setProperties({ lightType: 'spot' });
  await sync.loadCookie(object);
  expect(destroy).toHaveBeenCalledOnce();
  expect(entity.light!.cookie?.cubemap).toBe(false);
  source.setProperties({ lightType: 'point' });
  await sync.loadCookie(object);
  const cleanup = vi.spyOn(entity.light!.cookie!, 'destroy');
  object.removeComponent(source);
  expect(cleanup).toHaveBeenCalledOnce();
  expect(await assets.texture(SKIN)).toBeTruthy();
});

it('previews valid lightmaps, falls back on invalid ones and clears them with undo', async () => {
  const object = editor.createMesh('builtin:cube');
  object.getComponent(MeshRendererComponent)!.setProperties({ lightmapped: true });
  const instance = sync.entityFor(object)!.render!.meshInstances[0]!;
  const sampler = MeshInstance.lightmapParamNames[0]!;
  const part = { size: 1, data: '/////w==' };
  vi.spyOn(assets, 'lightmaps').mockImplementation((path) =>
    Promise.resolve({
      format: 'easel-lightmaps',
      version: 1,
      maps: {
        [object.id]: {
          mesh: 'builtin:cube',
          ambient: true,
          parts: path === 'valid.lightmap.json' ? [part] : [],
        },
      },
    }),
  );
  editor.history.transact('Bake', () =>
    editor.scene.setSettings({ lightmap: 'valid.lightmap.json' }),
  );
  await settle();
  expect(instance.mask).toBe(MASK_AFFECT_LIGHTMAPPED);
  expect(instance.getParameter(sampler)).toBeDefined();
  editor.undo();
  expect(instance.mask).toBe(MASK_AFFECT_DYNAMIC);
  expect(instance.getParameter(sampler)).toBeUndefined();
  editor.redo();
  await settle();
  expect(instance.mask).toBe(MASK_AFFECT_LIGHTMAPPED);
  editor.scene.setSettings({ lightmap: 'incomplete.lightmap.json' });
  await settle();
  expect(instance.mask).toBe(MASK_AFFECT_DYNAMIC);
  expect(instance.getParameter(sampler)).toBeUndefined();
});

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

describe('placing objects in the scene view', () => {
  let preview: SceneSync;
  let drag: SceneDrag;

  beforeEach(() => {
    const root = new Entity('Preview');
    app.root.addChild(root);
    preview = new SceneSync(root, null, undefined, assets);
    drag = new SceneDrag(editor, sync, preview);
  });

  afterEach(() => preview.dispose());

  function start(type: string, id: string): DataTransfer {
    const data = {
      types: [type] as readonly string[],
      getData: (key: string) => (key === type ? id : ''),
    } as DataTransfer;
    drag.start(data);
    return data;
  }

  it('previews a sprite without touching the scene and places it in one step', async () => {
    const path = 'run.sprite.json';
    files.set(
      path,
      JSON.stringify({
        format: 'easel-sprite',
        version: 1,
        texture: SKIN,
        frames: [{ name: 'idle', rect: [0, 0, 4, 4] }],
      }),
    );
    readProject();
    const data = start(SPRITE_DRAG_TYPE, path);
    expect(drag.show(data, [1, 0, 1])).toBe(true);
    await settle();
    expect(app.root.findComponents('sprite')).toHaveLength(1);
    expect(editor.scene.roots).toHaveLength(0);
    drag.leave();
    expect(app.root.findComponents('sprite')).toHaveLength(0);
    drag.show(data, [2, 0, 3]);
    expect(drag.drop(data, [2, 0, 3])).toBe(true);
    expect(app.root.findComponents('sprite')).toHaveLength(1);
    expect(editor.activeObject?.transform.position).toEqual([2, 0, 3]);
    expect(editor.activeObject?.getComponent(SpriteComponent)?.asset).toBe(path);
    editor.undo();
    expect(editor.scene.roots).toHaveLength(0);
  });

  it('restores materials when changing targets, missing a mesh or cancelling, keeping redo', () => {
    const cube = editor.createMesh('builtin:cube');
    const sphere = editor.createMesh('builtin:sphere');
    editor.createEmpty();
    editor.history.undo();
    const marker = editor.history.marker;
    const before = editor.serialize();
    const original = materialsOf(cube)[0];
    const first = sync.materialSlot(render(cube).meshInstances[0]!)!;
    const second = sync.materialSlot(render(sphere).meshInstances[0]!)!;
    const data = start(MATERIAL_DRAG_TYPE, METAL);
    expect(drag.show(data, first)).toBe(true);
    expect(materialsOf(cube)[0]).toBe(assets.material(METAL));
    expect(editor.serialize()).toBe(before);
    expect(editor.history.hasPendingChanges).toBe(false);
    drag.show(data, second);
    expect(materialsOf(cube)[0]).toBe(original);
    expect(materialsOf(sphere)[0]).toBe(assets.material(METAL));
    expect(drag.show(data, null)).toBe(false);
    expect(materialsOf(sphere)[0]).toBe(original);
    drag.show(data, first);
    drag.leave();
    expect(materialsOf(cube)[0]).toBe(original);
    drag.show(data, first);
    drag.end();
    expect(materialsOf(cube)[0]).toBe(original);
    expect(editor.history.marker).toBe(marker);
    expect(editor.history.canRedo).toBe(true);
    expect(editor.serialize()).toBe(before);
  });

  it('commits only the dropped slot of a prefab mesh as one undoable edit', async () => {
    const body = find(await placeRobot(), 'Body');
    const mesh = body.getComponent(MeshRendererComponent)!;
    const [metal, glass] = materialsOf(body);
    const original = mesh.materials;
    const target = sync.materialSlot(render(body).meshInstances[1]!)!;
    const data = start(MATERIAL_DRAG_TYPE, METAL);
    drag.show(data, target);
    expect(materialsOf(body)[1]).toBe(metal);
    expect(mesh.materials).toEqual(original);
    expect(drag.drop(data, target)).toBe(true);
    expect(mesh.materials).toEqual([METAL, METAL]);
    expect(editor.prefabs.overriddenKeys(body).has('mesh-renderer.materials')).toBe(true);
    editor.history.undo();
    expect(mesh.materials).toEqual(original);
    expect(materialsOf(body)[1]).toBe(glass);
    editor.history.redo();
    expect(materialsOf(body)[1]).toBe(metal);
  });

  it('restores a custom material if the dragged file disappears before drop', async () => {
    const body = find(await placeRobot(), 'Body');
    const target = sync.materialSlot(render(body).meshInstances[1]!)!;
    const glass = materialsOf(body)[1];
    const marker = editor.history.marker;
    const data = start(MATERIAL_DRAG_TYPE, METAL);
    drag.show(data, target);
    files.delete(METAL);
    readProject();
    expect(materialsOf(body)[1]).toBe(glass);
    expect(drag.drop(data, target)).toBe(false);
    expect(editor.history.marker).toBe(marker);
  });

  it('previews the imported prefab tree without creating an instance in the open scene', async () => {
    const prefab = editor.library.prefabs.all[0]!;
    const data = start(PREFAB_DRAG_TYPE, prefab.id);
    const marker = editor.history.marker;
    expect(drag.show(data, [0, 0, 0])).toBe(true);
    drag.leave();
    await settle();
    expect([...preview.drawnMeshes()]).toHaveLength(0);

    drag.show(data, [1, 0, 2]);
    await settle();
    preview.updateSkins();
    const body = [...preview.drawnMeshes()].find(([object]) => object.name === 'Body')![0];
    expect(preview.entityFor(body)?.render?.meshInstances).toHaveLength(2);
    let root = body;
    while (root.parent) root = root.parent;
    // The preview follows the pointer on the same event, without waiting for the GPU.
    drag.show(data, [4, 0, 3]);
    expect(root.transform.position).toEqual([4, 0, 3]);
    expect(preview.entityFor(body)).toBeDefined();
    expect(editor.scene.size).toBe(0);
    expect(editor.selection).toEqual([]);
    expect(editor.history.marker).toBe(marker);
    expect(editor.history.hasPendingChanges).toBe(false);

    expect(drag.drop(data, [5, 0, 6])).toBe(true);
    expect([...preview.drawnMeshes()]).toHaveLength(0);
    expect(editor.scene.roots).toHaveLength(1);
    expect(editor.activeObject?.prefabLink?.prefab).toBe(prefab.id);
    expect(editor.activeObject?.transform.position).toEqual([5, 0, 6]);
    editor.history.undo();
    expect(editor.scene.size).toBe(0);
  });

  it('moves a selection by the grabbed child and restores the view on cancellation', () => {
    const parent = editor.createEmpty();
    parent.transform.setPosition([10, 0, 0]);
    parent.transform.setScale([2, 1, 1]);
    const child = editor.createEmpty({ parent });
    child.transform.setPosition([1, 0, 0]);
    const other = editor.createEmpty();
    editor.setSelection([parent, child, other]);
    const x = (object: GameObject) => sync.entityFor(object)!.getPosition().x;
    const first = start(OBJECT_DRAG_TYPE, child.id);
    drag.show(first, [5, 0, 0]);
    expect([x(parent), x(child), x(other)]).toEqual([3, 5, -7]);
    expect(worldPosition(child)).toEqual([12, 0, 0]);
    drag.end();
    expect([x(parent), x(child), x(other)]).toEqual([10, 12, 0]);

    editor.setSelection([child, other]);
    const data = start(OBJECT_DRAG_TYPE, child.id);
    drag.show(data, [6, 0, 0]);
    expect([x(child), x(other)]).toEqual([6, -6]);
    expect(drag.drop(data, [6, 0, 0])).toBe(true);
    expect(child.transform.position).toEqual([-2, 0, 0]);
    expect(other.transform.position).toEqual([-6, 0, 0]);
    editor.history.undo();
    expect([x(parent), x(child), x(other)]).toEqual([10, 12, 0]);
  });
});

describe('the scene view', () => {
  it('shows meshes of the project with their materials and images', async () => {
    const body = find(await placeRobot(), 'Body');
    expect(render(body).meshInstances.length).toBe(2);
    const [metal, glass] = materialsOf(body);
    expect(metal?.diffuseMap?.width).toBe(4);
    expect(metal?.diffuseMap?.srgb).toBe(true);
    expect(glass?.opacity).toBe(0.5);
  });

  it('settles once the meshes and images of the scene are loaded, or could not be', async () => {
    const error = vi.spyOn(console, 'error').mockReturnValue();
    const robot = editor.prefabs.instantiate(editor.library.prefabs.all[0]!);
    await assets.settled();
    const body = find(robot, 'Body');
    expect(render(body).meshInstances.length).toBe(2);
    expect(materialsOf(body)[0]?.diffuseMap?.width).toBe(4);
    expect(error).not.toHaveBeenCalled();

    app.loader.getHandler('texture')!.load = (_url, callback) => callback('broken', null);
    time = 2;
    readProject();
    await assets.settled();
    expect(error).toHaveBeenCalledWith(expect.stringContaining(SKIN));
    expect(render(body).meshInstances.length).toBe(2);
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
