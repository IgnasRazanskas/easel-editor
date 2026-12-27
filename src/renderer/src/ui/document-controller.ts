import type {
  EaselBridge,
  OpenedFile,
  PrefabChangesChoice,
  RecoveredDocument,
  RecoveryKind,
} from '../../../shared/ipc';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Prefab } from '../core/prefabs/prefab';
import { SceneFormatError } from '../core/serialization';
import { prefabName, prefabTitle, type PrefabMode } from './prefab-mode';
import { reasonOf } from './reason-of';

/**
 * New / Open / Save for scenes, using the Electron bridge for file dialogs. Keeps the window
 * title and the "unsaved changes" flag in the main process up to date.
 *
 * In prefab mode, Save saves the open prefab, and the scene stays as it is. Leaving prefab mode,
 * also to open another scene, first asks what to do with the prefab's unsaved changes.
 */
export class DocumentController implements PrefabMode {
  private projectName: string | null = null;

  /** @param beforeOpening Called when another scene or prefab opens, before anything is asked. */
  constructor(
    private readonly editor: Editor,
    private readonly bridge: EaselBridge | undefined,
    private readonly notify: (message: string) => void,
    private readonly beforeOpening: () => void = () => undefined,
  ) {
    editor.events.on('document-changed', () => this.syncDocumentState());
    editor.events.on('prefab-mode-changed', () => this.syncDocumentState());
    editor.events.on('prefab-focus-changed', () => this.syncDocumentState());
    editor.library.prefabs.events.on('changed', () => this.syncDocumentState());
    this.syncDocumentState();
  }

  async newScene(): Promise<void> {
    this.beforeOpening();
    if (!(await this.leavePrefabMode()) || !(await this.confirmDiscard())) return;
    this.editor.newScene();
  }

  async openScene(): Promise<void> {
    const bridge = this.requireBridge();
    if (bridge) this.beforeOpening();
    if (!bridge || !(await this.leavePrefabMode()) || !(await this.confirmDiscard())) return;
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
    if (!bridge || !(await this.leavePrefabMode()) || !(await this.confirmDiscard())) return;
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
    const { path, dirty } = this.editor.document;
    if (path === null && !dirty && !this.editor.focus) {
      const copyOf = (kind: RecoveryKind): RecoveredDocument | undefined =>
        recovered.find((copy) => copy.kind === kind);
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
   * Saves to the current file, or asks where to save if the scene is new. In prefab mode, it saves
   * the open prefab instead.
   */
  async save(): Promise<boolean> {
    if (this.editor.focus) return this.savePrefab();
    const path = this.editor.document.path;
    return path ? this.writeScene(path) : this.saveAs();
  }

  /**
   * Saves what has unsaved changes, of the open prefab and the scene, without asking anything: a
   * new scene has no file, so it stays unsaved. Resolves to true if nothing is left unsaved.
   */
  async saveAll(): Promise<boolean> {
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
    const choice = await this.askAboutPrefab(prefabName(this.editor));
    if (choice === 'cancel') return false;
    return choice === 'discard' || this.savePrefab();
  }

  private askAboutPrefab(name: string): Promise<PrefabChangesChoice> {
    if (this.bridge) return this.bridge.confirmPrefabChanges(name);
    return Promise.resolve(window.confirm(`Save the changes to ${name}?`) ? 'save' : 'discard');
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

  private async confirmDiscard(): Promise<boolean> {
    if (!this.editor.document.dirty) return true;
    if (this.bridge) return this.bridge.confirmDiscard();
    return window.confirm('Discard unsaved changes?');
  }

  private requireBridge(): EaselBridge | undefined {
    if (!this.bridge) this.notify('Opening and saving files needs the desktop app.');
    return this.bridge;
  }

  /**
   * In prefab mode, the title starts with the prefab, and the window has unsaved changes if the
   * prefab or the scene has.
   */
  private syncDocumentState(): void {
    const doc = this.editor.document;
    const scene = `${doc.name}${doc.dirty ? '*' : ''}`;
    const prefab = prefabTitle(this.editor);
    const title = [prefab, scene, this.projectName, 'Easel'].filter(Boolean).join(' - ');
    document.title = title;
    const dirty = doc.dirty || (this.editor.focus?.dirty ?? false);
    this.bridge?.setDocumentState({ title, dirty });
  }
}
