import type { EaselBridge, OpenedFile } from '../../../shared/ipc';
import type { Editor } from '../core/editor';
import { SceneFormatError } from '../core/serialization';
import { reasonOf } from './reason-of';

/**
 * New / Open / Save for scenes, using the Electron bridge for file dialogs. Keeps the window
 * title and the "unsaved changes" flag in the main process up to date.
 */
export class DocumentController {
  private projectName: string | null = null;

  constructor(
    private readonly editor: Editor,
    private readonly bridge: EaselBridge | undefined,
    private readonly notify: (message: string) => void,
  ) {
    editor.events.on('document-changed', () => this.syncDocumentState());
    this.syncDocumentState();
  }

  async newScene(): Promise<void> {
    if (!(await this.confirmDiscard())) return;
    this.editor.newScene();
  }

  async openScene(): Promise<void> {
    const bridge = this.requireBridge();
    if (!bridge || !(await this.confirmDiscard())) return;
    const file = await bridge.openScene();
    if (file) this.openFile(file);
  }

  /**
   * Opens a scene file of the project, after asking about unsaved changes.
   * @param path Relative to the project.
   */
  async openSceneFile(path: string): Promise<void> {
    const bridge = this.requireBridge();
    if (!bridge || !(await this.confirmDiscard())) return;
    try {
      this.openFile(await bridge.openSceneFile(path));
    } catch (error) {
      this.notify(`Could not open ${path}: ${reasonOf(error)}`);
    }
  }

  /** Opens the project's scene, unless the user already started on a new one. */
  openProject(name: string, scene: OpenedFile | null): void {
    this.projectName = name;
    const { path, dirty } = this.editor.document;
    if (scene && path === null && !dirty) this.openFile(scene);
    else this.syncDocumentState();
  }

  private openFile(file: OpenedFile): void {
    try {
      this.editor.openScene(file.contents, file.path);
    } catch (error) {
      const reason = error instanceof SceneFormatError ? error.message : String(error);
      this.notify(`Could not open ${file.path}: ${reason}`);
    }
  }

  /** Saves to the current file, or asks where to save if the scene is new. */
  async save(): Promise<boolean> {
    const path = this.editor.document.path;
    if (!path) return this.saveAs();
    const bridge = this.requireBridge();
    if (!bridge) return false;
    try {
      await bridge.saveScene(path, this.editor.serialize());
      this.editor.markSaved(path);
      return true;
    } catch (error) {
      this.notify(`Could not save: ${String(error)}`);
      return false;
    }
  }

  async saveAs(): Promise<boolean> {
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

  private async confirmDiscard(): Promise<boolean> {
    if (!this.editor.document.dirty) return true;
    if (this.bridge) return this.bridge.confirmDiscard();
    return window.confirm('Discard unsaved changes?');
  }

  private requireBridge(): EaselBridge | undefined {
    if (!this.bridge) this.notify('Opening and saving files needs the desktop app.');
    return this.bridge;
  }

  private syncDocumentState(): void {
    const doc = this.editor.document;
    const scene = `${doc.name}${doc.dirty ? '*' : ''}`;
    const title = [scene, this.projectName, 'Easel'].filter(Boolean).join(' - ');
    document.title = title;
    this.bridge?.setDocumentState({ title, dirty: doc.dirty });
  }
}
