import type { Texture } from 'playcanvas';

export type ParticleCurve = { type: number; keys: number[] };
export type ParticleChannels = { type: number; keys: [number[], number[], number[]] };

export type ParticleSettings = {
  numParticles: number;
  lifetime: number;
  rate: number;
  loop: boolean;
  autoplay: boolean;
  preWarm: boolean;
  localSpace: boolean;
  emitterShape: 'box' | 'sphere';
  emitterRadius: number;
  emitterExtents: [number, number, number];
  initialVelocity: number;
  velocityGraph: ParticleChannels;
  rotationSpeedGraph: ParticleCurve;
  scaleGraph: ParticleCurve;
  colorGraph: ParticleChannels;
  alphaGraph: ParticleCurve;
  blend: 'alpha' | 'additive';
  intensity: number;
  colorMap: string | null;
};

export const particleDefaults: ParticleSettings;
export function particleOptions(data: object, colorMap?: Texture | null): Record<string, unknown>;
