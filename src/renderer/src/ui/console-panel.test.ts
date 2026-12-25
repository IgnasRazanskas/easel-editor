// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodeProblem, GameMessage } from '../../../shared/problems';
import { ScriptComponent } from '../core/components/script';
import { Editor } from '../core/editor';
import { ConsoleLog, packageEntry, type ConsoleEntry } from './console-log';
import { ConsolePanel, StatusLine } from './console-panel';
import { watchSceneProblems } from './scene-problems';

let log: ConsoleLog;
let panel: ConsolePanel;
let status: StatusLine;
const open = vi.fn<(entry: ConsoleEntry) => void>();
const show = vi.fn<(entry: ConsoleEntry | null) => void>();

beforeEach(() => {
  vi.useFakeTimers();
  open.mockClear();
  show.mockClear();
  log = new ConsoleLog();
  panel = new ConsolePanel(log, open, () => true);
  status = new StatusLine(log, show);
  document.body.replaceChildren(panel.element, status.element);
});
afterEach(() => vi.useRealTimers());

const problem = (changes: Partial<CodeProblem> = {}): CodeProblem => ({
  path: 'src/fly.mjs',
  line: 3,
  column: 5,
  severity: 'error',
  message: 'Expected ;',
  ...changes,
});
const message = (changes: Partial<GameMessage> = {}): GameMessage => ({
  severity: 'log',
  text: 'Hello',
  source: null,
  player: 1,
  count: 1,
  time: 0,
  position: null,
  stack: [],
  ...changes,
});
const check = (...problems: CodeProblem[]): void =>
  log.setCode({ isChecking: false, problems, failure: null });
const rows = (): HTMLElement[] => {
  panel.refresh();
  return [...document.querySelectorAll<HTMLElement>('.console-row')];
};
const texts = (): (string | null)[] =>
  rows().map((row) => row.querySelector('.console-text')!.textContent);
const statusText = (): string => status.element.querySelector('.status-text')!.textContent;

describe('status line', () => {
  it('shows errors before warnings, and what a game printed before the rest', () => {
    expect(statusText()).toBe('No problems');
    check(problem({ severity: 'warning', message: 'Unknown name' }));
    expect(statusText()).toBe('Unknown name');
    check(problem({ severity: 'warning', message: 'Unknown name', line: 1 }), problem());
    expect(statusText()).toBe('Expected ;');
    log.addGame([message({ severity: 'error', text: 'Broken\nat fly' }), message()]);
    expect(statusText()).toBe('Broken');
    const counts = [...status.element.querySelectorAll<HTMLElement>('.status-count')];
    expect(counts.map((count) => count.title)).toEqual(['2 errors', '1 warning']);
  });

  it('opens the console at what it shows', () => {
    check(problem());
    status.element.click();
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ text: 'Expected ;' }));
  });

  it('tells that the code is being checked, or could not be', () => {
    log.setCode({ isChecking: true, problems: [], failure: null });
    expect(statusText()).toContain('Checking');
    log.setCode({ isChecking: false, problems: [], failure: 'out of memory' });
    expect(statusText()).toContain('out of memory');
  });
});

describe('console panel', () => {
  it('goes to the place of a message on a double click, and on Enter', () => {
    check(problem());
    rows()[0]!.dispatchEvent(new MouseEvent('dblclick'));
    expect(open.mock.calls[0]![0].target).toMatchObject({ path: 'src/fly.mjs', line: 3 });

    const list = document.querySelector('.console-list')!;
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('shows the whole text of the selected message, also after another check', () => {
    check(problem({ message: 'One\nTwo' }));
    rows()[0]!.click();
    check(problem({ line: 1 }), problem({ message: 'One\nTwo' }));
    expect(rows()[1]!.classList).toContain('selected');
    const details = document.querySelector<HTMLElement>('.console-details')!;
    expect(details.textContent).toBe('One\nTwo\nsrc/fly.mjs:3');
    check();
    panel.refresh();
    expect(details.hidden).toBe(true);
  });

  it('lists the calls that led to a message, and opens the one that is clicked', () => {
    const damage = { path: 'src/health.ts', line: 24, column: 5, name: 'Health.damage' };
    const update = { path: 'src/bullet.ts', line: 18, column: 7, name: 'Bullet.update' };
    log.addGame([message({ position: damage, stack: [damage, update] })]);
    rows()[0]!.click();
    const details = document.querySelector<HTMLElement>('.console-details')!;
    expect(details.textContent).toBe(
      'Hello\nHealth.damage  src/health.ts:24\nBullet.update  src/bullet.ts:18',
    );
    details.querySelectorAll<HTMLElement>('.console-link')[1]!.click();
    expect(open.mock.calls[0]![0].target).toEqual(update);
  });

  it('links the lines in the stack of an error, and lists only other calls below it', () => {
    const thrown = { path: 'src/a.ts', line: 1, column: 2, name: 'f' };
    const printed = { path: 'src/b.ts', line: 3, column: 4, name: '' };
    const text = 'Error: x\n    at f (src/a.ts:1:2)\n    at g (src/a.ts:1:23)';
    log.addGame([message({ severity: 'error', text, position: thrown, stack: [thrown, printed] })]);
    rows()[0]!.click();
    const details = document.querySelector<HTMLElement>('.console-details')!;
    expect(details.textContent).toBe(`${text}\nsrc/b.ts:3`);
    const links = [...details.querySelectorAll('.console-link')];
    expect(links.map((link) => link.textContent)).toEqual(['src/a.ts:1:2', 'src/b.ts:3']);
  });

  it('clears the messages of games, but not the problems', () => {
    check(problem());
    log.addGame([message()]);
    expect(texts()).toEqual(['Expected ;', 'Hello']);
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Clear')!.click();
    expect(texts()).toEqual(['Expected ;']);
  });

  it('filters by kind and by words, and shows a revealed message all the same', () => {
    check(problem());
    log.addGame([message(), message({ text: 'Bye' })]);
    const search = document.querySelector<HTMLInputElement>('input')!;
    search.value = 'bye game';
    search.dispatchEvent(new Event('input'));
    expect(texts()).toEqual(['Bye']);
    document.querySelector<HTMLElement>('.console-toggle.error')!.click();
    panel.reveal(log.latest!);
    expect(texts()).toEqual(['Expected ;', 'Hello', 'Bye']);
    expect(rows()[0]!.classList).toContain('selected');
  });
});

describe('console log', () => {
  it('counts repeated messages of a game', () => {
    log.addGame([message(), message({ count: 4 }), message({ player: 2 })]);
    expect(log.entries.map(({ count, origin }) => [count, origin])).toEqual([
      [5, 'Game 1'],
      [1, 'Game 2'],
    ]);
  });

  it('has a row for each caller of the same line', () => {
    const inner = { path: 'src/health.ts', line: 24, column: 5, name: 'Health.damage' };
    const from = (line: number, severity: GameMessage['severity']): GameMessage =>
      message({ severity, position: inner, stack: [inner, { ...inner, line, name: 'f' }] });
    log.addGame([from(1, 'log'), from(1, 'log'), from(2, 'log')]);
    log.addGame([from(1, 'error'), from(2, 'error'), from(1, 'error')]);
    expect(log.entries.map(({ severity, count }) => [severity, count])).toEqual([
      ['log', 2],
      ['log', 1],
      ['error', 1],
      ['error', 2],
    ]);
  });

  it('gives problems of the project a place, and lists each place once', () => {
    log.setProject(['src/fly.mjs:3: Unexpected token', 'src/a b.mjs:7: Bad tag', 'No main scene']);
    check(problem());
    expect(log.entries.map(({ text, place }) => [text, place])).toEqual([
      ['Bad tag', 'src/a b.mjs:7'],
      ['No main scene', ''],
      ['Expected ;', 'src/fly.mjs:3'],
    ]);
  });

  it('gives errors of packages the place that they name', () => {
    log.setPackages([
      packageEntry('Trees', 'Bark failed.\n    at cut (src/cut.ts:3:7)\n    at src/main.ts:9:1'),
      packageEntry('Trees', 'No saw in C:/saws/src/saw.ts:1:1'),
    ]);
    const [cut, saw] = log.entries;
    expect(cut).toMatchObject({ origin: 'Package', place: 'src/cut.ts:3' });
    expect(cut!.target).toMatchObject({ path: 'src/cut.ts', line: 3, column: 7 });
    expect(cut!.stack.map(({ path }) => path)).toEqual(['src/cut.ts', 'src/main.ts']);
    expect(saw).toMatchObject({ place: 'Trees', target: null, stack: [] });
  });

  it('lists one problem of each line of code, an error if it has one', () => {
    check(
      problem({ severity: 'warning', message: 'Unknown name' }),
      problem({ column: 9 }),
      problem({ column: 12, message: 'Expected )' }),
      problem({ line: 4, message: 'Next line' }),
    );
    expect(log.entries.map(({ text }) => text)).toEqual(['Expected ;', 'Next line']);
  });

  it('keeps one row for the errors of a line that a game reports, with the newest text', () => {
    const at = { path: 'src/fly.mjs', line: 3, column: 1 };
    const error = (text: string, column: number): GameMessage =>
      message({ severity: 'error', text, position: { ...at, column } });
    log.addGame([error('first', 1), message({ position: at }), error('second', 8)]);
    expect(log.entries.map(({ text, count, place }) => [text, count, place])).toEqual([
      ['Hello', 1, 'src/fly.mjs:3'],
      ['second', 2, 'src/fly.mjs:3'],
    ]);
  });
});

it('finds scripts that are gone in the open scene, until they are removed', () => {
  const editor = new Editor();
  const found = vi.fn<(entries: readonly ConsoleEntry[]) => void>();
  watchSceneProblems(editor, found);
  const object = editor.createEmpty();
  const component = new ScriptComponent('fly');
  object.addComponent(component);
  vi.runAllTimers();
  expect(found.mock.lastCall![0]).toMatchObject([
    { text: 'The project has no script named "fly".', origin: 'Scene', target: object },
  ]);
  editor.delete([object]);
  vi.runAllTimers();
  expect(found.mock.lastCall![0]).toEqual([]);
});
