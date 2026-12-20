import {
  Application,
  type Asset,
  type BoundingBox,
  Color,
  Entity,
  PROJECTION_ORTHOGRAPHIC,
  RESOLUTION_FIXED,
  StandardMaterial,
  Vec3,
  type ContainerResource,
  type Texture,
} from 'playcanvas';
import {
  applyMaterial,
  ProjectAssets,
} from '../../../main/projects/template/src/easel/load-assets.js';
import { assetPathOf } from '../../../shared/asset-url';
import { findBuiltinMesh } from '../../../shared/builtin-assets';
import { isMaterialPath } from '../../../shared/materials';
import { parseGlb, type Gltf } from '../../../shared/models/gltf';
import { isMeshPath, isModelPath } from '../../../shared/models/model-files';
import { isImagePath } from '../../../shared/texture-settings';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { instantiate, type GameObjectData } from '../core/serialization';
import type { ThumbnailSource } from './thumbnail-cache';

/** Some engine decoders never signal completion for a damaged file. Keep the queue moving. */
class PreviewAssets extends ProjectAssets {
  override async load(path: string): Promise<Asset> {
    let timer: number | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Preview timed out')), 10000);
      });
      return await Promise.race([super.load(path), timeout]);
    } finally {
      window.clearTimeout(timer);
    }
  }
}

/** One offscreen app per panel. Construct before the viewport so the latter stays PlayCanvas'
 * default app. No update loop, project scripts, scene lights or editor entities. */
export class ThumbnailRenderer {
  private readonly canvas = document.createElement('canvas');
  private readonly app: Application;
  private readonly camera: Entity;
  private readonly assets: ProjectAssets;
  private readonly materials = new Map<string, StandardMaterial>();
  private source!: ThumbnailSource;

  constructor(size: number) {
    this.canvas.id = 'asset-previews';
    const app = new Application(this.canvas, {
      graphicsDeviceOptions: { antialias: true, alpha: true },
    });
    this.app = app;
    app.setCanvasResolution(RESOLUTION_FIXED, size, size);
    this.assets = new PreviewAssets(app, {
      textureSettings: {},
      urlOf: (path) => this.source.url(path),
    });
    this.camera = new Entity('Camera', app);
    this.camera.addComponent('camera', {
      projection: PROJECTION_ORTHOGRAPHIC,
      clearColor: new Color(0, 0, 0, 0),
    });
    app.root.addChild(this.camera);
    app.scene.ambientLight.set(0.42, 0.44, 0.5);
    for (const [pitch, yaw, intensity] of [
      [48, -35, 1.3],
      [25, 135, 0.85],
    ] as const) {
      const light = new Entity('Light', app);
      light.addComponent('light', { type: 'directional', intensity });
      light.setLocalEulerAngles(pitch, yaw, 0);
      app.root.addChild(light);
    }
  }

  async draw(
    source: ThumbnailSource,
    path: string,
    objects?: readonly GameObjectData[],
  ): Promise<string | null> {
    this.source = source;
    this.assets.textureSettings = source.library.textureSettings;
    const root = new Entity('Preview', this.app);
    this.app.root.addChild(root);
    try {
      if (objects) await this.prefab(root, objects);
      else if (isMaterialPath(path)) {
        const material = await this.material(path);
        if (!material) return null;
        root.addComponent('render', { type: 'sphere', material });
      } else if (isModelPath(path)) {
        await this.model(root, path);
      } else if (isImagePath(path)) {
        return await this.texture(root, path);
      } else await this.mesh(root, path, []);
      return this.capture(root, isMaterialPath(path));
    } finally {
      root.destroy();
      for (const material of this.materials.values()) material.destroy();
      this.materials.clear();
      // Only the thumbnail is cached. Containers also remove their sub-assets on unload.
      for (const asset of [...this.app.assets.list()]) {
        asset.unload();
        this.app.assets.remove(asset);
      }
    }
  }

  private async prefab(root: Entity, objects: readonly GameObjectData[]): Promise<void> {
    const entities = new Map<string, Entity>();
    for (const object of instantiate(objects)[0]!.walk()) {
      if (!object.enabledInHierarchy) continue;
      const entity = new Entity(object.name, this.app);
      (object.parent ? entities.get(object.parent.id)! : root).addChild(entity);
      entities.set(object.id, entity);
      entity.setLocalPosition(...object.transform.position);
      entity.setLocalEulerAngles(...object.transform.rotation);
      entity.setLocalScale(...object.transform.scale);
      const mesh = object.getComponent(MeshRendererComponent);
      if (mesh?.enabled) await this.mesh(entity, mesh.mesh, mesh.materials);
    }
  }

  private async mesh(
    entity: Entity,
    path: string,
    slots: readonly (string | null)[],
  ): Promise<void> {
    const builtin = findBuiltinMesh(path);
    if (builtin) entity.addComponent('render', { type: builtin.primitive });
    else if (isMeshPath(path)) {
      const asset = await this.loadModel(path);
      entity.addComponent('render', { asset: asset.id });
    }
    for (const [index, instance] of (entity.render?.meshInstances ?? []).entries()) {
      const slot = slots[index];
      const material = slot && (await this.material(slot));
      if (material) instance.material = material;
    }
  }

  private async material(path: string): Promise<StandardMaterial | undefined> {
    const known = this.materials.get(path);
    if (known) return known;
    const { source } = this;
    const data = source.track(() => source.library.materials.get(path));
    if (!data) return;
    const textures = await this.assets.loadTextures(data);
    const material = applyMaterial(new StandardMaterial(), data, textures);
    // Unlit color comes entirely from emission. Keep the studio ambient out of it.
    if (data.unlit) material.diffuse.set(0, 0, 0);
    this.materials.set(path, material);
    return material;
  }

  /** Check the header and JSON before handing bytes to the engine's asynchronous parser.
   * Invalid input can otherwise throw outside the load promise. */
  private async loadModel(path: string): Promise<Asset> {
    const asset = this.assets.find(path);
    if (asset.loaded) return asset;
    const url = asset.getFileUrl()!;
    const response = await fetch(url);
    if (!response.ok) throw new Error('Cannot open ' + path);
    const contents = await response.arrayBuffer();
    const json = /\.glb$/i.test(path)
      ? parseGlb(new Uint8Array(contents)).json
      : (JSON.parse(new TextDecoder().decode(contents)) as Gltf);
    const links = new Map<string, string>();
    for (const { uri } of [...(json.buffers ?? []), ...(json.images ?? [])]) {
      if (!uri || uri.startsWith('data:')) continue;
      const relative = assetPathOf(new URL(uri, url).href);
      if (!relative) throw new Error('Model refers outside the project');
      links.set(uri, this.source.url(relative));
    }
    const preprocess = (file: { uri?: string }): void => {
      if (file.uri) file.uri = links.get(file.uri) ?? file.uri;
    };
    asset.file = { url, contents };
    asset.options = { buffer: { preprocess }, image: { preprocess } };
    return this.assets.load(path);
  }

  private async model(root: Entity, path: string): Promise<void> {
    const container = (await this.loadModel(path)).resource as ContainerResource;
    const model = container.instantiateRenderEntity();
    for (const type of ['camera', 'light']) {
      for (const component of model.findComponents(type)) component.enabled = false;
    }
    root.addChild(model);
  }

  /** GPU textures which a browser image element cannot decode. */
  private async texture(root: Entity, path: string): Promise<string> {
    const texture = (await this.assets.load(path)).resource as Texture;
    const material = new StandardMaterial();
    this.materials.set(path, material);
    if (texture.cubemap) {
      material.cubeMap = texture;
      material.useMetalness = true;
      material.metalness = material.gloss = 1;
      root.addComponent('render', { type: 'sphere', material });
    } else {
      applyMaterial(material, { unlit: true }, { colorMap: texture });
      material.diffuse.set(0, 0, 0);
      root.addComponent('render', { type: 'plane', material });
      root.setLocalEulerAngles(90, 0, 0);
      const size = Math.max(texture.width, texture.height);
      root.setLocalScale(texture.width / size, 1, texture.height / size);
    }
    return this.render(Vec3.ZERO, 0.5, 1, new Vec3(0, 0, 1));
  }

  private capture(root: Entity, sphere: boolean): string | null {
    root.syncHierarchy();
    const renders = root.findComponents('render');
    let bounds: BoundingBox | undefined;
    for (const render of renders) {
      for (const instance of render.meshInstances) {
        if (bounds) bounds.add(instance.aabb);
        else bounds = instance.aabb.clone();
      }
    }
    if (!bounds) return null;
    const half = bounds.halfExtents;
    const radius = half.length();
    if (!(radius > 0 && Number.isFinite(radius))) return null;
    const direction = new Vec3(0.65, 0.5, 1).normalize();
    const right = new Vec3().cross(Vec3.UP, direction).normalize();
    const up = new Vec3().cross(direction, right);
    const extent = (v: Vec3): number =>
      Math.abs(v.x) * half.x + Math.abs(v.y) * half.y + Math.abs(v.z) * half.z;
    const height = sphere ? half.y : Math.max(extent(right), extent(up));
    return this.render(bounds.center, height * 1.1, radius, direction);
  }

  private render(center: Vec3, height: number, radius: number, direction: Vec3): string {
    this.camera.setPosition(direction.mulScalar(radius * 3).add(center));
    this.camera.lookAt(center);
    const camera = this.camera.camera!;
    camera.orthoHeight = height;
    camera.nearClip = radius;
    camera.farClip = radius * 5;
    this.app.render();
    return this.canvas.toDataURL();
  }
}
