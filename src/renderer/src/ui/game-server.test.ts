// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { GameServerState } from '../../../shared/game-server';
import type { GameServerBridge } from '../../../shared/ipc';
import { GameServerControls } from './game-server';

const start = vi.fn<GameServerBridge['start']>();
const stop = vi.fn<GameServerBridge['stop']>();
const notify = vi.fn<(message: string) => void>();
let state: GameServerState;
let send: (changes: Partial<GameServerState>) => void;
let element: HTMLElement;
let toggle: HTMLButtonElement;
let output: HTMLButtonElement;
let text: HTMLElement;
const showConsole = vi.fn<() => void>();

async function open(changes: Partial<GameServerState> = {}): Promise<void> {
  state = { exists: true, status: 'stopped', port: null, problem: null, output: '', ...changes };
  const bridge: GameServerBridge = {
    read: () => Promise.resolve(state),
    start,
    stop,
    onChange: (listener) => {
      send = (next) => listener((state = { ...state, ...next }));
      return () => undefined;
    },
  };
  ({ element, console: text } = new GameServerControls(bridge, notify, showConsole));
  [toggle, output] = element.querySelectorAll('button') as unknown as [
    HTMLButtonElement,
    HTMLButtonElement,
  ];
  await Promise.resolve();
}

beforeEach(() => {
  showConsole.mockReset();
  start.mockReset().mockResolvedValue(undefined);
  stop.mockReset().mockResolvedValue(undefined);
  notify.mockReset();
});

it('shows only for a project with a server', async () => {
  await open({ exists: false });
  expect(element.hidden).toBe(true);
  expect(text.textContent).toContain('no multiplayer server');
  send({ exists: true });
  expect(element.hidden).toBe(false);
  expect(text.textContent).toContain('not printed anything');
});

it('starts the server, says when games can join, and stops it', async () => {
  await open();
  expect(toggle.getAttribute('aria-label')).toBe('Start Server');
  toggle.click();
  toggle.click(); // Ignored: the first click is being handled.
  expect(start).toHaveBeenCalledOnce();
  send({ status: 'starting' });
  await vi.waitFor(() => expect(toggle.getAttribute('aria-label')).toBe('Stop Server'));
  expect(toggle.getAttribute('aria-busy')).toBe('true');
  expect(notify).not.toHaveBeenCalled();

  send({ status: 'running', port: 7777 });
  expect(notify.mock.calls).toEqual([['The server is running on port 7777.']]);
  expect([toggle.title, toggle.getAttribute('aria-busy')]).toEqual([
    'Stop Server. It is running on port 7777.',
    'false',
  ]);
  toggle.click();
  expect(stop).toHaveBeenCalledOnce();
  send({ status: 'stopped', port: null });
  expect(notify).toHaveBeenCalledOnce();
});

it('says why the server could not start or ended, and shows what it printed', async () => {
  await open();
  start.mockRejectedValue(new Error('It needs Rust.'));
  toggle.click();
  await vi.waitFor(() => expect(toggle.getAttribute('aria-busy')).toBe('false'));
  expect(notify).toHaveBeenLastCalledWith('Could not start the server. It needs Rust.');

  output.click();
  expect(showConsole).toHaveBeenCalledOnce();
  expect(text.textContent).toContain('not printed anything');
  send({ status: 'starting', output: 'Compiling' });
  expect(text.textContent).toBe('Compiling');
  send({ status: 'stopped', problem: 'error: broken', output: 'Compiling\nerror: broken' });
  expect(notify).toHaveBeenLastCalledWith('The server stopped. error: broken');
  expect(text.textContent).toContain('error: broken');
});

it('does not repeat an old problem when the editor is reloaded', async () => {
  await open({ problem: 'error: broken' });
  expect(notify).not.toHaveBeenCalled();
});
