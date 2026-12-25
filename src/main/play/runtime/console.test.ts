// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { GameServerState } from '../../../shared/game-server';
import type { ConsoleInPlay } from '../../../shared/package-play';

interface Entry {
  type: string;
  text: string;
  source: string | null;
  count: number;
}

interface Filter {
  hiddenTypes: string[];
  only: string[];
  hide: string[];
  search: string;
}

interface ScriptFile {
  name: string;
  scripts: { className: string; name: string }[];
}

interface Frame {
  path: string;
  line: number;
  column: number;
  name: string;
}

interface FileLinks {
  locate: (messages: { text: string; frames: Frame[] }[]) => Promise<object[]>;
  open: (place: object) => void;
}

interface GameConsole {
  linkFiles: (links: FileLinks) => void;
  addScriptFile: (path: string, types: unknown[]) => void;
  onMessage: (listener: (message: object) => void) => void;
  readonly entries: Entry[];
  readonly element: HTMLElement;
  flush: () => void;
  expand: () => void;
  showServer: (state: GameServerState) => void;
  showPackages: (consoles: ConsoleInPlay[]) => void;
}

interface ConsoleModule {
  installConsole: (options: { target: Console; storage: Storage | null }) => GameConsole;
  sourceOf: (stack: string, files: Map<string, ScriptFile>) => string | null;
  formatArgs: (args: unknown[], origin?: string) => string;
  isShown: (entry: Entry, filter: Filter) => boolean;
  fpsStats: (durations: number[]) => { min: number; avg: number; max: number } | null;
}

// Plain JavaScript without types, as Vite serves it to play windows.
const [runtime] = Object.values(import.meta.glob<ConsoleModule>('./console.js', { eager: true }));
const { installConsole, sourceOf, formatArgs, isShown, fpsStats } = runtime!;

const METHODS = ['log', 'debug', 'info', 'warn', 'error', 'assert', 'clear', 'trace', 'dir'];

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  } as Storage;
}

/** Installs the console on a console of its own, so the real one stays as it is. */
function install(storage: Storage | null = null) {
  const spies = Object.fromEntries(METHODS.map((name) => [name, vi.fn()]));
  const target = { ...spies } as unknown as Console;
  return { target, spies, game: installConsole({ target, storage }) };
}

function find<T extends Element>(game: GameConsole, selector: string): T {
  const found = game.element.querySelector<T>(selector);
  expect(found, selector).not.toBeNull();
  return found!;
}

function rowTexts(game: GameConsole): string[] {
  const rows = game.element.querySelectorAll('.row .text');
  return Array.from(rows, (row) => row.textContent ?? '');
}

function serverState(changes: Partial<GameServerState>): GameServerState {
  return { exists: true, status: 'stopped', port: null, problem: null, output: '', ...changes };
}

/** An error thrown in a script that the server serves at this path. */
function errorFrom(path: string, functionName = 'Rotate.update'): Error {
  const error = new Error('broken');
  error.stack = `Error: broken\n    at ${functionName} (http://127.0.0.1:5280${path}?t=12:4:9)`;
  return error;
}

afterEach(() => {
  document.body.replaceChildren();
});

it('tells listeners what is printed and where', () => {
  const { target, game } = install();
  const messages: object[] = [];
  target.log('before');
  game.onMessage((message) => messages.push(message));
  target.error('Oops', errorFrom('/src/old%20one.ts'));
  target.warn('again');
  expect(messages).toHaveLength(2);
  expect(messages[0]).toMatchObject({ type: 'error', source: null });
  expect((messages[0] as { frames: object[] }).frames[0]).toEqual({
    path: '/src/old one.ts',
    line: 4,
    column: 9,
    name: 'Rotate.update',
  });
  expect(messages[1]).toMatchObject({ type: 'warn', text: 'again' });
});

it('keeps a row for each caller of what prints the same message', () => {
  const { target, game } = install();
  const print = () => target.log('hit');
  const first = () => print();
  const second = () => print();
  for (let i = 0; i < 2; i++) first();
  second();
  expect(game.entries.map(({ text, count }) => [text, count])).toEqual([
    ['hit', 2],
    ['hit', 1],
  ]);
});

it('shows where messages come from, and opens the calls that led there', async () => {
  const { target, game } = install();
  const open = vi.fn();
  const at = (name: string, path: string, line: number) => ({ name, path, line, column: 3 });
  const health = at('Health.damage', 'src/health.ts', 24);
  const bullet = at('Bullet.update', 'src/bullet.ts', 18);
  const answers = [
    { text: '', position: health, stack: [health, bullet] },
    { text: 'Error: x\n    at src/health.ts:24:3', position: health, stack: [health] },
    { text: '', position: null, stack: [] },
  ];
  const locate = vi.fn((messages: object[]) => Promise.resolve(answers.slice(0, messages.length)));
  game.linkFiles({ locate, open });
  target.log('took damage');
  target.error('failed');
  target.log('unknown');
  game.expand();
  await expect.poll(() => game.element.querySelectorAll('.place').length).toBe(2);
  expect(locate).toHaveBeenCalledTimes(1);

  const [log, error, unknown] = game.element.querySelectorAll<HTMLElement>('.row');
  const toggleOf = (row: HTMLElement) => row.querySelector<HTMLButtonElement>('.stack-toggle')!;
  expect(log!.querySelector('.place')!.textContent).toBe('health.ts:24');
  expect(log!.querySelector('.text')!.textContent).toBe('took damage');
  const calls = log!.querySelector<HTMLElement>('.stack')!;
  expect(calls.hidden).toBe(true);
  toggleOf(log!).click();
  expect(calls.hidden).toBe(false);
  expect(calls.textContent).toBe(
    'Health.damage  src/health.ts:24\nBullet.update  src/bullet.ts:18',
  );
  calls.querySelectorAll<HTMLElement>('.link')[1]!.click();
  expect(open).toHaveBeenLastCalledWith(bullet);

  // The stack in the text of an error has the links itself.
  expect(toggleOf(error!).disabled).toBe(true);
  error!.querySelector<HTMLElement>('.text .link')!.click();
  expect(open).toHaveBeenLastCalledWith(health);
  expect(toggleOf(unknown!).disabled).toBe(true);
});

it('counts what the game prints in the collapsed bar, and still prints it', () => {
  const { target, spies, game } = install();
  target.log('a');
  target.warn('b');
  target.error('c');
  target.error('d');
  game.flush();

  expect(spies.log).toHaveBeenCalledWith('a');
  expect(spies.warn).toHaveBeenCalledWith('b');
  expect(spies.error).toHaveBeenCalledWith('d');
  expect(find(game, '.bar').textContent).toContain('Console');
  const badges = Array.from(game.element.querySelectorAll('.badge'), (badge) => [
    badge.className,
    badge.textContent,
    badge.getAttribute('title'),
  ]);
  expect(badges).toEqual([
    ['badge log', '1', '1 log'],
    ['badge warn', '1', '1 warning'],
    ['badge error', '2', '2 errors'],
  ]);
  expect(game.element.classList.contains('expanded')).toBe(false);
});

it('lists the messages when expanded, and counts repeats once', () => {
  const { target, game } = install();
  for (let i = 0; i < 3; i++) target.log('again');
  target.info('done');
  find<HTMLButtonElement>(game, '.bar').click();

  expect(game.element.classList.contains('expanded')).toBe(true);
  expect(rowTexts(game)).toEqual(['again', 'done']);
  expect(find(game, '.row .count').textContent).toBe('3');

  target.warn('later');
  game.flush();
  expect(rowTexts(game)).toEqual(['again', 'done', 'later']);
  expect(find(game, '.badge.log').textContent).toBe('3');

  find<HTMLButtonElement>(game, '.collapse').click();
  expect(game.element.classList.contains('expanded')).toBe(false);
});

it('tells which script printed a message', () => {
  const { target, game } = install();
  class Rotate {
    static __name = 'rotate';
  }
  game.addScriptFile('src/scripts/rotate.ts', [Rotate]);
  target.error(errorFrom('/src/scripts/rotate.ts'));
  target.log('from the test');

  expect(game.entries.map((entry) => entry.source)).toEqual(['rotate', null]);
  expect(game.entries[0]!.text).toBe(
    'Error: broken\n    at Rotate.update (http://127.0.0.1:5280/src/scripts/rotate.ts:4:9)',
  );
  game.expand();
  expect(find(game, '.row .source').textContent).toBe('rotate');
});

it('finds the script in the stack trace, else the engine', () => {
  const files = new Map<string, ScriptFile>();
  files.set('/src/one.ts', { name: 'one', scripts: [{ className: 'Spin', name: 'spin' }] });
  const walk = { className: 'Walk', name: 'walk' };
  const jump = { className: 'Jump', name: 'jump' };
  files.set('/src/many.ts', { name: 'many', scripts: [walk, jump] });
  files.set('/old script.js', { name: 'old script', scripts: [] });
  const at = (where: string) => `    at ${where}`;
  const self = at('record (http://h/@id/virtual:easel/console:1:1)');
  const engine = at('Debug.warn (http://h/node_modules/.vite/deps/playcanvas.js?v=1:9:9)');
  const spin = at('Spin.update (http://h/src/one.ts:2:2)');

  // The engine calls scripts, and scripts call the engine: the script counts.
  expect(sourceOf([self, engine, spin].join('\n'), files)).toBe('spin');
  expect(sourceOf(at('Jump.update (http://h/src/many.ts:2:2)'), files)).toBe('jump');
  expect(sourceOf(at('http://h/src/many.ts:2:2'), files)).toBe('many');
  expect(sourceOf(at('http://h/old%20script.js:1:1'), files)).toBe('old script');
  expect(sourceOf([self, engine].join('\n'), files)).toBe('engine');
  expect(sourceOf(at('somewhere (<anonymous>)'), files)).toBeNull();
});

it('formats messages like the developer tools', () => {
  expect(formatArgs(['%s has %d coins', 'Ann', 3.7])).toBe('Ann has 3 coins');
  expect(formatArgs(['%cBig', 'color: red'])).toBe('Big');
  expect(formatArgs(['score', 10, true, null, undefined])).toBe('score 10 true null undefined');
  const nested = { a: 1, b: [1, 'two'], c: { d: { e: 1 } } };
  expect(formatArgs([nested])).toBe('{a: 1, b: [1, "two"], c: {d: Object {…}}}');
  const loop: { self?: unknown } = {};
  loop.self = loop;
  expect(formatArgs([loop])).toBe('{self: [Circular]}');
  expect(formatArgs([new Map([['k', 1]]), new Set([2])])).toBe('Map(1) {"k" => 1} Set(1) {2}');
  const error = new Error('oops');
  error.stack = 'Error: oops\n    at http://localhost:5280/src/a.ts?t=99:1:2';
  expect(formatArgs([error], 'http://localhost:5280')).toBe('Error: oops\n    at /src/a.ts:1:2');
});

it('filters by kind, text and script', () => {
  const entry: Entry = { type: 'warn', text: 'Low Health', source: 'player', count: 1 };
  const none: Filter = { hiddenTypes: [], only: [], hide: [], search: '' };
  expect(isShown(entry, none)).toBe(true);
  expect(isShown(entry, { ...none, hiddenTypes: ['warn'] })).toBe(false);
  expect(isShown(entry, { ...none, search: 'health' })).toBe(true);
  expect(isShown(entry, { ...none, search: 'mana' })).toBe(false);
  expect(isShown(entry, { ...none, only: ['player'] })).toBe(true);
  expect(isShown(entry, { ...none, only: ['enemy'] })).toBe(false);
  expect(isShown({ ...entry, source: null }, { ...none, only: ['enemy'] })).toBe(false);
  expect(isShown(entry, { ...none, hide: ['player'] })).toBe(false);
  expect(isShown({ ...entry, source: null }, { ...none, hide: ['player'] })).toBe(true);
});

it('filters from its toolbar, and remembers the filters', () => {
  const storage = memoryStorage();
  const { target, game } = install(storage);
  class Rotate {
    static __name = 'rotate';
  }
  game.addScriptFile('src/rotate.ts', [Rotate]);
  target.log('plain');
  target.warn(errorFrom('/src/rotate.ts'));
  game.expand();

  find<HTMLButtonElement>(game, '.kind.log').click();
  expect(rowTexts(game)).toHaveLength(1);
  find<HTMLButtonElement>(game, '.kind.log').click();
  expect(rowTexts(game)).toHaveLength(2);

  const hide = game.element.querySelectorAll('select')[1]!;
  expect(Array.from(hide.options, (option) => option.value)).toEqual(['', 'engine', 'rotate']);
  hide.value = 'rotate';
  hide.dispatchEvent(new Event('change'));
  expect(rowTexts(game)).toEqual(['plain']);
  expect(find(game, '.chip').textContent).toBe('rotate ×');

  const search = find<HTMLInputElement>(game, '.search');
  search.value = 'nothing like it';
  search.dispatchEvent(new Event('input'));
  expect(rowTexts(game)).toEqual([]);

  // The filters stay after the game starts over, but the search does not.
  const next = install(storage).game;
  next.expand();
  expect(next.element.querySelector('.chip')?.textContent).toBe('rotate ×');
  expect(find<HTMLInputElement>(next, '.search').value).toBe('');
});

it('shows the time of each message when turned on, and remembers that', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 0, 2, 9, 5, 7, 42));
  const storage = memoryStorage();
  const { target, game } = install(storage);
  // From a task of its own, so both times the stack is the same.
  const print = () => new Promise<void>((done) => queueMicrotask(() => done(target.log('again'))));
  await print();
  game.expand();
  const toggle = find<HTMLButtonElement>(game, '.time-toggle');
  expect(game.element.classList.contains('timestamps')).toBe(false);
  expect(toggle.getAttribute('aria-pressed')).toBe('false');

  toggle.click();
  expect(game.element.classList.contains('timestamps')).toBe(true);
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
  expect(find(game, '.row .time').textContent).toBe('09:05:07.042');

  // A repeat shows when it was last printed.
  vi.setSystemTime(new Date(2026, 0, 2, 9, 5, 8, 5));
  await print();
  game.flush();
  expect(find(game, '.row .time').textContent).toBe('09:05:08.005');
  vi.useRealTimers();

  expect(install(storage).game.element.classList.contains('timestamps')).toBe(true);
});

it('averages the frame rate over time, not over frames', () => {
  expect(fpsStats([])).toBeNull();
  // Three frames in 80 ms are 37.5 per second; the mean of their rates would be 56.7.
  expect(fpsStats([10, 20, 50])).toEqual({ min: 20, avg: 37.5, max: 100 });
});

it('goes from the console to the frame rate to nothing with the tilde key', () => {
  let frames: FrameRequestCallback[] = [];
  const spy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
    frames.push(run);
    return frames.length;
  });
  const frame = (time: number) => {
    const due = frames;
    frames = [];
    for (const run of due) run(time);
  };
  const press = (target: EventTarget = document.body, init: KeyboardEventInit = {}) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Backquote', bubbles: true, ...init }),
    );
  // Consoles of earlier tests still listen to the window, but they are not on the page.
  const { game } = install();
  const fps = find<HTMLElement>(game, '.fps');
  expect([game.element.hidden, fps.hidden]).toEqual([false, true]);

  press();
  expect([game.element.hidden, fps.hidden]).toEqual([false, false]);
  for (let time = 0; time <= 600; time += 20) frame(time);
  expect(fps.textContent).toBe('FPS min 50 · avg 50 · max 50');

  game.expand();
  press(find(game, '.search'));
  press(document.body, { repeat: true });
  press(document.body, { ctrlKey: true });
  expect([game.element.hidden, fps.hidden]).toEqual([false, false]);

  press();
  expect(game.element.hidden).toBe(true);
  expect(game.element.classList.contains('expanded')).toBe(false);
  frame(620);
  frame(640);
  expect(frames).toHaveLength(0);

  press(document.body, { shiftKey: true });
  expect([game.element.hidden, fps.hidden]).toEqual([false, true]);
  press();
  expect(fps.hidden).toBe(false);
  expect(fps.textContent).toBe('FPS …');
  spy.mockRestore();
});

it('does not pass what is typed in the search to the game', () => {
  const { game } = install();
  game.expand();
  const onKey = vi.fn();
  window.addEventListener('keydown', onKey);
  find(game, '.search').dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
  find(game, '.kind.log').dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
  window.removeEventListener('keydown', onKey);
  expect(onKey).toHaveBeenCalledTimes(1);
});

it('shows what the multiplayer server prints beside the messages, unless it is hidden', () => {
  const storage = memoryStorage();
  const { game } = install(storage);
  game.expand();
  // A project without a server has nothing about it.
  game.showServer(serverState({ exists: false }));
  expect(game.element.querySelector('.pane, .pane-toggle')).toBeNull();

  game.showServer(serverState({ status: 'running', port: 7777, output: 'Ada joined\n' }));
  const pane = find<HTMLElement>(game, '.pane');
  const toggle = find<HTMLButtonElement>(game, '.pane-toggle');
  expect(pane.hidden).toBe(false);
  expect(find(game, '.pane .status').textContent).toBe('Server · running on port 7777');
  expect(find(game, '.pane .output').textContent).toBe('Ada joined\n');
  // It is not a message of the game.
  expect(game.entries).toEqual([]);

  toggle.click();
  expect(pane.hidden).toBe(true);
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  // Hidden stays hidden when the game starts over, and shows what came in between.
  document.body.replaceChildren();
  const again = install(storage).game;
  again.showServer(serverState({ problem: 'Port in use', output: 'error' }));
  again.expand();
  expect(find<HTMLElement>(again, '.pane').hidden).toBe(true);
  find<HTMLButtonElement>(again, '.pane-toggle').click();
  expect(find(again, '.pane .status').textContent).toBe('Server · stopped: Port in use');
  expect(find(again, '.pane .output').textContent).toBe('error');
});

it('shows what packages print beside the messages, while they do', () => {
  const { game } = install();
  game.expand();
  game.showServer(serverState({ output: 'Ada joined\n' }));
  const baker = {
    ...{ key: 'trees/bake', title: 'Tree Baker', status: null, problem: null, empty: 'No trees.' },
    output: [
      { text: 'Oak\n', isError: false },
      { text: 'No bark\n', isError: true },
    ],
  };
  game.showPackages([baker]);
  const texts = (selector: string): (string | null)[] =>
    Array.from(game.element.querySelectorAll(selector), (found) => found.textContent);
  expect(texts('.pane .status')).toEqual(['Server · not running', 'Tree Baker']);
  expect(texts('.pane-toggle').sort()).toEqual(['Server', 'Tree Baker']);
  expect(texts('.pane .error')).toEqual(['No bark\n']);

  game.showPackages([{ ...baker, problem: 'It ended with the code 1.' }]);
  expect(texts('.pane .status')[1]).toBe('Tree Baker · It ended with the code 1.');
  game.showPackages([{ ...baker, status: 'baking', problem: 'Old', output: [] }]);
  expect(texts('.pane .status')[1]).toBe('Tree Baker · baking');
  expect(texts('.pane .output')[1]).toBe('No trees.');
  game.showPackages([]);
  expect(texts('.pane .status')).toEqual(['Server · not running']);
});
