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
  const scenes: string[] = [];
  const play = (scene: string): Promise<void> => {
    scenes.push(scene);
    return Promise.resolve();
  };
  const starting: boolean[] = [];
  const bridge = { play } as EaselBridge;
  const controller = new PlayController(editor, bridge, notify, (is) => starting.push(is));

  editor.createCamera();
  await Promise.all([controller.play(), controller.play()]);
  expect(scenes).toEqual([editor.serialize(), editor.serialize()]);
  expect(scenes[0]).toContain('"camera"');
  expect(editor.document.dirty).toBe(true);
  expect(starting).toEqual([true, false]);
  expect(notify).not.toHaveBeenCalled();
});

it('says why a game could not start', async () => {
  const play = (): Promise<void> => Promise.reject(new Error('broken config'));
  await new PlayController(editor, { play } as unknown as EaselBridge, notify).play();
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('broken config'));
});
