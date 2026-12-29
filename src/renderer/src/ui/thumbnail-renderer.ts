import {
  type AnimTrack,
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
import {
  addElement,
  addScreen,
  bindElementAsset,
} from '../../../main/projects/template/src/easel/world-ui.js';
import { assetPathOf } from '../../../shared/asset-url';
import { findBuiltinMesh } from '../../../shared/builtin-assets';
import { isMaterialPath } from '../../../shared/materials';
import { parseGlb, type Gltf } from '../../../shared/models/gltf';
import { isMeshPath, isModelPath } from '../../../shared/models/model-files';
import { isFontPath } from '../../../shared/font-settings';
import { isImagePath } from '../../../shared/texture-settings';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { instantiate, type GameObjectData } from '../core/serialization';
import { posesOf } from './clip-pose';
import type { ThumbnailSource } from './thumbnail-cache';

/** Some engine decoders never signal completion for a damaged file. Keep the queue moving. */
class PreviewAssets extends ProjectAssets {
  /** Nothing listens to the events of clips here, so their file is not read. */
  readonly animEvents = Promise.resolve({});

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

/** Where something is looked at from, in degrees: around it, and above (positive) or below it. */
export interface PreviewView {
  yaw: number;
  pitch: number;
}

/** The three-quarter view of thumbnails. */
export const DEFAULT_VIEW: Readonly<PreviewView> = {
  yaw: (Math.atan2(0.65, 1) * 180) / Math.PI,
  pitch: (Math.atan2(0.5, Math.hypot(0.65, 1)) * 180) / Math.PI,
};

/** Something built in a renderer, which can be drawn again and again until it is closed. */
export interface PreviewModel {
  /** False for a flat picture, which has only one side. */
  readonly turnable: boolean;
  /**
   * Draws it on the canvas of the renderer, which has to be read or copied at once.
   * @param view Left out, it is framed as closely as for a thumbnail. With a view, it has the same
   *   size from every side.
   */
  draw(view?: PreviewView): HTMLCanvasElement;
  /** Moves it to where it is at a time of its animation clip, in seconds. */
  pose?(time: number): void;
  close(): void;
}

/** An animation clip that a prefab is shown with. */
export interface PreviewClip {
  path: string;
  /** The id of the object that has the Anim component. */
  object: string;
}

/** What a font is shown with: large letters, and a text of several lines. They get smaller to fit. */
const FONT_SAMPLE = [
  { text: 'AaBbGg', height: 190, y: 150, fontSize: 150, lineHeight: 150, wrapLines: false },
  {
    text: 'The quick brown fox jumps over the lazy dog. AVATAR To 0123456789',
    ...{ height: 280, y: -100, fontSize: 52, lineHeight: 62 },
  },
];

/** One offscreen app for each user, which shows one thing at a time. Construct before the viewport
 * so the latter stays PlayCanvas' default app. No update loop, project scripts, scene lights or
 * editor entities. */
export class ThumbnailRenderer {
  private readonly canvas = document.createElement('canvas');
  private readonly app: Application;
  private readonly camera: Entity;
  private readonly assets: ProjectAssets;
  private readonly materials = new Map<string, StandardMaterial>();
  private source!: ThumbnailSource;

  /** @param id Tells the apps apart. */
  constructor(size: number, id = 'asset-previews') {
    this.canvas.id = id;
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

  /** A picture of something, or null if there is nothing to see. */
  async draw(
    source: ThumbnailSource,
    path: string,
    objects?: readonly GameObjectData[],
  ): Promise<string | null> {
    const model = await this.open(source, path, objects);
    try {
      return model?.draw().toDataURL() ?? null;
    } finally {
      model?.close();
    }
  }

  /**
   * Builds something to draw, or returns null if there is nothing to see. The one before has to be
   * closed first.
   * @param path The file, or for a prefab the objects in it are given instead.
   * @param clip What moves the objects of the prefab.
   */
  async open(
    source: ThumbnailSource,
    path: string,
    objects?: readonly GameObjectData[],
    clip?: PreviewClip,
  ): Promise<PreviewModel | null> {
    this.source = source;
    this.assets.textureSettings = source.library.textureSettings;
    this.assets.fontSettings = source.library.fontSettings;
    const root = new Entity('Preview', this.app);
    this.app.root.addChild(root);
    let model: PreviewModel | null = null;
    try {
      if (objects) {
        const entities = await this.prefab(root, objects);
        const animated = clip && entities.get(clip.object);
        if (animated) {
          model = await this.animated(root, animated, clip.path);
          return model;
        }
      } else if (isMaterialPath(path)) {
        const material = await this.material(path);
        if (material) root.addComponent('render', { type: 'sphere', material });
      } else if (isModelPath(path)) {
        await this.model(root, path);
      } else if (isImagePath(path)) {
        model = await this.texture(root, path);
        return model;
      } else if (isFontPath(path)) {
        model = await this.font(root, path);
        return model;
      } else await this.mesh(root, path, []);
      model = this.frame(root, isMaterialPath(path));
      return model;
    } finally {
      // Also when loading failed.
      if (!model) this.release(root);
    }
  }

  private release(root: Entity): void {
    root.destroy();
    for (const material of this.materials.values()) material.destroy();
    this.materials.clear();
    // Only pictures are kept. Containers also remove their sub-assets on unload.
    for (const asset of [...this.app.assets.list()]) {
      asset.unload();
      this.app.assets.remove(asset);
    }
  }

  /** Frames a prefab so that it stays in view while the clip moves it. */
  private async animated(root: Entity, entity: Entity, clip: string): Promise<PreviewModel | null> {
    const track = (await this.loadModel(clip)).resource as AnimTrack;
    const pose = posesOf(entity, track);
    let bounds: BoundingBox | null = null;
    for (const part of [0, 0.25, 0.5, 0.75, 1]) {
      pose(part * track.duration);
      const now = boundsOf(root);
      if (bounds && now) bounds.add(now);
      else bounds ??= now;
    }
    const model = this.frame(root, false, bounds);
    return model && { ...model, pose };
  }

  /** @returns The entities by the ids of their objects. */
  private async prefab(
    root: Entity,
    objects: readonly GameObjectData[],
  ): Promise<Map<string, Entity>> {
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
    return entities;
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
  private async texture(root: Entity, path: string): Promise<PreviewModel> {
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
    const turnable = texture.cubemap;
    return {
      turnable,
      // From the front, unless it is being turned.
      draw: (view) => {
        const direction = view && turnable ? directionOf(view) : new Vec3(0, 0, 1);
        return this.render(Vec3.ZERO, 0.5, 1, direction);
      },
      close: () => this.release(root),
    };
  }

  /** A text, drawn like in games. */
  private async font(root: Entity, path: string): Promise<PreviewModel> {
    const font = await this.assets.load(path);
    const size = 512;
    addScreen(root, { resolution: [size, size] });
    root.setLocalScale(1 / size, 1 / size, 1);
    for (const { y, ...sample } of FONT_SAMPLE) {
      const text = new Entity('Text', this.app);
      root.addChild(text);
      text.setLocalPosition(0, y, 0);
      const data = { kind: 'text', width: size - 30, autoSize: true, ...sample };
      bindElementAsset(addElement(text, data), data, font);
    }
    return {
      turnable: false,
      draw: () => this.render(Vec3.ZERO, 0.5, 1, new Vec3(0, 0, 1)),
      close: () => this.release(root),
    };
  }

  /** A view of everything that is drawn below `root`, or null if that is nothing. */
  private frame(root: Entity, sphere: boolean, bounds = boundsOf(root)): PreviewModel | null {
    if (!bounds) return null;
    const half = bounds.halfExtents;
    const radius = half.length();
    if (!(radius > 0 && Number.isFinite(radius))) return null;
    const center = bounds.center.clone();
    const fitted = (direction: Vec3): number => {
      const right = new Vec3().cross(Vec3.UP, direction).normalize();
      const up = new Vec3().cross(direction, right);
      const extent = (v: Vec3): number =>
        Math.abs(v.x) * half.x + Math.abs(v.y) * half.y + Math.abs(v.z) * half.z;
      return Math.max(extent(right), extent(up));
    };
    return {
      turnable: true,
      draw: (view) => {
        const direction = directionOf(view ?? DEFAULT_VIEW);
        // While turning, the size must not change: leave room for the corners.
        const height = sphere ? half.y * 1.1 : view ? radius * 1.05 : fitted(direction) * 1.1;
        return this.render(center, height, radius, direction);
      },
      close: () => this.release(root),
    };
  }

  private render(center: Vec3, height: number, radius: number, direction: Vec3): HTMLCanvasElement {
    this.camera.setPosition(direction.mulScalar(radius * 3).add(center));
    this.camera.lookAt(center);
    const camera = this.camera.camera!;
    camera.orthoHeight = height;
    camera.nearClip = radius;
    camera.farClip = radius * 5;
    this.app.render();
    return this.canvas;
  }
}

/** The box around everything that is drawn below `root`, or null if that is nothing. */
function boundsOf(root: Entity): BoundingBox | null {
  root.syncHierarchy();
  let bounds: BoundingBox | null = null;
  for (const render of root.findComponents('render')) {
    for (const instance of render.meshInstances) {
      if (bounds) bounds.add(instance.aabb);
      else bounds = instance.aabb.clone();
    }
  }
  return bounds;
}

/** From the middle of what is looked at towards the camera. */
function directionOf({ yaw, pitch }: PreviewView): Vec3 {
  const around = (yaw * Math.PI) / 180;
  const above = (pitch * Math.PI) / 180;
  const flat = Math.cos(above);
  return new Vec3(Math.sin(around) * flat, Math.sin(above), Math.cos(around) * flat);
}
