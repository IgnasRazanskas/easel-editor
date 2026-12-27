// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type {
  EaselBridge,
  RecoveredDocument,
  RecoveryKind,
  RecoveryPart,
} from '../../../shared/ipc';
import { Editor } from '../core/editor';
import { Autosave } from './autosave';
import { DocumentController } from './document-controller';

const SCENE_PATH = 'C:/games/rocket/public/Level.scene.json';
const LONG = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 1));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Keeps the copies in memory, like the main process does in files. */
function memory() {
  const copies = new Map<RecoveryKind, RecoveredDocument>();
  let unfinished: RecoveredDocument | null = null;
  const write = vi.fn(({ kind, info, text, isLast }: RecoveryPart) => {
    if (info) unfinished = { kind, ...info, contents: '' };
    if (unfinished) unfinished.contents += text;
    if (unfinished && isLast) copies.set(kind, unfinished);
    return Promise.resolve();
  });
  const clear = vi.fn((kind: RecoveryKind) => {
    unfinished = null;
    copies.delete(kind);
    return Promise.resolve();
  });
  return { copies, write, clear };
}

/** A saved scene with an instance of the prefab `Lamp`. */
function start() {
  const editor = new Editor();
  const lamp = editor.createEmpty();
  editor.rename(lamp, 'Lamp');
  const prefab = editor.prefabs.create(lamp, 'prefabs');
  editor.history.flush();
  editor.markSaved(SCENE_PATH);
  const recovery = memory();
  const notify = vi.fn();
  new Autosave(editor, recovery, notify).start();
  recovery.clear.mockClear();
  return { editor, lamp, prefab, notify, ...recovery };
}

/** Opens the project again after a crash, with the prefabs of the editor of before. */
function reopen(before: Editor, contents: string, copies: ReadonlyMap<string, RecoveredDocument>) {
  const editor = new Editor();
  editor.prefabs.load(before.library.prefabs.all.map((p) => before.library.prefabFile(p)));
  const bridge = { setDocumentState: vi.fn() } as unknown as EaselBridge;
  const notify = vi.fn();
  const documents = new DocumentController(editor, bridge, notify);
  documents.openProject('Rocket', { path: SCENE_PATH, contents }, [...copies.values()]);
  return { editor, notify };
}

it('restores the unsaved scene and prefab, which still have to be saved', async () => {
  const { editor, lamp, prefab, copies } = start();
  const saved = editor.serialize();
  editor.rename(editor.createEmpty(), 'Box');
  editor.openPrefab(prefab, lamp);
  editor.rename(editor.createEmpty(), 'Bulb');
  await vi.advanceTimersByTimeAsync(LONG);

  const { editor: next, notify } = reopen(editor, saved, copies);
  expect(notify).not.toHaveBeenCalled();
  expect(next.serialize()).toBe(editor.serialize());
  expect(next.document).toEqual({ name: 'Level', path: SCENE_PATH, dirty: true });
  expect(next.focus).toMatchObject({ prefab: prefab.id, dirty: true });
  expect(next.focus!.instance!.id).toBe(lamp.id);
  expect(next.focus!.root.children.map((o) => o.name)).toEqual(['Bulb']);

  next.prefabs.saveOpen();
  next.leavePrefabMode();
  expect(next.scene.findById(lamp.id)!.children.map((o) => o.name)).toEqual(['Bulb']);
});

it('opens the file and says so if changes cannot be restored', () => {
  const { editor } = start();
  const info = { name: 'Level', path: SCENE_PATH, prefab: null, instance: null };
  const broken: RecoveredDocument = { kind: 'scene', ...info, contents: '{' };
  const { editor: next, notify } = reopen(editor, editor.serialize(), new Map([['a', broken]]));
  expect(next.document.dirty).toBe(false);
  expect(next.scene.roots.map((o) => o.name)).toEqual(['Lamp']);
  expect(notify).toHaveBeenCalledWith(expect.stringMatching(/^Could not restore .* to Level: /));
});

it('writes nothing until something changes, and once for changes made together', async () => {
  const { editor, write } = start();
  await vi.advanceTimersByTimeAsync(LONG);
  expect(write).not.toHaveBeenCalled();
  editor.createEmpty();
  editor.createEmpty();
  await vi.advanceTimersByTimeAsync(LONG);
  expect(write).toHaveBeenCalledTimes(1);
});

it('waits for a drag to end', async () => {
  const { editor, lamp, write } = start();
  editor.history.begin('Move');
  lamp.transform.setPosition([1, 0, 0]);
  await vi.advanceTimersByTimeAsync(LONG);
  expect(write).not.toHaveBeenCalled();
  editor.history.end();
  await vi.advanceTimersByTimeAsync(LONG);
  expect(write).toHaveBeenCalledTimes(1);
});

it('forgets the copy when everything is saved, undone or discarded', async () => {
  const { editor, copies } = start();
  const change = async (): Promise<void> => {
    editor.createEmpty();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(copies.size).toBe(1);
  };
  await change();
  editor.markSaved(SCENE_PATH);
  expect(copies.size).toBe(0);
  await change();
  editor.undo();
  expect(copies.size).toBe(0);
  await change();
  editor.newScene();
  await vi.advanceTimersByTimeAsync(LONG);
  expect(copies.size).toBe(0);
});

it('stops a copy that is being written when the scene is saved', async () => {
  const { editor, copies, write } = start();
  const tag = 'x'.repeat(300 * 1024);
  editor.addTags([editor.createEmpty()], [tag]);
  editor.addTags([editor.createEmpty()], [`${tag}y`]);
  write.mockImplementationOnce(() => {
    editor.markSaved(SCENE_PATH);
    return Promise.resolve();
  });
  await vi.advanceTimersByTimeAsync(LONG);
  expect(write).toHaveBeenCalledTimes(1);
  expect(copies.size).toBe(0);
});

it('follows the file of the scene, and tells once that it cannot write', async () => {
  const { editor, copies, write, notify } = start();
  write.mockImplementation(() => Promise.reject(new Error('disk full')));
  editor.createEmpty();
  await vi.advanceTimersByTimeAsync(LONG);
  editor.createEmpty();
  await vi.advanceTimersByTimeAsync(LONG);
  expect(write).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledTimes(1);
  write.mockRestore();
  expect(copies.size).toBe(0);
});

it('writes the copy again when the file of the scene was moved', async () => {
  const { editor, copies } = start();
  editor.createEmpty();
  await vi.advanceTimersByTimeAsync(LONG);
  editor.setFile('C:/games/rocket/public/Other.scene.json');
  await vi.advanceTimersByTimeAsync(LONG);
  expect(copies.get('scene')).toMatchObject({
    name: 'Other',
    path: 'C:/games/rocket/public/Other.scene.json',
  });
});
