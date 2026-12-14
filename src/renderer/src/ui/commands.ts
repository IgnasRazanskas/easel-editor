import type { MenuCommand } from '../../../shared/ipc';
import type { Editor } from '../core/editor';
import { isTyping } from './dom';
import type { DocumentController } from './document-controller';

export interface CommandContext {
  editor: Editor;
  documents: DocumentController;
  /** Starts renaming the selected object in the Hierarchy. */
  renameSelected(): void;
  /** True while the scene camera is flying, when W/E/R/Q move the camera instead. */
  isNavigating(): boolean;
}

/** Runs a command from the native menu. */
export function runCommand(ctx: CommandContext, command: MenuCommand): void {
  const { editor, documents } = ctx;
  switch (command.kind) {
    case 'new-scene':
      void documents.newScene();
      break;
    case 'open-scene':
      void documents.openScene();
      break;
    case 'save-scene':
      void documents.save();
      break;
    case 'save-scene-as':
      void documents.saveAs();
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
    case 'duplicate':
      editor.duplicateSelection();
      break;
    case 'delete':
      editor.deleteSelection();
      break;
    case 'toggle-space':
      editor.toggleSpace();
      break;
    case 'frame-selected':
      editor.frameSelected();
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
  const { editor } = ctx;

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
  }
  if (mod || e.altKey) return false;

  switch (e.key) {
    case 'Delete':
      runCommand(ctx, { kind: 'delete' });
      return true;
    case 'F2':
      ctx.renameSelected();
      return true;
    case 'Escape':
      editor.select(null);
      return true;
  }

  if (ctx.isNavigating()) return false;
  switch (e.code) {
    case 'KeyW':
      editor.setTool('translate');
      return true;
    case 'KeyE':
      editor.setTool('rotate');
      return true;
    case 'KeyR':
      editor.setTool('scale');
      return true;
    case 'KeyF':
      runCommand(ctx, { kind: 'frame-selected' });
      return true;
    case 'KeyX':
      runCommand(ctx, { kind: 'toggle-space' });
      return true;
  }
  return false;
}
