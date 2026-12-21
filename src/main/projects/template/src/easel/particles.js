import {
  BLEND_ADDITIVEALPHA,
  BLEND_NORMAL,
  EMITTERSHAPE_BOX,
  EMITTERSHAPE_SPHERE,
} from 'playcanvas';

/** Defaults for a small flame. Shared by the scene view and the game, including prefabs. */
export const particleDefaults = {
  numParticles: 64,
  lifetime: 1.2,
  rate: 0.02,
  loop: true,
  autoplay: true,
  preWarm: false,
  localSpace: false,
  emitterShape: 'sphere',
  emitterRadius: 0.2,
  emitterExtents: [0.4, 0.1, 0.4],
  initialVelocity: 0.1,
  velocityGraph: {
    type: 0,
    keys: [
      [0, 0],
      [0, 1, 1, 1.8],
      [0, 0],
    ],
  },
  rotationSpeedGraph: { type: 0, keys: [0, 0] },
  scaleGraph: { type: 1, keys: [0, 0.18, 0.2, 0.35, 1, 0] },
  colorGraph: {
    type: 0,
    keys: [
      [0, 1, 1, 1],
      [0, 0.8, 1, 0.05],
      [0, 0.2, 1, 0],
    ],
  },
  alphaGraph: { type: 1, keys: [0, 0, 0.1, 0.8, 1, 0] },
  blend: 'additive',
  intensity: 1,
  colorMap: null,
};

/** The particle system converts { type, keys } into its own Curve and CurveSet instances. */
export function particleOptions(data, colorMap = null) {
  const settings = {};
  for (const [key, fallback] of Object.entries(particleDefaults)) {
    settings[key] = data[key] ?? fallback;
  }
  const { autoplay, emitterShape, blend, ...options } = settings;
  return {
    ...options,
    colorMap,
    autoPlay: autoplay,
    emitterShape: emitterShape === 'sphere' ? EMITTERSHAPE_SPHERE : EMITTERSHAPE_BOX,
    blendType: blend === 'additive' ? BLEND_ADDITIVEALPHA : BLEND_NORMAL,
    preWarm: settings.loop && settings.preWarm,
    enabled: data.enabled !== false,
  };
}
