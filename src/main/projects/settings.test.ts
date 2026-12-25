import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectSettings } from './settings';

let root: string;
let settings: ProjectSettings;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'easel-settings-'));
  settings = new ProjectSettings(root);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const read = (path: string): string => readFileSync(join(root, path), 'utf8');

function write(path: string, contents: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
}

describe('settings of the user', () => {
  it('are there the next time, and ignored by Git', () => {
    settings.saveUser({ tool: 'rotate' });
    settings.flush();
    expect(new ProjectSettings(root).readUser()).toEqual({ tool: 'rotate' });
    expect(readdirSync(join(root, '.easel')).sort()).toEqual(['.gitignore', 'user.json']);
    const ignored = read('.easel/.gitignore').split('\n');
    expect(ignored).toContain('/user.json');
    expect(ignored).not.toContain('/project.json');
  });

  it('leave the project as it is until there is something to remember', () => {
    expect(settings.readUser()).toBeUndefined();
    expect(settings.readShared()).toEqual({});
    settings.flush();
    expect(readdirSync(root)).toEqual([]);
  });

  it('are written once for many changes, and at the latest when the project closes', () => {
    vi.useFakeTimers();
    settings.saveUser({ step: 1 });
    vi.advanceTimersByTime(600);
    settings.saveUser({ step: 2 });
    expect(existsSync(join(root, '.easel'))).toBe(false);
    expect(settings.readUser()).toEqual({ step: 2 });
    // Also while the changes keep coming.
    vi.advanceTimersByTime(600);
    expect(JSON.parse(read('.easel/user.json'))).toEqual({ step: 2 });
    settings.saveUser({ step: 3 });
    settings.flush();
    expect(JSON.parse(read('.easel/user.json'))).toEqual({ step: 3 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keep the split of Play windows when the editor saves the rest', () => {
    expect(settings.readPlaySplit()).toBe(0.5);
    settings.saveUser({ tool: 'rotate' });
    settings.savePlaySplit(0.3);
    settings.saveUser({ tool: 'scale' });
    settings.flush();
    const next = new ProjectSettings(root);
    expect(next.readUser()).toEqual({ tool: 'scale', playSplit: 0.3 });
    next.saveUser({ tool: 'translate' });
    next.flush();
    expect(new ProjectSettings(root).readPlaySplit()).toBe(0.3);
  });

  it('give a Play window a usable split whatever the file has', () => {
    for (const [saved, split] of [
      [2, 0.9],
      [0, 0.1],
      ['0.3', 0.5],
    ]) {
      write('.easel/user.json', JSON.stringify({ playSplit: saved }));
      expect(settings.readPlaySplit()).toBe(split);
    }
  });

  it('do not change what the user wrote in the ignore file', () => {
    write('.easel/.gitignore', '*\n');
    settings.saveUser({});
    settings.flush();
    expect(read('.easel/.gitignore')).toBe('*\n');
  });

  it('do not bring back a project that was deleted', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const gone = join(root, 'gone');
    const other = new ProjectSettings(gone);
    other.saveUser({});
    other.flush();
    expect(existsSync(gone)).toBe(false);
    expect(error).toHaveBeenCalled();
  });

  it('count as none when the file is damaged', () => {
    write('.easel/user.json', '{ "tool": ');
    expect(settings.readUser()).toBeUndefined();
  });
});

describe('shared settings', () => {
  it('follow the start scene when it moves, and keep settings they do not know', () => {
    const start = { later: [1], startScene: 'public/scenes/Main.scene.json' };
    write('.easel/project.json', JSON.stringify(start));
    settings.followMoves([{ from: 'textures', to: 'images' }]);
    expect(JSON.parse(read('.easel/project.json'))).toEqual(start);
    settings.followMoves([{ from: 'scenes', to: 'levels' }]);
    expect(settings.readShared()).toEqual({ startScene: 'public/levels/Main.scene.json' });
    expect(JSON.parse(read('.easel/project.json'))).toMatchObject({ later: [1] });
  });

  it('keep whether the server was built from before a package built it', () => {
    write('.easel/project.json', '{ "build": { "server": false } }');
    expect(settings.readBuild().steps).toEqual({
      'easel-net/server': { isOn: false, options: {} },
    });
    const steps = { 'easel-net/server': { isOn: true, options: {} } };
    write('.easel/project.json', JSON.stringify({ build: { server: false, steps } }));
    expect(settings.readBuild().steps).toEqual(steps);
  });

  it('ignore what is not a setting', () => {
    write('.easel/project.json', '{ "startScene": 5 }');
    expect(settings.readShared()).toEqual({});
    settings.followMoves([{ from: 'scenes', to: 'levels' }]);
    expect(read('.easel/project.json')).toBe('{ "startScene": 5 }');
  });
});
