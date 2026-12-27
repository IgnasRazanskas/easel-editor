import { setAnimEvents, type AnimEvent, type AnimEventsByPath } from '../../../shared/anim-events';
import {
  animGraphToJson,
  isAnimGraphPath,
  parseAnimGraph,
  type AnimGraph,
} from '../../../shared/anim-graph';
import { gameSettings, scriptPaths, type GameSettings } from '../../../shared/game-settings';
import type { AssetTags } from '../../../shared/asset-tags';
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
import { valuesEqual } from './values';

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
  'game-settings-edited': void;
  /** The files of the project changed, or their tags. */
  changed: void;
  /** The settings of images changed, in the editor or on disk. */
  'texture-settings-changed': void;
  /** The settings of images changed in the editor, so their file has to be written. */
  'texture-settings-edited': void;
  /** The events of animation clips changed, in the editor or on disk. */
  'anim-events-changed': void;
  /** The events of animation clips changed in the editor, so their file has to be written. */
  'anim-events-edited': void;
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
  });
  readonly materials = new DocumentStore<MaterialData>({
    isPath: isMaterialPath,
    parse: parseMaterial,
    toJson: materialToJson,
    readOnlyReason: this.readOnlyReason,
  });
  /** The profiles with the effects of cameras. */
  readonly postProcessing = new DocumentStore<PostProcessingSettings>({
    isPath: isPostProcessingPath,
    parse: parsePostProcessing,
    toJson: postProcessingToJson,
    readOnlyReason: this.readOnlyReason,
  });
  readonly animGraphs = new DocumentStore<AnimGraph>({
    isPath: isAnimGraphPath,
    parse: parseAnimGraph,
    toJson: animGraphToJson,
    readOnlyReason: this.readOnlyReason,
  });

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

  private _game = gameSettings();

  get game(): GameSettings {
    return this._game;
  }

  get startupScripts(): string[] {
    return scriptPaths(
      [...this.filesByPath.keys()],
      this.scripts.map((script) => script.path),
    );
  }

  setGame(settings: GameSettings): void {
    this._game = settings;
    this.events.emit('changed', undefined);
  }

  setPreload(paths: string[], enabled: boolean): void {
    const marked = new Set(this.game.preload);
    for (const path of paths) {
      if (enabled) marked.add(path);
      else marked.delete(path);
    }
    this.setGame({ ...this.game, preload: [...marked] });
    this.events.emit('game-settings-edited', undefined);
  }

  private _scripts: readonly ScriptInfo[] = [];
  private _assets: readonly ProjectAsset[] = [];
  private _folders: readonly string[] = [];
  private _meshes: readonly MeshInfo[] = [];
  private _packages: readonly LocalPackage[] = [];
  private filesByPath: ReadonlyMap<string, FileInfo> = new Map();
  private _assetTags: Readonly<AssetTags> = {};
  private _textureSettings: Readonly<TextureSettingsByPath> = {};
  private _animEvents: Readonly<AnimEventsByPath> = {};

  /** The tags of assets by their path, for the assets that have any. */
  get assetTags(): Readonly<AssetTags> {
    return this._assetTags;
  }

  /** The tags of one asset, or of a prefab, given by its path. */
  tagsOf(path: string): readonly string[] {
    return this._assetTags[path] ?? [];
  }

  /** Takes over tags that were just saved, before the folder is read again. */
  setAssetTags(tags: Readonly<AssetTags>): void {
    this._assetTags = tags;
    this.events.emit('changed', undefined);
  }

  /** What differs from the default settings of images, by their path. */
  get textureSettings(): Readonly<TextureSettingsByPath> {
    return this._textureSettings;
  }

  /** Changes the settings of images, as part of the current undo step. */
  changeTextureSettings(
    paths: readonly string[],
    change: Partial<TextureSettings>,
    history: History,
  ): void {
    const before = this._textureSettings;
    const after = updateTextureSettings(before, paths, change);
    if (valuesEqual(before, after)) return;
    // Only these images, so that undoing it leaves alone what else happened since.
    const restore = (from: Readonly<TextureSettingsByPath>): void => {
      const next = { ...this._textureSettings };
      for (const path of paths) {
        const settings = from[path];
        if (settings) next[path] = settings;
        else delete next[path];
      }
      this.setTextureSettings(next);
      this.events.emit('texture-settings-edited', undefined);
    };
    restore(after);
    history.recordExternal(
      () => restore(before),
      () => restore(after),
    );
  }

  private setTextureSettings(settings: Readonly<TextureSettingsByPath>): void {
    if (valuesEqual(settings, this._textureSettings)) return;
    this._textureSettings = settings;
    this.events.emit('texture-settings-changed', undefined);
  }

  /** What happens in animation clips, by their path. */
  get animEvents(): Readonly<AnimEventsByPath> {
    return this._animEvents;
  }

  /** Replaces the events of a clip, as part of the current undo step. */
  changeAnimEvents(path: string, events: readonly AnimEvent[], history: History): void {
    const before = this._animEvents[path] ?? [];
    const after = setAnimEvents({}, path, events)[path] ?? [];
    if (valuesEqual(before, after)) return;
    // Only this clip, so that undoing it leaves alone what else happened since.
    const restore = (list: readonly AnimEvent[]): void => {
      this.setAnimEvents(setAnimEvents(this._animEvents, path, list));
      this.events.emit('anim-events-edited', undefined);
    };
    restore(after);
    history.recordExternal(
      () => restore(before),
      () => restore(after),
    );
  }

  private setAnimEvents(events: Readonly<AnimEventsByPath>): void {
    if (valuesEqual(events, this._animEvents)) return;
    this._animEvents = events;
    this.events.emit('anim-events-changed', undefined);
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
   * Takes over what was found in the project's folder. Returns what is wrong with its materials,
   * animation graphs and other documents. Prefabs are loaded separately, because the open scene has to follow changes
   * to them.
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
    animEvents = {},
    meshes = [],
    packages = [],
  }: Pick<ProjectContents, 'scripts' | 'assets'> & Partial<ProjectContents>): string[] {
    this._game = game;
    this._scripts = scripts;
    this._assets = assets;
    this._folders = folders;
    this._assetTags = assetTags;
    this._meshes = meshes;
    this._packages = packages;
    setPackageTypes(usableComponentTypes(packages));
    this.filesByPath = new Map(files.map((file) => [file.path, file]));
    this.setTextureSettings(textureSettings);
    this.setAnimEvents(animEvents);
    const problems = [
      ...this.materials.load(documents),
      ...this.postProcessing.load(documents),
      ...this.animGraphs.load(documents),
      ...this.sprites.load(documents),
    ];
    this.events.emit('changed', undefined);
    return problems;
  }

  /** Keeps track of files that were moved, by their old path. Call it before {@link setContents}. */
  followFiles(moved: ReadonlyMap<string, string>): void {
    this.materials.move(moved);
    this.postProcessing.move(moved);
    this.animGraphs.move(moved);
    this.sprites.move(moved);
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
