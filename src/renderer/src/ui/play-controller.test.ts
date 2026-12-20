import { beforeEach, expect, it, vi } from 'vitest';
import type { EaselBridge } from '../../../shared/ipc';
import { Editor } from '../core/editor';
import { PlayController } from './play-controller';

let editor: Editor;
let notify: ReturnType<typeof vi.fn<(message: string) => void>>;

beforeEach(() => {
  editor = new Editor();
  notify = vi.fn<(message: string) => void>();
});

it('plays the scene with its unsaved changes, every time again', async () => {
  const play = vi.fn<EaselBridge['play']>().mockResolvedValue(undefined);
  const starting: boolean[] = [];
  const controller = new PlayController(editor, { play }, notify, (is) => starting.push(is));

  editor.createCamera();
  await Promise.all([controller.play(), controller.play(2)]);
  expect(play.mock.calls).toEqual([
    [editor.serialize(), 1],
    [editor.serialize(), 2],
  ]);
  expect(editor.serialize()).toContain('"camera"');
  expect(editor.document.dirty).toBe(true);
  expect(starting).toEqual([true, false]);
  expect(notify).not.toHaveBeenCalled();
});

it('says why a game could not start', async () => {
  const play = (): Promise<void> => Promise.reject(new Error('broken config'));
  await new PlayController(editor, { play }, notify).play();
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('broken config'));
});
