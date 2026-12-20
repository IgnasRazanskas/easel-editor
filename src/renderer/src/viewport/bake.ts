import {
  BAKE_COLOR,
  Color,
  Entity,
  MeshInstance,
  Texture,
  type Application,
  type LightComponent as EngineLight,
  type RenderComponent,
} from 'playcanvas';
import type {
  LightmapFile,
  LightmapPart,
  SceneSettings,
} from '../../../main/projects/template/src/easel/lighting.js';
import { LightComponent } from '../core/components/light';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import type { Scene } from '../core/scene';
import type { SceneAssets } from './scene-assets';
import { SceneSync } from './scene-sync';

interface Target {
  id: string;
  mesh: MeshRendererComponent;
  render: RenderComponent;
}

async function readPart(instance: MeshInstance): Promise<LightmapPart> {
  const parameter = instance.getParameter(MeshInstance.lightmapParamNames[0]!) as
    { data: unknown } | undefined;
  const texture = parameter?.data;
  if (!(texture instanceof Texture)) throw new Error('PlayCanvas did not produce a lightmap.');
  const size = texture.width;
  const bytes = await texture.read(0, 0, size, size, { immediate: true });
  if (!(bytes instanceof Uint8Array)) throw new Error('Expected an RGBM lightmap.');
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192)
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return { size, data: btoa(chunks.join('')) };
}

/** Use the viewport's device and loaded meshes. Keep the editor's visible objects, selection,
 * wireframe mode and previous bake intact by baking a temporary copy with no scripts. */
export async function bakeLightmaps(
  app: Application,
  scene: Scene,
  settings: SceneSettings,
  assets: SceneAssets,
  view: Entity,
): Promise<LightmapFile> {
  const mapper = app.lightmapper;
  if (!mapper) throw new Error('The lightmapper is unavailable.');
  const root = new Entity('Bake', app);
  root.enabled = false;
  app.root.addChild(root);
  const copy = new SceneSync(root, null, undefined, assets);
  const file: LightmapFile = {
    format: 'easel-lightmaps',
    version: 1,
    maps: Object.create(null) as LightmapFile['maps'],
  };
  const world = app.scene;
  const previous = {
    ambientLight: world.ambientLight,
    ambientBake: world.ambientBake,
    ambientBakeNumSamples: world.ambientBakeNumSamples,
    lightmapMaxResolution: world.lightmapMaxResolution,
    lightmapSizeMultiplier: world.lightmapSizeMultiplier,
  };
  try {
    copy.setShadows(true);
    copy.setScene(scene, false);
    const targets: Target[] = [];
    const lights: { source: LightComponent; light: EngineLight }[] = [];
    for (const object of scene.objects()) {
      if (!object.enabledInHierarchy) continue;
      const entity = copy.entityFor(object)!;
      const source = object.getComponent(LightComponent);
      if (source?.enabled && source.getProperty('bake') && entity.light) {
        const cookie = source.getProperty('cookie');
        if (cookie && source.getProperty('lightType') === 'spot')
          entity.light.cookie = await assets.texture(cookie);
        lights.push({ source, light: entity.light });
      }
      const mesh = object.getComponent(MeshRendererComponent);
      const render = entity.render;
      if (!mesh?.enabled || !mesh.getProperty('lightmapped')) {
        if (render) render.enabled = false;
        continue;
      }
      if (!render?.meshInstances.length)
        throw new Error(
          'Mesh unavailable for ' + object.name + '. Wait for it to load and try again.',
        );
      if (
        render.meshInstances.some(
          (i) => !i.mesh || i.mesh.skin || !i.mesh.vertexBuffer.format.hasUv(1),
        )
      )
        throw new Error(object.name + ' needs a static mesh with a second UV set (UV1).');
      targets.push({ id: object.id, render, mesh });
    }
    if (!targets.length)
      throw new Error('Check Lightmapped on at least one enabled Mesh Renderer.');
    // The lightmapper collects all lights in the world. Bake each layer selection separately.
    const groups = new Map<string, Target[]>();
    for (const target of targets) {
      const key = JSON.stringify([
        [...target.mesh.getProperty('layers')].sort(),
        target.render.receiveShadows,
      ]);
      const group = groups.get(key) ?? [];
      group.push(target);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      const reads: Promise<void>[] = [];
      view.enabled = false;
      root.enabled = true;
      root.syncHierarchy();
      Object.assign(world, {
        ambientLight: new Color(...settings.ambientLight),
        ambientBake: true,
        ambientBakeNumSamples: settings.ambientBakeNumSamples,
        lightmapMaxResolution: settings.lightmapMaxResolution,
        lightmapSizeMultiplier: settings.lightmapSizeMultiplier,
      });
      const { mesh, render } = group[0]!;
      const layers = mesh.getProperty('layers');
      const matches = (names: readonly string[]): boolean =>
        names.some((name) => layers.includes(name));
      for (const { source, light } of lights) {
        light.enabled = matches(source.getProperty('layers'));
        light.castShadows = render.receiveShadows && source.getProperty('castShadows');
      }
      for (const target of targets) {
        target.render.castShadowsLightmap =
          render.receiveShadows &&
          target.mesh.getProperty('castShadows') &&
          matches(target.mesh.getProperty('layers'));
      }
      for (const target of group) target.render.lightmapped = true;
      mapper.bake([root], BAKE_COLOR);
      for (const target of group) {
        const pixels = Promise.all(target.render.meshInstances.map(readPart));
        reads.push(
          pixels.then((parts) => {
            file.maps[target.id] = { mesh: target.mesh.mesh, ambient: true, parts };
          }),
        );
      }
      root.enabled = false;
      view.enabled = true;
      Object.assign(world, previous);
      await Promise.all(reads);
      // Release the sampled textures and keep the meshes as potential shadow casters.
      for (const target of group) target.render.lightmapped = false;
    }
    return file;
  } finally {
    Object.assign(world, previous);
    view.enabled = true;
    copy.dispose();
    root.destroy();
  }
}
