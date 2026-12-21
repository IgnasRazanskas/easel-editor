import {
  particleDefaults,
  type ParticleSettings,
} from '../../../../main/projects/template/src/easel/particles.js';
import { isCurveSet, readCurve } from '../../../../shared/curves';
import { Component, omitDefaults, readEnabled, readLayers, type ComponentData } from '../component';

const defaults = { ...particleDefaults, enabled: true, layers: ['World'] };
type Props = typeof defaults;

export const particleRanges = {
  numParticles: { min: 1, max: 4096 },
  lifetime: { min: 0.05, max: 60 },
  rate: { min: 0, max: 60 },
  emitterRadius: { min: 0, max: 1000 },
  initialVelocity: { min: -1000, max: 1000 },
  intensity: { min: 0, max: 100 },
};

function invalid(key: string): never {
  throw new TypeError('Invalid particle-system.' + key);
}

/** RGB stops share times. The three velocity tracks can have different keys. */
function checkGraph(key: keyof ParticleSettings, value: unknown): void {
  const graph = readCurve(value);
  if (!graph || !Object.hasOwn(value as object, 'type')) invalid(key);
  const { keys } = graph;
  const triple = key === 'colorGraph' || key === 'velocityGraph';
  if (triple !== isCurveSet(keys)) invalid(key);
  const tracks = isCurveSet(keys) ? keys : [keys];
  if (triple && tracks.length !== 3) invalid(key);
  for (const track of tracks) {
    if (!track.length) invalid(key);
    if (key === 'colorGraph' && track.length !== tracks[0]!.length) invalid(key);
    for (let i = 0; i < track.length; i += 2) {
      if (key === 'colorGraph' && track[i] !== tracks[0]![i]) invalid(key);
      const n = track[i + 1]!;
      if (key === 'scaleGraph' && n < 0) invalid(key);
      if ((key === 'alphaGraph' || key === 'colorGraph') && (n < 0 || n > 1)) invalid(key);
    }
  }
}

export class ParticleSystemComponent extends Component<Props> {
  static readonly type = 'particle-system';
  readonly type = ParticleSystemComponent.type;

  constructor(props: Partial<Props> = {}) {
    super({ ...defaults, ...props });
  }

  override toJSON(): ComponentData {
    return omitDefaults(this.allProperties(), defaults);
  }

  static fromJSON(data: ComponentData): ParticleSystemComponent {
    const props = { ...defaults, enabled: readEnabled(data), layers: readLayers(data) };
    for (const key of Object.keys(particleDefaults) as (keyof ParticleSettings)[]) {
      const value = data[key];
      if (value === undefined) continue;
      if (key.endsWith('Graph')) checkGraph(key, value);
      else if (key === 'emitterExtents') {
        if (
          !Array.isArray(value) ||
          value.length !== 3 ||
          !value.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000)
        )
          invalid(key);
      } else if (key === 'colorMap') {
        if (value !== null && (typeof value !== 'string' || !value.trim())) invalid(key);
      } else if (key === 'emitterShape') {
        if (value !== 'box' && value !== 'sphere') invalid(key);
      } else if (key === 'blend') {
        if (value !== 'alpha' && value !== 'additive') invalid(key);
      } else if (key in particleRanges) {
        const { min, max } = particleRanges[key as keyof typeof particleRanges];
        if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
          invalid(key);
        if (key === 'numParticles' && !Number.isInteger(value)) invalid(key);
      } else if (typeof value !== 'boolean') invalid(key);
      Object.assign(props, { [key]: value });
    }
    return new ParticleSystemComponent(props);
  }
}
