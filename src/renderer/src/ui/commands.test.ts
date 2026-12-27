// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { handleShortcut, runCommand, type CommandContext } from './commands';
import type { DocumentController } from './document-controller';
import { FocusTracker, type FocusArea } from './focus-area';
import { OutputView } from './output-view';

let editor: Editor;
let area: FocusArea | null;
let selectAllAssets: ReturnType<typeof vi.fn<() => void>>;
let copyAssets: ReturnType<typeof vi.fn<() => void>>;
let pasteAssets: ReturnType<typeof vi.fn<() => void>>;
let duplicateAssets: ReturnType<typeof vi.fn<() => void>>;
let deleteAssets: ReturnType<typeof vi.fn<() => boolean>>;
let renameAsset: ReturnType<typeof vi.fn<() => boolean>>;
let renameSelected: ReturnType<typeof vi.fn<() => void>>;
let toggleFullscreen: ReturnType<typeof vi.fn<() => boolean>>;
let ctx: CommandContext;

beforeEach(() => {
  document.body.replaceChildren();
  editor = new Editor();
  area = null;
  selectAllAssets = vi.fn<() => void>();
  copyAssets = vi.fn<() => void>();
  pasteAssets = vi.fn<() => void>();
  duplicateAssets = vi.fn<() => void>();
  deleteAssets = vi.fn<() => boolean>(() => true);
  renameAsset = vi.fn<() => boolean>(() => true);
  renameSelected = vi.fn<() => void>();
  toggleFullscreen = vi.fn<() => boolean>(() => true);
  ctx = {
    editor,
    sceneEditor: editor,
    documents: {} as DocumentController,
    onSaved: () => undefined,
    renameSelected,
    isNavigating: () => false,
    actionView: () => null,
    openRadialMenu: () => false,
    focusArea: () => area,
    selectAllAssets,
    copyAssets,
    pasteAssets,
    duplicateAssets,
    deleteAssets,
    renameAsset,
    play: () => undefined,
    resetLayout: () => undefined,
    toggleFullscreen,
    exitFullscreen: () => false,
  };
});

it('acts on the objects of a running game, and on the tools of the Scene view', async () => {
  const game = new Editor(undefined, { isGame: true });
  game.createEmpty();
  const onSaved = vi.fn();
  const save = vi.fn(() => Promise.resolve(true));
  ctx = { ...ctx, editor: game, onSaved, documents: { save } as unknown as DocumentController };
  expect(press('KeyR', { ctrlKey: false })).toBe(true);
  expect([editor.tool, game.tool]).toEqual(['scale', 'translate']);
  runCommand(ctx, { kind: 'delete' });
  expect(game.scene.size).toBe(0);
  expect(onSaved).not.toHaveBeenCalled();
  runCommand(ctx, { kind: 'save-scene' });
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  save.mockResolvedValue(false);
  runCommand(ctx, { kind: 'save-scene' });
  await Promise.resolve();
  expect(onSaved).toHaveBeenCalledOnce();
});

it('ends fullscreen with Escape before it deselects', () => {
  let isFullscreen = true;
  ctx.exitFullscreen = () => {
    const wasFullscreen = isFullscreen;
    isFullscreen = false;
    return wasFullscreen;
  };
  editor.createEmpty();
  const escape = () => press('Escape', { key: 'Escape', ctrlKey: false });
  expect(escape()).toBe(true);
  expect([isFullscreen, editor.activeObject !== null]).toEqual([false, true]);
  expect(escape()).toBe(true);
  expect(editor.activeObject).toBeNull();
});

function press(code: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', {
    code,
    key: code.replace('Key', '').toLowerCase(),
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, 'target', { value: target });
  return handleShortcut(ctx, event);
}

it.each<FocusArea>(['versionControl', 'claude', 'console', 'game', 'package:trees/log'])(
  'leaves the selection alone in %s',
  (panel) => {
    // Packages can have panels for objects too, but not their consoles.
    const view = new OutputView('', () => undefined);
    document.body.append(view.element);
    if (panel.startsWith('package:')) view.element.querySelector('pre')!.focus();
    editor.createEmpty();
    area = panel;
    for (const code of ['KeyX', 'KeyC', 'KeyV', 'KeyD']) expect(press(code)).toBe(false);
    for (const key of ['Delete', 'F2']) expect(press(key, { key, ctrlKey: false })).toBe(false);
    runCommand(ctx, { kind: 'delete' });
    runCommand(ctx, { kind: 'duplicate' });
    expect(editor.scene.roots).toHaveLength(1);
    expect(editor.hasCopiedObjects).toBe(false);
    expect(renameSelected).not.toHaveBeenCalled();
    view.element.remove();
  },
);

describe('Ctrl+A', () => {
  beforeEach(() => {
    editor.createEmpty();
    editor.createEmpty();
    editor.select(null);
  });

  it.each<FocusArea>(['hierarchy', 'scene'])('selects all objects when %s has the focus', (a) => {
    area = a;
    expect(press('KeyA')).toBe(true);
    expect(editor.selection).toHaveLength(2);
    expect(selectAllAssets).not.toHaveBeenCalled();
  });

  it('selects all entries when the project panel has the focus', () => {
    area = 'project';
    expect(press('KeyA')).toBe(true);
    expect(selectAllAssets).toHaveBeenCalledOnce();
    expect(editor.selection).toHaveLength(0);
  });

  it.each<FocusArea | null>(['inspector', null])(
    'is taken but selects nothing for %s, so the page is not selected',
    (a) => {
      area = a;
      expect(press('KeyA')).toBe(true);
      expect(editor.selection).toHaveLength(0);
      expect(selectAllAssets).not.toHaveBeenCalled();
    },
  );

  it('leaves the key to a text field', () => {
    area = 'hierarchy';
    const input = document.createElement('input');
    document.body.append(input);
    expect(press('KeyA', {}, input)).toBe(false);
    expect(editor.selection).toHaveLength(0);
  });
});

describe('Ctrl+C, Ctrl+X and Ctrl+V', () => {
  it('copy and paste objects next to the original', () => {
    area = 'hierarchy';
    const a = editor.createEmpty();
    expect(press('KeyC')).toBe(true);
    expect(press('KeyV')).toBe(true);
    expect(editor.scene.roots).toHaveLength(2);
    expect(editor.scene.roots[0]).toBe(a);
    expect(editor.selection[0]).toBe(editor.scene.roots[1]);
  });

  it('cut removes the objects until they are pasted', () => {
    area = 'scene';
    editor.createEmpty();
    expect(press('KeyX')).toBe(true);
    expect(editor.scene.size).toBe(0);
    expect(press('KeyV')).toBe(true);
    expect(editor.scene.size).toBe(1);
  });

  it('copies and pastes files in Project and leaves Cut unhandled', () => {
    area = 'project';
    editor.createEmpty();
    expect(press('KeyC')).toBe(true);
    expect(press('KeyV')).toBe(true);
    expect(press('KeyX')).toBe(false);
    expect(copyAssets).toHaveBeenCalledOnce();
    expect(pasteAssets).toHaveBeenCalledOnce();
    expect(editor.scene.size).toBe(1);
  });

  it('leave the keys to a text field', () => {
    area = 'hierarchy';
    editor.createEmpty();
    const input = document.createElement('input');
    document.body.append(input);
    expect(press('KeyC', {}, input)).toBe(false);
    expect(press('KeyV', {}, input)).toBe(false);
    expect(editor.scene.size).toBe(1);
  });
});

describe('Ctrl+D', () => {
  it('duplicates files in Project and objects in Hierarchy', () => {
    editor.createEmpty();
    area = 'project';
    expect(press('KeyD')).toBe(true);
    expect(duplicateAssets).toHaveBeenCalledOnce();
    expect(editor.scene.size).toBe(1);

    area = 'hierarchy';
    expect(press('KeyD')).toBe(true);
    expect(editor.scene.size).toBe(2);
  });
});

describe('Delete and F2', () => {
  const pressBoth = (): void => {
    press('Delete', { key: 'Delete', ctrlKey: false });
    press('F2', { key: 'F2', ctrlKey: false });
  };

  it('act on files when the project panel has the focus, and not on objects', () => {
    area = 'project';
    editor.createEmpty();
    pressBoth();
    expect(deleteAssets).toHaveBeenCalledOnce();
    expect(renameAsset).toHaveBeenCalledOnce();
    expect(renameSelected).not.toHaveBeenCalled();
    expect(editor.scene.size).toBe(1);
  });

  it('act on objects when the project panel has no files to change, or for other panels', () => {
    area = 'project';
    deleteAssets.mockReturnValue(false);
    renameAsset.mockReturnValue(false);
    editor.createEmpty();
    pressBoth();
    expect(editor.scene.size).toBe(0);
    expect(renameSelected).toHaveBeenCalledOnce();

    area = 'hierarchy';
    pressBoth();
    expect(deleteAssets).toHaveBeenCalledOnce();
    expect(renameSelected).toHaveBeenCalledTimes(2);
  });
});

describe('Shift+Space', () => {
  const pressSpace = (init: KeyboardEventInit = {}, target?: EventTarget) =>
    press('Space', { key: ' ', ctrlKey: false, shiftKey: true, ...init }, target);

  it('toggles fullscreen once, however long it is held', () => {
    expect(pressSpace()).toBe(true);
    expect(pressSpace({ repeat: true })).toBe(true);
    expect(toggleFullscreen).toHaveBeenCalledOnce();
  });

  it('leaves the key alone without Shift, while typing, and if no panel is under the mouse', () => {
    expect(pressSpace({ shiftKey: false })).toBe(false);
    expect(pressSpace({}, document.createElement('input'))).toBe(false);
    expect(toggleFullscreen).not.toHaveBeenCalled();
    toggleFullscreen.mockReturnValue(false);
    expect(pressSpace()).toBe(false);
  });
});

describe('FocusTracker', () => {
  function panel(name: string): HTMLElement {
    const element = document.createElement('section');
    element.dataset['panel'] = name;
    const inner = document.createElement('button');
    element.append(inner);
    document.body.append(element);
    return inner;
  }

  it('follows the panel that was clicked and keeps it when clicking outside', () => {
    const hierarchy = panel('hierarchy');
    const project = panel('project');
    const toolbar = document.createElement('div');
    document.body.append(toolbar);
    const tracker = new FocusTracker(document);
    expect(tracker.area).toBeNull();

    hierarchy.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(tracker.area).toBe('hierarchy');
    toolbar.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(tracker.area).toBe('hierarchy');
    project.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(tracker.area).toBe('project');
  });
});
