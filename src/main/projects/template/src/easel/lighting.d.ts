import type { AppBase, Color, LightComponent, RenderComponent, Texture } from 'playcanvas';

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
  cookieFaces: (string | null)[];
  cookieIntensity: number;
  bake: boolean;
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
export function applyCookie(
  light: LightComponent,
  data: object,
  loadTexture: (path: string) => Promise<Texture | null>,
  refresh?: boolean,
): Promise<void>;
export function lightOptions(data: object): { type: string; color: Color; castShadows: boolean };

export type SceneSettings = {
  gravity: number[];
  lightmap: string | null;
  lightmapSizeMultiplier: number;
  lightmapMaxResolution: number;
  ambientBakeNumSamples: number;
  ambientLight: number[];
  exposure: number;
  toneMapping: 'linear' | 'filmic' | 'hejl' | 'aces' | 'aces2' | 'neutral' | 'none';
  gamma: 'none' | 'srgb';
  fog: 'none' | 'linear' | 'exp' | 'exp2';
  fogColor: number[];
  fogStart: number;
  fogEnd: number;
  fogDensity: number;
  cells: number[];
  maxLights: number;
  maxLightsPerCell: number;
  shadowAtlasResolution: number;
  cookieAtlasResolution: number;
  shadowType: LightSettings['shadowType'];
  skybox: (string | null)[];
  skyboxIntensity: number;
  skyboxRotation: number;
  gsplatRenderer: 'auto' | 'cpu' | 'gpu';
  gsplatMinPixelSize: number;
  gsplatMinContribution: number;
  gsplatAlphaClipForward: number;
};
export function sceneSettings(input?: unknown): SceneSettings;
export function applyEnvironment(
  app: AppBase,
  data: Partial<SceneSettings>,
  loadTexture: (path: string) => Promise<Texture | null>,
): Promise<void>;
export function cameraSettings(app: AppBase): { toneMapping: number; gammaCorrection: number };

export interface LightmapPart {
  size: number;
  data: string;
}
export interface LightmapFile {
  format: 'easel-lightmaps';
  version: 1;
  maps: Record<string, { mesh: string; ambient: boolean; parts: LightmapPart[] }>;
}
export function applyLightmap(
  render: RenderComponent,
  file: LightmapFile | null,
  id: string,
  mesh: string,
): boolean;
