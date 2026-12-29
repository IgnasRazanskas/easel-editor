import {
  BlendState,
  BoundingBox,
  Color,
  drawQuadWithShader,
  Entity,
  FILTER_NEAREST,
  Grid,
  Layer,
  LAYERID_DEPTH,
  LAYERID_IMMEDIATE,
  LAYERID_SKYBOX,
  LAYERID_UI,
  LAYERID_WORLD,
  MeshInstance,
  OutlineRenderer,
  Picker,
  PIXELFORMAT_RGBA8,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  RenderPass,
  RenderTarget,
  SEMANTIC_POSITION,
  ShaderUtils,
  Texture,
  Vec2,
  Vec3,
  Vec4,
} from 'playcanvas';
import { cameraSettings } from '../../projects/template/src/easel/lighting.js';
// It gives cameras their `postProcessing`.
import '../../projects/template/src/easel/post-processing.js';
import { isOverlayCamera } from '../../projects/template/src/easel/world-ui.js';

/**
 * @typedef {import('playcanvas').AppBase} Application
 * @typedef {import('playcanvas').CameraComponent} CameraComponent
 * @typedef {import('../../../shared/live-picture').LiveLook} LiveLook
 * @typedef {import('../../../shared/live-picture').LiveQuestion} LiveQuestion
 * @typedef {import('../../../shared/live-picture').LivePictureReport} LivePictureReport
 *
 * @typedef {object} Pictures - The page around the game, see `in-editor.html`.
 * @property {HTMLCanvasElement} scene - Gets the picture of the Scene view. Hidden while nobody sees it.
 * @property {boolean} showsGame - Whether the picture of the game itself can be seen.
 */

/** Like the Scene view of the editor. */
const BACKGROUND = new Color(0.19, 0.19, 0.2);
const OUTLINE_COLOR = new Color(1, 0.6, 0.15);
const GRID_THEME = {
  major: new Color(0.55, 0.55, 0.58, 0.55),
  minor: new Color(0.45, 0.45, 0.48, 0.35),
  axis: {
    x: new Color(0.85, 0.32, 0.32),
    y: new Color(0.4, 0.75, 0.35),
    z: new Color(0.3, 0.5, 0.9),
  },
};
const MAX_PIXEL_RATIO = 2;
/** What it shows even if no camera of the game does. */
const LAYERS = [LAYERID_WORLD, LAYERID_DEPTH, LAYERID_SKYBOX, LAYERID_IMMEDIATE, LAYERID_UI];

/**
 * Draws the running game once more for the Scene view of the editor, from the camera that the user moves
 * there. It is the same world with the same objects, and the cameras of the game know nothing of it.
 */
export class SceneView {
  /** @type {LiveLook | null} */
  look = null;
  /** @type {(LiveQuestion & { number: number })[]} */
  questions = [];
  isFinding = false;
  /** The places that the editor knows, by the entity. @type {Map<Entity, number[]>} */
  places = new Map();
  /** What is only there once the Scene view was shown. @type {Studio | null} */
  studio = null;

  /**
   * @param {Application} app
   * @param {import('./live-view.js').LiveView} objects
   * @param {Pictures} pictures
   */
  constructor(app, objects, pictures) {
    this.app = app;
    this.objects = objects;
    this.pictures = pictures;
    /** Gets what the editor has to know after each picture. @type {(report: LivePictureReport) => void} */
    this.onReport = () => undefined;
    const draw = app.renderComposition;
    // Each picture of the game is drawn with one call after this event. Scripts can make others.
    let isDue = false;
    app.on('prerender', () => (isDue = true));
    app.renderComposition = (composition) => {
      if (!isDue) return draw.call(app, composition);
      isDue = false;
      const isShown = this.look !== null && !pictures.scene.hidden;
      if (isShown) this.draw((layers) => draw.call(app, layers));
      if (pictures.showsGame || !isShown) return draw.call(app, composition);
      // Nobody sees what is on the screen of the game, only what it draws for the world.
      const cameras = app.systems.camera.cameras.filter((camera) => !camera.renderTarget);
      without(cameras, () => draw.call(app, composition));
    };
  }

  /** @param {import('../../../shared/live-picture').LivePictureRequest} request */
  take({ look, questions = [] }) {
    if (look) {
      this.look = { ...this.look, ...look };
      if (look.follow) this.places.clear(); // the editor wants to hear of all of them
    }
    this.questions.push(...questions);
  }

  /** @param {(composition: import('playcanvas').LayerComposition) => void} render */
  draw(render) {
    const { app, look } = this;
    this.studio ??= new Studio(app);
    const { studio } = this;
    const cameras = [...app.systems.camera.cameras];
    const size = pixelsOf(this.pictures.scene);
    studio.prepare(look, size, cameras, this.entities(look.selection));
    without(cameras, () =>
      studio.draw(() => {
        render(app.scene.layers);
        void this.answerNext(size);
      }),
    );
    studio.copy(this.pictures.scene);
    const moved = this.findMoved(look.follow);
    if (moved.length > 0) this.onReport({ moved, answers: [] });
  }

  /** One after the other, as they share the picker. Call it while the picture is drawn. */
  async answerNext(size) {
    if (this.isFinding) return;
    const question = this.questions.shift();
    if (!question) return;
    this.isFinding = true;
    let found = {};
    try {
      found = await this.find(question, size);
    } catch (error) {
      console.warn('Could not look into the Scene view:', error);
    }
    this.isFinding = false;
    this.onReport({ moved: [], answers: [{ number: question.number, ...found }] });
  }

  entities(ids) {
    return ids.flatMap((id) => this.app.getEntityFromIndex(id) ?? []);
  }

  /** The places that are not what the editor knows. Those of parents come first, as others need them. */
  findMoved(ids) {
    const { places } = this;
    const moved = [];
    const seen = new Set();
    const visit = (entity) => {
      if (!entity || seen.has(entity) || !this.objects.known.has(entity.guid)) return;
      seen.add(entity);
      visit(entity.parent);
      const place = placeOf(entity);
      if (places.get(entity)?.every((number, i) => number === place[i])) return;
      places.set(entity, place);
      moved.push([entity.guid, ...place]);
    };
    for (const entity of this.entities(ids)) visit(entity);
    for (const entity of places.keys()) if (!seen.has(entity)) places.delete(entity);
    return moved;
  }

  /** @param {LiveQuestion} question */
  async find(question, size) {
    if (question.kind === 'bounds') return { bounds: boundsOf(this.entities(question.ids)) };
    const { picker, camera } = this.studio;
    picker.resize(size.width, size.height);
    const { layers } = this.app.scene;
    picker.prepare(
      camera,
      this.app.scene,
      camera.layers.flatMap((id) => layers.getLayerById(id) ?? []),
    );
    if (question.kind === 'point') {
      const [x, y] = question.at;
      const point = await picker.getWorldPointAsync(x * size.ratio, y * size.ratio);
      return point ? { point: [point.x, point.y, point.z] } : {};
    }
    const [x, y, width, height] = question.rect.map((value) => value * size.ratio);
    const hits = await picker.getSelectionAsync(x, y, width, height);
    const ids = hits.flatMap((hit) => {
      const node = hit instanceof MeshInstance ? hit.node : hit.entity;
      return this.objectOf(node)?.guid ?? [];
    });
    return { ids: [...new Set(ids)] };
  }

  /** The entity in the Hierarchy that a node belongs to. */
  objectOf(node) {
    let at = node;
    while (at && !(at instanceof Entity && this.objects.known.has(at.guid))) at = at.parent;
    return at;
  }
}

/** The camera of the Scene view and what only it sees. The scripts of the game find nothing of it. */
class Studio {
  target = null;
  /** The meshes with an outline. */
  outlined = new Set();
  shownEffects = null;

  constructor(app) {
    this.app = app;
    const { graphicsDevice: device, scene } = app;
    // Like the root of an app, but apart from the one of the game.
    this.root = new Entity('Scene View', app);
    this.root._enabledInHierarchy = true;

    this.gridLayer = new Layer({ name: 'Scene View Grid' });
    this.silhouettes = new Layer({ name: 'Scene View Silhouettes' });
    this.overlay = new Layer({ name: 'Scene View Outlines' });
    for (const layer of [this.gridLayer, this.silhouettes, this.overlay]) scene.layers.push(layer);

    const eye = new Entity('Scene View Camera', app);
    eye.addComponent('camera', { enabled: false, clearColor: BACKGROUND, layers: [] });
    this.root.addChild(eye);
    this.eye = eye;
    this.camera = eye.camera;
    this.effects = this.camera.postProcessing;
    this.effects.isManual = true;
    // The outlines come after it, and stay sharp.
    this.effects.lastLayer = this.gridLayer.id;

    this.grid = new Grid(device);
    this.grid.spacing = 1;
    this.grid.subdivisions = 10;
    this.grid.setTheme(GRID_THEME);
    const floor = new Entity('Scene View Grid', app);
    this.root.addChild(floor);
    for (const mesh of this.grid.meshInstances) mesh.node = floor;
    this.gridLayer.addMeshInstances(this.grid.meshInstances, true);

    this.outlines = new OutlineRenderer(app, this.silhouettes);
    this.root.addChild(this.outlines.outlineCameraEntity);
    this.outlines.outlineCameraEntity.enabled = false;
    // Also finds what can be seen through, such as glass, and how far away everything is.
    this.picker = new Picker(app, 1, 1, true);
    this.copyShader = createCopyShader(device);
    this.blank = new RenderPass(device);
  }

  /**
   * @param {LiveLook} look
   * @param {{ width: number, height: number }} size - In pixels.
   * @param {CameraComponent[]} cameras - Those of the game that are on.
   * @param {Entity[]} selection
   */
  prepare(look, size, cameras, selection) {
    const { app, camera, eye, grid, gridLayer, overlay } = this;
    const { position, rotation, fov, near, far, orthoHeight } = look.camera;
    eye.setPosition(...position);
    eye.setRotation(...rotation);
    // UI that covers the window has no place in the world.
    const inWorld = cameras.filter((c) => !c.renderTarget && !isOverlayCamera(c));
    const seen = inWorld.flatMap((c) => c.layers);
    const layers = [...new Set([...LAYERS, ...seen, gridLayer.id, overlay.id])];
    if (layers.join() !== camera.layers.join()) camera.layers = layers;
    Object.assign(camera, {
      ...cameraSettings(app),
      fov,
      nearClip: near,
      farClip: far,
      projection: orthoHeight === null ? PROJECTION_PERSPECTIVE : PROJECTION_ORTHOGRAPHIC,
      orthoHeight: orthoHeight ?? 1,
      renderTarget: this.targetOf(size),
    });
    gridLayer.enabled = look.grid !== null;
    if (look.grid) grid.fadeRange = new Vec2(...look.grid);

    const effects = look.effects ? findEffects(cameras, selection) : null;
    if (effects !== this.shownEffects) {
      this.shownEffects = effects;
      // What is in focus depends on where the camera is, so here everything stays sharp.
      const { depthOfField } = effects ?? {};
      this.effects.show(
        effects && { ...effects, depthOfField: { ...depthOfField, enabled: false } },
      );
    }
    this.outline(selection);
  }

  outline(selection) {
    const { outlines } = this;
    const entities = selection.filter(({ enabled, render }) => enabled && render?.enabled);
    // Scripts can replace the meshes of an object that stays selected.
    const meshes = new Set(entities.flatMap(({ render }) => render.meshInstances));
    const { outlined } = this;
    if (meshes.size === outlined.size && [...meshes].every((mesh) => outlined.has(mesh))) return;
    this.outlined = meshes;
    outlines.removeAllEntities();
    for (const entity of entities) outlines.addEntity(entity, OUTLINE_COLOR, false);
  }

  /** Has the camera on while `render` draws its picture. */
  draw(render) {
    const { app, camera, eye, outlines, effects, root } = this;
    const { outlineCameraEntity } = outlines;
    const hasOutlines = this.outlined.size > 0;
    camera.enabled = true;
    outlineCameraEntity.enabled = hasOutlines;
    if (hasOutlines) outlines.frameUpdate(eye, this.overlay, false);
    effects.prepare();
    root.syncHierarchy();
    try {
      render();
    } finally {
      effects.finish();
      camera.enabled = false;
      outlineCameraEntity.enabled = false;
      app.graphicsDevice.setBlendState(BlendState.NOBLEND);
    }
  }

  /**
   * Puts the picture onto a canvas of the page. Only the one of the game can be drawn on, so the picture
   * goes there first, in parts if it does not fit, and is taken from there before anybody sees it.
   * @param {HTMLCanvasElement} canvas
   */
  copy(canvas) {
    const { app, target } = this;
    const { graphicsDevice: device } = app;
    const { width, height } = target;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    this.context ??= canvas.getContext('2d', { alpha: false });
    const { scope } = device;
    for (let y = 0; y < height; y += device.height) {
      for (let x = 0; x < width; x += device.width) {
        const w = Math.min(device.width, width - x);
        const h = Math.min(device.height, height - y);
        scope.resolve('easelPicture').setValue(target.colorBuffer);
        scope
          .resolve('easelPart')
          .setValue([x / width, 1 - (y + h) / height, w / width, h / height]);
        // It counts from the bottom.
        const place = new Vec4(0, device.height - h, w, h);
        drawQuadWithShader(device, null, this.copyShader, place, place);
        // Only then the canvas has it.
        device.frameEnd();
        this.context?.drawImage(device.canvas, 0, 0, w, h, x, y, w, h);
        device.frameStart();
      }
    }
    // Cameras of the game can draw over what is there.
    const { blank } = this;
    blank.init(null);
    if (device.isWebGPU && device.samples > 1) blank.setStoreColor(true);
    blank.setClearColor(Color.BLACK);
    blank.setClearDepth(1);
    blank.setClearStencil(0);
    blank.render();
  }

  targetOf({ width, height }) {
    if (this.target?.width === width && this.target.height === height) return this.target;
    const { graphicsDevice: device } = this.app;
    this.target?.colorBuffer.destroy();
    this.target?.destroy();
    const colorBuffer = new Texture(device, {
      name: 'Scene View',
      width,
      height,
      format: PIXELFORMAT_RGBA8,
      mipmaps: false,
      minFilter: FILTER_NEAREST,
      magFilter: FILTER_NEAREST,
    });
    this.target = new RenderTarget({ colorBuffer, depth: true, samples: 4 });
    return this.target;
  }
}

/** Calls `action` while some cameras are off. They are on again in the same order. */
function without(cameras, action) {
  for (const camera of cameras) camera.enabled = false;
  try {
    action();
  } finally {
    for (const camera of cameras) camera.enabled = true;
  }
}

/** The size of a canvas in the page, in pixels of the screen. */
function pixelsOf(canvas) {
  const ratio = Math.min(devicePixelRatio, MAX_PIXEL_RATIO);
  const pixels = (length) => Math.max(1, Math.round(length * ratio));
  return { width: pixels(canvas.clientWidth), height: pixels(canvas.clientHeight), ratio };
}

/** The effects of the camera selected last, or else of the first one that has any. */
function findEffects(cameras, selection) {
  const selected = selection.findLast(({ camera }) => camera)?.camera;
  const shown = selected ? [selected] : cameras;
  const isOn = ({ postProcessing }) => postProcessing?.enabled && postProcessing.hasEffects;
  return shown.find(isOn)?.postProcessing.values ?? null;
}

function placeOf(entity) {
  const p = entity.getLocalPosition();
  const r = entity.getLocalRotation();
  const s = entity.getLocalScale();
  return [p.x, p.y, p.z, r.x, r.y, r.z, r.w, s.x, s.y, s.z];
}

/** The ball around what entities draw, with what is in them, or around where they are. */
function boundsOf(entities) {
  const boxes = [];
  for (const entity of new Set(entities.flatMap((entity) => entity.find(isEntity)))) {
    const { render, model, sprite, element, gsplat } = entity;
    for (const mesh of render?.meshInstances ?? model?.meshInstances ?? []) boxes.push(mesh.aabb);
    if (sprite?.aabb) boxes.push(sprite.aabb);
    if (element?.aabb && !element.screen?.screen.screenSpace) boxes.push(element.aabb);
    if (gsplat?.customAabb) {
      const box = new BoundingBox();
      box.setFromTransformedAabb(gsplat.customAabb, entity.getWorldTransform());
      boxes.push(box);
    }
  }
  if (boxes.length === 0) {
    for (const entity of entities) boxes.push(new BoundingBox(entity.getPosition(), Vec3.ZERO));
  }
  const [first, ...others] = boxes;
  if (!first) return undefined;
  const bounds = first.clone();
  for (const box of others) bounds.add(box);
  const { x, y, z } = bounds.center;
  return { center: [x, y, z], radius: bounds.halfExtents.length() };
}

const isEntity = (node) => node instanceof Entity;

function createCopyShader(device) {
  return ShaderUtils.createShader(device, {
    uniqueName: 'EaselSceneViewCopy',
    attributes: { vertex_position: SEMANTIC_POSITION },
    vertexChunk: 'fullscreenQuadVS',
    fragmentGLSL: `
      varying vec2 vUv0;
      uniform sampler2D easelPicture;
      uniform vec4 easelPart;
      void main(void) {
        vec2 uv = vUv0 * easelPart.zw + easelPart.xy;
        gl_FragColor = vec4(texture2D(easelPicture, getImageEffectUV(uv)).rgb, 1.0);
      }
    `,
    fragmentWGSL: `
      varying vUv0: vec2f;
      uniform easelPart: vec4f;
      var easelPicture: texture_2d<f32>;
      var easelPictureSampler: sampler;
      @fragment
      fn fragmentMain(input: FragmentInput) -> FragmentOutput {
        var output: FragmentOutput;
        let uv = input.vUv0 * uniform.easelPart.zw + uniform.easelPart.xy;
        let color = textureSample(easelPicture, easelPictureSampler, getImageEffectUV(uv));
        output.color = vec4f(color.rgb, 1.0);
        return output;
      }
    `,
  });
}
