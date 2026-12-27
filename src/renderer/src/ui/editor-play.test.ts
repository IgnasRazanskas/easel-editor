// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { EditorGame } from '../../../shared/ipc';
import { EditorPlay, type EditorPlayOptions } from './editor-play';
import { editorPlayButtons } from './editor-play-buttons';

const game: EditorGame = { url: 'http://127.0.0.1/play', partition: 'persist:play' };
const panel = { showStarting: vi.fn(), show: vi.fn(), clear: vi.fn() };
const start = vi.fn<(scene: string, path: string | null) => Promise<EditorGame | null>>();
const bridge = { start, stop: vi.fn(), setPaused: vi.fn(), step: vi.fn(), restart: vi.fn() };
const leavePanel = vi.fn();
const notify = vi.fn<(message: string) => void>();
let stopFromOutside: () => void;
let play: EditorPlay;

beforeEach(() => {
  vi.clearAllMocks();
  start.mockReset().mockResolvedValue(game);
  play = create();
});

function create(options: Partial<EditorPlayOptions> = {}): EditorPlay {
  return new EditorPlay({
    bridge: {
      ...bridge,
      onStopped: (listener) => {
        stopFromOutside = listener;
        return () => undefined;
      },
    },
    panel,
    readScene: () => Promise.resolve({ scene: '{}', path: null }),
    open: (open) => open(),
    showPanel: () => leavePanel,
    notify,
    ...options,
  });
}

it('shows the game until it is stopped, and then what was there before', async () => {
  const started = play.start();
  expect(play.state).toBe('starting');
  await started;
  expect(play.state).toBe('playing');
  expect(start).toHaveBeenCalledExactlyOnceWith('{}', null);
  expect(panel.show).toHaveBeenCalledExactlyOnceWith(game);
  expect(leavePanel).not.toHaveBeenCalled();

  play.toggle();
  expect(play.state).toBe('stopped');
  expect(panel.clear).toHaveBeenCalledOnce();
  expect(bridge.stop).toHaveBeenCalledOnce();
  expect(leavePanel).toHaveBeenCalledOnce();
  play.stop();
  expect(bridge.stop).toHaveBeenCalledOnce();
});

it('forgets a game that is stopped while it starts, also for the next one', async () => {
  let answer: (game: EditorGame) => void = () => undefined;
  start.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const first = play.start();
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  play.toggle();
  expect(play.state).toBe('stopped');
  await play.start();
  answer({ ...game, url: 'old' });
  await first;
  expect(panel.show).toHaveBeenCalledExactlyOnceWith(game);
  expect(play.state).toBe('playing');
});

it('stops with the main process, and says why a game cannot start', async () => {
  await play.start();
  stopFromOutside();
  expect(play.state).toBe('stopped');

  start.mockRejectedValueOnce(new Error('The port is in use'));
  await play.start();
  expect(play.state).toBe('stopped');
  expect(notify).toHaveBeenCalledExactlyOnceWith('Could not play: The port is in use');

  await create({ bridge: undefined }).start();
  expect(notify).toHaveBeenLastCalledWith('Playing the game needs the desktop app.');
});

it('pauses and steps only a game that runs, and forgets the pause with it', async () => {
  play.setPaused(true);
  play.step();
  expect(bridge.setPaused).not.toHaveBeenCalled();

  await play.start();
  play.step(); // holds it first
  expect(play.isPaused).toBe(true);
  expect(bridge.step).not.toHaveBeenCalled();
  play.step();
  expect(bridge.step).toHaveBeenCalledOnce();
  expect(bridge.setPaused.mock.calls).toEqual([[true]]);
  play.stop();
  expect(play.isPaused).toBe(false);
});

it('lights the buttons of what goes on', async () => {
  const group = editorPlayButtons(play);
  const [toggle, pause, step] = [...group.querySelectorAll('button')];
  const lit = (): (string | null)[] =>
    [...group.querySelectorAll('.playing')].map((button) => button.getAttribute('aria-label'));
  expect(lit()).toEqual([]);
  expect([pause!.disabled, step!.disabled]).toEqual([true, true]);
  expect(toggle!.title).toContain('Big scenes can run slower in the editor');

  toggle!.click();
  expect(lit()).toEqual(['Play in Editor']);
  await vi.waitFor(() => expect(play.state).toBe('playing'));
  expect(toggle!.title).toContain('Stop');
  pause!.click();
  expect(lit()).toEqual(['Play in Editor', 'Pause']);
  pause!.click();
  toggle!.click();
  expect(lit()).toEqual([]);
  expect(pause!.disabled).toBe(true);
});
