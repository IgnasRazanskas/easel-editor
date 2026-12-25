// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalPackage } from '../../../shared/packages';
import type { Easel } from './editor-api';
import { ExtensionHost, type PackageProblem } from './extension-host';
import { LinkedPackages } from './linked-packages';
import type { PackageScope } from './package-scope';

const link = (changes: Partial<LocalPackage> = {}): LocalPackage => ({
  name: 'maps',
  folder: 'D:/maps',
  linked: true,
  available: true,
  info: { title: 'Map Prototyper', version: '1.2.0' },
  editor: { version: 'a', allowed: true },
  ...changes,
});

describe('ExtensionHost', () => {
  let log: string[];
  let problems: PackageProblem[];
  let modules: Record<string, unknown>;
  const notify = vi.fn();
  const ask = vi.fn(() => Promise.resolve());
  const load = vi.fn((url: string) => {
    const module = modules[/editor\/([^?]+)/.exec(url)![1]!];
    return module instanceof Error ? Promise.reject(module) : Promise.resolve(module);
  });
  let host: ExtensionHost;

  beforeEach(() => {
    log = [];
    problems = [];
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    modules = {
      maps: {
        activate: (easel: Easel) => {
          log.push(`start ${easel.package.name}`);
          return () => log.push('stop');
        },
      },
    };
    const createEasel = (about: { name: string }, scope: PackageScope): Easel => {
      const views = { addStyle: (css: string) => log.push(`style ${css}`) };
      const onStop = (cleanup: () => void): unknown => scope.add(cleanup);
      return { package: about, views, onStop } as unknown as Easel;
    };
    const showProblems = (next: PackageProblem[]): void => void (problems = next);
    const packages = new LinkedPackages();
    host = new ExtensionHost({ createEasel, packages, load, ask, notify, showProblems });
  });
  afterEach(() => vi.restoreAllMocks());

  it('waits until the project is open, and starts a package once', async () => {
    host.update([link()]);
    await host.settled();
    expect(log).toEqual([]);
    host.start();
    host.update([link()]);
    await host.settled();
    expect(log).toEqual(['start maps']);
    expect(load).toHaveBeenCalledWith('easel-asset://editor/maps?v=a&load=1');
  });

  it('asks about a package without code, and does not run it', async () => {
    const editor = { version: '', noCode: true } as const;
    host.update([link({ editor: { ...editor, allowed: null } })]);
    host.start();
    await host.settled();
    expect(ask).toHaveBeenCalledWith('maps');
    host.update([link({ editor: { ...editor, allowed: true } })]);
    await host.settled();
    expect(load).not.toHaveBeenCalled();
  });

  it('starts it again when its code changes, and stops it when it is gone', async () => {
    host.update([link()]);
    host.start();
    await host.settled();
    host.update([link({ editor: { version: 'b', allowed: true } })]);
    await host.settled();
    expect(log).toEqual(['start maps', 'stop', 'start maps']);
    expect(load).toHaveBeenLastCalledWith('easel-asset://editor/maps?v=b&load=2');
    expect(notify).toHaveBeenCalledWith('Map Prototyper reloaded');
    host.update([]);
    await host.settled();
    expect(log.at(-1)).toBe('stop');
  });

  it.each([
    ['is not linked', { linked: false }],
    ['is not on this computer', { available: false }],
    ['is not allowed', { editor: { version: 'a', allowed: false } }],
  ])('does not run or ask about a package that %s', async (_, changes) => {
    host.update([link(changes)]);
    host.start();
    await host.settled();
    expect(load).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks about a new package once, and runs it after that', async () => {
    const unknown = link({ editor: { version: 'a', allowed: null } });
    ask.mockImplementationOnce(() => {
      host.update([link()]);
      return Promise.resolve();
    });
    host.update([unknown]);
    host.start();
    await vi.waitFor(() => expect(log).toEqual(['start maps']));
    host.update([unknown]);
    await host.settled();
    expect(ask).toHaveBeenCalledExactlyOnceWith('maps');
    expect(log).toEqual(['start maps', 'stop']);
  });

  it('asks once about packages that come together, and runs one again that can do more', async () => {
    const editor = { version: 'a', allowed: null };
    const net = link({ name: 'net', editor });
    const voice = link({ name: 'voice', editor, needs: [{ name: 'net', version: '1.0.0' }] });
    const maps = link({ editor: { version: 'a', allowed: true, uses: ['files'], asks: true } });
    host.update([net, voice, maps]);
    host.start();
    await host.settled();
    expect(ask.mock.calls).toEqual([['voice'], ['maps']]);
    expect(log).toEqual(['start maps']); // with what it was allowed before
    host.update([
      link({ editor: { version: 'a', allowed: true, uses: ['files'], can: ['files'] } }),
    ]);
    await host.settled();
    expect(log).toEqual(['start maps', 'stop', 'start maps']);
  });

  it('adds the imported style sheets first', async () => {
    modules['maps'] = { activate: () => void log.push('start'), __easelStyles: 'a{}' };
    host.update([link()]);
    host.start();
    await host.settled();
    expect(log).toEqual(['style a{}', 'start']);
  });

  it('keeps nothing of a package that cannot start, and says why', async () => {
    modules['maps'] = {
      activate: (easel: Easel) => {
        easel.onStop(() => void log.push('taken away'));
        throw new Error('No map');
      },
    };
    modules['trees'] = new Error('trees/editor/index.js: Unexpected token');
    modules['rocks'] = {};
    host.update([link(), link({ name: 'trees', info: {} }), link({ name: 'rocks', info: {} })]);
    host.start();
    await host.settled();
    expect(log).toEqual(['taken away']);
    expect(problems).toEqual([
      { title: 'Map Prototyper', text: 'No map' },
      { title: 'trees', text: 'trees/editor/index.js: Unexpected token' },
      { title: 'rocks', text: 'Its editor code does not export a function named activate.' },
    ]);
    expect(notify).toHaveBeenCalledWith('Map Prototyper: No map');
    host.update([link({ name: 'trees', info: {} })]);
    await host.settled();
    expect(problems.map(({ title }) => title)).toEqual(['trees']);
  });

  it('also takes a package away that fails later, or cleans up after it', async () => {
    modules['maps'] = {
      activate: async (easel: Easel) => {
        easel.onStop(() => void log.push('taken away'));
        await Promise.resolve();
        throw new Error('No map');
      },
    };
    modules['trees'] = { activate: () => Promise.resolve(() => log.push('trees stop')) };
    host.update([link(), link({ name: 'trees' })]);
    host.start();
    await host.settled();
    await vi.waitFor(() => expect(log).toEqual(['taken away']));
    host.update([]);
    await host.settled();
    expect(log).toEqual(['taken away', 'trees stop']);
  });
});
