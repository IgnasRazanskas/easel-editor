import type { Color, Texture } from 'playcanvas';

export type LightSettings = {
  lightType: 'directional' | 'point' | 'spot';
  color: number[];
  intensity: number;
  range: number;
  falloff: 'linear' | 'inverseSquared';
  innerConeAngle: number;
  outerConeAngle: number;
  shape: 'punctual' | 'rect' | 'disk' | 'sphere';
  cookie: string | null;
  cookieIntensity: number;
  castShadows: boolean;
  shadowType: 'pcf1' | 'pcf3' | 'pcf5';
  shadowResolution: number;
  shadowBias: number;
  normalOffsetBias: number;
  shadowDistance: number;
  numCascades: number;
  cascadeDistribution: number;
};
export function lightSettings(data?: object): LightSettings;
export function lightOptions(
  data: object,
  texture?: Texture,
): { type: string; color: Color; castShadows: boolean };
