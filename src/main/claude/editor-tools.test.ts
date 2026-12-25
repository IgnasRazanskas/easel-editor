import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ClaudeToolCall } from '../../shared/claude';
import type { PackageTool } from '../../shared/package-tools';
import { readDocs } from './easel-docs';
import { EditorTools, type PlayWindow } from './editor-tools';
import { describeGame } from './game-messages';

const message = (type: string, text: string, more = {}) => ({
  type,
  text,
  source: null,
  count: 1,
  ...more,
});

let windows: PlayWindow[];
let calls: ClaudeToolCall[];
let tools: EditorTools;
let addServer: () => Promise<boolean>;
let packageTools: PackageTool[];
const reloadProject = vi.fn(() => Promise.resolve());

beforeEach(() => {
  addServer = () => Promise.resolve(true);
  vi.useFakeTimers();
  windows = [];
  calls = [];
  packageTools = [];
  reloadProject.mockClear();
  tools = new EditorTools({
    send: (call) => calls.push(call),
    reloadProject,
    playWindows: () => windows,
    addServer: () => addServer(),
    packagePages: () => [{ name: 'inventory/guide', title: 'Inventory', text: '# Guide' }],
    packageTools: () => packageTools,
  });
});
afterEach(() => void vi.useRealTimers());

function openWindow(read: () => Promise<unknown>): PlayWindow {
  const window: PlayWindow = {
    key: {},
    players: [{ read }],
    close: () => (windows = windows.filter((other) => other !== window)),
  };
  windows.push(window);
  return window;
}

it('asks the editor, and passes on its answer', async () => {
  const result = tools.call('get_scene', { object: 'a' });
  await vi.advanceTimersByTimeAsync(0);
  expect(calls).toMatchObject([{ name: 'get_scene', input: { object: 'a' } }]);
  tools.answer(calls[0]!.id, { text: 'nothing' });
  expect(await result).toEqual({ text: 'nothing' });
});

it('runs the tools of packages in the editor, and looks for files after a change', async () => {
  expect(await tools.call('maps_plant', {})).toMatchObject({ isError: true });
  const about = { package: 'maps', title: 'Maps: Plant', description: 'Plants.', inputSchema: {} };
  for (const changes of [false, true]) {
    packageTools = [{ ...about, name: 'maps_plant', changes }];
    reloadProject.mockClear();
    const result = tools.call('maps_plant', { name: 'Oak' });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.at(-1)).toMatchObject({ name: 'maps_plant', input: { name: 'Oak' } });
    tools.answer(calls.at(-1)!.id, { text: 'Planted.' });
    expect(await result).toEqual({ text: 'Planted.' });
    expect(reloadProject).toHaveBeenCalledTimes(changes ? 2 : 1);
  }
});

it('does not wait for an editor that started over', async () => {
  const result = tools.call('get_scene', {});
  await vi.advanceTimersByTimeAsync(0);
  tools.reset();
  expect(await result).toMatchObject({ isError: true });
});

it('plays, waits for the game, and closes only what it opened', async () => {
  const own = openWindow(() => Promise.resolve([message('log', 'of the user')]));
  let entries: unknown = null;
  const result = tools.call('play', { seconds: 2 });
  await vi.advanceTimersByTimeAsync(0);
  openWindow(() => Promise.resolve(entries));
  tools.answer(calls[0]!.id, { text: 'Started.' });
  await vi.advanceTimersByTimeAsync(3000);
  entries = [message('error', 'speed is not defined', { source: 'mover' })];
  await vi.advanceTimersByTimeAsync(3000);
  const { text } = await result;
  expect(text).toContain('1 error. Messages, the oldest first:\n[error] (mover) speed is not');
  expect(text).not.toContain('of the user');
  expect((await tools.call('read_console', {})).text).toContain('Game 1: No errors.');
  await tools.call('stop_play', {});
  expect(windows).toEqual([own]);
});

it('says when a game could not be started, or hangs', async () => {
  const failed = tools.call('play', {});
  await vi.advanceTimersByTimeAsync(0);
  tools.answer(calls[0]!.id, { text: 'No.', isError: true });
  expect(await failed).toEqual({ text: 'No.', isError: true });

  const hanging = describeGame({ read: () => new Promise(() => undefined) });
  await vi.advanceTimersByTimeAsync(5000);
  expect(await hanging).toContain('does not respond');
});

it('adds a multiplayer server, or says why it did not', async () => {
  expect((await tools.call('add_server', {})).text).toContain('Added server/');
  addServer = () => Promise.resolve(false);
  expect((await tools.call('add_server', {})).text).toContain('Nothing was changed');
  addServer = () => Promise.reject(new Error('It has files in it.'));
  expect(await tools.call('add_server', {})).toEqual({
    text: 'It has files in it.',
    isError: true,
  });
});

it('keeps errors when there are many logs', async () => {
  const logs = Array.from({ length: 200 }, (_, i) => message('log', `line ${i}`));
  const entries = [message('error', 'broken', { count: 3 }), ...logs];
  const text = await describeGame({ read: () => Promise.resolve(entries) });
  expect(text).toContain('[error] ×3 broken');
  expect(text).toContain('(140 older messages left out)');
  expect(text).toContain('line 199');
  expect(text).not.toContain('line 100\n');
});

it('reads the docs by page, section and text', () => {
  expect(readDocs({}).text).toContain('- scripts: Scripts. ');
  expect(readDocs({ page: 'docs/scripts.md' }).text).toContain('# Scripts');
  const section = readDocs({ page: 'scripts', section: 'attribute-types' }).text;
  expect(section).toMatch(/^## Attribute types/);
  expect(section).not.toContain('## Tags');
  const long = readDocs({ page: 'editor' }).text;
  expect(long).toContain('This page is long');
  expect(long).toContain('- Hierarchy');
  expect(readDocs({ search: '@visibleif' }).text).toContain('<!-- scripts -->');
  expect(readDocs({ page: 'music' })).toMatchObject({ isError: true });
  expect(readDocs({ page: 'scripts', section: 'music' }).text).toContain('- Attribute types');
});

it('reads the docs of packages next to those of Easel', async () => {
  expect((await tools.call('read_docs', { page: 'inventory/guide' })).text).toBe('# Guide');
  const guide = '# Guide\n\n## Tags\nFor shelves.\n\n```\n# no heading\n```';
  const pages = [
    { name: 'inventory/guide', title: 'Inventory', text: guide },
    { name: 'inventory/notes', title: 'Inventory', text: 'Shelves are heavy.\n# Later' },
  ];
  const list = readDocs({}, pages).text;
  expect(list.startsWith(readDocs({}).text)).toBe(true);
  expect(list).toContain('- inventory/guide: Guide. Tags\n');
  for (const page of ['inventory/guide', 'inventory/docs/guide.md#tags']) {
    expect(readDocs({ page }, pages).text).toBe(guide);
  }
  const tags = readDocs({ page: 'inventory/guide', section: 'tags' }, pages).text;
  expect(tags).toMatch(/^## Tags/);
  expect(readDocs({ search: 'shelves' }, pages).text).toContain('<!-- inventory/notes -->');
  expect(readDocs({ search: 'shelves' }).text).not.toContain('inventory');
  // The page "scripts" of Easel is not one of the package.
  expect(readDocs({ page: 'inventory/scripts' }, pages)).toMatchObject({ isError: true });
  expect(readDocs({ page: 'docs/scripts.md' }, pages).text).toContain('# Scripts');
  expect(readDocs({ page: 'inventory/guide' })).toMatchObject({ isError: true });
});
