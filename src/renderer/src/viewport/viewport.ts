import {
  Application,
  BoundingBox,
  Color,
  Entity,
  FILLMODE_NONE,
  Gizmo,
  MeshInstance,
  Picker,
  RESOLUTION_AUTO,
  RotateGizmo,
  ScaleGizmo,
  TransformGizmo,
  TranslateGizmo,
  Vec3 as PcVec3,
  type Layer,
} from 'playcanvas';
import type { Editor, ToolMode } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { intersectGround } from './camera-math';
import { EditorCamera } from './editor-camera';
import { SceneSync } from './scene-sync';

/** Drag-and-drop data type for assets dragged from the Project panel. */
export const ASSET_DRAG_TYPE = 'application/x-easel-asset';

const CLICK_TOLERANCE_PX = 4;
const MAX_DROP_DISTANCE = 500;

/** The scene view: renders the open scene with PlayCanvas and handles picking and gizmos. */
export class Viewport {
  readonly canvas: HTMLCanvasElement;
  private readonly app: Application;
  private readonly sceneRoot: Entity;
  private readonly sync: SceneSync;
  private readonly editorCamera: EditorCamera;
  private readonly worldLayer: Layer;
  private readonly picker: Picker;
  private readonly gizmos: Record<ToolMode, TransformGizmo>;
  private readonly gridLines: { positions: PcVec3[]; colors: Color[] };
  private readonly resizeObserver: ResizeObserver;
  private readonly abort = new AbortController();
  private readonly disposers: (() => void)[] = [];
  private pressed: { pointerId: number; x: number; y: number } | null = null;
  private pickToken = 0;

  constructor(
    private readonly container: HTMLElement,
    private readonly editor: Editor,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'viewport-canvas';
    this.canvas.tabIndex = 0;
    container.appendChild(this.canvas);

    const app = new Application(this.canvas, {
      graphicsDeviceOptions: { antialias: true, alpha: false },
    });
    this.app = app;
    app.setCanvasFillMode(FILLMODE_NONE);
    app.setCanvasResolution(RESOLUTION_AUTO);
    app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio, 2);
    app.scene.ambientLight = new Color(0.35, 0.36, 0.4);

    const worldLayer = app.scene.layers.getLayerByName('World');
    if (!worldLayer) throw new Error('PlayCanvas World layer is missing');
    this.worldLayer = worldLayer;

    // Editor-only entities live outside the scene root, so they are never saved or picked.
    const camera = new Entity('Editor Camera');
    camera.addComponent('camera', {
      clearColor: new Color(0.19, 0.19, 0.2),
      fov: 60,
    });
    app.root.addChild(camera);

    const light = new Entity('Editor Light');
    light.addComponent('light', {
      type: 'directional',
      intensity: 1,
      color: new Color(1, 0.98, 0.94),
    });
    light.setEulerAngles(50, -30, 0);
    app.root.addChild(light);

    this.sceneRoot = new Entity('Scene');
    app.root.addChild(this.sceneRoot);

    this.editorCamera = new EditorCamera(camera, container);
    this.sync = new SceneSync(this.sceneRoot, this);
    this.picker = new Picker(app, 1, 1);
    this.gridLines = buildGrid(50);

    const gizmoLayer = Gizmo.createLayer(app);
    const cameraComponent = this.editorCamera.camera;
    this.gizmos = {
      translate: new TranslateGizmo(cameraComponent, gizmoLayer),
      rotate: new RotateGizmo(cameraComponent, gizmoLayer),
      scale: new ScaleGizmo(cameraComponent, gizmoLayer),
    };
    for (const gizmo of Object.values(this.gizmos)) {
      gizmo.on(TransformGizmo.EVENT_TRANSFORMMOVE, () => this.writeBackFromGizmo());
      gizmo.on(TransformGizmo.EVENT_TRANSFORMEND, () => this.writeBackFromGizmo());
    }

    app.on('update', (dt: number) => {
      this.editorCamera.update(dt);
      app.drawLines(this.gridLines.positions, this.gridLines.colors, true, this.worldLayer);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    this.listen();
    this.sync.setScene(editor.scene);
    app.start();
  }

  /** True while the camera is flying (right mouse held), so tool shortcuts should wait. */
  get isNavigating(): boolean {
    return this.editorCamera.isFlying;
  }

  dispose(): void {
    this.abort.abort();
    for (const dispose of this.disposers) dispose();
    this.resizeObserver.disconnect();
    this.editorCamera.dispose();
    this.sync.dispose();
    for (const gizmo of Object.values(this.gizmos)) gizmo.destroy();
    this.app.destroy();
    this.canvas.remove();
  }

  private listen(): void {
    const { editor } = this;
    this.disposers.push(
      editor.events.on('scene-replaced', (scene) => {
        this.detachGizmos();
        this.sync.setScene(scene);
        this.editorCamera.reset();
      }),
      editor.events.on('selection-changed', () => this.updateGizmo()),
      editor.events.on('tool-changed', () => this.updateGizmo()),
      editor.events.on('frame-requested', (object) => this.frame(object)),
    );

    const options = { signal: this.abort.signal };
    // Gizmos stop propagation of events that hit a handle, so these only see clicks elsewhere.
    this.container.addEventListener('pointerdown', (e) => this.onPointerDown(e), options);
    this.container.addEventListener('pointerup', (e) => this.onPointerUp(e), options);
    this.container.addEventListener('dragover', (e) => this.onDragOver(e), options);
    this.container.addEventListener('drop', (e) => this.onDrop(e), options);
  }

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.app.resizeCanvas(width, height);
  }

  // --- Selection by clicking meshes ------------------------------------------------------

  private onPointerDown(e: PointerEvent): void {
    this.canvas.focus();
    if (e.button !== 0 || e.altKey) return;
    this.pressed = { pointerId: e.pointerId, x: e.offsetX, y: e.offsetY };
  }

  private onPointerUp(e: PointerEvent): void {
    const pressed = this.pressed;
    this.pressed = null;
    if (!pressed || e.button !== 0 || e.pointerId !== pressed.pointerId) return;
    if (Math.hypot(e.offsetX - pressed.x, e.offsetY - pressed.y) > CLICK_TOLERANCE_PX) return;
    void this.pickAt(e.offsetX, e.offsetY);
  }

  /** Selects the GameObject whose mesh is under the point, or clears the selection. */
  private async pickAt(x: number, y: number): Promise<void> {
    const token = ++this.pickToken;
    const ratio = this.app.graphicsDevice.maxPixelRatio;
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * ratio));
    this.picker.resize(width, height);
    this.picker.prepare(this.editorCamera.camera, this.app.scene, [this.worldLayer]);
    const hits = await this.picker.getSelectionAsync(Math.floor(x * ratio), Math.floor(y * ratio));
    if (token !== this.pickToken) return; // a newer click won
    const mesh = hits.find((hit): hit is MeshInstance => hit instanceof MeshInstance);
    this.editor.select(this.sync.objectFor(mesh?.node ?? null) ?? null);
  }

  // --- Gizmos ----------------------------------------------------------------------------

  private updateGizmo(): void {
    this.detachGizmos();
    const selected = this.editor.selection;
    const entity = selected ? this.sync.entityFor(selected) : undefined;
    if (entity) this.gizmos[this.editor.tool].attach([entity]);
  }

  private detachGizmos(): void {
    for (const gizmo of Object.values(this.gizmos)) gizmo.detach();
  }

  /** Copies the gizmo-moved entity's local transform back into the scene model. */
  private writeBackFromGizmo(): void {
    const object = this.editor.selection;
    const entity = object ? this.sync.entityFor(object) : undefined;
    if (!object || !entity) return;
    const p = entity.getLocalPosition();
    const r = entity.getLocalEulerAngles();
    const s = entity.getLocalScale();
    object.transform.set(
      { position: [p.x, p.y, p.z], rotation: [r.x, r.y, r.z], scale: [s.x, s.y, s.z] },
      this, // SceneSync ignores changes from this source: the entity already has them.
    );
  }

  // --- Framing ---------------------------------------------------------------------------

  private frame(object: GameObject): void {
    const entity = this.sync.entityFor(object);
    if (!entity) return;
    let bounds: BoundingBox | null = null;
    for (const node of object.walk()) {
      for (const mesh of this.sync.entityFor(node)?.render?.meshInstances ?? []) {
        if (!bounds) {
          bounds = new BoundingBox();
          bounds.copy(mesh.aabb);
        } else bounds.add(mesh.aabb);
      }
    }
    if (bounds) {
      const c = bounds.center;
      this.editorCamera.frame([c.x, c.y, c.z], bounds.halfExtents.length());
    } else {
      const p = entity.getPosition();
      this.editorCamera.frame([p.x, p.y, p.z], 1);
    }
  }

  // --- Dropping assets from the Project panel --------------------------------------------

  private onDragOver(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes(ASSET_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }

  private onDrop(e: DragEvent): void {
    const ref = e.dataTransfer?.getData(ASSET_DRAG_TYPE);
    if (!ref) return;
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const worldPosition = this.groundPointAt(e.clientX - rect.left, e.clientY - rect.top);
    this.editor.createMesh(ref, { worldPosition });
    this.canvas.focus();
  }

  /** The point on the ground (y = 0) under the cursor, or the camera's pivot if there is none. */
  private groundPointAt(x: number, y: number): Vec3 {
    const camera = this.editorCamera.camera;
    const near = camera.screenToWorld(x, y, camera.nearClip);
    const far = camera.screenToWorld(x, y, camera.farClip);
    const direction = new PcVec3().sub2(far, near).normalize();
    const hit = intersectGround([near.x, near.y, near.z], [direction.x, direction.y, direction.z]);
    if (hit && Math.hypot(hit[0] - near.x, hit[1] - near.y, hit[2] - near.z) < MAX_DROP_DISTANCE) {
      return hit;
    }
    return this.editorCamera.pivot;
  }
}

/** Lines for a ground grid of 1-unit cells, with the X (red) and Z (blue) axes highlighted. */
function buildGrid(halfSize: number): { positions: PcVec3[]; colors: Color[] } {
  const positions: PcVec3[] = [];
  const colors: Color[] = [];
  const minor = new Color(0.32, 0.32, 0.34);
  const major = new Color(0.42, 0.42, 0.45);
  const xAxis = new Color(0.75, 0.3, 0.3);
  const zAxis = new Color(0.3, 0.45, 0.8);
  for (let i = -halfSize; i <= halfSize; i++) {
    const tint = i % 10 === 0 ? major : minor;
    positions.push(new PcVec3(i, 0, -halfSize), new PcVec3(i, 0, halfSize));
    colors.push(i === 0 ? zAxis : tint, i === 0 ? zAxis : tint);
    positions.push(new PcVec3(-halfSize, 0, i), new PcVec3(halfSize, 0, i));
    colors.push(i === 0 ? xAxis : tint, i === 0 ? xAxis : tint);
  }
  return { positions, colors };
}
