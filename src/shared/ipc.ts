/**
 * Contract between the Electron main process and the editor UI (renderer).
 * Both sides import these types, so a change here is type-checked end to end.
 */

/** Commands the native application menu sends to the editor. */
export type MenuCommand =
  | { kind: 'new-scene' }
  | { kind: 'open-scene' }
  | { kind: 'save-scene' }
  | { kind: 'save-scene-as' }
  | { kind: 'create-empty' }
  | { kind: 'create-primitive'; mesh: string }
  | { kind: 'undo' }
  | { kind: 'redo' }
  | { kind: 'duplicate' }
  | { kind: 'delete' }
  | { kind: 'frame-selected' }
  | { kind: 'toggle-space' };

export interface OpenedFile {
  path: string;
  contents: string;
}

/** API the preload script exposes on `window.easel`. */
export interface EaselBridge {
  /** Shows an open dialog for scene files. Resolves to null when cancelled. */
  openScene(): Promise<OpenedFile | null>;
  /** Writes a scene to a known path. */
  saveScene(path: string, contents: string): Promise<void>;
  /** Shows a save dialog, then writes the scene. Resolves to the chosen path, or null. */
  saveSceneAs(suggestedName: string, contents: string): Promise<string | null>;
  /** Tells the main process the window title and whether there are unsaved changes. */
  setDocumentState(state: { title: string; dirty: boolean }): void;
  /**
   * While true, a bare Alt press does not activate the window menu bar. Set while the pointer
   * is over the scene view, where Alt is a navigation modifier (Alt+drag orbits), so pressing
   * it mid-navigation does not turn W/A/S/D into menu shortcuts.
   */
  setAltMenuSuppressed(suppressed: boolean): void;
  /** Asks the user whether to discard unsaved changes. */
  confirmDiscard(): Promise<boolean>;
  /** Subscribes to native menu commands. Returns an unsubscribe function. */
  onMenuCommand(listener: (command: MenuCommand) => void): () => void;
}

export const IpcChannel = {
  OpenScene: 'easel:open-scene',
  SaveScene: 'easel:save-scene',
  SaveSceneAs: 'easel:save-scene-as',
  SetDocumentState: 'easel:set-document-state',
  ConfirmDiscard: 'easel:confirm-discard',
  SetAltMenuSuppressed: 'easel:set-alt-menu-suppressed',
  MenuCommand: 'easel:menu-command',
} as const;

export const SCENE_FILE_EXTENSION = 'scene.json';
