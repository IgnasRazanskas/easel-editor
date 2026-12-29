import {
  Asset,
  BoundingBox,
  Color,
  Entity,
  Mat4,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  Quat,
  RENDERSTYLE_SOLID,
  RENDERSTYLE_WIREFRAME,
  SCALEMODE_BLEND,
  SCALEMODE_NONE,
  Vec2,
  Vec3,
  Vec4,
  type AppBase,
  type ElementComponent,
  type GraphNode,
  type LayoutGroupComponent,
  type Material,
  type Mesh,
  type MeshInstance,
  type ParticleSystemComponent as PcParticleSystem,
  type RenderComponent,
  type RenderComponentSystem,
  type ScreenComponent,
  type Texture,
} from 'playcanvas';
import {
  lightOptions,
  applyCookie,
  applyLightmap,
  type LightmapFile,
} from '../../../main/projects/template/src/easel/lighting.js';
import { LightComponent } from '../core/components/light';
import { findSkeleton } from '../../../main/projects/template/src/easel/load-assets.js';
import { particleOptions } from '../../../main/projects/template/src/easel/particles.js';
import { spriteOptions } from '../../../main/projects/template/src/easel/sprites.js';
import { SpriteComponent } from '../core/components/sprite';
import { WorldUiComponent } from '../core/components/world-ui';
import {
  addScreen,
  addLayoutGroup,
  addElement,
  elementFile,
  bindElementAsset,
  type UiSettings,
} from '../../../main/projects/template/src/easel/world-ui.js';
import { findBuiltinMesh, type BuiltinPrimitive } from '../../../shared/builtin-assets';
import { CameraComponent } from '../core/components/camera';
import { GSplatComponent } from '../core/components/gsplat';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { ParticleSystemComponent } from '../core/components/particle-system';
import { CharacterControllerComponent, ColliderComponent } from '../core/components/physics';
import { TransformComponent } from '../core/components/transform';
import type { GameObject } from '../core/game-object';
import type { Vec3 as Vec3Tuple } from '../core/math';
import type { Scene, SceneChange } from '../core/scene';
import type { UiPlace } from '../core/ui-anchors';
import { isInOverlay } from '../core/ui-screens';
import { overlayScale } from '../core/ui-size';
import { decompose } from '../core/world-transform';
import type { EmitterShape } from './emitter-shape';
import { marksOf, type IconMark } from './camera-icons';
import type { Size } from './camera-preview-size';
import { bonesOf, type SceneAssets } from './scene-assets';
import type { IconKind } from './view-options';

export interface MaterialSlot {
  mesh: MeshRendererComponent;
  slot: number;
}

export type ParticleTransport = 'playing' | 'paused' | 'stopped';

export interface ParticleStatus {
  /** The names of the objects whose effects are played. */
  names: string[];
  transport: ParticleTransport;
  /** Whether the effects repeat. */
  loop: boolean;
  /** Playing, but every effect ran to its end. */
  finished: boolean;
}

/**
 * Mirrors a core {@link Scene} as PlayCanvas entities under `root`, and keeps them in step as
 * the scene changes. The core scene is the source of truth; entities are only a view of it.
 */
export class SceneSync {
  private readonly entities = new Map<GameObject, Entity>();
  private readonly objects = new Map<GraphNode, GameObject>();
  private scene: Scene | null = null;
  private unsubscribe: (() => void) | null = null;
  private renderStyle: number = RENDERSTYLE_SOLID;
  private shadows = false;
  private plainMaterials = false;
  /** Draws every mesh with this, whatever its own materials are. */
  private materialOverride: Material | null = null;
  /** Fades all UI that is built from here on, as {@link setMaterialOverride} does with meshes. */
  uiOpacity = 1;
  private maps: LightmapFile | null = null;
  private lightmapRequest = 0;
  private materialPreview: (MaterialSlot & { path: string }) | null = null;
  /** What the render component of an entity was made for, see {@link shapeOf}. */
  private readonly shapes = new WeakMap<Entity, BuiltinPrimitive | Asset>();
  private areSkinsOutdated = false;
  /** The objects whose particle systems are simulated, or null for those of all objects. */
  private liveParticles: ReadonlySet<GameObject> | null = null;
  private particleTransport: ParticleTransport = 'playing';
  /** Overrides whether the live effects repeat, or null for what their components say. */
  private particleLoop: boolean | null = null;
  /** The layers of the camera whose picture is being drawn, or null for the scene view. */
  private gameLayers: ReadonlySet<string> | null = null;
  /** The size of the window whose overlay UI is being drawn, or null for all other pictures. */
  private gameWindow: Size | null = null;
  /** The Screens that {@link stackOverlays} moved from where they stand in the scene. */
  private stacked: ReadonlySet<GameObject> = new Set();
  /** The loaded textures of effects, which a still picture needs at once. */
  /** The window that {@link stackOverlays} arranges overlays for. Null for the Resolution of each. */
  overlaySize: Readonly<Size> | null = null;
  private readonly particleTextures = new Map<string, Texture>();
  private readonly disposers: (() => void)[] = [];

  /**
   * @param root Entity the scene is built under.
   * @param ignoreSource Transform changes made with this source are not applied back, because
   *   they came from the entity (the gizmo moved it).
   * @param isHidden Whether the user hid the object, or something it is inside, in the Hierarchy.
   *   Such objects draw nothing in the scene view.
   * @param assets The meshes and materials of the project. Without it, there are only the built-in
   *   meshes.
   * @param drawsObjects False if something else draws the objects. There are only entities then, with
   *   what handles and outlines of the scene view need: cameras and the rectangles of UI.
   */
  constructor(
    private readonly root: Entity,
    private readonly ignoreSource: unknown,
    private readonly isHidden: (object: GameObject) => boolean = () => false,
    private readonly assets?: SceneAssets,
    private readonly drawsObjects = true,
  ) {
    if (!assets) return;
    this.disposers.push(
      assets.events.on('sprite-changed', (path) => {
        for (const [object, entity] of this.entities) {
          if (object.getComponent(SpriteComponent)?.asset === path)
            this.applySprite(object, entity);
          if (object.getComponentByType('element')?.getProperty('image') === path)
            this.applyElement(object, entity);
        }
      }),
      assets.events.on('geometry-changed', (path) => {
        for (const [object, entity, mesh] of this.meshes()) {
          if (mesh.mesh === path) this.applyMesh(object, entity, mesh);
        }
        for (const [object, entity] of this.entities) {
          const splat = object.getComponent(GSplatComponent);
          if (splat?.asset === path) this.applySplat(object, entity, splat);
        }
      }),
      assets.events.on('lightmap-changed', (path) => {
        if (this.scene?.settings.lightmap === path) this.loadLightmaps(path);
      }),
      assets.events.on('images-changed', () => {
        this.particleTextures.clear();
        for (const [object, entity] of this.entities) {
          if (entity.light) void this.loadCookie(object, true);
          if (entity.element) this.applyElement(object, entity);
          if (object.getComponent(ParticleSystemComponent)?.getProperty('colorMap'))
            this.applyParticles(object, entity);
        }
      }),
      assets.events.on('materials-changed', () => {
        for (const [, entity, mesh] of this.meshes()) this.applyMaterials(entity, mesh);
      }),
    );
  }

  setShadows(enabled: boolean): void {
    this.shadows = enabled;
    for (const [object, entity] of this.entities) {
      if (entity.light)
        entity.light.castShadows =
          enabled && !!object.getComponent(LightComponent)?.getProperty('castShadows');
      if (entity.gsplat)
        entity.gsplat.castShadows =
          enabled && !!object.getComponent(GSplatComponent)?.getProperty('castShadows');
    }
  }

  /** Update drawables when objects or their ancestors were hidden or shown. */
  refreshVisibility(): void {
    const isOn = (
      object: GameObject,
      component: { enabled: boolean; allProperties(): object } | undefined,
    ): boolean => !!component?.enabled && !this.isLeftOut(object, component);
    for (const [object, entity] of this.entities) {
      if (entity.render) entity.render.enabled = this.isDrawn(object);
      if (entity.element) {
        // No camera of the game draws what covers the window.
        const isCovering = this.gameLayers && !this.gameWindow && isInOverlay(object);
        entity.element.enabled = isOn(object, object.getComponentByType('element')) && !isCovering;
      }
      if (entity.sprite) entity.sprite.enabled = isOn(object, object.getComponent(SpriteComponent));
      if (entity.particlesystem) {
        const source = object.getComponent(ParticleSystemComponent);
        // The game does not show an effect that waits for a script to start it.
        const waits = this.gameLayers !== null && !source?.getProperty('autoplay');
        entity.particlesystem.enabled = isOn(object, source) && !waits;
      }
      if (entity.gsplat) entity.gsplat.enabled = isOn(object, object.getComponent(GSplatComponent));
      if (entity.light) entity.light.enabled = isOn(object, object.getComponent(LightComponent));
    }
  }

  /**
   * Calls `draw` with the objects as the game shows them to a camera of these layers: with their
   * materials and shadows, also those hidden in the scene view, and with the effects that start by
   * themselves as they are a moment after the start.
   * @param window If given, the overlay UI covers a window of this size, as `overlayUi` draws it.
   *   Otherwise it is not there.
   */
  drawAsGame(layers: ReadonlySet<string>, draw: () => void, window: Size | null = null): void {
    const { renderStyle, shadows, plainMaterials, materialOverride } = this;
    const stills: Entity[] = [];
    this.gameLayers = layers;
    this.gameWindow = window;
    this.setWireframe(false);
    this.setShadows(true);
    this.setPlainMaterials(false);
    this.setMaterialOverride(null);
    this.refreshVisibility();
    try {
      for (const [object, entity] of this.entities) {
        if (!entity.particlesystem && this.addStillParticles(object, entity)) stills.push(entity);
      }
      if (window) this.coverWindow(window, draw);
      else draw();
    } finally {
      for (const entity of stills) entity.removeComponent('particlesystem');
      this.gameLayers = null;
      this.gameWindow = null;
      this.setWireframe(renderStyle === RENDERSTYLE_WIREFRAME);
      this.setShadows(shadows);
      this.setPlainMaterials(plainMaterials);
      this.setMaterialOverride(materialOverride);
      this.refreshVisibility();
    }
  }

  /** The size of what a piece of UI is in, which its anchors count from. Null for what is not in a Screen. */
  sizeAround(object: GameObject): Size | null {
    const element = this.entities.get(object)?.element;
    const screen = element?.screen?.screen;
    if (!screen) return null;
    const parent = object.parent && this.entities.get(object.parent)?.element;
    if (!parent) return { width: screen.resolution.x, height: screen.resolution.y };
    return { width: parent.calculatedWidth, height: parent.calculatedHeight };
  }

  /**
   * How large an Element and what it is in are now. Null for one that is not in a Screen, and for one in
   * a Layout Group, which places it whatever its anchor is.
   */
  placeOf(object: GameObject): UiPlace | null {
    const entity = this.entities.get(object);
    const around = this.sizeAround(object);
    if (!entity?.element || !around || layoutAround(entity)) return null;
    const { calculatedWidth, calculatedHeight } = entity.element;
    return { size: [calculatedWidth, calculatedHeight], around: [around.width, around.height] };
  }

  /** Whether the game shows UI that covers the window. */
  hasOverlays(): boolean {
    return !this.overlays().next().done;
  }

  /** The Screens that cover the window in the game. In the scene view they stand in the world. */
  private *overlays(): Generator<[ScreenComponent, UiSettings['screen']]> {
    for (const [object, { screen }] of this.entities) {
      if (!screen || !object.enabledInHierarchy) continue;
      const data = object.getComponentByType('screen')?.allProperties() as
        Partial<UiSettings['screen']> | undefined;
      if (data?.space === 'overlay') yield [screen, data as UiSettings['screen']];
    }
  }

  /**
   * Puts the Screens that cover the window on top of each other, as in the game: in the middle of the
   * world, from the front and all equally high, for a window of {@link overlaySize}. Call it again before each frame that shows them, as they
   * can change.
   * @param isOn False puts them back where they stand in the scene.
   */
  stackOverlays(isOn: boolean): void {
    if (!isOn && this.stacked.size === 0) return;
    const before = this.stacked;
    const stacked = new Set<GameObject>();
    const { overlaySize } = this;
    /** How high a window with the size of STACKED_HEIGHT is, so that others are larger or smaller. */
    let usualHeight: number | null = null;
    for (const [object, entity] of isOn ? this.entities : []) {
      const data = object.getComponentByType('screen')?.allProperties() as
        UiSettings['screen'] | undefined;
      if (!entity.screen || data?.space !== 'overlay') continue;
      stacked.add(object);
      const { resolution, scaleBlend } = data;
      if (overlaySize) {
        usualHeight ??= resolution[1];
        const scale = overlayScale(overlaySize, resolution, scaleBlend);
        setResolution(entity.screen, overlaySize.width / scale, overlaySize.height / scale);
        placeInWorld(entity, (STACKED_HEIGHT / usualHeight) * scale);
      } else {
        setResolution(entity.screen, ...resolution);
        placeInWorld(entity, STACKED_HEIGHT / resolution[1]);
      }
    }
    this.stacked = stacked;
    for (const object of before) {
      const entity = this.entities.get(object);
      if (!entity || stacked.has(object)) continue;
      applyTransform(entity, object.transform);
      const resolution = object.getComponentByType('screen')?.getProperty('resolution');
      if (entity.screen && resolution)
        setResolution(entity.screen, ...(resolution as [number, number]));
    }
  }

  private coverWindow({ width, height }: Size, draw: () => void): void {
    const overlays = [...this.overlays()];
    const before = overlays.map(([{ resolution }]) => resolution.clone());
    try {
      for (const [screen, { resolution, scaleBlend }] of overlays) {
        screen.screenSpace = true;
        screen.scaleMode = SCALEMODE_BLEND;
        screen.scaleBlend = scaleBlend;
        // The engine takes the size of the canvas. The last setter applies the one that is here.
        screen.resolution.set(width, height);
        screen.referenceResolution = new Vec2(...resolution);
      }
      if (overlays[0]) this.settleLayouts(overlays[0][0].system.app);
      draw();
    } finally {
      overlays.forEach(([screen], i) => {
        screen.screenSpace = false;
        screen.scaleMode = SCALEMODE_NONE;
        screen.resolution = before[i]!;
      });
      if (overlays[0]) this.settleLayouts(overlays[0][0].system.app);
    }
  }

  /** Arranges the children of Layout Groups now, which the engine otherwise does with the next frame. */
  private settleLayouts(app: AppBase): void {
    this.root.syncHierarchy();
    const { layoutgroup } = app.systems as unknown as {
      layoutgroup?: { _onPostUpdate(): void };
    };
    layoutgroup?._onPostUpdate();
  }

  /** Gives an entity the particles of one moment, for a picture. Returns whether it did. */
  private addStillParticles(object: GameObject, entity: Entity): boolean {
    const source = object.getComponent(ParticleSystemComponent);
    if (!source?.enabled || !source.getProperty('autoplay') || this.isLeftOut(object, source))
      return false;
    const path = source.getProperty('colorMap');
    entity.addComponent('particlesystem', {
      ...particleOptions(source.allProperties(), path ? this.particleTexture(path) : null),
      enabled: true,
      autoPlay: true,
    });
    const system = entity.particlesystem;
    const emitter = system?.emitter;
    if (system && emitter) {
      // The same particles in every picture, not others each time it is drawn.
      emitter.seed = 0.5;
      emitter.material?.setParameter('seed', 0.5);
      emitter.prewarm(system.loop ? system.lifetime : system.lifetime / 2);
      emitter.finishFrame();
    }
    return true;
  }

  /** A texture of a still effect if it has loaded, else null and it starts loading. */
  private particleTexture(path: string): Texture | null {
    const texture = this.particleTextures.get(path);
    if (texture) return texture;
    void this.assets?.texture(path).then(
      (loaded) => {
        if (loaded) this.particleTextures.set(path, loaded);
      },
      (error: unknown) => console.warn(error),
    );
    return null;
  }

  /** Whether a component of an object is left out of what is drawn now. */
  private isLeftOut(object: GameObject, component: { allProperties(): object }): boolean {
    const layers = this.gameLayers;
    if (!layers) return this.isHidden(object);
    // What the user hid is in the game, for the cameras that draw its layers.
    const { layers: own } = component.allProperties() as { layers?: string[] };
    return own !== undefined && !own.some((name) => layers.has(name));
  }

  /**
   * Builds another scene.
   * @param around The size of a Screen that all of it is in, for a scene that is only a part of some UI:
   *   the anchors of Elements count from it. Null for none.
   */
  setScene(scene: Scene, loadBaked = true, around: Size | null = null): void {
    this.maps = null;
    this.lightmapRequest++;
    this.materialPreview = null;
    this.unsubscribe?.();
    for (const child of [...this.root.children]) (child as Entity).destroy();
    this.entities.clear();
    this.objects.clear();
    if (this.root.screen) this.root.removeComponent('screen');
    if (around) {
      const resolution = [around.width, around.height];
      addScreen(this.root, { space: 'world', resolution });
    }

    this.scene = scene;
    for (const object of scene.roots) this.build(object, this.root);
    if (loadBaked) this.loadLightmaps(scene.settings.lightmap);
    this.unsubscribe = scene.events.on('change', (change) => this.apply(change));
  }

  private loadLightmaps(path: string | null): void {
    const request = ++this.lightmapRequest;
    const show = (file: LightmapFile | null): void => {
      if (request !== this.lightmapRequest) return;
      this.maps = file;
      for (const [object, entity, mesh] of this.meshes()) {
        if (entity.render && mesh.getProperty('lightmapped'))
          applyLightmap(entity.render, file, object.id, mesh.mesh);
      }
    };
    if (this.maps) show(null);
    if (path) void this.assets?.lightmaps(path).then(show, (error: unknown) => console.warn(error));
  }

  dispose(): void {
    this.lightmapRequest++;
    for (const entity of this.entities.values()) {
      if (entity.particlesystem) entity.removeComponent('particlesystem');
      if (entity.sprite) entity.removeComponent('sprite');
    }
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const dispose of this.disposers) dispose();
  }

  /** Draws every mesh with the engine's plain grey material instead of its own, also later ones. */
  setPlainMaterials(plain: boolean): void {
    if (this.plainMaterials === plain) return;
    this.plainMaterials = plain;
    for (const [, entity, mesh] of this.meshes()) this.applyMaterials(entity, mesh);
  }

  /** Draws every mesh with one material instead of its own, also later ones. Null to stop. */
  setMaterialOverride(material: Material | null): void {
    if (this.materialOverride === material) return;
    this.materialOverride = material;
    for (const [, entity, mesh] of this.meshes()) this.applyMaterials(entity, mesh);
  }

  /** Draws the meshes of the scene as their edges only, also those added later. */
  setWireframe(wireframe: boolean): void {
    this.renderStyle = wireframe ? RENDERSTYLE_WIREFRAME : RENDERSTYLE_SOLID;
    for (const entity of this.entities.values()) {
      if (entity.render) entity.render.renderStyle = this.renderStyle;
    }
  }

  /**
   * Calls `draw` with wireframe meshes filled in, so picking hits their faces and not just the
   * edges. Changing the render style back and forth instead would rebuild the edges every time.
   */
  drawFilled(draw: () => void): void {
    const meshes = new Set<Mesh>();
    if (this.renderStyle === RENDERSTYLE_WIREFRAME) {
      for (const entity of this.entities.values()) {
        for (const { mesh } of entity.render?.meshInstances ?? []) if (mesh) meshes.add(mesh);
      }
    }
    // What a mesh draws as its wireframe is swapped for its triangles meanwhile.
    const edges = [...meshes].map((mesh) => ({
      mesh,
      primitive: mesh.primitive[RENDERSTYLE_WIREFRAME]!,
      indexBuffer: mesh.indexBuffer[RENDERSTYLE_WIREFRAME]!,
    }));
    for (const { mesh } of edges) {
      mesh.primitive[RENDERSTYLE_WIREFRAME] = mesh.primitive[RENDERSTYLE_SOLID]!;
      mesh.indexBuffer[RENDERSTYLE_WIREFRAME] = mesh.indexBuffer[RENDERSTYLE_SOLID]!;
    }
    try {
      draw();
    } finally {
      for (const { mesh, primitive, indexBuffer } of edges) {
        mesh.primitive[RENDERSTYLE_WIREFRAME] = primitive;
        mesh.indexBuffer[RENDERSTYLE_WIREFRAME] = indexBuffer;
      }
    }
  }

  entityFor(object: GameObject): Entity | undefined {
    return this.entities.get(object);
  }

  /** Moves the entity of an object without changing the object. The numbers are those of a `LivePlace`. */
  place(object: GameObject, [px, py, pz, rx, ry, rz, rw, sx, sy, sz]: readonly number[]): void {
    const entity = this.entities.get(object);
    // UI is where its anchors and layouts put it.
    if (!entity || entity.element) return;
    entity.setLocalPosition(px!, py!, pz!);
    entity.setLocalRotation(rx!, ry!, rz!, rw!);
    entity.setLocalScale(sx!, sy!, sz!);
  }

  /**
   * The objects that have an enabled Camera component, are enabled and are not hidden, with their
   * entities.
   */
  *cameras(): Generator<[GameObject, Entity]> {
    for (const [object, entity] of this.entities) {
      const isOn = object.enabledInHierarchy && object.getComponent(CameraComponent)?.enabled;
      if (entity.camera && isOn && !this.isHidden(object)) yield [object, entity];
    }
  }

  /**
   * The objects that have icons in the view, are enabled and are not hidden, with their entities
   * and the icons and labels they have.
   */
  *icons(shows: (kind: IconKind) => boolean): Generator<[GameObject, Entity, IconMark[]]> {
    for (const [object, entity] of this.entities) {
      const marks = marksOf(object, shows);
      if (marks.length === 0 || !object.enabledInHierarchy || this.isHidden(object)) continue;
      yield [object, entity, marks];
    }
  }

  /**
   * The colliders of the selected objects and, with `withChildren`, of everything inside them,
   * however deep, and whether their object is selected itself. Those come last, to be drawn over the
   * others. An undefined collider denotes the character's implicit capsule.
   */
  *colliders(
    selection: readonly GameObject[],
    withChildren: boolean,
  ): Generator<[Entity, ColliderComponent | undefined, boolean]> {
    const selected = new Set(selection);
    const inside = new Set<GameObject>();
    for (const root of withChildren ? selected : []) {
      for (const object of root.walk()) if (!selected.has(object)) inside.add(object);
    }
    for (const object of [...inside, ...selected]) {
      const collider = object.getComponent(ColliderComponent);
      if (!(collider ?? object.getComponent(CharacterControllerComponent))?.enabled) continue;
      const entity = this.entityFor(object);
      if (!entity || !object.enabledInHierarchy || this.isHidden(object)) continue;
      yield [entity, collider, selected.has(object)];
    }
  }

  /**
   * The shape an object's particle system emits from, with its entity, or null if it has none
   * that is enabled and shown.
   */
  emitterOf(
    object: GameObject,
  ): { entity: Entity; shape: EmitterShape; localSpace: boolean } | null {
    const entity = this.entities.get(object);
    const source = object.getComponent(ParticleSystemComponent);
    if (!entity || !source?.enabled || !object.enabledInHierarchy || this.isHidden(object))
      return null;
    const shape: EmitterShape = {
      shape: source.getProperty('emitterShape') === 'box' ? 'box' : 'sphere',
      radius: source.getProperty('emitterRadius'),
      extents: source.getProperty('emitterExtents'),
    };
    return { entity, shape, localSpace: source.getProperty('localSpace') };
  }

  /** The objects whose meshes are drawn in the scene view, with their entities. */
  *drawnMeshes(): Generator<[GameObject, Entity]> {
    for (const [object, entity] of this.entities) {
      if (entity.render?.enabled && object.enabledInHierarchy) yield [object, entity];
    }
  }

  /** The objects whose UI Elements are drawn in the scene view, with their entities. */
  *elements(): Generator<[GameObject, Entity]> {
    for (const [object, entity] of this.entities) {
      if (entity.element?.enabled && object.enabledInHierarchy) yield [object, entity];
    }
  }

  /** The GameObject a picked node belongs to, walking up from mesh nodes if needed. */
  objectFor(node: GraphNode | null): GameObject | undefined {
    for (let n: GraphNode | null = node; n; n = n.parent) {
      const object = this.objects.get(n);
      if (object) return object;
    }
    return undefined;
  }

  /** One render mesh instance per material slot, in the same order as the Inspector. */
  materialSlot(hit: MeshInstance): MaterialSlot | null {
    const object = this.objectFor(hit.node);
    if (!object?.enabledInHierarchy) return null;
    const render = this.entities.get(object)?.render;
    const mesh = object.getComponent(MeshRendererComponent);
    if (!render?.enabled || !mesh || !hit.visible) return null;
    const slot = render.meshInstances.indexOf(hit);
    return slot < 0 ? null : { mesh, slot };
  }

  /** Redraw only the affected renderers, always restoring from the current component values. */
  previewMaterial(next: (MaterialSlot & { path: string }) | null): void {
    const previous = this.materialPreview;
    if (
      previous?.mesh === next?.mesh &&
      previous?.slot === next?.slot &&
      previous?.path === next?.path
    )
      return;
    this.materialPreview = next;
    for (const mesh of new Set([previous?.mesh, next?.mesh])) {
      if (!mesh?.gameObject) continue;
      const entity = this.entities.get(mesh.gameObject);
      if (entity) this.applyMaterials(entity, mesh);
    }
  }

  private apply(change: SceneChange): void {
    // Bones are found by name in the hierarchy, so any of these can be about one.
    if (change.kind.startsWith('object-')) this.areSkinsOutdated = true;
    switch (change.kind) {
      case 'settings-changed':
        if (change.oldValue.lightmap !== change.newValue.lightmap)
          this.loadLightmaps(change.newValue.lightmap);
        break;
      case 'object-added': {
        const parent = change.object.parent ? this.entities.get(change.object.parent) : this.root;
        if (parent) this.build(change.object, parent, this.scene?.siblingIndex(change.object));
        break;
      }
      case 'object-removed': {
        const entity = this.entities.get(change.object);
        for (const node of change.object.walk()) {
          const e = this.entities.get(node);
          if (e) this.objects.delete(e);
          this.entities.delete(node);
        }
        entity?.destroy();
        break;
      }
      case 'object-moved': {
        const entity = this.entities.get(change.object);
        const parent = change.newParent ? this.entities.get(change.newParent) : this.root;
        if (!entity || !parent) break;
        entity.reparent(parent, this.scene?.siblingIndex(change.object) ?? -1);
        this.applyPlace(change.object, entity);
        if (entity.element && change.oldParent?.hasComponent('layout-group'))
          this.applyElement(change.object, entity);
        if (change.oldParent !== change.newParent) this.refreshVisibility();
        break;
      }
      case 'object-renamed': {
        const entity = this.entities.get(change.object);
        if (entity) entity.name = change.object.name;
        break;
      }
      case 'object-enabled-changed': {
        // The engine turns the children off with it, as the game does.
        const entity = this.entities.get(change.object);
        if (entity) entity.enabled = change.object.enabled;
        break;
      }
      case 'component-added':
      case 'component-removed':
      case 'component-changed': {
        const entity = this.entities.get(change.object);
        if (!entity) break;
        if (change.component instanceof TransformComponent) {
          if (change.kind === 'component-changed' && change.source === this.ignoreSource) break;
          this.applyPlace(change.object, entity);
        } else if (change.component instanceof MeshRendererComponent) {
          this.applyMesh(
            change.object,
            entity,
            change.kind === 'component-removed' ? null : change.component,
          );
        } else if (change.component instanceof LightComponent) {
          this.applyLight(change.object, entity);
        } else if (change.component instanceof ParticleSystemComponent) {
          // The shape's handles resize the running effect, which would restart on every move.
          if (change.kind === 'component-changed' && change.source === this.ignoreSource)
            resizeEmitterShape(entity, change.component);
          else this.applyParticles(change.object, entity);
        } else if (change.component instanceof SpriteComponent) {
          this.applySprite(change.object, entity);
        } else if (change.component instanceof WorldUiComponent) {
          if (change.component.type === 'screen') this.applyScreen(change.object, entity);
          if (change.component.type === 'element') {
            // The rect gizmo and the arrows of the anchor place the entity themselves. Rebuilding
            // its Element would reload its image on every move of the pointer.
            if (change.kind === 'component-changed' && change.source === this.ignoreSource)
              resizeElement(entity, change.component.allProperties());
            else this.applyElement(change.object, entity);
          }
          if (change.component.type === 'layout-group') this.applyLayout(change.object, entity);
        } else if (change.component instanceof GSplatComponent) {
          this.applySplat(change.object, entity, change.object.getComponent(GSplatComponent));
        } else if (change.component instanceof CameraComponent) {
          applyCamera(entity, change.kind === 'component-removed' ? null : change.component);
        }
        break;
      }
    }
  }

  /** Puts an entity that is already there where its object is now. */
  private applyPlace(object: GameObject, entity: Entity): void {
    applyTransform(entity, object.transform);
    const source = object.getComponentByType('element');
    if (!entity.element || !source) return;
    // That also moved it on axes where its margins or a Layout Group place it.
    applyMargins(entity.element, source.allProperties());
    const layout = layoutAround(entity);
    if (layout) entity.element.system.app.systems.layoutgroup!.scheduleReflow(layout);
  }

  private build(object: GameObject, parent: Entity, index?: number): void {
    const entity = new Entity(object.name);
    this.entities.set(object, entity);
    this.objects.set(entity, object);
    entity.enabled = object.enabled;
    applyTransform(entity, object.transform);
    this.applyMesh(object, entity, object.getComponent(MeshRendererComponent) ?? null);
    this.applySplat(object, entity, object.getComponent(GSplatComponent));
    this.applyLight(object, entity);
    applyCamera(entity, object.getComponent(CameraComponent) ?? null);
    if (index !== undefined && index >= 0) parent.insertChild(entity, index);
    else parent.addChild(entity);
    this.applyParticles(object, entity);
    this.applySprite(object, entity);
    this.applyScreen(object, entity);
    this.applyElement(object, entity);
    for (const child of object.children) this.build(child, entity);
    this.applyLayout(object, entity);
  }

  /**
   * Simulates the particle systems of these objects only: the others have none, so they draw
   * nothing. Those that stay live run on. Null simulates all of them, which is how it starts.
   */
  setLiveParticles(objects: ReadonlySet<GameObject> | null): void {
    const previous = this.liveParticles;
    this.liveParticles = objects;
    // Another choice of effects starts them all over, playing as their components say.
    const changed = !haveSameEffects(previous, objects);
    const restarts =
      changed && (this.particleTransport !== 'playing' || this.particleLoop !== null);
    if (changed) {
      this.particleTransport = 'playing';
      this.particleLoop = null;
    }
    for (const [object, entity] of this.entities) {
      const wasLive = previous?.has(object) ?? true;
      if (wasLive !== this.isLive(object) || (restarts && this.isLive(object)))
        this.applyParticles(object, entity);
    }
  }

  private isLive(object: GameObject): boolean {
    return this.liveParticles?.has(object) ?? true;
  }

  /** How the live effects are playing, or null if there are none to play. */
  particleStatus(): ParticleStatus | null {
    if (!this.drawsObjects) return null;
    const effects = [...this.liveEffects()];
    if (effects.length === 0) return null;
    return {
      names: effects.map(([object]) => object.name),
      transport: this.particleTransport,
      loop: this.particleLoop ?? effects.every(([, , source]) => source.getProperty('loop')),
      finished:
        this.particleTransport === 'playing' &&
        effects.every(([, entity]) => isFinished(entity.particlesystem)),
    };
  }

  /** Whether live effects are playing now, so that the view changes by itself. */
  areParticlesMoving(): boolean {
    const status = this.particleStatus();
    return status?.transport === 'playing' && !status.finished;
  }

  /** Resumes paused effects and starts stopped or finished ones from the beginning. */
  playParticles(): void {
    const previous = this.particleTransport;
    this.particleTransport = 'playing';
    for (const [object, entity] of this.liveEffects()) {
      const system = entity.particlesystem;
      if (previous === 'stopped') this.applyParticles(object, entity);
      else if (system && isFinished(system)) replay(system);
      else system?.unpause();
    }
  }

  /** Freezes the effects as they are. */
  pauseParticles(): void {
    if (this.particleTransport !== 'playing') return;
    this.particleTransport = 'paused';
    for (const [, entity] of this.liveEffects()) entity.particlesystem?.pause();
  }

  /** Removes the particles; playing again starts from the beginning. */
  stopParticles(): void {
    this.particleTransport = 'stopped';
    for (const [object, entity] of this.liveEffects()) this.applyParticles(object, entity);
  }

  /** Repeats the live effects or plays them once, whatever their components say. */
  setParticleLoop(loop: boolean): void {
    this.particleLoop = loop;
    for (const [, entity] of this.liveEffects()) {
      const system = entity.particlesystem;
      if (!system) continue;
      const wasFinished = isFinished(system);
      system.loop = loop;
      // A finished effect is hidden, so it has to start over to repeat.
      if (loop && wasFinished) {
        replay(system);
        if (this.particleTransport === 'paused') system.pause();
      }
    }
  }

  restartParticles(objects: readonly GameObject[]): void {
    const wasStopped = this.particleTransport === 'stopped';
    this.particleTransport = 'playing';
    for (const object of objects) {
      const entity = this.entities.get(object);
      if (!entity) continue;
      if (wasStopped) this.applyParticles(object, entity);
      else if (entity.particlesystem?.enabled && entity.enabled) replay(entity.particlesystem);
    }
  }

  /** The live objects whose particle systems are enabled and shown. */
  private *liveEffects(): Generator<[GameObject, Entity, ParticleSystemComponent]> {
    for (const object of this.liveParticles ?? this.entities.keys()) {
      const entity = this.entities.get(object);
      const source = object.getComponent(ParticleSystemComponent);
      if (entity && source?.enabled && object.enabledInHierarchy && !this.isHidden(object))
        yield [object, entity, source];
    }
  }

  /** Recreate only the edited emitter. This releases its old GPU buffers and paired graphs.
   * Ordinary transform changes leave the simulation running, including world-space trails. */
  private applyParticles(object: GameObject, entity: Entity): void {
    if (!this.drawsObjects) return;
    const elapsed = entity.particlesystem?.emitter?.simTimeTotal;
    if (entity.particlesystem) entity.removeComponent('particlesystem');
    const source = object.getComponent(ParticleSystemComponent);
    if (!source || !this.isLive(object) || this.particleTransport === 'stopped') return;
    const data = source.allProperties();
    if (this.particleLoop !== null) data['loop'] = this.particleLoop;
    entity.addComponent('particlesystem', {
      ...particleOptions(data),
      enabled: source.enabled && !this.isHidden(object),
      autoPlay: true,
    });
    const system = entity.particlesystem;
    if (system && this.particleTransport === 'paused') {
      system.pause();
      // An edit while paused shows the effect as far along as it was.
      const { emitter } = system;
      if (emitter && elapsed) {
        emitter.prewarm(Math.min(elapsed, system.lifetime));
        emitter.finishFrame();
      }
    }
    const path = source.getProperty('colorMap');
    if (system && path && this.assets) {
      void this.assets.texture(path).then(
        (texture) => {
          // A late texture must never change a replacement emitter or a closed scene.
          if (texture && entity.particlesystem === system) system.colorMap = texture;
        },
        (error: unknown) => console.warn(error),
      );
    }
  }

  private applyLayout(object: GameObject, entity: Entity): void {
    const layout = object.getComponentByType('layout-group');
    if (entity.layoutgroup) {
      entity.removeComponent('layoutgroup');
      // Reflow overwrites child anchors, dimensions and positions on the preview entities.
      if (!layout?.enabled) {
        for (const child of object.children) {
          const target = this.entities.get(child);
          if (target?.element) this.applyElement(child, target);
        }
      }
    }
    if (layout?.enabled) addLayoutGroup(entity, layout.allProperties());
  }

  private applyScreen(object: GameObject, entity: Entity): void {
    const source = object.getComponentByType('screen');
    if (!source) {
      if (entity.screen) entity.removeComponent('screen');
      return;
    }
    const data = source.allProperties();
    if (!entity.screen) {
      // Also one that covers the window in the game stands in the world here, where it can be edited.
      addScreen(entity, { ...data, space: 'world' });
      return;
    }
    // Changed in place: a new Screen would rebuild all Elements below it, on each move of a drag.
    entity.screen.enabled = source.enabled;
    // While it is shown for a window of another size, that is set before the next frame.
    if (!this.overlaySize || !this.stacked.has(object))
      entity.screen.resolution = new Vec2(...(data['resolution'] as [number, number]));
    entity.screen.priority = data['priority'] as number;
  }

  private applyElement(object: GameObject, entity: Entity): void {
    if (entity.element) {
      entity.removeComponent('element');
      applyTransform(entity, object.transform);
    }
    const source = object.getComponentByType('element');
    if (!source) return;
    const data = source.allProperties();
    const element = addElement(entity, {
      ...data,
      enabled: source.enabled && !this.isHidden(object),
    });
    if (this.uiOpacity < 1 && element.opacity !== null) element.opacity *= this.uiOpacity;
    const path = elementFile(data);
    if (!path || !this.assets) return;
    void this.assets
      .elementAsset(path)
      .then((asset) => {
        if (entity.element === element) bindElementAsset(element, data, asset);
      })
      .catch((error: unknown) => console.warn(path, error));
  }

  private applySprite(object: GameObject, entity: Entity): void {
    if (entity.sprite) entity.removeComponent('sprite');
    const source = object.getComponent(SpriteComponent);
    const asset = source?.asset && this.assets?.spriteAsset(source.asset);
    if (!source || !asset) return;
    entity.addComponent('sprite', {
      ...spriteOptions(source.allProperties(), asset),
      enabled: source.enabled && !this.isHidden(object),
    });
  }

  private applyLight(object: GameObject, entity: Entity): void {
    if (!this.drawsObjects) return;
    const light = object.getComponent(LightComponent);
    if (!light) {
      if (entity.light) entity.removeComponent('light');
      return;
    }
    const options = lightOptions(light.allProperties());
    options.castShadows &&= this.shadows;
    if (!entity.light) entity.addComponent('light', options);
    else Object.assign(entity.light, options);
    entity.light!.enabled = light.enabled && !this.isHidden(object);
    void this.loadCookie(object);
  }

  /** A bake can await any images the scene view is already loading. */
  loadCookie(object: GameObject, refresh = false): Promise<void> {
    const { assets } = this;
    const target = this.entities.get(object)?.light;
    const source = object.getComponent(LightComponent);
    if (!target || !source || !assets) return Promise.resolve();
    return applyCookie(target, source.allProperties(), (path) => assets.texture(path), refresh);
  }

  /** Whether the object's mesh is drawn: its Mesh Renderer is on and the user did not hide it. */
  private isDrawn(object: GameObject): boolean {
    const mesh = object.getComponent(MeshRendererComponent);
    return !!mesh?.enabled && !this.isLeftOut(object, mesh);
  }

  private applyMesh(object: GameObject, entity: Entity, mesh: MeshRendererComponent | null): void {
    if (!this.drawsObjects) return;
    const shape = mesh && this.shapeOf(mesh);
    if (this.shapes.get(entity) !== shape && entity.render) {
      entity.removeComponent('render');
      this.shapes.delete(entity);
    }
    if (!mesh || !shape) return;
    if (!entity.render) {
      const isBuiltin = typeof shape === 'string';
      entity.addComponent('render', isBuiltin ? { type: shape } : { asset: shape.id });
      this.shapes.set(entity, shape);
    }
    const render = entity.render!;
    render.castShadows = mesh.getProperty('castShadows');
    render.receiveShadows = mesh.getProperty('receiveShadows');
    if (this.maps)
      applyLightmap(
        render,
        mesh.getProperty('lightmapped') ? this.maps : null,
        object.id,
        mesh.mesh,
      );
    render.renderStyle = this.renderStyle;
    this.applyMaterials(entity, mesh);
    const { bounds } = mesh;
    render.customAabb =
      bounds && new BoundingBox(new Vec3(...bounds.center), new Vec3(...bounds.halfExtents));
    render.enabled = this.isDrawn(object);
    this.areSkinsOutdated = true;
  }

  /** The name of a shape of the engine, or a mesh of the project. Null if it is not there (yet). */
  private shapeOf({ mesh }: MeshRendererComponent): BuiltinPrimitive | Asset | null {
    return findBuiltinMesh(mesh)?.primitive ?? this.assets?.geometryAsset(mesh) ?? null;
  }

  private applySplat(object: GameObject, entity: Entity, splat?: GSplatComponent): void {
    const asset = splat?.asset ? this.assets?.geometryAsset(splat.asset) : null;
    if (!splat || asset?.type !== 'gsplat') {
      if (entity.gsplat) entity.removeComponent('gsplat');
      return;
    }
    const enabled = splat.enabled && !this.isHidden(object);
    const castShadows = this.shadows && splat.getProperty('castShadows');
    if (!entity.gsplat) entity.addComponent('gsplat', { asset, enabled, castShadows });
    else {
      entity.gsplat.asset = asset;
      entity.gsplat.castShadows = castShadows;
      entity.gsplat.enabled = enabled;
    }
  }

  private applyMaterials(entity: Entity, mesh: MeshRendererComponent): void {
    const { render } = entity;
    if (!render) return;
    const { defaultMaterial } = render.system as RenderComponentSystem;
    const preview = this.materialPreview;
    for (const [slot, instance] of render.meshInstances.entries()) {
      const override =
        preview?.mesh === mesh && preview.slot === slot
          ? this.assets?.material(preview.path)
          : null;
      const material =
        this.materialOverride ??
        (this.plainMaterials
          ? defaultMaterial
          : (override ?? this.assets?.material(mesh.materialAt(slot)) ?? defaultMaterial));
      if (instance.material !== material) instance.material = material;
    }
  }

  private *meshes(): Generator<[GameObject, Entity, MeshRendererComponent]> {
    for (const [object, entity] of this.entities) {
      const mesh = object.getComponent(MeshRendererComponent);
      if (mesh) yield [object, entity, mesh];
    }
  }

  /**
   * Connects skinned meshes with the entities of the objects that are their bones. Call it before
   * drawing: which objects those are can change when any object does.
   */
  updateSkins(): void {
    if (!this.areSkinsOutdated) return;
    this.areSkinsOutdated = false;
    const skinned: [RenderComponent, Entity | null][] = [];
    for (const [, entity, mesh] of this.meshes()) {
      const shape = this.shapes.get(entity);
      if (!entity.render || !(shape instanceof Asset)) continue;
      const bones = bonesOf(shape);
      if (bones.length === 0) continue;
      const chosen = mesh.rootBone === null ? undefined : this.scene?.findById(mesh.rootBone);
      const root = (chosen && this.entities.get(chosen)) ?? findSkeleton(entity, bones);
      skinned.push([entity.render, root]);
    }
    // All of them first: meshes with the same bones share them until none uses them.
    for (const [render] of skinned) render.rootBone = null;
    for (const [render, root] of skinned) render.rootBone = root;
  }
}

/** How high {@link SceneSync.stackOverlays} makes every Screen, which is as high as a new overlay is. */
const STACKED_HEIGHT = 7.2;

/** Puts an entity in the middle of the world, not turned and with this scale, whatever its parent has. */
function placeInWorld(entity: Entity, scale: number): void {
  const parent = entity.parent?.getWorldTransform() ?? Mat4.IDENTITY;
  const world = new Mat4().setTRS(Vec3.ZERO, Quat.IDENTITY, new Vec3(scale, scale, scale));
  const {
    position,
    rotation,
    scale: size,
  } = decompose(new Mat4().copy(parent).invert().mul(world));
  // Setting them has all that is in the Screen arranged again, so only if that is needed.
  const isThere =
    entity.getLocalPosition().equalsApprox(new Vec3(...position)) &&
    entity.getLocalEulerAngles().equalsApprox(new Vec3(...rotation)) &&
    entity.getLocalScale().equalsApprox(new Vec3(...size));
  if (isThere) return;
  entity.setLocalPosition(...position);
  entity.setLocalEulerAngles(...rotation);
  entity.setLocalScale(...size);
}

function applyTransform(entity: Entity, t: TransformComponent): void {
  entity.setLocalPosition(t.position[0], t.position[1], t.position[2]);
  entity.setLocalEulerAngles(t.rotation[0], t.rotation[1], t.rotation[2]);
  entity.setLocalScale(t.scale[0], t.scale[1], t.scale[2]);
}

/** Whether two choices of live objects play the effects of the same objects. */
function haveSameEffects(
  a: ReadonlySet<GameObject> | null,
  b: ReadonlySet<GameObject> | null,
): boolean {
  if (!a || !b) return a === b;
  const effects = (set: ReadonlySet<GameObject>): GameObject[] =>
    [...set].filter((object) => object.getComponent(ParticleSystemComponent));
  const before = effects(a);
  const after = effects(b);
  return before.length === after.length && after.every((object) => before.includes(object));
}

/** Whether an effect that does not repeat has run to its end. */
function isFinished(system: PcParticleSystem | undefined): boolean {
  const emitter = system?.emitter;
  return !!emitter && !emitter.loop && emitter.simTimeTotal > emitter.endTime;
}

function replay(system: PcParticleSystem): void {
  system.reset();
  system.play();
}

/** Sets the size of the shape of a running particle system. */
function resizeEmitterShape(entity: Entity, source: ParticleSystemComponent): void {
  const system = entity.particlesystem;
  if (!system) return;
  system.emitterRadius = source.getProperty('emitterRadius');
  system.emitterExtents = new Vec3(...(source.getProperty('emitterExtents') as Vec3Tuple));
}

/** Sets the size of a Screen, which has all that is in it arranged again, so only if it is another. */
function setResolution(screen: ScreenComponent, width: number, height: number): void {
  const { x, y } = screen.resolution;
  if (x !== width || y !== height) screen.resolution = new Vec2(width, height);
}

/** The Layout Group that places an entity, if there is one. */
function layoutAround({ parent }: Entity): LayoutGroupComponent | undefined {
  return parent instanceof Entity ? parent.layoutgroup : undefined;
}

/**
 * Sets the anchor and size of an existing Element. The size is its margins on stretched axes, else its
 * width and height.
 */
function resizeElement(entity: Entity, data: Record<string, unknown>): void {
  const element = entity.element;
  if (!element) return;
  const anchor = data['anchor'] as [number, number, number, number];
  const next = new Vec4(...anchor);
  if (!next.equals(element.anchor)) element.anchor = next;
  if (anchor[0] === anchor[2]) element.width = data['width'] as number;
  if (anchor[1] === anchor[3]) element.height = data['height'] as number;
  applyMargins(element, data);
}

/** Puts the edges of an Element where its margins say, on the axes that its anchors stretch. */
function applyMargins(element: ElementComponent, data: Record<string, unknown>): void {
  const anchor = data['anchor'] as number[];
  const [left, bottom, right, top] = data['margin'] as number[];
  if (anchor[0] !== anchor[2]) {
    element.left = left!;
    element.right = right!;
  }
  if (anchor[1] !== anchor[3]) {
    element.bottom = bottom!;
    element.top = top!;
  }
}

/**
 * Mirrors the camera settings on a PlayCanvas camera component. It stays disabled: the scene
 * view renders through the editor camera, and a scene camera must not draw over it.
 */
function applyCamera(entity: Entity, camera: CameraComponent | null): void {
  if (!camera) {
    if (entity.camera) entity.removeComponent('camera');
    return;
  }
  const settings = {
    fov: camera.fov,
    nearClip: camera.near,
    farClip: camera.far,
    projection:
      camera.projection === 'orthographic' ? PROJECTION_ORTHOGRAPHIC : PROJECTION_PERSPECTIVE,
    orthoHeight: camera.orthoHeight,
    clearColor: new Color(...(camera.clearColor as [number, number, number, number])),
    clearColorBuffer: camera.getProperty('clearColorBuffer'),
    clearDepthBuffer: camera.getProperty('clearDepthBuffer'),
    clearStencilBuffer: camera.getProperty('clearStencilBuffer'),
    rect: new Vec4(...(camera.rect as [number, number, number, number])),
    priority: camera.priority,
    frustumCulling: camera.getProperty('frustumCulling'),
  };
  if (entity.camera) Object.assign(entity.camera, settings);
  else entity.addComponent('camera', { ...settings, enabled: false });
}
