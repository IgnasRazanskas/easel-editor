import type { EaselBridge, OpenedFile, RecoveredDocument, RecoveryKind } from '../../../shared/ipc';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { isProjectFile } from '../../../shared/project';
import type { Prefab } from '../core/prefabs/prefab';
import { SceneFormatError } from '../core/serialization';
import { AssetFiles } from './asset-files';
import { prefabName, prefabTitle, type PrefabMode } from './prefab-mode';
import { reasonOf } from './reason-of';
import { askToSaveChanges } from './save-question';

/**
 * New / Open / Save for scenes, using the Electron bridge for file dialogs. Keeps the window
 * title and the "unsaved changes" flag in the main process up to date.
 *
 * Save also saves materials and other assets that were changed. They belong to no scene, so opening
 * another one leaves their changes as they are, and does not ask about them.
 *
 * In prefab mode, Save saves the open prefab instead of the scene, which stays as it is. Leaving
 * prefab mode, also to open another scene, first asks what to do with the prefab's unsaved changes.
 */
export class DocumentController implements PrefabMode {
  /** Saves materials and other assets. Null without the desktop app. */
  readonly assets: AssetFiles | null;
  private projectName: string | null = null;

  /** @param beforeOpening Called when another scene or prefab opens, before anything is asked. */
  constructor(
    private readonly editor: Editor,
    private readonly bridge: EaselBridge | undefined,
    private readonly notify: (message: string) => void,
    private readonly beforeOpening: () => void = () => undefined,
  ) {
    this.assets = bridge ? new AssetFiles(editor.library, bridge, notify) : null;
    editor.library.events.on('unsaved-changed', () => this.syncDocumentState());
    editor.events.on('document-changed', () => this.syncDocumentState());
    editor.events.on('prefab-mode-changed', () => this.syncDocumentState());
    editor.events.on('prefab-focus-changed', () => this.syncDocumentState());
    editor.library.prefabs.events.on('changed', () => this.syncDocumentState());
    this.syncDocumentState();
  }

  /** Whether the scene, the open prefab or an asset has changes that are not saved. */
  get hasUnsaved(): boolean {
    const { document, focus, library } = this.editor;
    return document.dirty || (focus?.dirty ?? false) || library.unsaved.size > 0;
  }

  async newScene(): Promise<void> {
    this.beforeOpening();
    if (!(await this.leavePrefabMode()) || !(await this.confirmLeaveScene())) return;
    this.editor.newScene();
  }

  async openScene(): Promise<void> {
    const bridge = this.requireBridge();
    if (bridge) this.beforeOpening();
    if (!bridge || !(await this.leavePrefabMode()) || !(await this.confirmLeaveScene())) return;
    const file = await bridge.openScene();
    if (file) this.openFile(file);
  }

  /**
   * Opens a scene file of the project, after asking about unsaved changes.
   * @param path Relative to the project.
   */
  async openSceneFile(path: string): Promise<void> {
    const bridge = this.requireBridge();
    if (bridge) this.beforeOpening();
    if (!bridge || !(await this.leavePrefabMode()) || !(await this.confirmLeaveScene())) return;
    try {
      this.openFile(await bridge.openSceneFile(path));
    } catch (error) {
      this.notify(`Could not open ${path}: ${reasonOf(error)}`);
    }
  }

  /**
   * Opens the project's scene, unless the user already started on a new one.
   * @param recovered Unsaved changes from last time, which are shown instead of what is in the files.
   */
  openProject(
    name: string,
    scene: OpenedFile | null,
    recovered: readonly RecoveredDocument[] = [],
  ): void {
    this.projectName = name;
    const copyOf = (kind: RecoveryKind): RecoveredDocument | undefined =>
      recovered.find((copy) => copy.kind === kind);
    this.restoreAssets(copyOf('assets'));
    const { path, dirty } = this.editor.document;
    if (path === null && !dirty && !this.editor.focus) {
      if (!this.restore(copyOf('scene')) && scene) this.openFile(scene);
      this.restore(copyOf('prefab')); // in the scene that it was opened from
    }
    this.syncDocumentState();
  }

  /** Shows unsaved changes from last time. False if there are none, or if they cannot be shown. */
  private restore(copy: RecoveredDocument | undefined): boolean {
    if (!copy) return false;
    const { editor } = this;
    try {
      if (copy.prefab === null) {
        editor.restoreScene(copy.contents, copy.path);
      } else {
        const prefab = editor.library.prefabs.find(copy.prefab);
        if (!prefab) throw new Error('The prefab was deleted.');
        const instance = editor.documentScene.findById(copy.instance ?? '');
        editor.restorePrefab(prefab, copy.contents, instance);
      }
      return true;
    } catch (error) {
      this.notify(`Could not restore the changes to ${copy.name}: ${reasonOf(error)}`);
      return false;
    }
  }

  private restoreAssets(copy: RecoveredDocument | undefined): void {
    if (!copy) return;
    let failed: string[];
    try {
      const files: unknown = JSON.parse(copy.contents);
      if (!Array.isArray(files) || !files.every(isProjectFile)) throw new Error('not a list');
      failed = this.editor.library.restoreUnsaved(files);
    } catch {
      failed = [copy.name]; // damaged
    }
    if (failed.length > 0) this.notify(`Could not restore the changes to ${failed.join(', ')}.`);
  }

  /** Shows a scene file, without asking about unsaved changes. */
  openFile(file: OpenedFile): void {
    try {
      this.editor.openScene(file.contents, file.path);
    } catch (error) {
      const reason = error instanceof SceneFormatError ? error.message : String(error);
      this.notify(`Could not open ${file.path}: ${reason}`);
    }
  }

  /**
   * Saves changed assets, and the scene to its current file, or asks where to save if it is new. In
   * prefab mode, it saves the open prefab instead of the scene.
   */
  async save(): Promise<boolean> {
    const hadAssets = this.editor.library.unsaved.size > 0;
    const areSaved = await this.saveAssets();
    if (this.editor.focus) return this.savePrefab() && areSaved;
    const { path, dirty } = this.editor.document;
    // Nobody started on the new scene, so only the assets were meant.
    if (path === null && !dirty && hadAssets) return areSaved;
    return (await (path === null ? this.saveAs() : this.writeScene(path))) && areSaved;
  }

  /**
   * Saves changes of materials and other assets, without the scene.
   * @param paths Only of these assets. All by default.
   */
  async saveAssets(paths?: readonly string[]): Promise<boolean> {
    return this.assets?.save(paths) ?? true;
  }

  /**
   * Saves what has unsaved changes, of assets, the open prefab and the scene, without asking
   * anything: a new scene has no file, so it stays unsaved. Resolves to true if nothing is left
   * unsaved.
   */
  async saveAll(): Promise<boolean> {
    if (!(await this.saveAssets())) return false;
    if (this.editor.focus?.dirty && !this.savePrefab()) return false;
    const { path, dirty } = this.editor.document;
    if (!dirty) return true;
    return path !== null && this.writeScene(path);
  }

  async saveAs(): Promise<boolean> {
    if (this.editor.focus) {
      this.notify('Leave prefab mode to save the scene under another name.');
      return false;
    }
    const bridge = this.requireBridge();
    if (!bridge) return false;
    try {
      const path = await bridge.saveSceneAs(this.editor.document.name, this.editor.serialize());
      if (!path) return false;
      this.editor.markSaved(path);
      return true;
    } catch (error) {
      this.notify(`Could not save: ${String(error)}`);
      return false;
    }
  }

  // --- Prefab mode -----------------------------------------------------------------------

  async openPrefab(prefab: Prefab, instance: GameObject | null = null): Promise<void> {
    // It is open already, maybe with changes that would be lost.
    if (this.editor.focus?.prefab === prefab.id) return;
    this.beforeOpening();
    if (!(await this.confirmLeavePrefab())) return;
    try {
      this.editor.openPrefab(prefab, instance);
      const reason = this.editor.library.readOnlyReason(prefab.path);
      if (reason !== null) this.notify(reason);
    } catch (error) {
      this.notify(`Could not open ${prefab.name}: ${reasonOf(error)}`);
    }
  }

  savePrefab(): boolean {
    try {
      this.editor.prefabs.saveOpen();
      return true;
    } catch (error) {
      this.notify(`Could not save the prefab: ${reasonOf(error)}`);
      return false;
    }
  }

  async closePrefab(): Promise<boolean> {
    if (!this.editor.focus) return true;
    if (!(await this.confirmLeavePrefab())) return false;
    this.editor.closePrefab();
    return true;
  }

  /** Like {@link closePrefab}, but all the way back to the scene. */
  private async leavePrefabMode(): Promise<boolean> {
    if (!(await this.confirmLeavePrefab())) return false;
    this.editor.leavePrefabMode();
    return true;
  }

  /** Asks what to do with the unsaved changes of the open prefab. False if the user stays. */
  private async confirmLeavePrefab(): Promise<boolean> {
    const { focus } = this.editor;
    if (!focus?.dirty) return true;
    const choice = await askToSaveChanges(prefabName(this.editor), 'prefab');
    if (choice === 'cancel') return false;
    return choice === 'discard' || this.savePrefab();
  }

  // --- Internals -------------------------------------------------------------------------

  private async writeScene(path: string): Promise<boolean> {
    const bridge = this.requireBridge();
    if (!bridge) return false;
    const scene = this.editor.documentScene;
    try {
      await bridge.saveScene(path, this.editor.serialize());
      // Another scene may have been opened meanwhile, which is not the one of this file.
      if (this.editor.documentScene === scene) this.editor.markSaved(path);
      return true;
    } catch (error) {
      this.notify(`Could not save: ${String(error)}`);
      return false;
    }
  }

  /** Asks what to do with the unsaved changes of the scene. False if the user stays. */
  private async confirmLeaveScene(): Promise<boolean> {
    const { path, name, dirty } = this.editor.document;
    if (!dirty) return true;
    const choice = await askToSaveChanges(name, 'scene');
    if (choice === 'cancel') return false;
    return choice === 'discard' || (path === null ? this.saveAs() : this.writeScene(path));
  }

  private requireBridge(): EaselBridge | undefined {
    if (!this.bridge) this.notify('Opening and saving files needs the desktop app.');
    return this.bridge;
  }

  /**
   * In prefab mode, the title starts with the prefab. Each part of it that has unsaved changes gets
   * a `*`, which are those of assets for the project.
   */
  private syncDocumentState(): void {
    const doc = this.editor.document;
    const scene = `${doc.name}${doc.dirty ? '*' : ''}`;
    const prefab = prefabTitle(this.editor);
    const mark = this.editor.library.unsaved.size > 0 ? '*' : '';
    const project = this.projectName && this.projectName + mark;
    const title = [prefab, scene, project, 'Easel'].filter(Boolean).join(' - ');
    document.title = title;
    this.bridge?.setDocumentState({ title, dirty: this.hasUnsaved });
  }
}
