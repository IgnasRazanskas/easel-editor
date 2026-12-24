import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EaselBridge } from '../../../shared/ipc';
import { Editor } from '../core/editor';
import { PlayController } from './play-controller';

let editor: Editor;
let notify: ReturnType<typeof vi.fn<(message: string) => void>>;
let play: ReturnType<typeof vi.fn<EaselBridge['play']>>;
let updatePlay: ReturnType<typeof vi.fn<EaselBridge['updatePlay']>>;

beforeEach(() => {
  vi.useFakeTimers();
  editor = new Editor();
  notify = vi.fn<(message: string) => void>();
  play = vi.fn<EaselBridge['play']>().mockResolvedValue(undefined);
  updatePlay = vi.fn<EaselBridge['updatePlay']>().mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Starts a game and waits until it has the scene as it is now. */
async function playing(settled?: () => Promise<void>): Promise<PlayController> {
  const bridge = { play, updatePlay };
  const controller = new PlayController(editor, bridge, notify, undefined, settled);
  await controller.play();
  await vi.runAllTimersAsync();
  updatePlay.mockClear();
  return controller;
}

it('plays the scene with its unsaved changes, every time again', async () => {
  const starting: boolean[] = [];
  const controller = new PlayController(editor, { play, updatePlay }, notify, (is) =>
    starting.push(is),
  );

  editor.markSaved('C:\\Game\\public\\Main.scene.json');
  editor.createCamera();
  await Promise.all([controller.play(), controller.play(2)]);
  const document = expect.any(String) as string;
  expect(play.mock.calls).toEqual([
    [editor.serialize(), 1, document, editor.document.path],
    [editor.serialize(), 2, document, editor.document.path],
  ]);
  expect(editor.serialize()).toContain('"camera"');
  expect(editor.document.dirty).toBe(true);
  expect(starting).toEqual([true, false]);
  expect(notify).not.toHaveBeenCalled();
});

it('tells about required values that are not set, and plays all the same', async () => {
  const attributes = [
    { name: 'bullet', type: 'asset' as const, array: false, default: null, required: true },
  ];
  const scripts = [{ name: 'gun', path: 'src/scripts/gun.mjs', attributes }];
  editor.library.setContents({ scripts, assets: [] });
  const object = editor.createEmpty();
  editor.addScript([object], 'gun');
  await playing();
  expect(notify).toHaveBeenCalledWith('Required values are not set: GameObject ▸ Gun ▸ Bullet.');
  expect(play).toHaveBeenCalled();
});

it('says why a game could not start', async () => {
  play.mockRejectedValue(new Error('broken config'));
  await new PlayController(editor, { play, updatePlay }, notify).play();
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('broken config'));
});

it('sends changes at once, and the latest again after a pause while there are more', async () => {
  const controller = new PlayController(editor, { play, updatePlay }, notify);
  const object = editor.createEmpty();
  await vi.runAllTimersAsync();
  expect(updatePlay).not.toHaveBeenCalled(); // nothing plays yet

  await controller.play();
  await vi.runAllTimersAsync();
  const document = play.mock.calls[0]![2];
  updatePlay.mockClear();

  object.setName('One');
  object.setName('Two');
  await vi.advanceTimersByTimeAsync(0);
  expect(updatePlay.mock.calls).toEqual([[editor.serialize(), document, null]]);
  object.setName('Three');
  object.setName('Four');
  await vi.advanceTimersByTimeAsync(10);
  expect(updatePlay).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(50);
  expect(updatePlay).toHaveBeenCalledTimes(2);
  expect(updatePlay).toHaveBeenLastCalledWith(editor.serialize(), document, null);

  // Nothing is different in the end.
  await vi.runAllTimersAsync();
  object.setName('Five');
  object.setName('Four');
  await vi.runAllTimersAsync();
  expect(updatePlay).toHaveBeenCalledTimes(2);
});

it('plays without the looks of objects, and does not hold games when they change', async () => {
  const object = editor.createEmpty();
  editor.setSceneIcon([object], { icon: 'flag', color: 'red' });
  const controller = await playing();
  controller.pauseWhileEditing = true;
  expect(play.mock.calls[0]![0]).not.toContain('sceneIcon');
  editor.setSceneIcon([object], { icon: 'label', color: 'blue' });
  await vi.runAllTimersAsync();
  expect(updatePlay).not.toHaveBeenCalled();
});

it('sends what changed while a game was starting', async () => {
  const controller = new PlayController(editor, { play, updatePlay }, notify);
  let started = (): void => undefined;
  play.mockReturnValue(new Promise((resolve) => (started = resolve)));
  const playing = controller.play();
  await vi.advanceTimersByTimeAsync(0);
  editor.createEmpty();
  await vi.runAllTimersAsync();
  expect(updatePlay).not.toHaveBeenCalled();
  started();
  await playing;
  await vi.runAllTimersAsync();
  expect(updatePlay).toHaveBeenLastCalledWith(editor.serialize(), play.mock.calls[0]![2], null);
});

it('pauses the games when something is edited, if that is on', async () => {
  const controller = new PlayController(editor, { play, updatePlay }, notify);
  controller.pauseWhileEditing = true;
  const object = editor.createEmpty();
  await controller.play();
  await vi.runAllTimersAsync();
  // A new game does not start paused.
  expect(updatePlay.mock.calls.map(([, , pause]) => pause)).toEqual([null]);
  updatePlay.mockClear();

  const pauses = async (): Promise<(boolean | null)[]> => {
    await vi.runAllTimersAsync();
    const calls = updatePlay.mock.calls.map(([, , pause]) => pause);
    updatePlay.mockClear();
    return calls;
  };
  // Nothing is different in the end, as when the editor rereads files.
  const { name } = object;
  object.setName('Other');
  object.setName(name);
  expect(await pauses()).toEqual([]);
  object.setName('Crate');
  expect(await pauses()).toEqual([true]);
  editor.library.materials.events.emit('edited', undefined as never);
  expect(await pauses()).toEqual([true]);
  controller.pauseWhileEditing = false;
  expect(await pauses()).toEqual([false]);
  object.setName('Box');
  expect(await pauses()).toEqual([null]);
  editor.library.materials.events.emit('edited', undefined as never);
  expect(await pauses()).toEqual([]);
});

it('waits for the files that the changes need', async () => {
  let written = (): void => undefined;
  let settled = Promise.resolve();
  await playing(() => settled);
  settled = new Promise((resolve) => (written = resolve));
  editor.createEmpty();
  await vi.runAllTimersAsync();
  expect(updatePlay).not.toHaveBeenCalled();
  written();
  await vi.runAllTimersAsync();
  expect(updatePlay).toHaveBeenCalledOnce();
});

it('leaves windows alone that play another scene, or are closed', async () => {
  const controller = await playing();
  editor.newScene();
  editor.createEmpty();
  await vi.runAllTimersAsync();
  expect(updatePlay).not.toHaveBeenCalled();

  updatePlay.mockResolvedValue(false);
  await controller.play();
  expect(play.mock.calls[1]![2]).not.toBe(play.mock.calls[0]![2]);
  await vi.runAllTimersAsync();
  updatePlay.mockClear();
  editor.createEmpty();
  await vi.runAllTimersAsync();
  expect(updatePlay).not.toHaveBeenCalled();
});

it('says once that games cannot be updated', async () => {
  await playing();
  updatePlay.mockRejectedValue(new Error('no server'));
  editor.createEmpty();
  editor.createEmpty();
  await vi.runAllTimersAsync();
  editor.createEmpty();
  await vi.runAllTimersAsync();
  expect(notify.mock.calls).toEqual([['Could not update the Play windows: no server']]);
});
