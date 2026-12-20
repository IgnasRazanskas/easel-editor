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
    color: new pc.Color(...color),
    shape: shapes[shape],
    falloffMode: falloff === 'linear' ? pc.LIGHTFALLOFF_LINEAR : pc.LIGHTFALLOFF_INVERSESQUARED,
    shadowType: shadowTypes[shadowType],
    cookie: lightType === 'spot' && cookie ? (texture ?? null) : null,
    cookieChannel: 'rgb',
  };
}
