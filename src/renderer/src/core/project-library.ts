import {
  ANIM_EVENTS_FILE,
  animEventsToJson,
  parseAnimEvents,
  setAnimEvents,
  type AnimEvent,
  type AnimEventsByPath,
} from '../../../shared/anim-events';
import {
  animGraphToJson,
  isAnimGraphPath,
  parseAnimGraph,
  type AnimGraph,
} from '../../../shared/anim-graph';
import {
  FONT_SETTINGS_FILE,
  fontSettingsToJson,
  moveFontSettings,
  parseFontSettings,
  updateFontSettings,
  type FontSettings,
  type FontSettingsByPath,
} from '../../../shared/font-settings';
import {
  GAME_SETTINGS_FILE,
  gameSettings,
  scriptPaths,
  type GameSettings,
} from '../../../shared/game-settings';
import {
  ASSET_TAGS_FILE,
  assetTagsToJson,
  parseAssetTags,
  updateAssetTags,
  type AssetTags,
} from '../../../shared/asset-tags';
import { usableComponentTypes } from '../../../shared/component-types';
import {
  frameRef,
  isSpritePath,
  parseSprite,
  pieceKey,
  spriteToJson,
  type SpriteData,
  type SpritePiece,
} from '../../../shared/sprites';
import {
  isMaterialPath,
  materialToJson,
  parseMaterial,
  type MaterialData,
} from '../../../shared/materials';
import {
  isPostProcessingPath,
  parsePostProcessing,
  postProcessingToJson,
  type PostProcessingSettings,
} from '../../../shared/post-processing';
import type { MeshInfo } from '../../../shared/models/mesh-info';
import { downloadedProblem, type LocalPackage } from '../../../shared/packages';
import {
  PACKAGES_FOLDER,
  toAssetPath,
  toProjectPath,
  type FileInfo,
  type ProjectAsset,
  type ProjectContents,
  type ProjectFile,
} from '../../../shared/project';
import type { JsonValue, ScriptAttribute, ScriptInfo } from '../../../shared/scripts';
import {
  parseTextureSettings,
  TEXTURE_SETTINGS_FILE,
  textureSettingsToJson,
  updateTextureSettings,
  type TextureSettings,
  type TextureSettingsByPath,
} from '../../../shared/texture-settings';
import { setPackageTypes } from './components/package';
import { ScriptComponent, scriptNameFromType, scriptType } from './components/script';
import { DocumentStore, DraftStore } from './document-store';
import { Emitter } from './events';
import type { History } from './history';
import { prefabToJSON, type Prefab } from './prefabs/prefab';
import { PrefabLibrary } from './prefabs/prefab-library';
import type { Scene } from './scene';
import { AssetRecords, type UnsavedChanges, type UnsavedFile } from './unsaved';

/** How PlayCanvas describes an attribute, so it can convert the stored value. */
export interface AttributeSchema {
  type: string;
  array?: true;
  /** The game reports it as an error if there is no value. */
  required?: true;
  schema?: (AttributeSchema & { name: string; default: JsonValue })[];
}

export interface ScriptSchema {
  attributes: Record<string, AttributeSchema>;
}

export interface ProjectLibraryEvents {
  /** The files of the project changed, or their tags, or which of them are loaded at the start. */
  changed: void;
  /** The settings of images changed, in the editor or on disk. */
  'texture-settings-changed': void;
  /** The settings of fonts changed, in the editor or on disk. */
  'font-settings-changed': void;
  /** The events of animation clips changed, in the editor or on disk. */
  'anim-events-changed': void;
  /** There are other changes that are not saved, or fewer. The assets with some can be the same. */
  'unsaved-edited': void;
  /** Other assets than before have changes that are not saved. */
  'unsaved-changed': void;
  /** The user asked to see a file in the Project panel. The payload is its path. */
  'reveal-requested': string;
  /** The user asked for the window that edits an animation graph. The payload is its path. */
  'graph-requested': string;
}

/** The scripts and assets of the open project. Empty until its folder has been scanned. */
export class ProjectLibrary {
  readonly events = new Emitter<ProjectLibraryEvents>();
  /**
   * Why a file cannot be changed, as a message for the user: it is of a downloaded version of a
   * package, which other projects can use too. Null if it can.
   * @param path Below `public`.
   */
  readonly readOnlyReason = (path: string): string | null => {
    const item = this._packages.find(({ name }) => path.startsWith(`${PACKAGES_FOLDER}/${name}/`));
    return item?.url === undefined ? null : downloadedProblem(item);
  };
  readonly prefabs = new PrefabLibrary();
  readonly sprites = new DocumentStore<SpriteData>({
    isPath: isSpritePath,
    parse: parseSprite,
    toJson: spriteToJson,
    readOnlyReason: this.readOnlyReason,
    // The names of frames can look like paths.
    mapPaths: (data, follow) => ({
      ...data,
      texture: follow(data.texture),
      frames: data.frames.map((frame) =>
        frame.source === undefined ? frame : { ...frame, source: follow(frame.source) },
      ),
    }),
  });
  readonly materials = new DocumentStore<MaterialData>({
    isPath: isMaterialPath,
    parse: parseMaterial,
    toJson: materialToJson,
    readOnlyReason: this.readOnlyReason,
    joins: true,
  });
  /** The profiles with the effects of cameras. */
  readonly postProcessing = new DocumentStore<PostProcessingSettings>({
    isPath: isPostProcessingPath,
    parse: parsePostProcessing,
    toJson: postProcessingToJson,
    readOnlyReason: this.readOnlyReason,
    joins: true,
  });
  readonly animGraphs = new DocumentStore<AnimGraph>({
    isPath: isAnimGraphPath,
    parse: parseAnimGraph,
    toJson: animGraphToJson,
    readOnlyReason: this.readOnlyReason,
  });
  private readonly textures = new AssetRecords<Partial<TextureSettings>>(TEXTURE_SETTINGS_FILE, {
    parse: parseTextureSettings,
    toJson: textureSettingsToJson,
  });
  private readonly fonts = new AssetRecords<Partial<FontSettings>>(FONT_SETTINGS_FILE, {
    parse: parseFontSettings,
    toJson: fontSettingsToJson,
    move: moveFontSettings,
  });
  private readonly clipEvents = new AssetRecords<AnimEvent[]>(ANIM_EVENTS_FILE, {
    parse: parseAnimEvents,
    toJson: animEventsToJson,
  });
  private readonly tags = new AssetRecords<string[]>(ASSET_TAGS_FILE, {
    parse: parseAssetTags,
    toJson: assetTagsToJson,
  });
  /** The assets that are loaded at the start, which are a part of the Game Settings. */
  private readonly preload = new AssetRecords<true>(GAME_SETTINGS_FILE, {
    parse: (text) => preloadRecord(gameSettings(JSON.parse(text))),
    toJson: (preload) =>
      JSON.stringify({ ...this._game, preload: Object.keys(preload) }, null, 2) + '\n',
  });

  /** Everything that is changed here, and written when the user saves. */
  private readonly changes: readonly UnsavedChanges[] = [
    this.materials,
    this.postProcessing,
    this.animGraphs,
    this.sprites,
    this.textures,
    this.fonts,
    this.clipEvents,
    this.tags,
    this.preload,
  ];
  private _unsaved: ReadonlySet<string> = new Set();

  constructor() {
    const onEdited = (): void => {
      this.updateUnsaved();
      this.events.emit('unsaved-edited', undefined);
    };
    for (const store of [this.materials, this.postProcessing, this.animGraphs, this.sprites]) {
      store.events.on('edited', onEdited);
    }
    for (const records of [this.textures, this.fonts, this.clipEvents, this.tags, this.preload]) {
      records.events.on('edited', onEdited);
    }
    this.textures.events.on('changed', () =>
      this.events.emit('texture-settings-changed', undefined),
    );
    this.fonts.events.on('changed', () => this.events.emit('font-settings-changed', undefined));
    this.clipEvents.events.on('changed', () => this.events.emit('anim-events-changed', undefined));
    for (const records of [this.tags, this.preload]) {
      records.events.on('edited', () => this.events.emit('changed', undefined));
    }
  }

  // --- Changes that are not saved ----------------------------------------------------------

  /** The assets with changes that are not saved, also to their tags and settings, by their paths. */
  get unsaved(): ReadonlySet<string> {
    return this._unsaved;
  }

  /**
   * What to write to save the changes. Call {@link saved} for each file that was written.
   * @param only The assets to save. All by default.
   */
  unsavedFiles(only?: ReadonlySet<string>): UnsavedFile[] {
    return this.changes.flatMap((changes) => changes.unsavedFiles(only));
  }

  /** Call it once this file was written. */
  saved(file: UnsavedFile): void {
    file.markSaved();
    this.updateUnsaved();
    this.events.emit('unsaved-edited', undefined);
  }

  /** Takes back the changes of these assets that are not saved, as one undo step. */
  revert(paths: readonly string[], history: History): void {
    const only = new Set(paths);
    history.transact('Revert Changes', () => {
      for (const changes of this.changes) changes.revert(only, history);
    });
  }

  /**
   * Takes over changes from before Easel closed unexpectedly. They are not saved by this.
   * @param files What {@link unsavedFiles} had then.
   * @returns The files that this did not work for.
   */
  restoreUnsaved(files: readonly ProjectFile[]): string[] {
    const isRestored = (file: ProjectFile): boolean => {
      try {
        return this.changes.some((changes) => changes.restore(file));
      } catch {
        return false; // damaged
      }
    };
    return files.filter((file) => !isRestored(file)).map(({ path }) => path);
  }

  private updateUnsaved(): void {
    const next = new Set(this.changes.flatMap(({ unsaved }) => unsaved));
    const isSame = next.size === this._unsaved.size && [...next].every((p) => this._unsaved.has(p));
    if (isSame) return;
    this._unsaved = next;
    this.events.emit('unsaved-changed', undefined);
  }

  /**
   * The same library for a game that runs in the editor. Its materials and profiles can be changed for that
   * game only, until `reset` is called.
   */
  forGame(): { library: ProjectLibrary; reset: () => void } {
    const materials = new DraftStore(this.materials);
    const postProcessing = new DraftStore(this.postProcessing);
    const drafts = { materials: { value: materials }, postProcessing: { value: postProcessing } };
    const library = Object.create(this, drafts) as ProjectLibrary;
    const reset = (): void => {
      materials.reset();
      postProcessing.reset();
    };
    return { library, reset };
  }

  /** The attribute types of all scripts. */
  allSchemas(): Record<string, ScriptSchema> {
    return this.schemasOf(this._scripts.map(({ name }) => ({ type: scriptType(name) })));
  }

  /** As in the file. What is loaded at the start can differ from it, see `preload`. */
  private _game = gameSettings();

  get game(): GameSettings {
    return { ...this._game, preload: Object.keys(this.preload.value) };
  }

  /** The settings that the file has. */
  get savedGame(): GameSettings {
    return this._game;
  }

  get startupScripts(): string[] {
    return scriptPaths(
      [...this.filesByPath.keys()],
      this.scripts.map((script) => script.path),
    );
  }

  /**
   * Takes over settings that were just written to their file.
   * @param withPreload Whether the user saved what is loaded at the start too. Otherwise changes to
   *   that are still not saved.
   */
  setGame(settings: GameSettings, withPreload = false): void {
    this._game = settings;
    const preload = preloadRecord(settings);
    if (withPreload) this.preload.replace(preload);
    else this.preload.load(preload);
    this.updateUnsaved();
    this.events.emit('unsaved-edited', undefined);
    this.events.emit('changed', undefined);
  }

  /** Chooses whether assets are loaded at the start, as part of the current undo step. */
  setPreload(paths: readonly string[], enabled: boolean, history: History): void {
    const next = enabled ? Object.fromEntries(paths.map((path) => [path, true as const])) : {};
    this.preload.change(paths, next, history);
  }

  private _scripts: readonly ScriptInfo[] = [];
  private _assets: readonly ProjectAsset[] = [];
  private _folders: readonly string[] = [];
  private _meshes: readonly MeshInfo[] = [];
  private _packages: readonly LocalPackage[] = [];
  private filesByPath: ReadonlyMap<string, FileInfo> = new Map();

  /** The tags of assets by their path, for the assets that have any. */
  get assetTags(): Readonly<AssetTags> {
    return this.tags.value;
  }

  /** The tags of one asset, or of a prefab, given by its path. */
  tagsOf(path: string): readonly string[] {
    return this.tags.value[path] ?? [];
  }

  /**
   * Changes the tags of assets, as part of the current undo step.
   * @param change Gets the tags of an asset and returns its new ones.
   */
  changeAssetTags(
    paths: readonly string[],
    change: (tags: readonly string[]) => readonly string[],
    history: History,
  ): void {
    this.tags.change(paths, updateAssetTags(this.tags.value, paths, change), history);
  }

  /** What differs from the default settings of images, by their path. */
  get textureSettings(): Readonly<TextureSettingsByPath> {
    return this.textures.value;
  }

  /** Changes the settings of images, as part of the current undo step. */
  changeTextureSettings(
    paths: readonly string[],
    change: Partial<TextureSettings>,
    history: History,
  ): void {
    this.textures.change(paths, updateTextureSettings(this.textures.value, paths, change), history);
  }

  /** What differs from the default settings of fonts, by their path. */
  get fontSettings(): Readonly<FontSettingsByPath> {
    return this.fonts.value;
  }

  /** Changes the settings of fonts, as part of the current undo step. */
  changeFontSettings(
    paths: readonly string[],
    change: Partial<FontSettings>,
    history: History,
  ): void {
    this.fonts.change(paths, updateFontSettings(this.fonts.value, paths, change), history);
  }

  /** What happens in animation clips, by their path. */
  get animEvents(): Readonly<AnimEventsByPath> {
    return this.clipEvents.value;
  }

  /** Replaces the events of a clip, as part of the current undo step. */
  changeAnimEvents(path: string, events: readonly AnimEvent[], history: History): void {
    this.clipEvents.change([path], setAnimEvents({}, path, events), history);
  }

  /**
   * The frame of a sprite that something chosen in the editor stands for. It is the key of a piece,
   * or the path of an image that was packed into an atlas, which is loaded instead of that image.
   */
  findPiece(chosen: string): SpritePiece | undefined {
    for (const sprite of this.sprites.paths) {
      const { frames, texture } = this.sprites.get(sprite)!;
      const index = frames.findIndex(
        ({ name, source }) => source === chosen || pieceKey(sprite, name) === chosen,
      );
      // Without its texture, an atlas shows nothing.
      if (index !== -1 && this.modifiedAt(texture) !== undefined)
        return { sprite, frame: frameRef(frames[index], index) };
    }
    return undefined;
  }

  /** The meshes of the project, apart from the built-in ones. */
  get meshes(): readonly MeshInfo[] {
    return this._meshes;
  }

  findMesh(path: string): MeshInfo | undefined {
    return this._meshes.find((mesh) => mesh.path === path);
  }

  /** The packages that the project links, also those that are missing. */
  get packages(): readonly LocalPackage[] {
    return this._packages;
  }

  /** The paths of the project's assets of a type, such as `texture`, sorted. */
  pathsOfType(type: string): string[] {
    const paths = this._assets.filter((asset) => asset.type === type).map((asset) => asset.path);
    return paths.sort((a, b) => a.localeCompare(b));
  }

  get scripts(): readonly ScriptInfo[] {
    return this._scripts;
  }
  get assets(): readonly ProjectAsset[] {
    return this._assets;
  }

  /** Folders that assets and scripts can be in, as paths relative to `public`. */
  get folders(): readonly string[] {
    return this._folders;
  }

  /**
   * All files below `public` and in the folder for scripts, with paths like those of assets. A
   * prefab that was only just made is listed even if its file has not been found yet.
   */
  get files(): readonly FileInfo[] {
    const files = new Map<string, FileInfo>();
    for (const file of this.filesByPath.values()) {
      const path = toAssetPath(file.path);
      if (path !== null) files.set(path, { ...file, path });
    }
    for (const prefab of this.prefabs.all) {
      if (files.has(prefab.path)) continue;
      const size = new TextEncoder().encode(this.prefabFile(prefab).contents).length;
      files.set(prefab.path, { path: prefab.path, size, modified: Date.now() });
    }
    return [...files.values()];
  }

  /** When an asset was last changed, in milliseconds since 1970. Undefined if there is none. */
  modifiedAt(path: string): number | undefined {
    return this.filesByPath.get(toProjectPath(path))?.modified;
  }

  /** Version for cached previews, including changes on filesystems with coarse timestamps. */
  fileVersion(path: string): string | undefined {
    const file = this.filesByPath.get(toProjectPath(path));
    return file && `${file.modified}-${file.size}`;
  }

  /** Looks up a file of a script. Unlike {@link files}, by its path relative to the project. */
  findScriptFile(path: string): FileInfo | undefined {
    return this.filesByPath.get(path);
  }

  /**
   * Takes over what was found in the project's folder. Changes that are not saved stay. Returns what
   * is wrong with its materials, animation graphs and other documents. Prefabs are loaded separately,
   * because the open scene has to follow changes to them.
   */
  setContents({
    gameSettings: game = gameSettings(),
    scripts,
    assets,
    folders = [],
    files = [],
    assetTags = {},
    documents = [],
    textureSettings = {},
    fontSettings = {},
    animEvents = {},
    meshes = [],
    packages = [],
  }: Pick<ProjectContents, 'scripts' | 'assets'> & Partial<ProjectContents>): string[] {
    this._game = game;
    this._scripts = scripts;
    this._assets = assets;
    this._folders = folders;
    this._meshes = meshes;
    this._packages = packages;
    setPackageTypes(usableComponentTypes(packages));
    const before = this.filesByPath;
    this.filesByPath = new Map(files.map((file) => [file.path, file]));
    const isGone = (path: string): boolean => {
      const file = toProjectPath(path);
      return before.has(file) && !this.filesByPath.has(file);
    };
    this.preload.load(preloadRecord(game), isGone);
    this.tags.load(assetTags, isGone);
    this.textures.load(textureSettings, isGone);
    this.fonts.load(fontSettings, isGone);
    this.clipEvents.load(animEvents, isGone);
    const problems = [
      ...this.materials.load(documents),
      ...this.postProcessing.load(documents),
      ...this.animGraphs.load(documents),
      ...this.sprites.load(documents),
    ];
    const hadUnsaved = this._unsaved.size > 0;
    this.updateUnsaved();
    this.events.emit('changed', undefined);
    // They can be about other contents of the files now.
    if (hadUnsaved) this.events.emit('unsaved-edited', undefined);
    return problems;
  }

  /** Keeps track of files that were moved, by their old path. Call it before {@link setContents}. */
  followFiles(moved: ReadonlyMap<string, string>): void {
    this.materials.move(moved);
    this.postProcessing.move(moved);
    this.animGraphs.move(moved);
    this.sprites.move(moved);
    for (const records of [this.textures, this.fonts, this.clipEvents, this.tags, this.preload]) {
      records.move(moved);
    }
  }

  findScript(name: string): ScriptInfo | undefined {
    return this._scripts.find((s) => s.name === name);
  }

  /** A component for a script, with the attribute values the script declares. */
  createScript(name: string): ScriptComponent {
    const attributes: Record<string, unknown> = {};
    for (const attribute of this.findScript(name)?.attributes ?? []) {
      // Leave dynamic curve initializers alone until the user supplies a value.
      if (attribute.type === 'curve' && attribute.default === null) continue;
      attributes[attribute.name] = attribute.default;
    }
    return new ScriptComponent(name, { attributes });
  }

  /**
   * Attribute types of the scripts a scene uses. They are saved with the scene: the game does not
   * read the JSDoc the types come from, so it could not tell a color from a list of numbers.
   */
  schemasFor(scene: Scene): Record<string, ScriptSchema> {
    return this.schemasOf([...scene.objects()].flatMap((o) => o.components));
  }

  /** The contents of a prefab's file. Like a scene, it has everything the game needs. */
  prefabFile(prefab: Prefab): ProjectFile {
    const scripts = this.schemasOf(prefab.objects.flatMap((o) => o.components));
    return { path: prefab.path, contents: prefabToJSON(prefab, scripts) };
  }

  private schemasOf(components: readonly { type: string }[]): Record<string, ScriptSchema> {
    const schemas: Record<string, ScriptSchema> = {};
    for (const { type } of components) {
      const name = scriptNameFromType(type);
      const script = name === null ? undefined : this.findScript(name);
      if (!script || schemas[script.name]) continue;
      const attributes = script.attributes.map((a) => [a.name, toSchema(a)] as const);
      schemas[script.name] = { attributes: Object.fromEntries(attributes) };
    }
    return schemas;
  }
}

/** The assets that are loaded at the start, like what is kept for each asset. */
function preloadRecord({ preload }: GameSettings): Record<string, true> {
  return Object.fromEntries(preload.map((path) => [path, true as const]));
}

function toSchema(attribute: ScriptAttribute): AttributeSchema {
  const schema: AttributeSchema = { type: attribute.type };
  if (attribute.array) schema.array = true;
  // The game cannot tell whether a condition hides the attribute, so only the editor checks those.
  if (attribute.required && !attribute.visibleIf && !attribute.enabledIf) schema.required = true;
  if (attribute.schema) {
    schema.schema = attribute.schema.map((field) => ({
      name: field.name,
      default: field.default,
      ...toSchema(field),
    }));
  }
  return schema;
}
