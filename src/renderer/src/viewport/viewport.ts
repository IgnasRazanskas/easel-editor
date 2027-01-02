import { bakeLightmaps } from './bake';
import '../../../main/projects/template/src/easel/post-processing.js'; // adds it to cameras
import {
  applyEnvironment,
  type LightmapFile,
  type SceneSettings,
} from '../../../main/projects/template/src/easel/lighting.js';
import {
  Application,
  BLEND_NORMAL,
  BoundingBox,
  Color,
  Entity,
  FILLMODE_NONE,
  Gizmo,
  Grid,
  Layer,
  LAYERID_IMMEDIATE,
  LAYERID_UI,
  Mat4,
  MeshInstance,
  Picker,
  PROJECTION_ORTHOGRAPHIC,
  Ray,
  RESOLUTION_AUTO,
  ScaleGizmo,
  StandardMaterial,
  TransformGizmo,
  Vec2,
  Vec3 as PcVec3,
  type CameraComponent as PcCameraComponent,
} from 'playcanvas';
import { CameraComponent } from '../core/components/camera';
import type { Editor, PrefabFocus, ToolMode } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { Emitter } from '../core/events';
import { Scene } from '../core/scene';
import { coversWindow, isInOverlay, isOverlayScreen, screenOf } from '../core/ui-screens';
import { tryPrefab } from '../ui/prefab-menus';
import type { Vec3 } from '../core/math';
import type { Prefab } from '../core/prefabs/prefab';
import type { LiveLook, LivePlace } from '../../../shared/live-picture';
import { frustumLines, gameAspect } from './camera-frustum';
import { ComponentIcons, ICON_KINDS, iconAt, iconsIn, type ScreenIcon } from './camera-icons';
import { CameraPreview, type PreviewedCamera } from './camera-preview';
import { AttributeFollower } from './attribute-follower';
import type { ColliderLines } from './collider-lines';
import { facing, intersectGround, type OrbitState } from './camera-math';
import { overlayUi } from '../../../main/projects/template/src/easel/world-ui.js';
import type { Size } from './camera-preview-size';
import { CameraShot } from './camera-shot';
import { DrawPace } from './draw-pace';
import { DrawnMeshes } from './drawn-meshes';
import { EditorCamera } from './editor-camera';
import { emitterLines, emitterMatrix } from './emitter-shape';
import { EmitterShapeTool } from './emitter-shape-tool';
import type { GamePicture } from './game-picture';
import { gameCameraObjects, GameStill } from './game-still';
import { rectFromCorners, toDevicePixels, type Rect } from './marquee';
import { MoveSnap } from './move-snap';
import { PackageView } from './package-view';
import { pickWorldPoint } from './picker-depth';
import { ParentDots, parentsOf } from './parent-dots';
import { ParticleControls } from './particle-controls';
import { placementAround, type UiPlaces } from './prefab-context';
import { listenForRightClick } from './right-click';
import { OrientedRotateGizmo, OrientedTranslateGizmo } from './oriented-gizmos';
import { RectGizmoTool } from './rect-gizmo-tool';
import { SceneAssets } from './scene-assets';
import { SceneDrag, type DragTarget } from './scene-drag';
import { SceneSync } from './scene-sync';
import { SelectionOutlines } from './selection-outlines';
import { shownProfile } from './shown-profile';
import { snapToGrid, snapToSteps } from './snap-math';
import {
  elementsIn,
  framedCorners,
  hitCorners,
  pickElement,
  screenCorners,
  screensOf,
  selectedBy,
  type TouchedElement,
} from './ui-bounds';
import { VertexSnapTool } from './vertex-snap-tool';
import { ViewGizmo } from './view-gizmo';
import { DEFAULT_VIEW_OPTIONS, type GizmoKind, type ViewOptions } from './view-options';
import { ViewProjection } from './view-projection';

export interface ViewportOptions {
  /**
   * Called when the scene view starts or stops needing the Alt key for navigation, so the host
   * can stop Alt from activating the window menu bar meanwhile.
   */
  onAltSuppressionChange?(suppressed: boolean): void;
  /**
   * Called when the scene view is right-clicked, without moving the mouse. Holding the button and
   * moving flies the camera instead.
   * @param x Where the menu goes, in window coordinates.
   */
  onMenu?(x: number, y: number): void;
  /** Called when the user selected objects by a click or a box, also if they were selected before. */
  onPick?(objects: readonly GameObject[]): void;
  /** What the running game draws of the scene, for a view that lies over it. */
  picture?: GamePicture;
  /** Where the picture of what the cameras of the game see goes, while no game runs there. */
  gameView?: HTMLElement;
}

const CLICK_TOLERANCE_PX = 4;
/** How much nearer than a UI Element a mesh is to hide it from a click, as a share of depth. */
const SURFACE_TOLERANCE = 1e-3;
const MAX_DROP_DISTANCE = 500;
const CAMERA_SPEED_DISPLAY_MS = 500;
const FRUSTUM_COLOR = new Color(0.8, 0.82, 0.88);
const COLLIDER_COLOR = new Color(0.25, 1, 0.47);
const TRIGGER_COLOR = new Color(1, 0.68, 0.16);
/** The shape that particles are emitted from. */
const EMITTER_COLOR = new Color(0.45, 0.85, 1);
/** The edge that a move snaps to. */
const SNAP_COLOR = new Color(0.23, 0.51, 0.96);
/** The bounds of a selected Screen, and of the one around selected objects. */
const SCREEN_COLOR = new Color(0.38, 0.65, 0.98);
const SCREEN_AROUND_COLOR = new Color(0.5, 0.5, 0.53);
/** What is behind the scene, and behind the UI in the UI view. */
const SCENE_BACKGROUND = new Color(0.19, 0.19, 0.2);
const UI_BACKGROUND = new Color(0.12, 0.12, 0.13);
/** What a new overlay is like: its size in units of its UI, and in the world. */
const NEW_SCREEN_SIZE = { width: 1280, height: 720 };
const NEW_OVERLAY_SIZE = { width: 12.8, height: 7.2 };

/**
 * The scene view: renders the open scene with PlayCanvas and handles picking and gizmos. In prefab
 * mode, it renders the open prefab instead, with the scene greyed out around it if the prefab was
 * opened from an instance.
 *
 * With {@link ViewportOptions.picture}, the running game draws the scene and the grid, and this only lies
 * over it with everything to work with: gizmos, icons and lines. It is see-through and has no meshes.
 *
 * The UI that covers the window in the game is not in the world, so it is left out. While
 * {@link Editor.uiView} is on, only that is shown, on top of each other as in the game, with a camera that
 * cannot be turned.
 */
export class Viewport {
  readonly canvas: HTMLCanvasElement;
  /** Tells when the user moved the camera or changed its fly speed. */
  readonly events = new Emitter<{ 'camera-moved': void; 'speed-changed': number }>();
  private readonly app: Application;
  private readonly sceneRoot: Entity;
  /** The meshes and materials of the project, as the scene draws them. */
  private readonly assets: SceneAssets;
  /** The objects that are edited: those of the scene, or of the prefab open in prefab mode. */
  private readonly sync: SceneSync;
  /** The open scene around a prefab opened from an instance. It cannot be picked. */
  private readonly contextRoot: Entity;
  private readonly contextSync: SceneSync;
  private readonly noScene = new Scene();
  /** Lights a prefab that is shown without the scene around it. */
  private readonly prefabLight: Entity;
  /** Where the camera was in the scene before a prefab was opened, to go back there. */
  private sceneView: OrbitState | null = null;
  /** What the UI view of the scene was left at, or null to show all of the UI. */
  private uiCamera: OrbitState | null = null;
  /** The layers that the camera draws of the scene. */
  private readonly sceneLayers: readonly number[];
  /** Why the UI view is empty. */
  private readonly uiMessage = document.createElement('p');
  /** Whether the scene around the open prefab is not where it has to be yet. Its UI is arranged by then. */
  private isAroundOld = false;
  /** The id of the prefab that the camera framed when it was opened. */
  private framedPrefab: string | null = null;
  private readonly previewRoot: Entity;
  private readonly previewSync: SceneSync;
  private readonly sceneDrag: SceneDrag;
  private readonly dropMarker = document.createElement('div');
  private readonly selectionOutlines: SelectionOutlines;
  private readonly editorCamera: EditorCamera;
  private readonly cameraSpeedOverlay = document.createElement('div');
  private cameraSpeedTimer: number | undefined;
  private readonly worldLayer: Layer;
  private readonly picker: Picker;
  private readonly surfacePicker: Picker;
  private dragPickReady = false;
  private readonly gizmoLayer: Layer;
  private readonly gizmos: {
    translate: OrientedTranslateGizmo;
    rotate: OrientedRotateGizmo;
    scale: ScaleGizmo;
  };
  private readonly grid: Grid;
  private readonly gridLayer: Layer;
  /** Goes between points of the world and of the view. */
  private readonly view: ViewProjection;
  private readonly resizeObserver: ResizeObserver;
  private readonly drawPace = new DrawPace();
  private readonly abort = new AbortController();
  private readonly disposers: (() => void)[] = [];
  private pressed: { pointerId: number; x: number; y: number } | null = null;
  private pickToken = 0;
  private hovering = false;
  private altSuppressed = false;
  /** The objects that a gizmo moves now. */
  private dragged: readonly GameObject[] = [];
  /** What the game says is under a dragged asset, and whether it was asked for something newer. */
  private gamePoint: { point: Vec3 | null; isAsked: boolean } = { point: null, isAsked: false };
  /** `Ctrl` is held, which snaps gizmo drags while snapping is off. */
  private snapHeld = false;
  /** Where the pointer is over the view, in CSS pixels. */
  private pointer = { x: 0, y: 0 };
  private readonly gridFade = new Vec2();
  private readonly componentIcons: ComponentIcons<GameObject>;
  /** Hold `V` to move objects by their vertices onto those of others. */
  private readonly vertexSnap: VertexSnapTool;
  /** Where the parents of the selected objects are. */
  private readonly parentDots: ParentDots;
  /** Snaps drags of the Move gizmo to the grid and to other meshes. */
  private readonly moveSnap: MoveSnap;
  /** The rectangle of a single selected UI Element or Screen, for the Move and Scale tools. */
  private readonly rectGizmo: RectGizmoTool;
  /** The handles on the shape of a single selected particle system. */
  private readonly emitterGizmo: EmitterShapeTool;
  /** The bottom right corner of the view, where its boxes are stacked. */
  private readonly corner = document.createElement('div');
  private readonly particleControls: ParticleControls;
  /** What packages can do in the scene view. */
  readonly packages: PackageView;
  /** What the selected camera shows in the game. */
  private readonly cameraPreview: CameraPreview;
  /** What the cameras of the game see, in the Game panel. */
  private readonly gameStill: GameStill | null;
  /** Rectangle shown while drag-selecting. */
  private readonly marquee: HTMLElement;
  /** The cube and axes in the corner that turn the view and switch its projection. */
  private readonly viewGizmo: ViewGizmo;
  private viewOptions: Readonly<ViewOptions> = DEFAULT_VIEW_OPTIONS;
  /** Whether something changed that decides which post-processing the view shows. */
  private isEffectsOld = true;
  /** Sets the attributes with `@from`. Null for a running game, where only the scripts do. */
  private readonly follower: AttributeFollower | null;
  private colliderLines?: ColliderLines | null;
  private unwatchScene: () => void = () => undefined;

  constructor(
    private readonly container: HTMLElement,
    private readonly editor: Editor,
    private readonly options: ViewportOptions = {},
  ) {
    const { picture } = options;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'viewport-canvas';
    this.canvas.tabIndex = 0;
    container.appendChild(this.canvas);
    this.componentIcons = new ComponentIcons(container);
    this.marquee = document.createElement('div');
    this.marquee.className = 'marquee';
    container.appendChild(this.marquee);
    this.cameraSpeedOverlay.className = 'camera-speed-overlay';
    this.cameraSpeedOverlay.hidden = true;
    container.appendChild(this.cameraSpeedOverlay);
    this.uiMessage.className = 'ui-view-message';
    this.uiMessage.hidden = true;
    container.appendChild(this.uiMessage);

    const app = new Application(this.canvas, {
      graphicsDeviceOptions: { antialias: true, alpha: picture !== undefined },
    });
    this.app = app;
    app.scene.gsplat.enableIds = true; // Include splat components in scene picks.
    app.setCanvasFillMode(FILLMODE_NONE);
    app.setCanvasResolution(RESOLUTION_AUTO);
    app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio, 2);

    const worldLayer = app.scene.layers.getLayerByName('World');
    if (!worldLayer) throw new Error('PlayCanvas World layer is missing');
    this.worldLayer = worldLayer;

    // Editor-only entities live outside the scene root, so they are never saved or picked.
    const camera = new Entity('Editor Camera');
    camera.addComponent('camera', {
      clearColor: picture ? new Color(0, 0, 0, 0) : SCENE_BACKGROUND,
      fov: 60,
      ...(picture ? { layers: [] } : {}),
    });
    app.root.addChild(camera);

    this.sceneRoot = new Entity('Scene');
    app.root.addChild(this.sceneRoot);
    this.contextRoot = new Entity('Scene Around Prefab');
    app.root.addChild(this.contextRoot);
    this.prefabLight = createPrefabLight();
    app.root.addChild(this.prefabLight);

    this.editorCamera = new EditorCamera(
      camera,
      container,
      () => this.updateAltSuppression(),
      () => this.events.emit('camera-moved', undefined),
      (multiplier) => {
        this.showCameraSpeed(multiplier);
        this.events.emit('speed-changed', multiplier);
      },
    );
    const editorCamera = this.editorCamera;
    this.viewGizmo = new ViewGizmo(container, {
      align: (angle) => editorCamera.align(angle),
      toggleProjection: () =>
        editorCamera.setOrthographic(!editorCamera.orthographic, this.centerMeshDepth()),
      reset: () => editorCamera.resetAngle(),
      orbit: (dx, dy) => editorCamera.orbitBy(dx, dy),
    });
    this.assets = new SceneAssets(app, editor.library);
    const isHidden = (object: GameObject): boolean =>
      editor.isHiddenInView(object) ||
      (editor.uiView ? !editor.isInUiView(object) : coversWindow(object));
    // The game has the files that it needs. Loading them here too would be for nothing.
    const drawn: [SceneAssets | undefined, boolean] = picture
      ? [undefined, false]
      : [this.assets, true];
    this.sync = new SceneSync(this.sceneRoot, this, isHidden, ...drawn);
    this.follower = picture ? null : new AttributeFollower(editor, this.sync, this.assets);
    const isHiddenAround = (object: GameObject): boolean => this.isHiddenAround(object);
    this.contextSync = new SceneSync(this.contextRoot, this, isHiddenAround, ...drawn);
    this.contextSync.setMaterialOverride(createGreyedOutMaterial());
    this.contextSync.uiOpacity = AROUND_OPACITY;
    this.previewRoot = new Entity('Placement Preview');
    app.root.addChild(this.previewRoot);
    this.previewSync = new SceneSync(this.previewRoot, this, coversWindow, ...drawn);
    this.sceneDrag = new SceneDrag(editor, this.sync, this.previewSync);
    this.dropMarker.className = 'drop-marker';
    this.picker = new Picker(app, 1, 1);
    this.surfacePicker = new Picker(app, 1, 1, true);
    const { grid, layer } = createGrid(app, camera);
    this.grid = grid;
    this.gridLayer = layer;
    layer.enabled = !picture;
    // Gizmos and outlines come after the grid, and stay sharp.
    this.editorCamera.camera.postProcessing.lastLayer = layer.id;

    this.gizmoLayer = Gizmo.createLayer(app);
    this.selectionOutlines = new SelectionOutlines(app, this.sync, this.gizmoLayer);
    const cameraComponent = this.editorCamera.camera;
    this.gizmos = {
      translate: new OrientedTranslateGizmo(cameraComponent, this.gizmoLayer),
      rotate: new OrientedRotateGizmo(cameraComponent, this.gizmoLayer),
      scale: new ScaleGizmo(cameraComponent, this.gizmoLayer),
    };
    this.sceneLayers = [...cameraComponent.layers];
    const labels: Record<ToolMode, string> = {
      translate: 'Move',
      rotate: 'Rotate',
      scale: 'Scale',
    };
    this.applySpace();
    for (const [mode, gizmo] of Object.entries(this.gizmos) as [ToolMode, TransformGizmo][]) {
      // The right button flies the camera or opens the menu, also over a handle.
      gizmo.mouseButtons[2] = false;
      // A whole drag is one undo step.
      gizmo.on(TransformGizmo.EVENT_TRANSFORMSTART, () => {
        this.dragged = this.gizmoTargets();
        editor.history.begin(labels[mode]);
      });
      gizmo.on(TransformGizmo.EVENT_TRANSFORMMOVE, () => this.writeBack(this.gizmoTargets(), mode));
      gizmo.on(TransformGizmo.EVENT_TRANSFORMEND, () => {
        this.writeBack(this.gizmoTargets(), mode);
        this.dragged = [];
        editor.history.end();
      });
    }

    const meshes = new DrawnMeshes(this.sync);
    const view = new ViewProjection(cameraComponent);
    this.view = view;
    this.parentDots = new ParentDots(container, this.sync, view);
    this.moveSnap = new MoveSnap({
      sync: this.sync,
      meshes,
      view,
      container,
      drawLine: (from, to) => {
        const points = [new PcVec3(...from), new PcVec3(...to)];
        app.drawLines(points, SNAP_COLOR, false, this.gizmoLayer);
      },
    });
    this.gizmos.translate.on(TransformGizmo.EVENT_TRANSFORMSTART, () => this.startMoveSnap());
    this.gizmos.translate.on(TransformGizmo.EVENT_TRANSFORMEND, () => this.moveSnap.end());
    this.applySnap();
    // Listens before the gizmos and the selection do, so a drag from a vertex goes to it alone.
    this.vertexSnap = new VertexSnapTool({
      editor,
      sync: this.sync,
      meshes,
      view,
      canvas: this.canvas,
      container,
      writeBack: (objects) => this.writeBack(objects),
      snapFree: (from, to) => this.snapFree(from, to),
    });
    editor.placeOfUi = (object) => this.sync.placeOf(object);
    this.rectGizmo = new RectGizmoTool({
      editor,
      sync: this.sync,
      camera: cameraComponent,
      view,
      canvas: this.canvas,
      container,
      source: this,
      snaps: () => this.snaps,
      // A group or text without any draws nothing to click, so a click on nothing keeps it.
      click: (e) => {
        const { x, y } = this.localPoint(e);
        const rect = { x, y, width: 0, height: 0 };
        void this.pickRect(rect, false, e.ctrlKey || e.metaKey, true);
      },
    });
    this.emitterGizmo = new EmitterShapeTool({
      editor,
      sync: this.sync,
      view,
      canvas: this.canvas,
      container,
      source: this,
      snaps: () => this.snaps,
    });
    this.packages = new PackageView({
      editor,
      app,
      view,
      meshes,
      canvas: this.canvas,
      container,
      layer: this.gizmoLayer,
      isNavigating: () => this.isNavigating,
    });
    this.corner.className = 'scene-corner';
    container.appendChild(this.corner);
    this.particleControls = new ParticleControls(this.corner, {
      play: () => this.sync.playParticles(),
      pause: () => this.sync.pauseParticles(),
      stop: () => this.sync.stopParticles(),
      setLoop: (loop) => this.sync.setParticleLoop(loop),
    });
    this.cameraPreview = new CameraPreview(this.corner, {
      app,
      container,
      asGame: (layers, render) => this.asGame(layers, render),
    });
    // Only pictures of the game show it there. In the view it stands in the world.
    overlayUi(app).camera.enabled = false;
    this.gameStill = options.gameView
      ? new GameStill(options.gameView, {
          app,
          asGame: (layers, render, window) => this.asGame(layers, render, window),
          cameras: () => this.gameCameras(),
          hasOverlays: () => this.sync.hasOverlays(),
          settings: () => editor.library.game,
        })
      : null;

    app.on('update', (dt: number) => {
      // Behind another panel there is nothing to see, so leave the graphics card alone.
      const isVisible = container.checkVisibility({ visibilityProperty: true });
      const isMoving = picture !== undefined || this.sync.areParticlesMoving();
      app.autoRender = isVisible && this.drawPace.next(isMoving);
      this.editorCamera.update(dt);
      this.updateViewRanges();
      this.sync.updateSkins();
      this.previewSync.updateSkins();
      // Here and not before drawing, so no lines of the editor are queued for the picture.
      if (app.autoRender) this.cameraPreview.update(picture ? null : this.previewedCamera());
      else if (!isVisible) this.cameraPreview.invalidate();
      // It is in a panel of its own, which can be seen without the scene view.
      this.gameStill?.update();
    });
    // Just before drawing, when the camera and the gizmo have moved all they will this frame.
    app.on('prerender', () => {
      if (this.isEffectsOld) this.updateEffects();
      if (editor.uiView) this.sync.stackOverlays(true);
      if (this.isAroundOld) this.placeSceneAround();
      this.showUiMessage();
      this.selectionOutlines.update(camera, editor.selection);
      const icons = this.projectIcons();
      this.componentIcons.show(icons, (o) => this.editor.isSelected(o));
      picture?.show(this.lookOf());
      if (this.showsGizmo('cameraFrustums')) this.drawFrustums();
      if (this.showsGizmo('colliders')) this.drawColliders();
      if (this.viewOptions.gizmos) this.drawScreenBounds();
      if (this.showsGizmo('particleShapes')) this.drawEmitterShapes();
      this.parentDots.show(this.dottedParents(), this.viewOptions.parentDotOpacity);
      this.vertexSnap.update();
      this.moveSnap.update();
      this.rectGizmo.update();
      this.emitterGizmo.attach(this.emitterGizmoTarget());
      this.emitterGizmo.update();
      this.particleControls.show(this.sync.particleStatus());
      this.packages.update(!editor.uiView);
      const { yaw, pitch } = this.editorCamera.view;
      this.viewGizmo.update(yaw, pitch, this.editorCamera.orthographic);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    this.listen();
    // Particle effects play only while their object is selected, and never around a prefab.
    this.sync.setLiveParticles(new Set(editor.selection));
    this.sync.overlaySize = editor.uiSize;
    this.contextSync.setLiveParticles(new Set());
    this.sync.setScene(editor.scene);
    this.watchScene(editor.scene);
    app.start();
  }

  /** Changes how the scene view shows the scene. The scene itself stays as it is. */
  setViewOptions(options: ViewOptions): void {
    const showedHandles = this.showsGizmo('transformGizmos');
    const showedIcons = ICON_KINDS.map((kind) => this.showsGizmo(kind));
    this.viewOptions = options;
    if (showedHandles !== this.showsGizmo('transformGizmos')) this.updateGizmo();
    // A pick under way would still count the icons that were shown.
    if (ICON_KINDS.some((kind, i) => showedIcons[i] !== this.showsGizmo(kind))) this.pickToken++;
    this.updateViewGizmo();
    this.gridLayer.enabled = options.grid && !this.options.picture;

    const wireframe = options.drawMode === 'wireframe';
    this.sync.setWireframe(wireframe);
    this.previewSync.setWireframe(wireframe);
    this.contextSync.setWireframe(wireframe);
    const plain = options.drawMode === 'solid';
    this.sync.setPlainMaterials(plain);
    this.previewSync.setPlainMaterials(plain);
    const shadows = options.shadows && options.drawMode === 'rendered';
    this.sync.setShadows(shadows);
    this.previewSync.setShadows(shadows);
    this.contextSync.setShadows(shadows);
    this.isEffectsOld = true;
  }

  /** It turns the camera, which the UI view does not do. */
  private updateViewGizmo(): void {
    this.viewGizmo.element.hidden = !this.showsGizmo('viewGizmo') || this.editor.uiView;
  }

  /** Shows the effects of a camera of the scene on the view of the editor. */
  private updateEffects(): void {
    this.isEffectsOld = false;
    const { postProcessing, drawMode } = this.viewOptions;
    const isInScene = !this.options.picture && !this.editor.uiView;
    const isShown = postProcessing && drawMode === 'rendered' && isInScene;
    const profile = isShown ? shownProfile(this.editor) : null;
    // What is in focus depends on where the camera is, so here everything stays sharp.
    const effects = profile && { ...profile, depthOfField: undefined };
    this.editorCamera.camera.postProcessing.use(effects);
  }

  /** What the game has to know to draw the picture under this view. */
  private lookOf(): LiveLook {
    const { camera } = this.editorCamera;
    const { x, y, z } = camera.entity.getPosition();
    const { x: rx, y: ry, z: rz, w: rw } = camera.entity.getRotation();
    const { grid, postProcessing, drawMode } = this.viewOptions;
    const { selection } = this.editor;
    // Their gizmos, lines and icons move with them.
    const follow = new Set(selection);
    for (const [object] of this.sync.icons((kind) => this.showsGizmo(kind))) follow.add(object);
    const idsOf = (objects: Iterable<GameObject>): string[] => [...objects].map(({ id }) => id);
    return {
      camera: {
        position: [x, y, z],
        rotation: [rx, ry, rz, rw],
        fov: camera.fov,
        near: camera.nearClip,
        far: camera.farClip,
        orthoHeight: camera.projection === PROJECTION_ORTHOGRAPHIC ? camera.orthoHeight : null,
      },
      grid: grid ? [this.gridFade.x, this.gridFade.y] : null,
      effects: postProcessing && drawMode === 'rendered',
      selection: idsOf(selection),
      follow: idsOf(follow),
    };
  }

  /** Keeps the gizmos and icons on objects that the game moved. */
  private followGame(moved: readonly LivePlace[]): void {
    for (const [id, ...numbers] of moved) {
      const object = this.editor.scene.findById(id);
      // What the user moves is somewhere else already than the game says.
      if (!object || this.dragged.includes(object) || this.options.picture?.isChanging(id))
        continue;
      this.sync.place(object, numbers);
    }
  }

  private showsGizmo(kind: GizmoKind): boolean {
    return this.viewOptions.gizmos && this.viewOptions[kind];
  }

  /** Resolves once the meshes, splats and images of what is shown are loaded, or could not be. */
  settled(): Promise<void> {
    return this.assets.settled();
  }

  /**
   * Draws the scene from where the scene view looks at it, without the grid, gizmos and icons, and
   * with what the user hid. Null in prefab mode, which shows only the prefab, and in the UI view.
   */
  async takePicture(size: Size): Promise<ImageData | null> {
    const { editor } = this;
    if (editor.focus || editor.uiView) return null;
    const profile = shownProfile(editor);
    const shot = new CameraShot(
      { app: this.app, asGame: (layers, render) => this.asGame(layers, render) },
      'Project Picture',
    );
    try {
      return await shot.take(
        {
          name: 'Scene view',
          camera: this.editorCamera.camera,
          aspect: size.width / size.height,
          layers: editor.library.game.layers.map(({ name }) => name),
          // As in the view, everything is sharp.
          profile: profile && {
            ...profile,
            depthOfField: { ...profile.depthOfField, enabled: false },
          },
        },
        size,
      );
    } finally {
      shot.dispose();
    }
  }

  /** What the scene view looks at, and from where. A scene that is opened starts with the default. */
  get cameraView(): OrbitState {
    return this.editorCamera.view;
  }

  set cameraView(view: OrbitState) {
    this.editorCamera.show(view);
  }

  /** Whether the scene view is orthographic. It stays so when another scene is opened. */
  get cameraOrthographic(): boolean {
    return this.editorCamera.orthographic;
  }

  set cameraOrthographic(value: boolean) {
    this.editorCamera.showOrthographic(value);
  }

  /** How fast the keys fly the camera, as a multiple of the normal rate. */
  get cameraSpeed(): number {
    return this.editorCamera.speed;
  }

  set cameraSpeed(multiplier: number) {
    this.editorCamera.speed = multiplier;
  }

  /** How far the mouse turns the camera, as a multiple of the normal rate. */
  set lookSensitivity(multiplier: number) {
    this.editorCamera.lookSensitivity = multiplier;
  }

  /** Whether the view may draw fewer frames while the user is in another window. */
  set drawsLessInBackground(value: boolean) {
    this.drawPace.drawsLessInBackground = value;
  }

  /** True while the camera is flying (right mouse held), so tool shortcuts should wait. */
  get isNavigating(): boolean {
    return this.editorCamera.isFlying;
  }

  /** For packages, which can use everything of PlayCanvas. */
  get application(): Application {
    return this.app;
  }

  get camera(): PcCameraComponent {
    return this.editorCamera.camera;
  }

  /** The entity that shows an object, until the object is drawn anew. */
  entityFor(object: GameObject): Entity | null {
    return this.sync.entityFor(object) ?? null;
  }

  /** Where the camera is, and how it is turned, in Euler degrees. */
  cameraPose(): { position: Vec3; rotation: Vec3 } {
    const { yaw, pitch } = this.editorCamera.view;
    return { position: this.editorCamera.position, rotation: [pitch, yaw, 0] };
  }

  /** The point in the middle of the view, which the camera orbits. */
  get pivot(): Vec3 {
    return this.editorCamera.pivot;
  }

  /** Puts the camera at `position`, looking along `forward` with `up` at the top. */
  lookFrom(position: Vec3, forward: Vec3, up: Vec3): void {
    this.editorCamera.lookFrom(position, forward, up);
  }

  /** Whether it has the meshes of the objects, which it does not if the running game draws them. */
  get drawsObjects(): boolean {
    return !this.options.picture;
  }

  /** The lowest height that the object and its children draw at, or null if they draw nothing. */
  lowestPoint(object: GameObject): number | null {
    return this.boundsOf([object])?.getMin().y ?? null;
  }

  dispose(): void {
    this.abort.abort();
    for (const dispose of this.disposers) dispose();
    this.unwatchScene();
    this.follower?.dispose();
    this.packages.dispose();
    this.resizeObserver.disconnect();
    this.editorCamera.dispose();
    this.selectionOutlines.dispose();
    this.endDrag();
    this.previewSync.dispose();
    this.contextSync.dispose();
    this.sync.dispose();
    this.assets.dispose();
    for (const gizmo of Object.values(this.gizmos)) gizmo.destroy();
    this.grid.destroy();
    this.surfacePicker.destroy();
    this.cameraPreview.dispose();
    this.gameStill?.dispose();
    this.app.destroy();
    this.componentIcons.dispose();
    this.parentDots.dispose();
    this.vertexSnap.dispose();
    this.moveSnap.dispose();
    this.editor.placeOfUi = () => null;
    this.rectGizmo.dispose();
    this.emitterGizmo.dispose();
    this.particleControls.dispose();
    this.corner.remove();
    this.viewGizmo.dispose();
    this.canvas.remove();
    this.marquee.remove();
    this.uiMessage.remove();
    window.clearTimeout(this.cameraSpeedTimer);
    this.cameraSpeedOverlay.remove();
  }

  private showCameraSpeed(multiplier: number): void {
    this.cameraSpeedOverlay.textContent = `${multiplier.toFixed(2)}x`;
    this.cameraSpeedOverlay.hidden = false;
    window.clearTimeout(this.cameraSpeedTimer);
    this.cameraSpeedTimer = window.setTimeout(() => {
      this.cameraSpeedOverlay.hidden = true;
    }, CAMERA_SPEED_DISPLAY_MS);
  }

  private listen(): void {
    const { editor } = this;
    const invalidatePick = (): void => {
      this.dragPickReady = false;
    };
    // The pictures of the cameras are still, so they have to be told what changes them.
    const redrawPreview = (): void => this.redrawCameraPictures();
    const redrawEffects = (): void => {
      this.isEffectsOld = true;
      redrawPreview();
    };
    this.disposers.push(
      this.assets.events.on('geometry-changed', redrawPreview),
      this.assets.events.on('images-changed', redrawPreview),
      this.assets.events.on('materials-changed', redrawPreview),
      this.assets.events.on('sprite-changed', redrawPreview),
      this.assets.events.on('lightmap-changed', redrawPreview),
      editor.library.events.on('changed', redrawEffects),
      editor.library.postProcessing.events.on('changed', redrawEffects),
      editor.events.on('selection-changed', redrawEffects),
      editor.events.on('prefab-mode-changed', redrawEffects),
      editor.events.on('prefab-focus-changed', redrawPreview),
      editor.events.on('scene-replaced', redrawPreview),
      this.events.on('camera-moved', invalidatePick),
      this.assets.events.on('geometry-changed', invalidatePick),
      this.assets.events.on('images-changed', () => {
        const scene = this.environmentScene();
        if (scene.settings.skybox.every(Boolean)) this.applyEnvironment(scene);
      }),
      this.assets.events.on('materials-changed', invalidatePick),
      editor.events.on('scene-replaced', (scene) => {
        this.endDrag();
        this.detachGizmos();
        this.sync.setScene(scene);
        this.watchScene(scene);
        this.editorCamera.reset();
        this.uiCamera = null;
        if (editor.uiView) this.showUi();
      }),
      editor.events.on('prefab-mode-changed', (focus) => this.showPrefabMode(focus)),
      editor.events.on('prefab-focus-changed', () => this.showSceneAround()),
      editor.events.on('selection-changed', (selection) => {
        this.sync.setLiveParticles(new Set(selection));
        this.updateGizmo();
      }),
      editor.events.on('tool-changed', () => this.updateGizmo()),
      editor.events.on('package-tool-changed', () => this.updateGizmo()),
      editor.events.on('space-changed', () => this.applySpace()),
      editor.events.on('ui-view-changed', () => this.showUiView()),
      editor.events.on('ui-size-changed', (size) => {
        this.pickToken++; // A pick under way is about what was shown.
        this.sync.overlaySize = size;
      }),
      editor.events.on('snap-changed', () => this.applySnap()),
      editor.events.on('frame-requested', (objects) => this.frame(objects)),
      editor.events.on('restart-particles', (objects) => this.sync.restartParticles(objects)),
      editor.events.on('visibility-changed', () => {
        invalidatePick();
        this.sync.refreshVisibility();
        this.contextSync.refreshVisibility();
      }),
    );

    const { picture } = this.options;
    if (picture) {
      this.disposers.push(picture.events.on('moved', (moved) => this.followGame(moved)));
    }
    this.disposers.push(listenForRightClick(this.canvas, (x, y) => this.options.onMenu?.(x, y)));
    const options = { signal: this.abort.signal };
    // Gizmos stop propagation of events that hit a handle, so these only see clicks elsewhere.
    this.container.addEventListener('pointerdown', (e) => this.onPointerDown(e), options);
    // Gizmos stop events over their handles; listen on the window, before they do, so a
    // drag-select that ends over a handle still finishes.
    const capture = { ...options, capture: true };
    // Before the gizmos see the pointer, so a drag snaps from the move on which Ctrl is held, to
    // what is under the pointer on that move.
    const followSnapKey = (e: KeyboardEvent | PointerEvent): void =>
      this.setSnapHeld(e.ctrlKey || e.metaKey);
    const followPointer = (e: PointerEvent): void => {
      this.pointer = this.localPoint(e);
      followSnapKey(e);
    };
    for (const type of ['keydown', 'keyup'] as const) {
      window.addEventListener(type, followSnapKey, capture);
    }
    window.addEventListener('pointerdown', followPointer, capture);
    window.addEventListener('pointermove', followPointer, capture);
    window.addEventListener(
      'blur',
      () => {
        this.setSnapHeld(false);
        this.endDrag();
      },
      options,
    );
    window.addEventListener('pointermove', (e) => this.onPointerMove(e), capture);
    window.addEventListener('pointerup', (e) => this.onPointerUp(e), capture);
    this.container.addEventListener(
      'pointercancel',
      () => {
        this.pressed = null;
        this.marquee.classList.remove('active');
      },
      options,
    );
    this.container.addEventListener(
      'pointerenter',
      () => {
        this.hovering = true;
        this.updateAltSuppression();
      },
      options,
    );
    this.container.addEventListener(
      'pointerleave',
      () => {
        this.hovering = false;
        this.updateAltSuppression();
      },
      options,
    );
    window.addEventListener(
      'dragstart',
      (e) => {
        this.dragPickReady = false;
        this.dropMarker.remove();
        this.sceneDrag.start(e.defaultPrevented ? null : e.dataTransfer);
      },
      options,
    );
    window.addEventListener('dragend', () => this.endDrag(), capture);
    window.addEventListener('drop', () => this.endDrag(), options);
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') this.endDrag();
      },
      capture,
    );
    this.container.addEventListener('dragenter', (e) => this.onDragOver(e), options);
    this.container.addEventListener('dragover', (e) => this.onDragOver(e), options);
    this.container.addEventListener(
      'dragleave',
      (e) => {
        if (this.container.contains(e.relatedTarget as Node | null)) return;
        this.dragPickReady = false;
        this.sceneDrag.leave();
        this.dropMarker.remove();
      },
      options,
    );
    this.container.addEventListener('drop', (e) => this.onDrop(e), options);
  }

  bake(settings: SceneSettings): Promise<LightmapFile> {
    return bakeLightmaps(this.app, this.editor.scene, settings, this.assets, this.sceneRoot);
  }

  private applyEnvironment(scene: Scene): void {
    if (this.options.picture) return;
    void applyEnvironment(this.app, scene.settings, (path) => this.assets.texture(path));
  }

  /** Undo can remove and re-add selected objects, which rebuilds their entities. */
  private watchScene(scene: Scene): void {
    this.unwatchScene();
    this.follower?.watch(scene);
    this.isEffectsOld = true;
    this.applyEnvironment(this.environmentScene());
    this.unwatchScene = scene.events.on('change', (change) => {
      if (change.kind === 'settings-changed') this.applyEnvironment(this.environmentScene());
      this.dragPickReady = false;
      this.redrawCameraPictures();
      // Moving things is the most common change, and leaves the effects as they are.
      const isMove = change.kind === 'component-changed' && change.component.type === 'transform';
      if (!isMove) this.isEffectsOld = true;
      // What is in a Screen comes and goes with whether that covers the window.
      const isScreen = 'component' in change && change.component.type === 'screen';
      if (isScreen) this.sync.refreshVisibility();
      // So do its handles, but those of a Screen stay while they change its size.
      const isSwitched =
        isScreen &&
        change.kind === 'component-changed' &&
        change.changes.some(({ property }) => property === 'space');
      if (isSwitched || change.kind === 'object-moved') this.updateGizmo();
      // UI added to or removed from the selected object changes which gizmo it has.
      if (change.kind === 'component-added' || change.kind === 'component-removed') {
        const { type } = change.component;
        if ((type === 'element' || type === 'screen') && this.editor.isSelected(change.object))
          this.updateGizmo();
        return;
      }
      if (change.kind !== 'object-added') return;
      if (this.editor.selection.some((o) => change.object.contains(o))) this.updateGizmo();
    });
  }

  // --- Prefab mode -----------------------------------------------------------------------

  /**
   * Draws the prefab that was opened, or the scene again. The camera frames the prefab, but stays
   * where it is if only the file of the open one changed. It goes back to where it was in the scene
   * when prefab mode is left.
   */
  private showPrefabMode(focus: PrefabFocus | null): void {
    const { editor } = this;
    this.endDrag();
    this.detachGizmos();
    const instance = focus?.instance ?? null;
    this.contextSync.setScene(instance ? editor.documentScene : this.noScene, false);
    // UI in a prefab can have its Screen where the prefab is used. Its anchors need one here as well.
    const around = instance && this.contextSync.sizeAround(instance);
    this.sync.setScene(editor.scene, true, focus && (around ?? NEW_SCREEN_SIZE));
    this.isAroundOld = instance !== null;
    this.watchScene(editor.scene);
    this.showSceneAround();
    this.container.classList.toggle('prefab-mode', focus !== null);
    if (focus) {
      this.sceneView ??= this.editorCamera.view;
      if (this.framedPrefab === null) this.uiCamera = this.editorCamera.flatView ?? this.uiCamera;
      if (focus.prefab !== this.framedPrefab) {
        if (editor.uiView) this.showUi();
        else this.frame([focus.root]);
      }
    } else if (this.sceneView) {
      this.editorCamera.show(this.sceneView);
      this.sceneView = null;
      if (editor.uiView) this.showUi();
    }
    this.framedPrefab = focus?.prefab ?? null;
    this.updateGizmo();
  }

  /** Moves the scene around the open prefab so that the prefab is where its instance is. */
  private placeSceneAround(): void {
    this.isAroundOld = false;
    const { focus } = this.editor;
    const instance = focus?.instance;
    if (!focus || !instance) return;
    const { contextRoot } = this;
    const place = (position: Vec3, rotation: Vec3, scale: Vec3): void => {
      contextRoot.setLocalPosition(...position);
      contextRoot.setLocalEulerAngles(...rotation);
      contextRoot.setLocalScale(...scale);
    };
    place([0, 0, 0], [0, 0, 0], [1, 1, 1]);
    const ui = this.uiPlaces(instance, focus.root);
    const { position, rotation, scale } = placementAround(instance, focus.root, ui);
    place(position, rotation, scale);
  }

  private uiPlaces(instance: GameObject, root: GameObject): UiPlaces | undefined {
    const from = this.contextSync.entityFor(instance);
    const to = this.sync.entityFor(root)?.getPosition();
    if (!from?.element?.screen || !from.parent || !to) return undefined;
    const parent = from.parent.getWorldTransform().clone();
    const { x, y, z } = parent.clone().invert().transformPoint(from.getPosition());
    return { parent, instance: [x, y, z], root: [to.x, to.y, to.z] };
  }

  /** Shows or hides the scene around the open prefab. A prefab on its own gets a light. */
  private showSceneAround(): void {
    const focus = this.editor.focus;
    const showsScene = focus?.showsScene ?? false;
    this.contextRoot.enabled = showsScene;
    this.prefabLight.enabled = focus !== null && !showsScene;
    this.dragPickReady = false;
    this.applyEnvironment(this.environmentScene());
  }

  /** The scene whose ambient light, fog and sky are shown: the prefab's own has the defaults. */
  private environmentScene(): Scene {
    const { editor } = this;
    return editor.focus?.showsScene ? editor.documentScene : editor.scene;
  }

  /**
   * In the scene around the open prefab, its instance is left out: the prefab is drawn there. The UI view
   * shows only the rest of the overlay that the instance is in, and the scene view no overlay.
   */
  private isHiddenAround(object: GameObject): boolean {
    const { editor } = this;
    const instance = editor.focus?.instance;
    if (editor.isHiddenInView(object) || instance?.contains(object)) return true;
    if (!editor.uiView) return coversWindow(object);
    const isAround = isInOverlay(object) && !!instance && screenOf(object) === screenOf(instance);
    return !isAround || !object.hasComponent('element');
  }

  // --- The UI view -----------------------------------------------------------------------

  /** Shows the UI that covers the window, flat and by itself, or the scene again. */
  private showUiView(): void {
    const { uiView, focus } = this.editor;
    this.endDrag();
    this.pickToken++; // A pick under way is about what was shown.
    this.container.classList.toggle('ui-view', uiView);
    const { camera } = this.editorCamera;
    camera.layers = uiView
      ? [LAYERID_IMMEDIATE, LAYERID_UI, this.gizmoLayer.id]
      : [...this.sceneLayers];
    camera.clearColor = uiView ? UI_BACKGROUND : SCENE_BACKGROUND;
    this.sync.stackOverlays(uiView);
    this.sync.refreshVisibility();
    this.contextSync.refreshVisibility();
    this.isEffectsOld = true;
    this.updateViewGizmo();
    this.gizmos.rotate.setFlat(uiView);
    if (uiView) {
      this.showUi();
    } else {
      if (!focus) this.uiCamera = this.editorCamera.flatView;
      this.editorCamera.showFlat(null);
      if (focus) this.frame([focus.root]);
    }
    this.applySnap();
    this.updateGizmo();
  }

  /** Has the UI view show the open prefab, or the UI of the scene as it was left. */
  private showUi(): void {
    const { focus } = this.editor;
    const all = focus ? [focus.root] : this.editor.shownOverlays();
    const left = focus ? null : this.uiCamera;
    this.editorCamera.showFlat(left ?? this.flatViewOf(all));
  }

  /** The flat view that shows these objects, or where a new overlay would be if they show nothing. */
  private flatViewOf(objects: readonly GameObject[]): OrbitState {
    this.sync.stackOverlays(true);
    const bounds = this.boundsOf(objects);
    const { x = 0, y = 0 } = bounds?.center ?? {};
    const width = bounds ? bounds.halfExtents.x * 2 : NEW_OVERLAY_SIZE.width;
    const height = bounds ? bounds.halfExtents.y * 2 : NEW_OVERLAY_SIZE.height;
    const { clientWidth, clientHeight } = this.container;
    const aspect = clientWidth / clientHeight || 1;
    return facing([x, y, 0], width, height, aspect, this.editorCamera.camera.fov);
  }

  /** Whether the view is about an object. The scene view is about all but the UI that covers the window. */
  private isInView(object: GameObject): boolean {
    const { editor } = this;
    if (!editor.uiView) return !coversWindow(object);
    return editor.isInUiView(object) || isOverlayScreen(object);
  }

  /**
   * Whether the handles of the view can move an object. A Screen that covers the window is not where its
   * Transform says, so only what is in it can be moved.
   */
  private isMovable(object: GameObject): boolean {
    return this.isInView(object) && !isOverlayScreen(object);
  }

  /** Says why the UI view is empty, and what to do about it. */
  private showUiMessage(): void {
    const text = this.editor.uiView ? this.emptyReason() : '';
    this.uiMessage.hidden = text === '';
    if (this.uiMessage.textContent !== text) this.uiMessage.textContent = text;
  }

  private emptyReason(): string {
    const { editor } = this;
    if (editor.shownOverlays().length > 0) return '';
    const objects = [...editor.scene.objects()];
    if (objects.some(isOverlayScreen)) return 'All Overlay Screens are turned off or hidden.';
    if (!editor.focus)
      return 'No UI covers the window yet. Right-click and choose UI ▸ Overlay Screen to make some.';
    if (objects.some((object) => editor.isInUiView(object))) return '';
    return 'This prefab has no UI that covers the window. Turn off UI above to see it.';
  }

  /** How large one unit of the UI around the active object is in the world of the UI view. */
  private uiUnit(): number {
    const active = this.gizmoTargets().at(-1);
    const screen = active && screenOf(active);
    const entity = screen && this.sync.entityFor(screen);
    return entity ? entity.getWorldTransform().getScale().x : 1;
  }

  /** The prefab that is dragged, if it can be put into the UI view, and what it goes into. */
  private draggedUi(): { prefab: Prefab; parent: GameObject | null } | null {
    const { prefab } = this.sceneDrag;
    const [root] = prefab?.objects ?? [];
    if (!prefab || !root) return null;
    const screen = root.components.find(({ type }) => type === 'screen');
    if (screen) return screen['space'] === 'overlay' ? { prefab, parent: null } : null;
    if (!root.components.some(({ type }) => type === 'element')) return null;
    const parent = this.editor.uiParent();
    return parent && { prefab, parent };
  }

  /** Adds the dragged prefab to the UI at a point of the view. Returns whether it did. */
  private dropUi(x: number, y: number): boolean {
    const dragged = this.draggedUi();
    this.endDrag();
    if (!dragged) return false;
    const { prefab, parent } = dragged;
    const { editor } = this;
    tryPrefab(() => {
      editor.history.transact(`Add ${prefab.name}`, () => {
        const object = editor.prefabs.instantiate(prefab, { parent });
        const entity = this.sync.entityFor(object);
        if (!entity?.element) return;
        entity.getWorldTransform(); // Its anchors count from here on.
        const { origin } = this.view.ray(x, y);
        entity.setPosition(origin.x, origin.y, entity.getPosition().z);
        this.writeBack([object], 'translate');
      });
    });
    return true;
  }

  /**
   * Fades the endless grid out with distance, like fog, so only the area around the camera is
   * drawn. The range grows as you zoom out, so the grid always reaches the horizon smoothly.
   */
  private updateViewRanges(): void {
    const height = Math.abs(this.editorCamera.camera.entity.getPosition().y);
    const reach = Math.max(this.editorCamera.distance, height);
    // The fade is measured from the camera, which in Iso may stand far behind what it shows.
    const depth = this.editorCamera.orthographic ? this.editorCamera.eyeDistance : 0;
    this.gridFade.set(depth + reach * 3 + 15, depth + reach * 9 + 40);
    this.grid.fadeRange = this.gridFade;
  }

  /** Alt belongs to the scene view while the pointer is over it or the camera is being moved. */
  private updateAltSuppression(): void {
    const suppressed = this.hovering || this.editorCamera.isDragging;
    if (suppressed === this.altSuppressed) return;
    this.altSuppressed = suppressed;
    this.options.onAltSuppressionChange?.(suppressed);
  }

  private resize(): void {
    this.dragPickReady = false;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.app.resizeCanvas(width, height);
    // That clears the picture, so it has to be drawn at once.
    this.drawPace.keepUp();
  }

  /** The closest visible mesh bounds under the center of the view, if there are any. */
  private centerMeshDepth(): number | undefined {
    const camera = this.editorCamera.camera;
    const ray = new Ray(camera.entity.getPosition(), camera.entity.forward);
    const hit = new PcVec3();
    let closest = camera.farClip;
    for (const mesh of this.worldLayer.meshInstances) {
      if (!mesh.visible || !mesh.aabb.intersectsRay(ray, hit)) continue;
      const depth = hit.sub(ray.origin).dot(ray.direction);
      if (depth > camera.nearClip && depth < closest) closest = depth;
    }
    return closest < camera.farClip ? closest : undefined;
  }

  // --- Camera pictures -------------------------------------------------------------------

  private redrawCameraPictures(): void {
    this.cameraPreview.invalidate();
    this.gameStill?.invalidate();
  }

  /** The camera of the preview: that of the selected object chosen last that has one. */
  private previewedCamera(): PreviewedCamera | null {
    if (this.editor.uiView) return null;
    const object = this.editor.selection.findLast((o) => o.hasComponent('camera'));
    return object ? this.pictureOf(object) : null;
  }

  /** The cameras that the game would draw with, or why it shows nothing. */
  private gameCameras(): PreviewedCamera[] | string {
    // The entities of the scene are not there then, only those of the prefab.
    if (this.editor.focus) return 'Leave prefab mode to see what the cameras show.';
    const objects = gameCameraObjects(this.editor.scene);
    // A menu that covers the window needs no camera.
    if (typeof objects === 'string') return this.sync.hasOverlays() ? [] : objects;
    return objects.flatMap((object) => this.pictureOf(object) ?? []);
  }

  /** What the picture of the camera of an object is drawn from. */
  private pictureOf(object: GameObject): PreviewedCamera | null {
    const camera = this.sync.entityFor(object)?.camera;
    const source = object.getComponent(CameraComponent);
    if (!camera || !source) return null;
    const aspect = (gameAspect(this.editor.library.game) * camera.rect.z) / camera.rect.w;
    const profile = this.editor.library.postProcessing.get(source.postProcessing) ?? null;
    return { name: object.name, camera, aspect, layers: source.getProperty('layers'), profile };
  }

  /**
   * Calls `render` while only what the game has is in the scene, shown as the game shows it to a
   * camera of these layers, and the editor camera does not draw.
   * @param window If given, the overlay UI covers a window of this size. Else it is not there.
   */
  private asGame(layers: ReadonlySet<string>, render: () => void, window?: Size): void {
    const editorCamera = this.editorCamera.camera;
    editorCamera.enabled = false;
    this.previewRoot.enabled = false;
    try {
      this.sync.drawAsGame(layers, () => this.contextSync.drawAsGame(layers, render), window);
    } finally {
      this.previewRoot.enabled = true;
      editorCamera.enabled = true;
    }
  }

  /** Outlines the colliders of the selected objects, and those inside them as visible as chosen. */
  private drawColliders(): void {
    const { selection } = this.editor;
    const opacity = this.viewOptions.childColliderOpacity;
    const childColor = new Color();
    for (const [entity, collider, isSelected] of this.sync.colliders(selection, opacity > 0)) {
      if (this.colliderLines === undefined) {
        // Only load the WebAssembly module if there is actually a shape to draw.
        this.colliderLines = null;
        void import('./collider-lines')
          .then(async ({ createColliderLines }) => {
            this.colliderLines = await createColliderLines();
          })
          .catch((error: unknown) => console.error('Could not load collider outlines', error));
      }
      if (!this.colliderLines) return;
      const points = this.colliderLines(entity, collider);
      if (!points.length) continue;
      const color = collider?.getProperty('trigger') ? TRIGGER_COLOR : COLLIDER_COLOR;
      childColor.set(color.r, color.g, color.b, opacity);
      const shown = isSelected ? color : childColor;
      this.app.drawLineArrays(points, shown, false, this.gizmoLayer);
    }
  }

  /**
   * Outlines the selected Screens, and in grey those around selected objects, for this frame only. The UI
   * view outlines all that it shows. Drawn over the scene.
   */
  private drawScreenBounds(): void {
    const { editor } = this;
    const screens = screensOf(editor.selection);
    // In the UI view they show where the window ends. Those of selected objects are on top.
    const shown = editor.uiView
      ? [...editor.shownOverlays()]
          .map((object) => [object, screens.get(object) ?? false] as const)
          .sort(([, a], [, b]) => Number(a) - Number(b))
      : [...screens].filter(([object]) => this.isInView(object));
    for (const [object, isSelected] of shown) {
      const entity = this.sync.entityFor(object);
      const corners = entity && screenCorners(entity);
      if (!corners) continue;
      const lines = corners.flatMap((corner, i) => [corner, corners[(i + 1) % 4]!]);
      const color = isSelected ? SCREEN_COLOR : SCREEN_AROUND_COLOR;
      this.app.drawLines(lines, color, false, this.gizmoLayer);
    }
  }

  /** Outlines where each selected particle system emits from, for this frame only. */
  private drawEmitterShapes(): void {
    for (const object of this.editor.selection) {
      const emitter = this.sync.emitterOf(object);
      if (!emitter) continue;
      const { entity, shape, localSpace } = emitter;
      const matrix = emitterMatrix(entity, shape.shape, localSpace);
      const points = emitterLines(shape).map((p) => matrix.transformPoint(new PcVec3(...p)));
      this.app.drawLines(points, EMITTER_COLOR, false, this.gizmoLayer);
    }
  }

  /** The object whose emitter shape has handles: the only selected one. */
  private emitterGizmoTarget(): GameObject | null {
    const { selection } = this.editor;
    const [object] = selection;
    const shows = this.showsGizmo('particleShapes') && this.editor.packageTool === null;
    return shows && selection.length === 1 ? (object ?? null) : null;
  }

  // --- Component icons and fields of view ------------------------------------------------

  /** Outlines what each selected camera sees, for this frame only. Drawn over the scene. */
  private drawFrustums(): void {
    const transform = new Mat4();
    for (const [object, entity] of this.sync.cameras()) {
      const camera = entity.camera;
      if (!camera || !this.editor.isSelected(object)) continue;
      // Scale does not change what a camera sees.
      transform.setTRS(entity.getPosition(), entity.getRotation(), PcVec3.ONE);
      const aspect = (gameAspect(this.editor.library.game) * camera.rect.z) / camera.rect.w;
      const ortho = camera.projection === PROJECTION_ORTHOGRAPHIC ? camera.orthoHeight : undefined;
      const lines = frustumLines(camera.fov, camera.nearClip, camera.farClip, aspect, ortho);
      const points = lines.map((p) => transform.transformPoint(new PcVec3(...p)));
      this.app.drawLines(points, FRUSTUM_COLOR, false, this.gizmoLayer);
    }
  }

  /** Where the icons and labels of the scene's objects are now, leaving out those behind the view. */
  private projectIcons(): ScreenIcon<GameObject>[] {
    const view = this.editorCamera.camera;
    const eye = view.entity.getPosition();
    const forward = view.entity.forward;
    const shows = (kind: GizmoKind): boolean => this.showsGizmo(kind);
    const icons: ScreenIcon<GameObject>[] = [];
    for (const [object, entity, marks] of [
      ...this.sync.icons(shows),
      ...this.previewSync.icons(shows),
    ]) {
      const position = entity.getPosition();
      const depth = new PcVec3().sub2(position, eye).dot(forward);
      if (depth <= view.nearClip) continue;
      const { x, y } = view.worldToScreen(position);
      for (const { dx, dy, ...mark } of marks) {
        icons.push({ target: object, ...mark, x: x + dx, y: y + dy, depth });
      }
    }
    return icons;
  }

  // --- Selection: click a mesh or icon, or drag a rectangle ------------------------------

  private localPoint(e: MouseEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown(e: PointerEvent): void {
    this.canvas.focus();
    if (e.button !== 0 || e.altKey || this.packages.tool) return;
    // What lies over the scene, such as the buttons of packages, takes the press for itself.
    if (e.target !== this.canvas) return;
    this.pressed = { pointerId: e.pointerId, ...this.localPoint(e) };
  }

  private onPointerMove(e: PointerEvent): void {
    const pressed = this.pressed;
    if (!pressed || e.pointerId !== pressed.pointerId) return;
    const point = this.localPoint(e);
    if (!this.marquee.classList.contains('active')) {
      if (Math.hypot(point.x - pressed.x, point.y - pressed.y) <= CLICK_TOLERANCE_PX) return;
      this.marquee.classList.add('active');
    }
    const rect = this.marqueeRect(pressed, point);
    Object.assign(this.marquee.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
  }

  private onPointerUp(e: PointerEvent): void {
    const pressed = this.pressed;
    const dragging = this.marquee.classList.contains('active');
    this.pressed = null;
    this.marquee.classList.remove('active');
    if (!pressed || e.button !== 0 || e.pointerId !== pressed.pointerId) return;
    const point = this.localPoint(e);
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    if (dragging) {
      void this.pickRect(this.marqueeRect(pressed, point), additive);
    } else {
      void this.pickRect(
        { x: point.x, y: point.y, width: 0, height: 0 },
        false,
        e.ctrlKey || e.metaKey,
      );
    }
  }

  private marqueeRect(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
    return rectFromCorners(a, b, this.canvas.clientWidth, this.canvas.clientHeight);
  }

  /**
   * Selects the GameObjects whose meshes or UI Elements are visible in a rectangle (a click is a 0×0
   * one), and those whose component icons it touches. A click on an icon takes it over the meshes
   * behind, and a click on a UI Element takes it unless a mesh is in front of it.
   * @param additive Add them to the selection (Ctrl/Shift + drag).
   * @param toggle Ctrl+click: add or remove the clicked object, keeping the rest selected.
   * @param keepOnMiss Leave the selection as it is if nothing is found.
   */
  private async pickRect(
    rect: Rect,
    additive: boolean,
    toggle = false,
    keepOnMiss = false,
  ): Promise<void> {
    const token = ++this.pickToken;
    const icons = this.projectIcons();
    const isClick = rect.width === 0 && rect.height === 0;
    const clicked = isClick ? iconAt(icons, rect) : undefined;
    const found = new Set<GameObject>(
      clicked ? [clicked] : iconsIn(icons, rect).map((i) => i.target),
    );
    if (!clicked) {
      const { picture } = this.options;
      const meshes = picture
        ? this.objectsOf(await picture.pick(rect))
        : await this.pickMeshes(rect);
      if (token !== this.pickToken) return; // a newer pick won
      const overMesh = meshes.length > 0;
      const isAlone = !overMesh && found.size === 0;
      const looksForUi = !picture; // which the game finds with everything else
      const element = looksForUi && isClick ? this.elementAt(rect.x, rect.y, overMesh) : null;
      const boxed = looksForUi && !isClick ? this.elementsIn(rect, overMesh) : [];
      for (const object of element ? [element] : meshes) found.add(object);
      for (const object of selectedBy(boxed, isAlone)) found.add(object);
    }
    // Keep hierarchy order so the result does not depend on draw order.
    const objects = [...this.editor.scene.objects()].filter((o) => found.has(o));

    if (keepOnMiss && objects.length === 0) return;
    if (toggle) {
      if (objects[0]) this.editor.toggleSelected(objects[0]);
    } else if (additive) {
      this.editor.addToSelection(objects);
    } else {
      this.editor.setSelection(objects);
    }
    this.options.onPick?.(objects.filter((object) => this.editor.isSelected(object)));
  }

  /**
   * The object whose UI Element is clicked at a point of the view, unless a mesh there is nearer:
   * UI is part of the world, so what stands before it hides it.
   * @param overMesh A mesh was picked there too, whose depth has to be compared.
   */
  private elementAt(x: number, y: number, overMesh: boolean): GameObject | null {
    const ray = this.view.ray(x, y);
    const hit = pickElement(ray, this.sync.elements());
    if (!hit || !overMesh) return hit?.object ?? null;
    this.prepareSurfacePicker();
    // The other picker was not prepared, so a drag has to prepare the one it reads.
    this.dragPickReady = false;
    return this.isCovered(x, y, hit.distance) ? null : hit.object;
  }

  /**
   * The UI Elements that a rectangle of the view touches, without those that meshes hide there.
   * @param overMesh Meshes were picked there too, whose depth has to be compared.
   */
  private elementsIn(rect: Rect, overMesh: boolean): TouchedElement[] {
    const touched = elementsIn(rect, this.sync.elements(), this.view);
    if (!overMesh || touched.length === 0) return touched;
    this.prepareSurfacePicker();
    this.dragPickReady = false;
    return touched.filter(({ corners, area }) => {
      const sum = area.reduce((a, b) => ({ x: a.x + b.x, y: a.y + b.y }));
      const middle = { x: sum.x / area.length, y: sum.y / area.length };
      // A few points of it are enough to tell, half way to its corners so none is on an edge.
      const halfWay = area.map(({ x, y }) => ({ x: (x + middle.x) / 2, y: (y + middle.y) / 2 }));
      return [middle, ...halfWay].some(({ x, y }) => {
        const distance = hitCorners(this.view.ray(x, y), corners);
        return distance !== null && !this.isCovered(x, y, distance);
      });
    });
  }

  /** Whether a mesh is nearer than this at a point of the view. Prepare the surface picker before. */
  private isCovered(x: number, y: number, distance: number): boolean {
    const ratio = this.app.graphicsDevice.maxPixelRatio;
    const camera = this.editorCamera.camera;
    const point = pickWorldPoint(this.surfacePicker, camera, x * ratio, y * ratio);
    if (!point) return false;
    const ray = this.view.ray(x, y);
    const depth = new PcVec3(...point).sub(ray.origin).dot(ray.direction);
    // UI that lies on a surface, such as a sign on a wall, is on top of it.
    return depth < distance * (1 - SURFACE_TOLERANCE);
  }

  private preparePicker(picker = this.picker): void {
    const ratio = this.app.graphicsDevice.maxPixelRatio;
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * ratio));
    picker.resize(width, height);
    // Only what is edited can be picked, not the scene around an open prefab.
    const showsContext = this.contextRoot.enabled;
    this.contextRoot.enabled = false;
    try {
      this.sync.drawFilled(() =>
        picker.prepare(this.editorCamera.camera, this.app.scene, [this.worldLayer]),
      );
    } finally {
      this.contextRoot.enabled = showsContext;
    }
  }

  private objectsOf(ids: readonly string[]): GameObject[] {
    return ids.flatMap((id) => this.editor.scene.findById(id) ?? []);
  }

  /** The GameObjects whose meshes or splats are visible in a rectangle. */
  private async pickMeshes(rect: Rect): Promise<GameObject[]> {
    this.dragPickReady = false;
    this.preparePicker();
    const area = toDevicePixels(rect, this.app.graphicsDevice.maxPixelRatio);
    const hits = await this.picker.getSelectionAsync(area.x, area.y, area.width, area.height);
    return hits.flatMap(
      (hit) => this.sync.objectFor(hit instanceof MeshInstance ? hit.node : hit.entity) ?? [],
    );
  }

  // --- Gizmos ----------------------------------------------------------------------------

  /** Objects the gizmo moves: the selection minus children of selected objects, active last. */
  private gizmoTargets(): GameObject[] {
    const { editor } = this;
    const active = editor.activeObject;
    const top = editor.topLevelSelection().filter((object) => this.isMovable(object));
    // The gizmo takes its local orientation from the last node, which should be the active one.
    return active && top.includes(active) ? [...top.filter((o) => o !== active), active] : top;
  }

  /** The parents that get a dot, if any do now. */
  private dottedParents(): Iterable<GameObject> {
    const shows = this.showsGizmo('parentDots') && this.editor.packageTool === null;
    if (!shows) return [];
    return [...parentsOf(this.editor.selection)].filter((object) => this.isInView(object));
  }

  private updateGizmo(): void {
    for (const gizmo of Object.values(this.gizmos)) gizmo.detach();
    const shows = this.showsGizmo('transformGizmos') && this.editor.packageTool === null;
    const rectTarget = shows ? this.rectGizmoTarget() : null;
    // Left attached while it stays the target, so a drag under way goes on.
    this.rectGizmo.attach(rectTarget);
    // A Screen keeps its arrows and handles: the rect gizmo only changes its size.
    if (!shows || rectTarget?.hasComponent('element')) return;
    if (this.editor.uiView) this.applySnap(); // Its steps are those of the Screen around them.
    const entities = this.gizmoTargets().flatMap((o) => this.sync.entityFor(o) ?? []);
    if (entities.length > 0) this.gizmos[this.editor.tool].attach(entities);
  }

  /**
   * The object that gets the rect gizmo with the Move or Scale tool: the only selected object, if
   * it has a UI Element or Screen. Rotate keeps its rings only.
   */
  private rectGizmoTarget(): GameObject | null {
    const { selection, tool } = this.editor;
    const [object] = selection;
    if (selection.length !== 1 || !object || tool === 'rotate') return null;
    // The squares of a Screen that covers the window only change what the UI view shows it for.
    const isPreviewed = this.editor.uiView && this.editor.shownOverlays().includes(object);
    if (!this.isMovable(object) && !isPreviewed) return null;
    const entity = this.sync.entityFor(object);
    if (object.hasComponent('element') && entity?.element) return object;
    return object.hasComponent('screen') && entity?.screen ? object : null;
  }

  /** Turns the Move and Rotate gizmos as the gizmo space says. Scale is always local. */
  private applySpace(): void {
    this.gizmos.translate.setSpace(this.editor.space);
    this.gizmos.rotate.setSpace(this.editor.space);
  }

  /** Whether drags snap now: snapping is on or `Ctrl` is held. */
  private get snaps(): boolean {
    return this.editor.snap.enabled || this.snapHeld;
  }

  /**
   * Gizmo drags snap while snapping is on or `Ctrl` is held: moves as the snap mode says, which can
   * be by whole steps of units along each axis; rotations by whole steps of degrees and scale
   * factors by whole steps in every mode. In the UI view, moves are always by steps, of units of the UI.
   */
  private applySnap(): void {
    const { uiView, snap } = this.editor;
    const { mode, move, rotate, scale } = snap;
    for (const gizmo of Object.values(this.gizmos)) gizmo.snap = this.snaps;
    this.gizmos.translate.snapIncrement = uiView ? move * this.uiUnit() : move;
    this.gizmos.translate.snapper =
      uiView || mode === 'increment'
        ? null
        : (offset, constraint) =>
            this.moveSnap.snap(
              this.editor.snap,
              offset,
              constraint,
              this.pointer.x,
              this.pointer.y,
            );
    this.gizmos.rotate.snapAngleIncrement = rotate;
    this.gizmos.scale.snapIncrement = scale;
    if (!this.snaps) this.moveSnap.release();
  }

  private startMoveSnap(): void {
    const moving = this.gizmoTargets();
    const last = moving.at(-1);
    if (!last) return;
    // In Local space each object moves along its own axes, and the gizmo is on the last one.
    const isLocal = this.editor.space === 'local';
    this.moveSnap.start({
      moving,
      together: isLocal ? [last] : moving,
      active: isLocal ? last : (this.editor.activeObject ?? last),
    });
  }

  /** Where a vertex goes that is dragged with `V`, away from other vertices. */
  private snapFree(from: Readonly<Vec3>, to: Readonly<Vec3>): Vec3 {
    const { mode, move, grid } = this.editor.snap;
    if (this.snaps && mode === 'increment') return snapToSteps(from, to, move);
    if (this.snaps && mode === 'grid') return snapToGrid(to, grid);
    return [...to];
  }

  private setSnapHeld(held: boolean): void {
    if (held === this.snapHeld) return;
    this.snapHeld = held;
    this.applySnap();
  }

  private detachGizmos(): void {
    for (const gizmo of Object.values(this.gizmos)) gizmo.detach();
    this.rectGizmo.attach(null);
  }

  /**
   * Copies the local transforms of entities a gizmo or vertex snapping moved into the scene.
   * @param mode The gizmo. An object of a running game can turn or grow by itself meanwhile, so there only
   *   what that gizmo changes is copied.
   */
  private writeBack(objects: readonly GameObject[], mode?: ToolMode): void {
    const isLive = this.options.picture !== undefined;
    // Several objects turn and grow around a point between them, which also moves them.
    const moves = !isLive || mode === 'translate' || mode === undefined || objects.length > 1;
    const turns = !isLive || mode === 'rotate';
    const scales = !isLive || mode === 'scale';
    for (const object of objects) {
      const entity = this.sync.entityFor(object);
      if (!entity) continue;
      const p = entity.getLocalPosition();
      const r = entity.getLocalEulerAngles();
      const s = entity.getLocalScale();
      object.transform.set(
        {
          ...(moves ? { position: [p.x, p.y, p.z] } : {}),
          ...(turns ? { rotation: [r.x, r.y, r.z] } : {}),
          ...(scales ? { scale: [s.x, s.y, s.z] } : {}),
        },
        this, // SceneSync ignores changes from this source: the entity already has them.
      );
    }
  }

  // --- Framing ---------------------------------------------------------------------------

  /** The box around what the objects and their children draw, or null if they draw nothing. */
  private boundsOf(objects: readonly GameObject[]): BoundingBox | null {
    const bounds = new BoundingBox();
    let hasBounds = false;
    const include = (box: BoundingBox): void => {
      if (hasBounds) bounds.add(box);
      else bounds.copy(box);
      hasBounds = true;
    };
    const nodes = objects.flatMap((o) => [...o.walk()]).filter((node) => this.isInView(node));
    const entities = new Set(nodes.flatMap((node) => this.sync.entityFor(node) ?? []));
    for (const corner of framedCorners(entities)) include(new BoundingBox(corner, new PcVec3()));
    for (const entity of entities) {
      for (const mesh of entity.render?.meshInstances ?? []) include(mesh.aabb);
      if (entity.sprite?.aabb) include(entity.sprite.aabb);
      const splatBounds = entity.gsplat?.customAabb;
      if (splatBounds) {
        const worldBounds = new BoundingBox();
        worldBounds.setFromTransformedAabb(splatBounds, entity.getWorldTransform());
        include(worldBounds);
      }
    }
    return hasBounds ? bounds : null;
  }

  private frame(objects: readonly GameObject[]): void {
    const { picture } = this.options;
    if (this.editor.uiView) {
      const shown = objects.filter((object) => this.isInView(object));
      if (shown.length > 0) this.editorCamera.showFlat(this.flatViewOf(shown));
      return;
    }
    if (picture) {
      void picture.boundsOf(objects.map(({ id }) => id)).then((bounds) => {
        // As close as to something small, if it is only a place.
        if (bounds) this.editorCamera.frame(bounds.center, bounds.radius || 1);
      });
      return;
    }
    const bounds = this.boundsOf(objects);
    if (bounds) {
      const c = bounds.center;
      this.editorCamera.frame([c.x, c.y, c.z], bounds.halfExtents.length());
    } else {
      // No meshes: frame the objects' positions.
      const points = objects.flatMap((o) => {
        const p = this.sync.entityFor(o)?.getPosition();
        return p ? [p] : [];
      });
      if (points.length === 0) return;
      const center = points
        .reduce((sum, p) => sum.add(p), new PcVec3())
        .mulScalar(1 / points.length);
      const radius = Math.max(1, ...points.map((p) => p.distance(center)));
      this.editorCamera.frame([center.x, center.y, center.z], radius);
    }
  }

  // --- Placing Project assets and Hierarchy objects ---------------------------------------

  private endDrag(): void {
    this.gamePoint.point = null;
    this.dragPickReady = false;
    this.sceneDrag.end();
    this.dropMarker.remove();
  }

  /** Reuse the pre-preview image so a transparent material cannot change its own drop target. */
  private dragTarget(x: number, y: number): DragTarget {
    if (this.options.picture) return this.sceneDrag.isMaterial ? null : this.gamePointAt(x, y);
    if (this.sceneDrag.isPrefab) return this.prefabPointAt(x, y);
    if (!this.sceneDrag.isMaterial) return this.groundPointAt(x, y);
    if (!this.dragPickReady) {
      this.sceneDrag.leave();
      this.preparePicker();
      this.dragPickReady = true;
    }
    // Read one pixel synchronously so even a quick release uses the actual drop coordinates.
    const ratio = this.app.graphicsDevice.maxPixelRatio;
    const [hit] = this.picker.getSelection(x * ratio, y * ratio);
    return hit instanceof MeshInstance ? this.sync.materialSlot(hit) : null;
  }

  private prepareSurfacePicker(): void {
    // Exclude the preview, and make transparent surfaces compete for the closest depth too.
    this.previewRoot.enabled = false;
    const transparent = new Set(
      this.worldLayer.meshInstances.flatMap(({ material }) =>
        material && !material.depthWrite ? [material] : [],
      ),
    );
    for (const material of transparent) material.depthWrite = true;
    try {
      this.preparePicker(this.surfacePicker);
      this.dragPickReady = true;
    } finally {
      for (const material of transparent) material.depthWrite = false;
      this.previewRoot.enabled = true;
    }
  }

  /** Read synchronously, so the prefab keeps up with the pointer and drops where it is shown. */
  private prefabPointAt(x: number, y: number): Vec3 {
    if (!this.dragPickReady) this.prepareSurfacePicker();
    const ratio = this.app.graphicsDevice.maxPixelRatio;
    const camera = this.editorCamera.camera;
    const hit = pickWorldPoint(this.surfacePicker, camera, x * ratio, y * ratio);
    return hit ?? this.groundPointAt(x, y);
  }

  /**
   * What is under the pointer in the picture of the game: a surface for a prefab, else the ground. The
   * game answers a moment later, so until then it is what was there just before.
   */
  private gamePointAt(x: number, y: number): Vec3 {
    const { gamePoint } = this;
    if (this.sceneDrag.isPrefab && !gamePoint.isAsked) {
      gamePoint.isAsked = true;
      void this.options.picture?.pointAt(x, y).then((point) => {
        gamePoint.isAsked = false;
        gamePoint.point = point;
      });
    }
    return gamePoint.point ?? this.groundPointAt(x, y);
  }

  private onDragOver(e: DragEvent): void {
    if (!e.dataTransfer) return;
    const { x, y } = this.localPoint(e);
    if (this.editor.uiView) {
      if (!this.draggedUi()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      this.showDropMarker(x, y);
      return;
    }
    const point = this.dragTarget(x, y);
    if (!this.sceneDrag.show(e.dataTransfer, point)) return;
    e.preventDefault();
    const showsPivot = this.sceneDrag.showsPivot || this.options.picture !== undefined;
    if (!showsPivot || !Array.isArray(point)) return;
    // Keep the pivot visible while the asset is loading.
    const pivot = this.editorCamera.camera.worldToScreen(new PcVec3(...point));
    this.showDropMarker(pivot.x, pivot.y);
  }

  private showDropMarker(x: number, y: number): void {
    this.dropMarker.style.transform = `translate(${x}px, ${y}px)`;
    if (!this.dropMarker.isConnected) this.container.appendChild(this.dropMarker);
  }

  private onDrop(e: DragEvent): void {
    const { x, y } = this.localPoint(e);
    if (!e.dataTransfer) return;
    const isDropped = this.editor.uiView
      ? this.dropUi(x, y)
      : this.sceneDrag.drop(e.dataTransfer, this.dragTarget(x, y));
    if (!isDropped) return;
    e.preventDefault();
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

const AROUND_OPACITY = 0.3;

/** How the scene looks around an open prefab: grey and see-through, so the prefab stands out. */
function createGreyedOutMaterial(): StandardMaterial {
  const material = new StandardMaterial();
  material.name = 'Scene Around Prefab';
  material.diffuse = new Color(0.5, 0.52, 0.56);
  material.opacity = AROUND_OPACITY;
  material.blendType = BLEND_NORMAL;
  material.depthWrite = false;
  material.update();
  return material;
}

/** A light from above, for a prefab that is shown without the scene's lights around it. */
function createPrefabLight(): Entity {
  const entity = new Entity('Prefab Mode Light');
  entity.addComponent('light', { type: 'directional', intensity: 1, castShadows: false });
  entity.setEulerAngles(45, 30, 0);
  entity.enabled = false;
  return entity;
}

/**
 * An endless ground grid whose line spacing follows the zoom. It gets its own layer, after the
 * scene and before the gizmos, so it is never picked when clicking objects.
 */
function createGrid(app: Application, camera: Entity): { grid: Grid; layer: Layer } {
  const layer = new Layer({ name: 'Editor Grid' });
  app.scene.layers.push(layer);
  if (camera.camera) camera.camera.layers = [...camera.camera.layers, layer.id];

  const grid = new Grid(app.graphicsDevice);
  grid.spacing = 1;
  grid.subdivisions = 10;
  grid.setTheme({
    major: new Color(0.55, 0.55, 0.58, 0.55),
    minor: new Color(0.45, 0.45, 0.48, 0.35),
    axis: {
      x: new Color(0.85, 0.32, 0.32),
      y: new Color(0.4, 0.75, 0.35),
      z: new Color(0.3, 0.5, 0.9),
    },
  });
  const entity = new Entity('Editor Grid');
  entity.addComponent('render', {
    meshInstances: grid.meshInstances,
    castShadows: false,
    layers: [layer.id],
  });
  app.root.addChild(entity);
  return { grid, layer };
}
