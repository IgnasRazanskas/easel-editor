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
  const selected = editor.selection;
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
    case 'duplicate':
      if (selected) editor.duplicate(selected);
      break;
    case 'delete':
      if (selected) editor.delete(selected);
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

  if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyD') {
    runCommand(ctx, { kind: 'duplicate' });
    return true;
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
  }
  return false;
}
