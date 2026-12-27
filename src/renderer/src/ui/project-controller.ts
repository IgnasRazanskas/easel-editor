import { animGraphToJson, EMPTY_ANIM_GRAPH } from '../../../shared/anim-graph';
import type { OpenScene } from '../../../shared/asset-uses';
import type { DroppedFile, EaselBridge, OpenedFile } from '../../../shared/ipc';
import { assetTagsToJson, pruneAssetTags, type AssetTags } from '../../../shared/asset-tags';
import { materialToJson } from '../../../shared/materials';
import { postProcessingToJson } from '../../../shared/post-processing';
import { spriteToJson, type SpriteData } from '../../../shared/sprites';
import type {
  LocalPackage,
  NewScriptTemplate,
  PackageScriptTemplate,
} from '../../../shared/packages';
import type { CodePlace } from '../../../shared/problems';
import {
  ASSET_TAGS_PATH,
  movedFiles,
  toProjectPath,
  type AssetFile,
  type AssetsWritten,
  type CopyResult,
  type FileChange,
  type FileMove,
  type ImportResult,
  type ProjectContents,
} from '../../../shared/project';
import { sceneNameFromPath, type Editor } from '../core/editor';
import { Scene } from '../core/scene';
import { sceneToJSON } from '../core/serialization';
import { AssetFiles } from './asset-files';
import { askToDelete } from './delete-question';
import type { DocumentController } from './document-controller';
import { PrefabFiles } from './prefab-files';
import { reasonOf } from './reason-of';
import type { UserSettingsStore } from './user-settings';

/**
 * What can be done with the files and folders of the project. To change them, paths are relative to
 * `public`, also those of scripts, and each function resolves to true if everything was done;
 * otherwise the user was told why not, or cancelled it.
 */
export interface FileActions {
  createFolder(path: string): Promise<boolean>;
  /** The templates for scripts of the packages that the project uses. */
  readonly scriptTemplates: readonly (PackageScriptTemplate & NewScriptTemplate)[];
  /** Writes a script from the template of Easel, or of a package. Its path is in the scripts folder. */
  createScript(path: string, from?: NewScriptTemplate): Promise<boolean>;
  /** Writes an empty scene, as `Name.scene.json`. It does not open it. */
  createScene(path: string): Promise<boolean>;
  /** Writes a plain material, as `Name.material.json`. */
  createMaterial(path: string): Promise<boolean>;
  /** Writes a profile with all effects off, as `Name.postprocessing.json`. */
  createPostProcessing(path: string): Promise<boolean>;
  /** Writes an animation graph without states, as `Name.animgraph.json`. */
  createAnimGraph(path: string): Promise<boolean>;
  createSprite(path: string, data: SpriteData, atlas?: Uint8Array): Promise<boolean>;
  /**
   * Copies files that were dropped on the window into a folder, and splits the models among them.
   * Resolves to the files and folders that were added, not to what is in those folders.
   */
  importFiles(files: readonly DroppedFile[], folder: string): Promise<readonly string[]>;
  /** Copies entries and returns the paths added. Null puts each copy beside its original. */
  copy(paths: readonly string[], folder: string | null): Promise<readonly string[]>;
  /** Splits a model of the project into a folder next to it. Resolves to that folder. */
  splitModel(path: string): Promise<readonly string[]>;
  move(moves: FileMove[]): Promise<boolean>;
  delete(paths: string[]): Promise<boolean>;
  /** Shows a file or folder, given relative to the project, in the system's file manager. */
  showInExplorer(path: string): Promise<void>;
  /**
   * Opens the project in the code editor, and a file of it, given relative to the project, if
   * there is one. The user is told if that does not work.
   */
  openInCodeEditor(path: string | null): Promise<void>;
  /** Opens a scene file, given relative to the project, after asking about unsaved changes. */
  openScene(path: string): Promise<void>;
  /** Saves the tags of all assets, by path relative to `public`. */
  setAssetTags(tags: AssetTags): Promise<boolean>;
}

interface UnwrittenAsset {
  file: AssetFile;
  resolve: () => void;
  reject: (reason: unknown) => void;
}

/**
 * Loads the project the editor was opened for, and keeps its scripts, assets and prefabs up to
 * date. The main process looks for changes in the project's folder whenever the editor gets focus.
 */
export class ProjectController implements FileActions {
  scriptTemplates: FileActions['scriptTemplates'] = [];
  private problems: readonly string[] = [];
  private readonly prefabFiles: PrefabFiles;
  private readonly assetFiles: AssetFiles;
  /** What packages want to write, and has not been sent yet. */
  private unwritten: UnwrittenAsset[] = [];
  private isWriting = false;
  private isAskingToDelete = false;

  constructor(
    private readonly editor: Editor,
    private readonly documents: DocumentController,
    private readonly bridge: EaselBridge,
    private readonly notify: (message: string) => void,
    private readonly settings: UserSettingsStore,
    private readonly updatePackages?: (links: LocalPackage[]) => void,
    /** Gets everything that is wrong with the files of the project each time they are read. */
    private readonly showProblems?: (problems: readonly string[]) => void,
    private readonly confirmDelete = askToDelete,
  ) {
    this.prefabFiles = new PrefabFiles(editor, bridge, notify);
    this.assetFiles = new AssetFiles(editor.library, bridge, notify);
  }

  /** Resolves once the files that save themselves, such as prefabs and materials, are written. */
  async settled(): Promise<void> {
    await Promise.all([this.prefabFiles.settled(), this.assetFiles.settled()]);
  }

  /** @returns Whether the project is open. If not, the user was told why. */
  async load(): Promise<boolean> {
    // Listen first, so no change is missed while the project loads.
    this.bridge.onProjectChanged((contents) => this.reload(contents));
    try {
      const open = await this.bridge.getProject();
      if (!open) return false;
      this.show(open.contents);
      // After the folders are known, and before the scene, which opens with its own view.
      this.settings.load(open.project, open.userSettings);
      this.documents.openProject(open.project.name, open.scene, open.recovered);
      this.followModels(open.contents); // the open scene is up to date already
      return true;
    } catch (error) {
      this.notify(`Could not load the project: ${String(error)}`);
      return false;
    }
  }

  createFolder(path: string): Promise<boolean> {
    return this.change(() => this.bridge.createFolder(path));
  }

  createScript(path: string, from?: NewScriptTemplate): Promise<boolean> {
    return this.change(() => this.bridge.createScript(path, from));
  }

  createScene(path: string): Promise<boolean> {
    const scene = new Scene(sceneNameFromPath(path));
    return this.change(() => this.bridge.createFile(path, sceneToJSON(scene)));
  }

  createMaterial(path: string): Promise<boolean> {
    return this.change(() => this.bridge.createFile(path, materialToJson({})));
  }

  createPostProcessing(path: string): Promise<boolean> {
    return this.change(() => this.bridge.createFile(path, postProcessingToJson({})));
  }

  createAnimGraph(path: string): Promise<boolean> {
    return this.change(() => this.bridge.createFile(path, animGraphToJson(EMPTY_ANIM_GRAPH)));
  }

  createSprite(path: string, data: SpriteData, atlas?: Uint8Array): Promise<boolean> {
    return this.change(() => this.bridge.createFile(path, spriteToJson(data), atlas));
  }

  importFiles(files: readonly DroppedFile[], folder: string): Promise<readonly string[]> {
    return this.add(() => this.bridge.importFiles(files, folder));
  }

  copy(paths: readonly string[], folder: string | null): Promise<readonly string[]> {
    return this.add(() => this.bridge.copyFiles(paths, folder));
  }

  splitModel(path: string): Promise<readonly string[]> {
    return this.add(() => this.bridge.splitModel(path));
  }

  move(moves: FileMove[]): Promise<boolean> {
    return this.change(() => this.bridge.moveFiles(moves));
  }

  async delete(paths: string[]): Promise<boolean> {
    // Searching takes a moment, in which Delete can be pressed again.
    if (this.isAskingToDelete || paths.length === 0) return false;
    this.isAskingToDelete = true;
    try {
      return await this.change(async () => {
        const question = await this.bridge.askBeforeDelete(paths, this.openSceneNow());
        const isAgreed = await this.confirmDelete(paths, question);
        return isAgreed ? this.bridge.deleteFiles(paths) : null;
      });
    } finally {
      this.isAskingToDelete = false;
    }
  }

  async setAssetTags(tags: AssetTags): Promise<boolean> {
    const { library } = this.editor;
    // Only the tags of files that are there, so that the file does not collect old ones.
    const existing = new Set(library.files.map((file) => file.path));
    const kept = pruneAssetTags(tags, (path) => existing.has(path));
    try {
      await this.bridge.writeProjectFile({
        path: ASSET_TAGS_PATH,
        contents: assetTagsToJson(kept),
      });
      library.setAssetTags(kept);
      return true;
    } catch (error) {
      this.notify(`Could not save the tags: ${String(error)}`);
      return false;
    }
  }

  /**
   * Writes an asset for a package that extends the editor. Its path is below `public`. Rejects with
   * a message for the user. Those that are asked for together are written together: after each change,
   * all files of the project are looked at again.
   */
  async writeAsset(path: string, contents: string | Uint8Array): Promise<void> {
    if (this.openSceneIn([path]) || this.editor.prefabs.focused()?.path === path) {
      throw new Error(`${path} is open, so change its objects instead of its file.`);
    }
    const written = new Promise<void>((resolve, reject) => {
      this.unwritten.push({ file: { path, contents }, resolve, reject });
    });
    void this.writeAssets();
    return written;
  }

  private async writeAssets(): Promise<void> {
    if (this.isWriting) return;
    this.isWriting = true;
    while (this.unwritten.length > 0) {
      let assets: UnwrittenAsset[] = [];
      let problems: AssetsWritten['problems'] = [];
      try {
        const problem = await this.apply(async () => {
          // Only now, when those that were asked for right after the first one are there too.
          [assets, this.unwritten] = [this.unwritten, []];
          const change = await this.bridge.writeAssets(assets.map(({ file }) => file));
          ({ problems } = change);
          return change;
        });
        assets.forEach(({ resolve, reject }, i) => {
          const reason = problems[i] ?? problem;
          if (reason) reject(new Error(reason));
          else resolve();
        });
      } catch (error) {
        const failed = assets.length > 0 ? assets : this.unwritten.splice(0);
        for (const { reject } of failed) reject(error);
      }
    }
    this.isWriting = false;
  }

  /**
   * Runs something that can replace any file of the project, such as switching branches, and then
   * shows the open scene as it is in its file. Rejects if there are changes that it would lose. The
   * editor cannot be used meanwhile.
   */
  async replaceFiles<T>(action: () => Promise<T>): Promise<T> {
    const { editor } = this;
    if (editor.focus) throw new Error('Leave prefab mode first.');
    if (editor.document.dirty) {
      throw new Error('The open scene has unsaved changes. Save it first, or open it again.');
    }
    await this.settled();
    const { path } = editor.document;
    // It can be outside of the project, where nothing happens to it.
    const read = (): Promise<OpenedFile | null> =>
      path === null ? Promise.resolve(null) : this.bridge.openSceneFile(path).catch(() => null);
    const before = await read();
    document.body.inert = true;
    try {
      return await action();
    } finally {
      document.body.inert = false;
      const after = before && (await read());
      if (after && after.contents !== before.contents) this.documents.openFile(after);
      else if (before && !after) {
        editor.setFile(null);
        this.notify('The file of the open scene is gone. Save the scene to keep it.');
      }
    }
  }

  async showInExplorer(path: string): Promise<void> {
    try {
      // A prefab that was only just made may still be on its way to disk.
      await this.settled();
      await this.bridge.showInExplorer(path);
    } catch (error) {
      this.notify(`Could not show it in Explorer: ${String(error)}`);
    }
  }

  /** @param place Where in the file to go, if the code editor can be told. */
  async openInCodeEditor(path: string | null, place?: CodePlace): Promise<void> {
    try {
      // A prefab that was only just made may still be on its way to disk.
      await this.settled();
      await (place
        ? this.bridge.openInCodeEditor(path, { line: place.line, column: place.column })
        : this.bridge.openInCodeEditor(path));
    } catch (error) {
      this.notify(`Could not open the code editor. ${reasonOf(error)}`);
    }
  }

  openScene(path: string): Promise<void> {
    return this.documents.openSceneFile(path);
  }

  /** A change that adds files. Some may have been added also if there was a problem with others. */
  private async add(request: () => Promise<ImportResult | CopyResult>): Promise<readonly string[]> {
    let result: ImportResult | CopyResult | undefined;
    await this.change(async () => (result = await request()));
    if (!result) return [];
    if ('warnings' in result && result.warnings.length > 0) this.notify(summarize(result.warnings));
    return result.added;
  }

  private async change(request: () => Promise<FileChange | null>): Promise<boolean> {
    try {
      const problem = await this.apply(request);
      if (problem) this.notify(summarize(problem.split('\n')));
      return problem === null;
    } catch (error) {
      this.notify(`Could not change the files: ${String(error)}`);
      return false;
    }
  }

  /** @returns What did not work. Empty if the user cancelled it, and null if all of it did. */
  private async apply(request: () => Promise<FileChange | null>): Promise<string | null> {
    // A prefab that is still being written would end up in its old place.
    await this.settled();
    const change = await request();
    if (!change) return '';
    const { library } = this.editor;
    const before = library.files.map((file) => file.path);
    const scene = this.openSceneIn(before);
    const moved = movedFiles(before, change.moved);
    library.followFiles(moved);
    this.reload(change.contents);
    this.settings.followMoves(change.moved);

    // The files on disk were updated already; the open scene is only in memory.
    this.editor.followFiles(moved);
    const next = scene === undefined ? undefined : moved.get(scene);
    const { path } = this.editor.document;
    if (path !== null && scene !== undefined) {
      if (next !== undefined) {
        const folder = path.slice(0, path.length - toProjectPath(scene).length);
        const file = toProjectPath(next);
        this.editor.setFile(folder + (path.includes('\\') ? file.replaceAll('/', '\\') : file));
      } else if (!library.files.some((file) => file.path === scene)) {
        this.editor.setFile(null);
        this.notify('The open scene was deleted. Save it to keep it.');
      }
    }
    return change.problem;
  }

  /** The open scene as it is now, which may not be saved. */
  private openSceneNow(): OpenScene {
    const file = this.openSceneIn(this.editor.library.files.map(({ path }) => path));
    return {
      path: file === undefined ? null : toProjectPath(file),
      contents: this.editor.serialize(),
    };
  }

  /** The file of the open scene, if it is one of these. */
  private openSceneIn(files: readonly string[]): string | undefined {
    const open = this.editor.document.path?.replaceAll('\\', '/').toLowerCase();
    return files.find((path) => open?.endsWith(`/${toProjectPath(path)}`.toLowerCase()));
  }

  private reload(contents: ProjectContents): void {
    const before = JSON.stringify(this.editor.library.scripts);
    this.show(contents);
    if (JSON.stringify(contents.scripts) !== before) this.notify('Scripts reloaded');
    this.followModels(contents);
  }

  /** Tells about models that were saved again, and updates what uses their prefabs. */
  private followModels({ updatedModels = [] }: ProjectContents): void {
    if (updatedModels.length === 0) return;
    const names = [...new Set(updatedModels.map(({ name }) => name))];
    const warnings = updatedModels.flatMap((model) => model.warnings);
    const told = warnings.length > 0 ? [summarize(warnings)] : [];
    this.notify([`Updated ${names.join(', ')}`, ...told].join('\n'));
    this.prefabFiles.updateUsers(updatedModels.flatMap(({ prefab }) => prefab ?? []));
  }

  private show(contents: ProjectContents): void {
    const invalid = this.editor.library.setContents(this.assetFiles.withUnsaved(contents));
    const prefabs = this.prefabFiles.withUnsaved(contents.prefabs);
    const all = [...contents.problems, ...invalid, ...this.editor.prefabs.load(prefabs)];
    const { packages = [] } = contents;
    this.scriptTemplates = packages.flatMap(({ name, linked, scriptTemplates = [] }) =>
      linked ? scriptTemplates.map((template) => ({ ...template, package: name })) : [],
    );
    this.updatePackages?.(packages);
    this.showProblems?.(all);
    // Only tell about new problems, not again each time another file changes.
    const problems = all.filter((p) => !this.problems.includes(p));
    if (problems.length > 0) this.notify(summarize(problems));
    this.problems = all;
  }
}

const MAX_SHOWN_PROBLEMS = 3;

function summarize(problems: readonly string[]): string {
  const shown = problems.slice(0, MAX_SHOWN_PROBLEMS);
  const rest = problems.length - shown.length;
  return [...shown, ...(rest > 0 ? [`…and ${rest} more`] : [])].join('\n');
}
