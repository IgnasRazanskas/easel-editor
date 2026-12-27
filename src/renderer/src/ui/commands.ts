import type { MenuCommand } from '../../../shared/ipc';
import type { Editor } from '../core/editor';
import { isTyping } from './dom';
import type { DocumentController } from './document-controller';
import type { FocusArea } from './focus-area';
import { runObjectAction, type ActionView } from './object-actions';

export interface CommandContext {
  /** Whose objects are meant: the open scene, or the game that runs in the editor. */
  readonly editor: Editor;
  /** The one that the Scene view shows, whose tools the toolbar has. */
  sceneEditor: Editor;
  documents: DocumentController;
  /** Called when the user saved something. */
  onSaved(): void;
  /** Starts renaming the selected object in the Hierarchy. */
  renameSelected(): void;
  /** True while the scene camera is flying, when W/E/R/Q move the camera instead. */
  isNavigating(): boolean;
  /** The scene view for the object actions, or null if it could not start. */
  actionView(): ActionView | null;
  /** Opens the radial menu at the pointer. Returns false if nothing is selected. */
  openRadialMenu(): boolean;
  /** The panel that was last clicked, which Select All and the object commands act on. */
  focusArea(): FocusArea | null;
  /** Selects every entry of the folder open in the Project panel. */
  selectAllAssets(): void;
  copyAssets(): void;
  pasteAssets(): void;
  duplicateAssets(): void;
  /**
   * Asks to delete, or renames, what is selected in the Project panel. Returns false if its open
   * folder has no files that can be changed; then the selected objects are meant.
   */
  deleteAssets(): boolean;
  renameAsset(): boolean;
  /** Plays the scene in a new window. */
  play(): void;
  /** Puts the panels back to where they are at first. */
  resetLayout(): void;
  /**
   * Fills the window with the panel under the mouse, or shows all panels again. Returns false if
   * there is no panel under the mouse.
   */
  toggleFullscreen(): boolean;
  /** Shows all panels again. Returns false if none of them filled the window. */
  exitFullscreen(): boolean;
}

/** Runs a text editing command on the focused field, like the native Edit menu items. */
function editText(command: 'cut' | 'copy' | 'paste' | 'selectAll'): void {
  document.execCommand(command);
}

function selectAll(ctx: CommandContext): void {
  switch (ctx.focusArea()) {
    case 'hierarchy':
    case 'scene':
      ctx.editor.selectAll();
      break;
    case 'project':
      ctx.selectAllAssets();
      break;
    // The Inspector and the toolbar have nothing to select, so Select All does nothing there.
  }
}

/** Panels with text and files, or with the game, where Copy and the like cannot be meant for the selected objects. */
function isAboutText(area: FocusArea | null): boolean {
  const areas: (FocusArea | null)[] = ['versionControl', 'claude', 'console', 'game'];
  if (areas.includes(area)) return true;
  // The consoles of packages.
  return Boolean(document.activeElement?.closest('.output-view'));
}

/** Runs a command from the native menu. */
export function runCommand(ctx: CommandContext, command: MenuCommand): void {
  const { editor, sceneEditor, documents } = ctx;
  const afterSaving = (isSaved: boolean): void => {
    if (isSaved) ctx.onSaved();
  };
  if (isAboutText(ctx.focusArea()) && !isTyping(document.activeElement)) {
    if (['cut', 'paste', 'duplicate', 'delete'].includes(command.kind)) return;
    if (command.kind === 'copy') return editText('copy');
  }
  switch (command.kind) {
    case 'new-scene':
      void documents.newScene();
      break;
    case 'open-scene':
      void documents.openScene();
      break;
    case 'save-scene':
      void documents.save().then(afterSaving);
      break;
    case 'save-scene-as':
      void documents.saveAs().then(afterSaving);
      break;
    case 'create-empty':
      editor.createEmpty();
      break;
    case 'create-primitive':
      editor.createMesh(command.mesh);
      break;
    case 'undo':
      editor.undo();
      break;
    case 'redo':
      editor.redo();
      break;
    // The menu also sends these while a text field has the focus; they edit its text then.
    case 'cut':
      if (isTyping(document.activeElement)) editText('cut');
      else if (ctx.focusArea() !== 'project') editor.cutSelection();
      break;
    case 'copy':
      if (isTyping(document.activeElement)) editText('copy');
      else if (ctx.focusArea() === 'project') ctx.copyAssets();
      else editor.copySelection();
      break;
    case 'paste':
      if (isTyping(document.activeElement)) editText('paste');
      else if (ctx.focusArea() === 'project') ctx.pasteAssets();
      else editor.pasteSelection();
      break;
    case 'select-all':
      if (isTyping(document.activeElement)) editText('selectAll');
      else selectAll(ctx);
      break;
    case 'duplicate':
      if (ctx.focusArea() === 'project') ctx.duplicateAssets();
      else editor.duplicateSelection();
      break;
    case 'delete':
      if (ctx.focusArea() !== 'project' || !ctx.deleteAssets()) editor.deleteSelection();
      break;
    case 'toggle-space':
      sceneEditor.toggleSpace();
      break;
    case 'frame-selected':
      editor.frameSelected();
      break;
    case 'object-action':
      runObjectAction(editor, ctx.actionView(), command.action);
      break;
    case 'play':
      ctx.play();
      break;
    case 'reset-layout':
      ctx.resetLayout();
      break;
  }
}

/**
 * Editor shortcuts that must not fire while typing in a field. Shortcuts with Ctrl/Cmd for
 * files (New, Open, Save) are native menu accelerators and handled by the main process.
 */
export function handleShortcut(ctx: CommandContext, e: KeyboardEvent): boolean {
  if (e.defaultPrevented || isTyping(e.target)) return false;
  const mod = e.ctrlKey || e.metaKey;
  const { editor, sceneEditor } = ctx;
  const isForObjects = mod
    ? ['KeyX', 'KeyC', 'KeyV', 'KeyD'].includes(e.code)
    : e.key === 'Delete' || e.key === 'F2';
  // Left to the browser, which copies the text that is selected.
  if (isForObjects && isAboutText(ctx.focusArea())) return false;

  if (mod && !e.altKey) {
    if (e.code === 'KeyZ') {
      runCommand(ctx, { kind: e.shiftKey ? 'redo' : 'undo' });
      return true;
    }
    if (e.code === 'KeyY' && !e.shiftKey) {
      runCommand(ctx, { kind: 'redo' });
      return true;
    }
    if (e.code === 'KeyD' && !e.shiftKey) {
      runCommand(ctx, { kind: 'duplicate' });
      return true;
    }
    if (!e.shiftKey) {
      const command = { KeyX: 'cut', KeyC: 'copy', KeyV: 'paste', KeyA: 'select-all' }[e.code];
      if (command === 'cut' || command === 'copy' || command === 'paste') {
        if (command === 'cut' && ctx.focusArea() === 'project') return false;
        runCommand(ctx, { kind: command });
        return true;
      }
      // Always taken, so Ctrl+A never selects the editor's own interface.
      if (command === 'select-all') {
        runCommand(ctx, { kind: command });
        return true;
      }
    }
  }
  if (mod || e.altKey) return false;

  switch (e.key) {
    case 'Delete': {
      // Deleting a key must never delete the object behind its editor.
      const remove = document.querySelector<HTMLButtonElement>(
        '.curve-editor:popover-open .curve-remove',
      );
      if (remove) remove.click();
      else runCommand(ctx, { kind: 'delete' });
      return true;
    }
    case 'F2':
      if (ctx.focusArea() !== 'project' || !ctx.renameAsset()) ctx.renameSelected();
      return true;
    case 'Escape':
      // Let the browser dismiss an editor even if focus is outside its controls.
      if (
        document.querySelector(
          '.color-picker:popover-open, .curve-editor:popover-open, .view-popover:popover-open',
        )
      )
        return false;
      // A dialog over a panel that fills the window is not what Escape should leave behind.
      if (!document.querySelector('dialog[open]') && ctx.exitFullscreen()) return true;
      editor.select(null);
      return true;
  }

  if (ctx.isNavigating()) return false;
  switch (e.code) {
    case 'KeyW':
      sceneEditor.setTool('translate');
      return true;
    case 'KeyE':
      sceneEditor.setTool('rotate');
      return true;
    case 'KeyR':
      sceneEditor.setTool('scale');
      return true;
    case 'KeyF':
      runCommand(ctx, { kind: 'frame-selected' });
      return true;
    case 'KeyX':
      runCommand(ctx, { kind: 'toggle-space' });
      return true;
    case 'KeyS':
      // Holding it repeats, which must not choose or open anything.
      return e.shiftKey && !isAboutText(ctx.focusArea()) && (e.repeat || ctx.openRadialMenu());
    case 'Space':
      // It repeats while it is held.
      return e.shiftKey && (e.repeat || ctx.toggleFullscreen());
  }
  return false;
}
