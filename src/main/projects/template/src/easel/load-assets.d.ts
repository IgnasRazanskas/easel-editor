import type { AppBase, Asset, Entity, Sprite, StandardMaterial, Texture } from 'playcanvas';
import type { SpriteData } from './sprites.js';

export function createSprite(app: AppBase, data: SpriteData, texture: Texture): Sprite;

/** Settings of images by their path below `public`, as in `texture-settings.json`. */
type TextureSettingsByPath = Readonly<Record<string, object>>;

/** Settings of fonts by their path below `public`, as in `font-settings.json`. */
type FontSettingsByPath = Readonly<Record<string, object>>;

export interface ProjectAssetsOptions {
  /** The URL of a file below `public`. */
  urlOf?: (path: string) => string;
  /** Without them, they come from `texture-settings.json`. */
  textureSettings?: TextureSettingsByPath;
  /** Without them, they come from `font-settings.json`. */
  fontSettings?: FontSettingsByPath;
}

/** Finds and loads the files in `public` by their path, as assets of the engine. */
export class ProjectAssets {
  constructor(app: AppBase, options?: ProjectAssetsOptions);
  textureSettings: TextureSettingsByPath;
  fontSettings?: FontSettingsByPath | Promise<FontSettingsByPath | undefined>;
  /** Gives fonts other settings, also those that are loaded. */
  changeFontSettings(settings: FontSettingsByPath): void;
  /** Reads the tags of files and the settings of images, once. */
  prepare(): Promise<void>;
  /** The asset of a file, which may not be loaded yet. */
  find(path: string): Asset;
  /** Loads a file, unless it is loaded already. */
  load(path: string): Promise<Asset>;
  /** Loads several files. One that is missing or broken is reported and left out. */
  loadAll(paths: readonly (string | null | undefined)[]): Promise<Map<string, Asset>>;
  /** Loads the images of a material. Returns their textures by the field they are in. */
  loadTextures(material: object): Promise<Record<string, Texture>>;
  /** The settings of an image in the words of the engine. */
  textureData(path: string, isColor?: boolean): Record<string, string | number | boolean>;
  /** Finds out whether an image holds colors, for those that have no setting for it. */
  useImage(path: string, isColor: boolean): void;
  /** The materials that were loaded. */
  materials(): Iterable<StandardMaterial>;
}

/** The files in the `public` folder, for an app. The same object every time. */
export function projectAssets(app: AppBase): ProjectAssets;

/**
 * The closest entity around a skinned mesh that has all of its bones, or else most of them. Null if
 * there are none.
 */
export function findSkeleton(entity: Entity, bones: readonly string[]): Entity | null;

/** Makes a material look like its `.material.json` file says. Returns the same material. */
export function applyMaterial(
  material: StandardMaterial,
  file: object,
  textures?: Readonly<Record<string, Texture>>,
): StandardMaterial;
