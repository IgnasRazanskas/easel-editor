export interface BloomSettings {
  enabled: boolean;
  /** 0 to 1. */
  intensity: number;
  /** How bright something has to be to glow, 0 to 10. 1 is white. */
  threshold: number;
  /** How far the glow reaches, 1 to 10. Each step doubles it, until it fills the picture. */
  size: number;
}

export interface ColorGradingSettings {
  enabled: boolean;
  /** 0 to 3. */
  brightness: number;
  /** 0.5 to 1.5. */
  contrast: number;
  /** 0, which is black and white, to 2. */
  saturation: number;
  /** The picture is multiplied by it. */
  tint: [number, number, number];
}

export interface VignetteSettings {
  enabled: boolean;
  /** 0 to 1. */
  intensity: number;
  /** Where it starts, 0 to 2: 0 is the middle of the picture and 1 the middle of an edge. */
  start: number;
  /** Where it is strongest, 0 to 2. */
  end: number;
  /** 0.1, which follows the edges of the picture, to 1 for an oval. */
  roundness: number;
  color: [number, number, number];
}

export interface FilmGrainSettings {
  enabled: boolean;
  /** 0 to 1. */
  intensity: number;
  /** Of one grain, 1 to 8, in pixels of a picture that is 1080 high. */
  size: number;
}

export interface DepthOfFieldSettings {
  enabled: boolean;
  /** How far from the camera things are sharp, in units. */
  focusDistance: number;
  /** How deep the sharp part around that distance is, in units. The blur grows over the same length. */
  focusRange: number;
  /** 0 to 10. */
  blur: number;
  /** Whether things in front of the sharp part are blurred too. */
  nearBlur: boolean;
  highQuality: boolean;
}

export interface AmbientOcclusionSettings {
  enabled: boolean;
  /** 0 to 1. */
  intensity: number;
  /** How far from other surfaces it gets darker, in units, 0.1 to 20. */
  radius: number;
  highQuality: boolean;
}

export interface PostProcessingSettings {
  bloom: BloomSettings;
  colorGrading: ColorGradingSettings;
  vignette: VignetteSettings;
  filmGrain: FilmGrainSettings;
  depthOfField: DepthOfFieldSettings;
  ambientOcclusion: AmbientOcclusionSettings;
}

/** Any part of the settings. */
export type PostProcessingChange = {
  [E in keyof PostProcessingSettings]?: Partial<PostProcessingSettings[E]>;
};

export interface EffectField {
  /** The default. */
  value: number | boolean | readonly number[];
  min?: number;
  max?: number;
}

export const EFFECTS: {
  readonly [E in keyof PostProcessingSettings]: {
    readonly [F in Exclude<keyof PostProcessingSettings[E], 'enabled'>]: EffectField;
  };
};
export function problemOf(field: EffectField, value: unknown): string | null;
export function postProcessingSettings(data?: unknown): PostProcessingSettings;
