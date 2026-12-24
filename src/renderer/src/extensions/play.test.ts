import { beforeEach, expect, it, vi } from 'vitest';
import type { Play, PlayStart } from './editor-api';
import { PackageScope } from './package-scope';
import { PackagePlay } from './play';

const report = vi.fn();
/** What the Play windows were told that they wait for. */
let told: (string | null)[];
let all: PackagePlay;
let scope: PackageScope;
let play: Play;
const openWindow = vi.fn(() => {
  all.setWindows(1);
  return Promise.resolve();
});

beforeEach(() => {
  vi.clearAllMocks();
  told = [];
  all = new PackagePlay(() => told.push(all.waiting));
  scope = new PackageScope('trees', report);
  play = all.createPlay('Tree Baker', scope);
});

/** A package that is ready when the test says so. */
function slow(message?: string): { starts: PlayStart[]; finish: () => void } {
  const starts: PlayStart[] = [];
  const waiting = { starts, finish: (): void => undefined };
  play.before((start) => {
    starts.push(start);
    if (message !== undefined) start.message(message);
    return new Promise((resolve) => (waiting.finish = resolve));
  });
  return waiting;
}

it('opens the window at once, and has its game wait for the packages in turn', async () => {
  const order: string[] = [];
  play.before(() => void order.push('trees'));
  const maps = slow('Cutting walls…');
  const other = all.createPlay('Rocks', new PackageScope('rocks', report));
  other.before(({ message }) => {
    order.push('rocks');
    message('Rolling…');
  });
  openWindow.mockImplementationOnce(() => {
    expect(told).toEqual(['Waiting for Tree Baker…']);
    all.setWindows(1);
    return Promise.resolve();
  });
  let isOpen = false;
  const opening = all.open(openWindow).then(() => (isOpen = true));
  await vi.waitFor(() => expect(all.waiting).toBe('Tree Baker: Cutting walls…'));
  expect([order, isOpen]).toEqual([['trees'], false]);
  maps.finish();
  await opening;
  expect(order).toEqual(['trees', 'rocks']);
  expect(told.slice(-2)).toEqual(['Rocks: Rolling…', null]);
  expect(all.failures).toEqual([]);
});

it('starts the game after an error, and tells it once', async () => {
  play.before(() => Promise.reject(new Error('No oven')));
  play.before(() => {
    throw new Error('No tree');
  });
  await all.open(openWindow);
  expect(all.failures).toEqual(['Tree Baker: No oven', 'Tree Baker: No tree']);
  expect(report).toHaveBeenCalledTimes(2);
  scope.stop();
  await all.open(openWindow); // without packages there is nothing to wait for
  expect(openWindow).toHaveBeenCalledTimes(2);
});

it.each([
  ['the user does not want to wait', () => all.skip()],
  ['the window is closed', () => all.setWindows(0)],
])('stops waiting when %s', async (_name, stop) => {
  const baker = slow();
  const opening = all.open(openWindow);
  await vi.waitFor(() => expect(baker.starts).toHaveLength(1));
  await Promise.resolve();
  stop();
  await opening;
  expect(baker.starts[0]!.signal.aborted).toBe(true);
  baker.starts[0]!.message('Still here');
  expect(all.waiting).toBeNull();
});

it('starts over for the next window, once the package is done with the last', async () => {
  const baker = slow();
  const first = all.open(openWindow);
  await vi.waitFor(() => expect(baker.starts).toHaveLength(1));
  const { finish } = baker;
  const second = all.open(openWindow);
  await first;
  expect(baker.starts[0]!.signal.aborted).toBe(true);
  await new Promise((resolve) => setTimeout(resolve));
  expect(baker.starts).toHaveLength(1);
  finish();
  await vi.waitFor(() => expect(baker.starts).toHaveLength(2));
  // The first window waits for the second one too.
  expect(told).not.toContain(null);
  baker.finish();
  await second;
  expect(all.waiting).toBeNull();
});

it('does not wait for a package that stops, or a window that cannot open', async () => {
  const baker = slow();
  const opening = all.open(openWindow);
  await vi.waitFor(() => expect(baker.starts).toHaveLength(1));
  scope.stop();
  await opening;
  expect(baker.starts[0]!.signal.aborted).toBe(true);

  scope = new PackageScope('trees', report);
  play = all.createPlay('Tree Baker', scope);
  slow();
  const broken = all.open(() => Promise.reject(new Error('broken config')));
  await expect(broken).rejects.toThrow('broken config');
  expect(all.waiting).toBeNull();
  expect(report).not.toHaveBeenCalled();
});

it('tells when the first window opens and the last one closes', () => {
  const heard: string[] = [];
  play.onStart(() => void heard.push('start'));
  play.onStop(() => void heard.push('stop'));
  for (const count of [0, 1, 2, 1]) all.setWindows(count);
  expect([heard, play.isPlaying]).toEqual([['start'], true]);
  all.setWindows(0);
  expect([heard, play.isPlaying]).toEqual([['start', 'stop'], false]);
  scope.stop();
  all.setWindows(1);
  expect(heard).toHaveLength(2);
});
