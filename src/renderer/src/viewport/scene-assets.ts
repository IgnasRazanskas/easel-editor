import type { LightmapFile } from '../../../main/projects/template/src/easel/lighting.js';
import { StandardMaterial, Asset, type AppBase, type Mesh, type Texture } from 'playcanvas';
import {
  applyMaterial,
  createSprite,
  ProjectAssets,
} from '../../../main/projects/template/src/easel/load-assets.js';
import { assetUrl } from '../../../shared/asset-url';
import { MATERIAL_MAPS, type MaterialData } from '../../../shared/materials';
import { Emitter } from '../core/events';
import type { ProjectLibrary } from '../core/project-library';

export interface SceneAssetsEvents {
  /** A mesh or splat was loaded, or its file changed. The payload is its path. */
  'geometry-changed': string;
  'sprite-changed': string;
  /** Materials were added or removed, so objects may need another one. */
  'materials-changed': void;
  'images-changed': void;
  'lightmap-changed': string;
}

/** A file that was loaded, or is being loaded. */
interface LoadedFile {
  /** The version of the file, see {@link ProjectLibrary.modifiedAt}. */
  version: number;
  /** Null until it is loaded, or if it could not be. */
  asset: Asset | null;
}

/** The names of the bones that deform a loaded mesh. None if it is not skinned. */
export function bonesOf(mesh: Asset): string[] {
  const { meshes } = mesh.resource as { meshes: readonly Mesh[] | null };
  return (meshes ?? []).flatMap(({ skin }) => skin?.boneNames ?? []);
}

/**
 * The meshes, splats, materials and images of the project for the scene view, loaded with the same code as
 * in games. They follow the files on disk and what is edited in the Inspector.
 */
export class SceneAssets {
  readonly events = new Emitter<SceneAssetsEvents>();
  private readonly assets: ProjectAssets;
  private readonly geometry = new Map<string, LoadedFile>();
  private readonly sprites = new Map<
    string,
    { texture: string; version: number | undefined; asset: Asset | null }
  >();
  /** Meshes and splats that objects use but that the project does not have. */
  private readonly missingGeometry = new Set<string>();
  /** Images and generated font atlases, with the version of their source file. */
  private readonly images = new Map<string, number>();
  private readonly missingImages = new Set<string>();
  private readonly lightmapVersions = new Map<string, number | undefined>();
  private readonly materials = new Map<string, StandardMaterial>();
  /** What is being loaded now. */
  private readonly loading = new Set<Promise<unknown>>();
  private readonly disposers: (() => void)[];

  constructor(
    private readonly app: AppBase,
    private readonly library: ProjectLibrary,
  ) {
    const { materials } = this;
    const track = <T>(load: Promise<T>): Promise<T> => this.track(load);
    class EditorAssets extends ProjectAssets {
      override materials(): Iterable<StandardMaterial> {
        return materials.values(); // which are not assets here, because they are edited
      }
      override loadAll(paths: readonly (string | null | undefined)[]): Promise<Map<string, Asset>> {
        return track(super.loadAll(paths));
      }
    }
    this.assets = new EditorAssets(app, {
      urlOf: (path) => assetUrl(path, library.modifiedAt(path) ?? 0),
      textureSettings: library.textureSettings,
      fontSettings: library.fontSettings,
    });
    this.disposers = [
      library.events.on('changed', () => this.reloadChanged()),
      library.events.on('texture-settings-changed', () => this.applyTextureSettings()),
      library.events.on('font-settings-changed', () =>
        this.assets.changeFontSettings(library.fontSettings),
      ),
      library.materials.events.on('changed', (paths) => this.updateMaterials(paths)),
      library.sprites.events.on('changed', (paths) => {
        for (const path of paths) this.refreshSprite(path);
      }),
    ];
  }

  /** Resolves once nothing is loading anymore, also what is asked for meanwhile. */
  async settled(): Promise<void> {
    while (this.loading.size > 0) {
      await Promise.allSettled(this.loading);
      // Those who waited for these files go first, because they may ask for others now.
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  private track<T>(load: Promise<T>): Promise<T> {
    const done = (): void => void this.loading.delete(load);
    this.loading.add(load);
    load.then(done, done);
    return load;
  }

  lightmaps(path: string): Promise<LightmapFile | null> {
    return this.track(this.readLightmaps(path));
  }

  private async readLightmaps(path: string): Promise<LightmapFile> {
    const version = this.library.modifiedAt(path);
    this.lightmapVersions.set(path, version);
    const response = await fetch(assetUrl(path, version ?? 0));
    if (!response.ok) throw new Error('Cannot open ' + path);
    return (await response.json()) as LightmapFile;
  }

  async texture(path: string): Promise<Texture | null> {
    const asset = await this.imageAsset(path);
    return asset?.type === 'texture' ? ((asset.resource as Texture) ?? null) : null;
  }

  async elementAsset(path: string): Promise<Asset | null> {
    if (path.endsWith('.sprite.json')) return this.spriteAsset(path);
    if (this.assets.find(path).type === 'texture') this.assets.useImage(path, true);
    return this.imageAsset(path);
  }

  private async imageAsset(path: string): Promise<Asset | null> {
    const version = this.library.modifiedAt(path);
    if (version === undefined) {
      this.missingImages.add(path);
      return null;
    }
    this.images.set(path, version);
    return (await this.assets.loadAll([path])).get(path) ?? null;
  }

  dispose(): void {
    for (const dispose of this.disposers) dispose();
    this.geometry.clear();
    for (const { asset } of this.sprites.values()) {
      if (asset) this.releaseSprite(asset);
    }
    this.sprites.clear();
    this.materials.clear();
  }

  /**
   * A loaded mesh or splat. Null while it is loading and if it is missing or broken.
   * Listeners can retry when `geometry-changed` fires.
   */
  geometryAsset(path: string): Asset | null {
    const known = this.geometry.get(path);
    if (known) return known.asset;
    const version = this.library.modifiedAt(path);
    if (version === undefined) this.missingGeometry.add(path);
    else void this.loadGeometry(path, version);
    return null;
  }

  /** One native sprite per edited document. The shared texture stays in the image cache. */
  spriteAsset(path: string): Asset | null {
    const known = this.sprites.get(path);
    if (known) return known.asset;
    const data = this.library.sprites.get(path);
    if (!data) return null;
    const { texture } = data;
    // A scan can replace the sprite and PNG together. Keep the old image version until
    // reloadChanged has evicted it, so we never bind the new rectangles to stale pixels.
    const version = this.images.get(texture) ?? this.library.modifiedAt(texture);
    const entry = { texture, version, asset: null as Asset | null };
    this.sprites.set(path, entry);
    if (version === undefined || version !== this.library.modifiedAt(texture)) return null;
    this.assets.useImage(texture, true);
    void this.texture(texture)
      .then((image) => {
        if (!image || this.sprites.get(path) !== entry) return;
        const asset = new Asset(path, 'sprite');
        asset.resource = createSprite(this.app, data, image);
        asset.loaded = true;
        this.app.assets.add(asset);
        entry.asset = asset;
        this.events.emit('sprite-changed', path);
      })
      .catch((error: unknown) => console.warn(path, error));
    return null;
  }

  private refreshSprite(path: string): void {
    const entry = this.sprites.get(path);
    this.sprites.delete(path);
    // Detach components before destroying the old meshes.
    this.events.emit('sprite-changed', path);
    if (entry?.asset) this.releaseSprite(entry.asset);
  }

  private releaseSprite(asset: Asset): void {
    this.app.assets.remove(asset);
    asset.unload();
  }

  /** A material of the project, the same one every time. Null if it is missing or broken. */
  material(path: string | null): StandardMaterial | null {
    if (path === null || !this.library.materials.get(path)) return null;
    const known = this.materials.get(path);
    if (known) return known;
    const material = new StandardMaterial();
    material.name = path;
    this.materials.set(path, material);
    this.updateMaterial(path);
    return material;
  }

  private async loadGeometry(path: string, version: number): Promise<void> {
    const file: LoadedFile = { version, asset: null };
    this.geometry.set(path, file);
    const asset = (await this.assets.loadAll([path])).get(path);
    if (!asset?.resource) return;
    if (this.geometry.get(path) !== file) {
      // The registry can finish a load after the file changed or was removed.
      asset.unload();
      return;
    }
    file.asset = asset;
    this.events.emit('geometry-changed', path);
  }

  // --- Materials -------------------------------------------------------------------------

  private updateMaterials(paths: readonly string[]): void {
    let isListChanged = false;
    for (const path of paths) {
      if (this.materials.has(path) && this.library.materials.get(path)) {
        this.updateMaterial(path);
      } else {
        this.materials.delete(path);
        isListChanged = true;
      }
    }
    if (isListChanged) this.events.emit('materials-changed', undefined);
  }

  /** Makes a material look like its file. Images appear once they are loaded. */
  private updateMaterial(path: string): void {
    const material = this.materials.get(path);
    const data = this.library.materials.get(path);
    if (!material || !data) return;
    const usable = this.withUsableImages(data);
    const loads = this.assets.loadTextures(usable);
    applyMaterial(material, data, this.loadedTextures(usable));
    void loads.then((textures) => {
      const isSame = this.materials.get(path) === material;
      if (isSame && this.library.materials.get(path) === data) {
        applyMaterial(material, data, textures);
      }
    });
  }

  /** Leaves out images that are missing or broken, so they are not tried at every change. */
  private withUsableImages(data: Readonly<MaterialData>): MaterialData {
    const result = { ...data };
    for (const field of MATERIAL_MAPS) {
      const path = data[field];
      if (path === null) continue;
      const version = this.library.modifiedAt(path);
      const isBroken = this.images.has(path) && this.isBroken(path);
      if (version === undefined || isBroken) result[field] = null;
      else if (!this.images.has(path)) this.images.set(path, version);
    }
    return result;
  }

  /** An asset counts as loaded also when that failed. */
  private isBroken(path: string): boolean {
    const asset = this.assets.find(path);
    return asset.loaded && !asset.resource;
  }

  private loadedTextures(data: Readonly<MaterialData>): Record<string, Texture> {
    const textures: Record<string, Texture> = {};
    for (const field of MATERIAL_MAPS) {
      const path = data[field];
      const texture = path === null ? undefined : this.assets.find(path).resource;
      if (texture) textures[field] = texture as Texture;
    }
    return textures;
  }

  // --- Following changes -----------------------------------------------------------------

  /** Loads the files that changed on disk again. */
  private reloadChanged(): void {
    for (const [path, { version }] of [...this.geometry]) {
      if (this.library.modifiedAt(path) === version) continue;
      this.geometry.delete(path);
      this.forget(path);
      this.events.emit('geometry-changed', path); // which asks for it again
    }
    for (const path of [...this.missingGeometry]) {
      if (this.library.modifiedAt(path) === undefined) continue;
      this.missingGeometry.delete(path);
      this.events.emit('geometry-changed', path);
    }
    let isImageChanged = false;
    for (const [path, version] of [...this.images]) {
      if (this.library.modifiedAt(path) === version) continue;
      this.images.delete(path);
      isImageChanged = true;
      // Not while a material still draws with it.
      this.useWithout(path);
      this.forget(path);
    }
    if (isImageChanged) for (const path of this.materials.keys()) this.updateMaterial(path);
    // An image that was missing may be there now.
    else this.updateIncomplete();
    for (const path of this.missingImages) {
      if (this.library.modifiedAt(path) === undefined) continue;
      this.missingImages.delete(path);
      isImageChanged = true;
    }
    if (isImageChanged) this.events.emit('images-changed', undefined);
    for (const [path, { texture, version }] of [...this.sprites]) {
      if (this.library.modifiedAt(texture) !== version || !this.library.sprites.get(path))
        this.refreshSprite(path);
    }
    for (const [path, version] of this.lightmapVersions) {
      if (this.library.modifiedAt(path) === version) continue;
      this.lightmapVersions.delete(path);
      this.events.emit('lightmap-changed', path);
    }
  }

  private updateIncomplete(): void {
    for (const path of this.materials.keys()) {
      const data = this.library.materials.get(path);
      const images = MATERIAL_MAPS.flatMap((field) => data?.[field] ?? []);
      const isNew = (image: string): boolean =>
        !this.images.has(image) && this.library.modifiedAt(image) !== undefined;
      if (images.some(isNew)) this.updateMaterial(path);
    }
  }

  /** Takes an image out of the materials that have it. */
  private useWithout(image: string): void {
    for (const [path, material] of this.materials) {
      const data = this.library.materials.get(path);
      if (!data || !MATERIAL_MAPS.some((field) => data[field] === image)) continue;
      applyMaterial(material, data);
    }
  }

  private forget(path: string): void {
    const asset = this.app.assets.find(path);
    if (!asset) return;
    this.app.assets.remove(asset);
    asset.unload();
  }

  private applyTextureSettings(): void {
    this.assets.textureSettings = this.library.textureSettings;
    for (const path of this.images.keys()) {
      const asset = this.assets.find(path);
      if (asset.type !== 'texture') continue;
      const { srgb } = asset.data as { srgb?: boolean };
      // This changes the texture too, if it is loaded.
      asset.data = { ...this.assets.textureData(path), srgb };
      this.assets.useImage(path, true);
    }
  }
}
