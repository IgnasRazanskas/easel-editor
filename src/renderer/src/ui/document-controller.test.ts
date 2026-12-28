// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EaselBridge } from '../../../shared/ipc';
import { Editor } from '../core/editor';
import { DocumentController } from './document-controller';
import { askToSaveChanges, type SaveChoice } from './save-question';

vi.mock('./save-question', () => ({ askToSaveChanges: vi.fn() }));
const ask = vi.mocked(askToSaveChanges);
beforeEach(() => ask.mockReset());

const SCENE_PATH = 'C:/games/rocket/public/Level.scene.json';

/** A saved scene with an instance of the prefab `Lamp`, and the answer to "save the changes?". */
function start(choice: SaveChoice = 'cancel') {
  ask.mockResolvedValue(choice);
  const editor = new Editor();
  const lamp = editor.createEmpty();
  editor.rename(lamp, 'Lamp');
  const prefab = editor.prefabs.create(lamp, 'prefabs');
  editor.history.flush();
  editor.markSaved(SCENE_PATH);
  const bridge = {
    saveScene: vi.fn(() => Promise.resolve()),
    writeProjectFile: vi.fn(() => Promise.resolve()),
    setUnsavedAssets: vi.fn(() => Promise.resolve()),
    setDocumentState: vi.fn(),
    saveSceneAs: vi.fn(() => Promise.resolve<string | null>(null)),
  };
  const notify = vi.fn();
  const documents = new DocumentController(editor, bridge as unknown as EaselBridge, notify);
  const edited = vi.fn();
  editor.library.prefabs.events.on('edited', edited);
  /** Adds an object to the open prefab. */
  const change = (): void => {
    editor.createEmpty();
    editor.history.flush();
  };
  return { editor, lamp, prefab, bridge, documents, notify, edited, change };
}

it('stops the game before it asks about changes, also if the user then stays', async () => {
  const { editor, prefab, bridge } = start();
  const calls: string[] = [];
  ask.mockImplementation(() => {
    calls.push('ask');
    return Promise.resolve('cancel');
  });
  const documents = new DocumentController(
    editor,
    bridge as unknown as EaselBridge,
    () => undefined,
    () => calls.push('stop'),
  );
  editor.createEmpty();
  await documents.newScene();
  await documents.openSceneFile('public/Other.scene.json');
  expect(calls).toEqual(['stop', 'ask', 'stop', 'ask']);
  await documents.openPrefab(prefab);
  await documents.openPrefab(prefab); // it is open already
  expect(calls).toHaveLength(5);
});

describe('leaving a scene with changes', () => {
  it('saves it to its file, or drops the changes', async () => {
    const saving = start('save');
    saving.editor.createEmpty();
    const contents = saving.editor.serialize();
    await saving.documents.newScene();
    expect(ask).toHaveBeenCalledWith('Level', 'scene');
    expect(saving.bridge.saveScene).toHaveBeenCalledWith(SCENE_PATH, contents);
    expect(saving.editor.document.path).toBeNull();

    const discarding = start('discard');
    discarding.editor.createEmpty();
    await discarding.documents.newScene();
    expect(discarding.bridge.saveScene).not.toHaveBeenCalled();
    expect(discarding.editor.document.path).toBeNull();
  });

  it('stays if saving fails, or if a new scene gets no file', async () => {
    const { editor, bridge, documents } = start('save');
    bridge.saveScene.mockRejectedValueOnce(new Error('The disk is full.'));
    editor.createEmpty();
    await documents.newScene();
    expect(editor.document).toMatchObject({ path: SCENE_PATH, dirty: true });

    await documents.newScene();
    editor.createEmpty();
    await documents.newScene();
    expect(bridge.saveSceneAs).toHaveBeenCalledOnce();
    expect(editor.document).toMatchObject({ path: null, dirty: true });
  });
});

describe('assets that were changed', () => {
  it('are saved with the scene, and count as unsaved until then', async () => {
    const { editor, bridge, documents } = start();
    editor.library.setPreload(['a.png'], true, editor.history);
    expect(document.title).toBe('Level - Easel');
    documents.openProject('Rocket', null);
    expect(document.title).toBe('Level - Rocket* - Easel');
    expect(bridge.setDocumentState).toHaveBeenLastCalledWith({
      title: document.title,
      dirty: true,
    });
    await documents.newScene();
    expect(ask).not.toHaveBeenCalled(); // they stay as they are
    expect(editor.library.unsaved.size).toBe(1);
    expect(await documents.save()).toBe(true); // does not ask for a name for the new scene
    expect(bridge.writeProjectFile).toHaveBeenCalledTimes(1);
    expect(document.title).toBe('Untitled - Rocket - Easel');
  });

  it('are shown again after Easel closed unexpectedly', () => {
    const { editor, documents, notify } = start();
    const copy = { kind: 'assets' as const, path: null, prefab: null, instance: null };
    const files = [{ path: 'game-settings.json', contents: '{ "preload": ["a.png"] }' }];
    documents.openProject('Rocket', null, [
      { ...copy, name: 'a.png', contents: JSON.stringify(files) },
    ]);
    expect([...editor.library.unsaved]).toEqual(['a.png']);
    documents.openProject('Rocket', null, [{ ...copy, name: 'b.png', contents: 'damaged' }]);
    expect(notify).toHaveBeenCalledWith('Could not restore the changes to b.png.');
  });
});

describe('saving in prefab mode', () => {
  it('saves only the prefab, and leaves the scene to be saved on its own', async () => {
    const { editor, lamp, prefab, bridge, documents, edited, change } = start();
    editor.openPrefab(prefab, lamp);
    change();
    expect(document.title).toBe('Lamp* - Level - Easel');

    expect(await documents.save()).toBe(true);
    expect(bridge.saveScene).not.toHaveBeenCalled();
    expect(edited).toHaveBeenCalledTimes(1);
    expect(editor.focus?.dirty).toBe(false);
    // The instance in the scene was brought up to date, so the scene file is out of date.
    expect(lamp.children).toHaveLength(1);
    expect(document.title).toBe('Lamp - Level* - Easel');

    editor.closePrefab();
    expect(await documents.save()).toBe(true);
    expect(bridge.saveScene).toHaveBeenCalledWith(SCENE_PATH, editor.serialize());
  });

  it('does not save the scene under another name', async () => {
    const { editor, prefab, documents, notify } = start();
    editor.openPrefab(prefab);
    expect(await documents.saveAs()).toBe(false);
    expect(notify).toHaveBeenCalledWith('Leave prefab mode to save the scene under another name.');
  });
});

describe('leaving prefab mode', () => {
  it('leaves at once without changes', async () => {
    const { editor, prefab, documents } = start();
    editor.openPrefab(prefab);
    expect(await documents.closePrefab()).toBe(true);
    expect(editor.focus).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it('stays when asking about the changes is cancelled', async () => {
    const { editor, prefab, documents, edited, change } = start('cancel');
    editor.openPrefab(prefab);
    change();
    expect(await documents.closePrefab()).toBe(false);
    expect(ask).toHaveBeenCalledWith('Lamp', 'prefab');
    expect(editor.focus?.dirty).toBe(true);
    expect(edited).not.toHaveBeenCalled();
  });

  it('drops the changes, or saves them first', async () => {
    const discarding = start('discard');
    discarding.editor.openPrefab(discarding.prefab);
    discarding.change();
    expect(await discarding.documents.closePrefab()).toBe(true);
    expect(discarding.edited).not.toHaveBeenCalled();
    expect(discarding.lamp.children).toHaveLength(0);

    const saving = start('save');
    saving.editor.openPrefab(saving.prefab);
    saving.change();
    expect(await saving.documents.closePrefab()).toBe(true);
    expect(saving.edited).toHaveBeenCalledTimes(1);
    expect(saving.lamp.children).toHaveLength(1);
  });

  it('asks before opening another prefab or a new scene', async () => {
    const { editor, lamp, prefab, documents, change } = start('cancel');
    const other = editor.prefabs.create(editor.createEmpty(), 'prefabs');
    editor.openPrefab(prefab, lamp);
    change();

    await documents.openPrefab(other);
    await documents.newScene();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(editor.focus?.prefab).toBe(prefab.id);
    expect(editor.documentScene.roots.map((o) => o.name)).toEqual(['Lamp', 'GameObject']);
  });
});
