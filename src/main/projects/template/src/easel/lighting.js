import * as pc from 'playcanvas';

export const shadowTypes = {
  pcf1: pc.SHADOW_PCF1_32F,
  pcf3: pc.SHADOW_PCF3_32F,
  pcf5: pc.SHADOW_PCF5_32F,
};
const shapes = {
  punctual: pc.LIGHTSHAPE_PUNCTUAL,
  rect: pc.LIGHTSHAPE_RECT,
  disk: pc.LIGHTSHAPE_DISK,
  sphere: pc.LIGHTSHAPE_SPHERE,
};

function choice(value, options, fallback) {
  return options.includes(value) ? value : fallback;
}

function number(value, fallback, min = 0, max = Infinity) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function rgb(value, fallback) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
    ? value.map((channel) => number(channel, 0, 0, 1))
    : fallback;
}

/** One set of defaults and limits for the Inspector, scene view, Play and standalone games. */
export function lightSettings(data = {}) {
  const outerConeAngle = number(data.outerConeAngle, 45, 0, 90);
  return {
    lightType: choice(data.lightType, ['directional', 'point', 'spot'], 'directional'),
    color: rgb(data.color, [1, 1, 1]),
    intensity: number(data.intensity, 1),
    range: number(data.range, 10, 0.01),
    falloff: choice(data.falloff, ['linear', 'inverseSquared'], 'linear'),
    innerConeAngle: number(data.innerConeAngle, Math.min(40, outerConeAngle), 0, outerConeAngle),
    outerConeAngle,
    shape: choice(data.shape, Object.keys(shapes), 'punctual'),
    cookie: typeof data.cookie === 'string' && data.cookie ? data.cookie : null,
    cookieIntensity: number(data.cookieIntensity, 1, 0, 1),
    bake: data.bake === true,
    castShadows: data.castShadows === true,
    shadowType: choice(data.shadowType, Object.keys(shadowTypes), 'pcf3'),
    shadowResolution: choice(data.shadowResolution, [128, 256, 512, 1024, 2048, 4096], 1024),
    shadowBias: number(data.shadowBias, 0.05, 0, 1),
    normalOffsetBias: number(data.normalOffsetBias, 0, 0, 1),
    shadowDistance: number(data.shadowDistance, 40, 0.01),
    numCascades: Math.floor(number(data.numCascades, 1, 1, 4)),
    cascadeDistribution: number(data.cascadeDistribution, 0.5, 0, 1),
  };
}

export function lightOptions(data, texture) {
  const { lightType, color, falloff, shape, cookie, shadowType, ...settings } = lightSettings(data);
  return {
    ...settings,
    type: lightType,
    affectLightmapped: !settings.bake,
    color: new pc.Color(...color),
    shape: shapes[shape],
    falloffMode: falloff === 'linear' ? pc.LIGHTFALLOFF_LINEAR : pc.LIGHTFALLOFF_INVERSESQUARED,
    shadowType: shadowTypes[shadowType],
    cookie: lightType === 'spot' && cookie ? (texture ?? null) : null,
    cookieChannel: 'rgb',
  };
}

const toneMaps = {
  linear: pc.TONEMAP_LINEAR,
  filmic: pc.TONEMAP_FILMIC,
  hejl: pc.TONEMAP_HEJL,
  aces: pc.TONEMAP_ACES,
  aces2: pc.TONEMAP_ACES2,
  neutral: pc.TONEMAP_NEUTRAL,
  none: pc.TONEMAP_NONE,
};
const environments = new WeakMap();

export function sceneSettings(input) {
  const d = input ?? {};
  const fogStart = number(d.fogStart, 1);
  return {
    lightmap:
      typeof d.lightmap === 'string' && d.lightmap.endsWith('.lightmap.json') ? d.lightmap : null,
    lightmapSizeMultiplier: number(d.lightmapSizeMultiplier, 16, 1, 128),
    lightmapMaxResolution: choice(d.lightmapMaxResolution, [64, 128, 256, 512, 1024], 512),
    ambientBakeNumSamples: Math.floor(number(d.ambientBakeNumSamples, 8, 2, 64)),
    ambientLight: rgb(d.ambientLight, [0.3, 0.3, 0.3]),
    exposure: number(d.exposure, 1),
    toneMapping: choice(d.toneMapping, Object.keys(toneMaps), 'linear'),
    gamma: choice(d.gamma, ['none', 'srgb'], 'srgb'),
    fog: choice(d.fog, ['none', 'linear', 'exp', 'exp2'], 'none'),
    fogColor: rgb(d.fogColor, [0, 0, 0]),
    fogStart,
    fogEnd: Math.max(fogStart + 0.01, number(d.fogEnd, 1000)),
    fogDensity: number(d.fogDensity, 0.01),
    cells: [10, 3, 10].map((n, i) => Math.floor(number(d.cells?.[i], n, 1, 32))),
    maxLights: Math.floor(number(d.maxLights, 255, 1, 65535)),
    maxLightsPerCell: Math.floor(number(d.maxLightsPerCell, 255, 1, 255)),
    shadowAtlasResolution: choice(
      d.shadowAtlasResolution,
      [256, 512, 1024, 2048, 4096, 8192],
      2048,
    ),
    cookieAtlasResolution: choice(
      d.cookieAtlasResolution,
      [256, 512, 1024, 2048, 4096, 8192],
      2048,
    ),
    shadowType: choice(d.shadowType, Object.keys(shadowTypes), 'pcf3'),
    skybox: Array.from({ length: 6 }, (_, i) => {
      const path = Array.isArray(d.skybox) && d.skybox[i];
      return typeof path === 'string' && path ? path : null;
    }),
    skyboxIntensity: number(d.skyboxIntensity, 1),
    skyboxRotation: number(d.skyboxRotation, 0, -Infinity),
  };
}

export function cameraSettings(app) {
  const s = environments.get(app)?.settings ?? sceneSettings();
  return {
    toneMapping: toneMaps[s.toneMapping],
    gammaCorrection: s.gamma === 'srgb' ? pc.GAMMA_SRGB : pc.GAMMA_NONE,
  };
}

/** The latest scene owns the environment, including cameras added by prefabs. */
export async function applyEnvironment(app, data, loadTexture) {
  const settings = sceneSettings(data);
  const { scene } = app;
  const previous = environments.get(app);
  const current = { settings };
  environments.set(app, current);
  scene.ambientLight = new pc.Color(...settings.ambientLight);
  scene.exposure = settings.exposure;
  Object.assign(scene.fog, {
    type: settings.fog,
    color: new pc.Color(...settings.fogColor),
    start: settings.fogStart,
    end: settings.fogEnd,
    density: settings.fogDensity,
  });
  Object.assign(scene.lighting, {
    cookiesEnabled: true,
    areaLightsEnabled: true,
    cells: new pc.Vec3(...settings.cells),
    maxLights: settings.maxLights,
    maxLightsPerCell: settings.maxLightsPerCell,
    shadowAtlasResolution: settings.shadowAtlasResolution,
    cookieAtlasResolution: settings.cookieAtlasResolution,
    shadowType: shadowTypes[settings.shadowType],
  });
  scene.skyboxIntensity = settings.skyboxIntensity;
  scene.skyboxRotation = new pc.Quat().setFromEulerAngles(0, settings.skyboxRotation, 0);
  for (const camera of app.root.findComponents('camera'))
    Object.assign(camera, cameraSettings(app));
  scene.skybox = null;
  previous?.cube?.destroy();
  if (!settings.skybox.every(Boolean)) return;
  const textures = await Promise.all(settings.skybox.map(loadTexture));
  // A different scene may have opened while the faces were loading.
  if (environments.get(app) !== current) return;
  const size = textures[0]?.width;
  if (!size || textures.some((t) => t?.width !== size || t.height !== size || !t.getSource())) {
    console.warn('Skybox needs six square images of the same size');
    return;
  }
  const cube = new pc.Texture(app.graphicsDevice, {
    name: 'Skybox',
    cubemap: true,
    width: size,
    height: size,
    format: pc.PIXELFORMAT_SRGBA8,
    mipmaps: true,
  });
  cube.setSource(textures.map((t) => t.getSource()));
  current.cube = cube;
  scene.skybox = cube;
}

/** Restore a PlayCanvas BAKE_COLOR result without asking the engine to bake on first draw. */
export function applyLightmap(render, file, id, mesh) {
  const instances = render.meshInstances;
  const entry = file?.format === 'easel-lightmaps' && file.version === 1 && file.maps?.[id];
  for (const instance of instances) instance.setLightmapped(false);
  if (
    !entry ||
    entry.mesh !== mesh ||
    !Array.isArray(entry.parts) ||
    entry.parts.length !== instances.length
  )
    return false;
  try {
    const pixels = entry.parts.map(({ size, data }, i) => {
      if (
        !Number.isInteger(size) ||
        size < 1 ||
        size > 1024 ||
        typeof data !== 'string' ||
        data.length !== Math.ceil((size * size * 4) / 3) * 4 ||
        !instances[i].mesh.vertexBuffer.format.hasUv(1)
      )
        throw new Error('Invalid size or missing UV1');
      const raw = atob(data);
      if (raw.length !== size * size * 4) throw new Error('Invalid pixel count');
      const bytes = new Uint8Array(raw.length);
      for (let j = 0; j < bytes.length; j++) bytes[j] = raw.charCodeAt(j);
      return bytes;
    });
    instances.forEach((instance, i) => {
      const { size } = entry.parts[i];
      const texture = new pc.Texture(render.system.app.graphicsDevice, {
        name: 'Lightmap ' + id,
        width: size,
        height: size,
        format: pc.PIXELFORMAT_RGBA8,
        type: pc.TEXTURETYPE_RGBM,
        mipmaps: false,
        minFilter: pc.FILTER_LINEAR,
        magFilter: pc.FILTER_LINEAR,
        addressU: pc.ADDRESS_CLAMP_TO_EDGE,
        addressV: pc.ADDRESS_CLAMP_TO_EDGE,
        levels: [pixels[i]],
      });
      // Match Lightmapper.setLightmapping. The engine exposes the mask and sampler separately
      // from the shader flags that select the lightmap and suppress a second ambient term.
      instance.setLightmapped(true);
      instance._shaderDefs |= pc.SHADERDEF_LM | (entry.ambient ? pc.SHADERDEF_LMAMBIENT : 0);
      instance.setRealtimeLightmap(pc.MeshInstance.lightmapParamNames[0], texture);
      instance.clearShaders();
    });
    return true;
  } catch (error) {
    for (const instance of instances) instance.setLightmapped(false);
    console.warn('Cannot use lightmap for ' + id, error);
    return false;
  }
}
