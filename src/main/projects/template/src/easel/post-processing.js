import {
  AppBase,
  CameraComponent,
  CameraFrame,
  CameraFrameEffect,
  Color,
  COMPOSESLOT_LDR,
  COMPOSESLOT_OUTPUT,
  FramePassCameraFrame,
  LAYERID_UI,
  SmaaEffect,
  SSAOTYPE_COMBINE,
  SSAOTYPE_NONE,
  Vec4,
} from 'playcanvas';
import { postProcessingSettings } from './post-processing-settings.js';

/**
 * Post-processing effects of cameras, from the profiles of the Easel editor. A camera without effects
 * draws straight to the screen as always and costs nothing more.
 */

/** Film has 24 pictures a second. */
const GRAIN_RATE = 24;
/** The seeds of the grain start over after this many pictures, before they lose precision. */
const GRAIN_SEEDS = 1021;
/** What the engine calls a bloom of 1. */
const FULL_BLOOM = 0.3;
/** How fast ambient occlusion gets darker in corners. Lower values make whole surfaces grey. */
const OCCLUSION_POWER = 6;

const apps = new WeakMap();
const cameras = new WeakMap();

// Scripts use these without an import, which could give them a second copy of this file.
define(CameraComponent, cameras, (camera) => new PostProcessing(camera));
define(AppBase, apps, (app) => new AppPostProcessing(app));

/** Gives everything of a class a `postProcessing`, which is made when it is first asked for. */
function define({ prototype }, known, create) {
  if ('postProcessing' in prototype) return;
  Object.defineProperty(prototype, 'postProcessing', {
    configurable: true,
    get() {
      if (!known.has(this)) known.set(this, create(this));
      return known.get(this);
    },
  });
}

/**
 * Shows a profile that changed on all cameras that have it.
 * @param {import('playcanvas').AppBase} app
 * @param {object} before - What was in the file.
 * @param {object} after
 */
export function replaceProfile(app, before, after) {
  for (const camera of app.root.findComponents('camera')) {
    const effects = cameras.get(camera);
    if (effects?.profile === before) effects.use(after);
  }
}

/** The effects of all cameras of an app. */
class AppPostProcessing {
  /** False turns them all off, for example with a quality setting of the player. */
  enabled = true;
  /** The cameras that have effects, which are looked at before every picture. */
  active = new Set();

  constructor(app) {
    app.on('prerender', () => {
      for (const effects of this.active) effects.prepare();
    });
    app.on('postrender', () => {
      for (const effects of this.active) effects.finish();
    });
  }
}

/** The effects of one camera, also of one without a profile. */
class PostProcessing {
  /** False hides them. */
  enabled = true;

  constructor(camera) {
    this.camera = camera;
    this.app = camera.system.app;
    this.profile = null;
    this.values = postProcessingSettings();
    this.hasEffects = false;
    this.hasConverted = false;
    this.background = new Color();
    this.converted = new Color();
    this.frame = null;
    /** The last layer that gets the effects. The editor has more of them after the UI. */
    this.lastLayer = LAYERID_UI;
    /** True if {@link prepare} is called by whoever draws the camera, as for a single picture. */
    this.isManual = false;
    this.isOld = true;
    // Moving the entity or switching it off keeps the component.
    camera.once('beforeremove', () => this.destroy());
  }

  /** A copy of all settings as they are now. */
  get settings() {
    return postProcessingSettings(this.values);
  }

  /**
   * Changes some settings, only for this camera.
   * @param {import('./post-processing-settings.js').PostProcessingChange} change
   */
  set(change) {
    const values = { ...this.values };
    for (const [effect, fields] of Object.entries(change)) {
      values[effect] = { ...values[effect], ...fields };
    }
    this.show(values);
  }

  /**
   * Shows a profile, without what {@link set} changed.
   * @param {object | null} [profile] - What is in the file. Without it, the profile it already has.
   */
  use(profile = this.profile) {
    this.profile = profile;
    this.show(profile);
  }

  show(values) {
    this.values = postProcessingSettings(values);
    this.isOld = true;
    this.hasEffects = Object.values(this.values).some(({ enabled }) => enabled);
    if (!this.hasEffects) this.release();
    if (this.isManual) return;
    const { active } = this.app.postProcessing;
    if (this.hasEffects) active.add(this);
    else active.delete(this);
  }

  /**
   * Makes the passes that the camera needs for the next picture. It has them only while it draws, so
   * cameras that wait for their turn take no memory of the graphics card.
   */
  prepare() {
    const { camera, app } = this;
    const isDrawn = this.isManual || (camera.enabled && camera.entity.enabled);
    const isOn = this.hasEffects && this.enabled && app.postProcessing.enabled;
    if (!isDrawn || !isOn || !this.canDraw()) {
      this.release();
      return;
    }
    if (!this.frame) {
      this.frame = new EffectFrame(app, camera, this.lastLayer);
      this.isOld = true;
    }
    this.frame.follow(this.isOld ? this.values : null);
    this.isOld = false;
    this.convertBackground();
  }

  /** Puts back what {@link prepare} changed for the picture. */
  finish() {
    if (this.hasConverted) this.camera.clearColor = this.background;
    this.hasConverted = false;
  }

  /** The passes give the background exposure and gamma like all else, which it already looks like. */
  convertBackground() {
    if (this.hasConverted) return;
    const { camera, app, background, converted } = this;
    background.copy(camera.clearColor);
    converted.linear(background);
    const exposure = app.scene.exposure || 1;
    converted.set(
      converted.r / exposure,
      converted.g / exposure,
      converted.b / exposure,
      background.a,
    );
    camera.clearColor = converted;
    this.hasConverted = true;
  }

  /** The effects need the whole picture, so they would erase what another camera drew before. */
  canDraw() {
    if (this.camera.clearColorBuffer) return true;
    if (!this.isWarned) {
      const name = this.camera.entity.name;
      console.warn(
        `"${name}" shows no post-processing, because its Clear Color is off and it draws over another camera. Give the profile to that one.`,
      );
    }
    this.isWarned = true;
    return false;
  }

  release() {
    this.finish();
    this.frame?.destroy();
    this.frame = null;
  }

  destroy() {
    this.finish();
    this.app.postProcessing.active.delete(this);
    this.release();
    cameras.delete(this.camera);
  }
}

/** The passes of the engine, with a vignette that fits a split screen, and film grain. */
class EffectFrame extends CameraFrame {
  constructor(app, camera, lastLayer) {
    super(app, camera);
    // UI in the world is behind what stands before it, so it needs the depth of the scene too.
    this.options.lastSceneLayerId = lastLayer;
    this.renderPassCamera.layersDirty = true;
    this.edges = new EdgeEffect(app.graphicsDevice);
    this.grain = new GrainEffect(app.graphicsDevice);
    this.smaa = null;
    this.addEffect(this.edges);
    this.addEffect(this.grain);
    this.target = camera.renderTarget;
    this.area = new Vec4(0, 0, 1, 1);
    this.pixels = { all: new Vec4(), part: new Vec4() };
  }

  destroy() {
    super.destroy();
    for (const effect of [this.edges, this.grain, this.smaa]) effect?.destroy();
  }

  /**
   * @param {object | null} settings - Null if they are the same as before.
   */
  follow(settings) {
    const { cameraComponent: camera, renderPassCamera: passes, rendering, target, area } = this;
    const isMoved = target !== camera.renderTarget || !area.equals(camera.rect);
    if (isMoved) {
      this.target = camera.renderTarget;
      area.copy(camera.rect);
      passes.layersDirty = true;
    }
    if (settings) this.apply(settings);
    const { toneMapping } = camera;
    if (settings || passes.layersDirty || rendering.toneMapping !== toneMapping) {
      rendering.toneMapping = toneMapping;
      this.smooth();
      this.update();
    }
    this.fit();
  }

  apply({ bloom, colorGrading, vignette, filmGrain, depthOfField, ambientOcclusion }) {
    this.bloom.intensity = bloom.enabled ? bloom.intensity * FULL_BLOOM : 0;
    this.bloom.threshold = bloom.threshold;
    this.bloom.blurLevel = Math.round(bloom.size);

    this.grading.enabled = colorGrading.enabled;
    this.grading.brightness = colorGrading.brightness;
    this.grading.contrast = colorGrading.contrast;
    this.grading.saturation = colorGrading.saturation;
    this.grading.tint.set(...colorGrading.tint);

    this.edges.settings = vignette;
    this.grain.settings = filmGrain;

    this.dof.enabled = depthOfField.enabled && depthOfField.blur > 0;
    this.dof.focusDistance = depthOfField.focusDistance;
    this.dof.focusRange = depthOfField.focusRange;
    this.dof.blurRadius = depthOfField.blur;
    this.dof.nearBlur = depthOfField.nearBlur;
    this.dof.highQuality = depthOfField.highQuality;

    const { enabled, intensity, radius, highQuality } = ambientOcclusion;
    this.ssao.type = enabled && intensity > 0 ? SSAOTYPE_COMBINE : SSAOTYPE_NONE;
    this.ssao.intensity = intensity;
    this.ssao.radius = radius;
    this.ssao.power = OCCLUSION_POWER;
    this.ssao.samples = highQuality ? 16 : 10;
    this.ssao.scale = highQuality ? 1 : 0.5;
  }

  /**
   * Smooths edges if the game does. Multisampling looks best, but with it the depth that some effects
   * read costs drawing all meshes once more. So these get a filter for the finished picture instead.
   */
  smooth() {
    const { device } = this;
    const samples = this.target?.samples ?? device.samples;
    const isSmooth = samples > 1;
    const needsDepth = this.dof.active || this.ssao.active;
    const usesFilter =
      isSmooth &&
      needsDepth &&
      this.cameraComponent.camera.fullSizeClearRect &&
      FramePassCameraFrame.isSceneTextureDepthSupported(device);
    this.rendering.samples = isSmooth && !usesFilter ? Math.min(samples, 4) : 1;
    if (usesFilter && !this.smaa) {
      this.smaa = new SmaaEffect(device);
      this.insertEffectBefore(this.smaa, 'taa');
    }
    if (this.smaa) this.smaa.enabled = usesFilter;
  }

  /** Keeps the picture of a camera in its part of the window, next to those of others. */
  fit() {
    const { area, pixels, device, target } = this;
    const { composePass } = this.renderPassCamera;
    const isWhole = area.x === 0 && area.y === 0 && area.z === 1 && area.w === 1;
    this.edges.setArea(area);
    if (isWhole) return;
    const { width, height } = target ?? device.backBuffer;
    const [left, bottom] = [Math.floor(area.x * width), Math.floor(area.y * height)];
    composePass.viewport = pixels.all.set(0, 0, width, height);
    composePass.scissor = pixels.part.set(
      left,
      bottom,
      Math.floor(area.z * width),
      Math.floor(area.w * height),
    );
    composePass.colorOps.clear = false;
  }
}

const EDGES = {
  glsl: `
    uniform vec4 easelEdges;
    uniform vec4 easelEdgesArea;
    uniform vec3 easelEdgesColor;
    vec3 applyEaselEdges(vec3 color, vec2 uv) {
      vec2 place = abs((uv - easelEdgesArea.xy) / easelEdgesArea.zw * 2.0 - 1.0);
      float edge = pow(length(pow(place, vec2(1.0 / easelEdges.z))), easelEdges.z);
      return mix(color, easelEdgesColor, easelEdges.w * smoothstep(easelEdges.x, easelEdges.y, edge));
    }
  `,
  wgsl: `
    uniform easelEdges: vec4f;
    uniform easelEdgesArea: vec4f;
    uniform easelEdgesColor: vec3f;
    fn applyEaselEdges(color: vec3f, uv: vec2f) -> vec3f {
      let place = abs((uv - uniform.easelEdgesArea.xy) / uniform.easelEdgesArea.zw * 2.0 - 1.0);
      let bend = uniform.easelEdges.z;
      let edge = pow(length(pow(place, vec2f(1.0 / bend))), bend);
      let amount = smoothstep(uniform.easelEdges.x, uniform.easelEdges.y, edge);
      return mix(color, uniform.easelEdgesColor, uniform.easelEdges.w * amount);
    }
  `,
};

/** The vignette of the engine is always around the whole window. */
class EdgeEffect extends CameraFrameEffect {
  settings = null;
  params = new Float32Array(4);
  area = new Float32Array([0, 0, 1, 1]);
  color = new Float32Array(3);

  constructor(device) {
    super(device, 'easelEdges', { slot: COMPOSESLOT_LDR, ...EDGES });
  }

  get active() {
    return this.settings?.enabled === true && this.settings.intensity > 0;
  }

  setArea({ x, y, z, w }) {
    // Pictures start at the top with WebGPU.
    this.area.set([x, this.device.isWebGPU ? 1 - y - w : y, z, w]);
  }

  update() {
    const { start, end, roundness, intensity, color } = this.settings;
    this.params.set([start, Math.max(end, start + 0.001), roundness, intensity]);
    this.color.set(color);
    this.setUniform('easelEdges', this.params);
    this.setUniform('easelEdgesArea', this.area);
    this.setUniform('easelEdgesColor', this.color);
  }
}

// Light hides grain, as on film.
const GRAIN = {
  glsl: `
    uniform vec4 easelGrain;
    float easelGrainAt(vec2 cell) {
      vec3 p = fract(vec3(cell, easelGrain.w) * vec3(0.1031, 0.1030, 0.0973));
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    vec3 applyEaselGrain(vec3 color, vec2 uv) {
      vec2 place = uv * easelGrain.yz - 0.5;
      vec2 cell = floor(place);
      vec2 part = place - cell;
      float low = mix(easelGrainAt(cell), easelGrainAt(cell + vec2(1.0, 0.0)), part.x);
      float high = mix(easelGrainAt(cell + vec2(0.0, 1.0)), easelGrainAt(cell + 1.0), part.x);
      float light = dot(color, vec3(0.299, 0.587, 0.114));
      float amount = easelGrain.x * mix(1.0, 0.3, clamp(light, 0.0, 1.0));
      return color + (mix(low, high, part.y) - 0.5) * amount;
    }
  `,
  wgsl: `
    uniform easelGrain: vec4f;
    fn easelGrainAt(cell: vec2f) -> f32 {
      var p = fract(vec3f(cell, uniform.easelGrain.w) * vec3f(0.1031, 0.1030, 0.0973));
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }
    fn applyEaselGrain(color: vec3f, uv: vec2f) -> vec3f {
      let place = uv * uniform.easelGrain.yz - 0.5;
      let cell = floor(place);
      let part = place - cell;
      let low = mix(easelGrainAt(cell), easelGrainAt(cell + vec2f(1.0, 0.0)), part.x);
      let high = mix(easelGrainAt(cell + vec2f(0.0, 1.0)), easelGrainAt(cell + 1.0), part.x);
      let light = dot(color, vec3f(0.299, 0.587, 0.114));
      let amount = uniform.easelGrain.x * mix(1.0, 0.3, clamp(light, 0.0, 1.0));
      return color + (mix(low, high, part.y) - 0.5) * amount;
    }
  `,
};

/** Noise that changes like film does, not faster on faster screens, and stops with the game. */
class GrainEffect extends CameraFrameEffect {
  settings = null;
  params = new Float32Array(4);
  time = 0;

  constructor(device) {
    super(device, 'easelGrain', { slot: COMPOSESLOT_OUTPUT, ...GRAIN });
  }

  get active() {
    return this.settings?.enabled === true && this.settings.intensity > 0;
  }

  update() {
    this.setUniform('easelGrain', this.params);
  }

  frameUpdate({ dt, renderWidth, renderHeight }) {
    this.time = (this.time + dt) % (GRAIN_SEEDS / GRAIN_RATE);
    const cell = Math.max(1, (this.settings.size * renderHeight) / 1080);
    this.params[0] = this.settings.intensity * 0.4;
    this.params[1] = renderWidth / cell;
    this.params[2] = renderHeight / cell;
    this.params[3] = 1 + Math.floor(this.time * GRAIN_RATE);
  }
}
