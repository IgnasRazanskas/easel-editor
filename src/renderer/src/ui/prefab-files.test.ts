// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EaselBridge } from '../../../shared/ipc';
import type { ProjectFile } from '../../../shared/project';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { PrefabFiles } from './prefab-files';

/** The project's folder. */
let disk: Map<string, string>;
let notify: ReturnType<typeof vi.fn<(message: string) => void>>;
let write: ReturnType<typeof vi.fn<(file: ProjectFile) => Promise<void>>>;
let editor: Editor;
let files: PrefabFiles;

beforeEach(() => {
  disk = new Map();
  notify = vi.fn<(message: string) => void>();
  write = vi.fn<(file: ProjectFile) => Promise<void>>(({ path, contents }) => {
    disk.set(path, contents);
    return Promise.resolve();
  });
  const bridge: Partial<EaselBridge> = {
    readScenesWithPrefabs: () =>
      Promise.resolve(
        [...disk]
          .filter(([path]) => path.endsWith('.scene.json'))
          .map(([path, contents]) => ({ path, contents })),
      ),
    writeProjectFile: write,
  };
  editor = new Editor();
  files = new PrefabFiles(editor, bridge as EaselBridge, notify);
});

function createCube(): GameObject {
  const cube = editor.createMesh('builtin:cube');
  editor.prefabs.create(cube, 'prefabs');
  return cube;
}

const setMesh = (object: GameObject, mesh: string): void =>
  object.getComponent(MeshRendererComponent)!.setMesh(mesh);

describe('PrefabFiles', () => {
  it('writes new and changed prefabs, and what depends on them', async () => {
    const cube = createCube();
    const other = editor.prefabs.instantiate(editor.prefabs.prefabOf(cube)!);
    editor.prefabs.createVariant(other, 'prefabs');
    await files.settled();
    expect([...disk.keys()]).toEqual([
      'public/prefabs/Cube.prefab.json',
      'public/prefabs/Cube Variant.prefab.json',
    ]);

    setMesh(cube, 'builtin:torus');
    editor.prefabs.apply(cube);
    await files.settled();
    for (const contents of disk.values()) expect(contents).toContain('builtin:torus');
    editor.undo();
    await files.settled();
    for (const contents of disk.values()) expect(contents).toContain('builtin:cube');
  });

  it('updates the scenes that are not open', async () => {
    const cube = createCube();
    const scene = editor.serialize();
    disk.set('public/scenes/Open.scene.json', scene);
    disk.set('public/scenes/Closed.scene.json', scene);
    disk.set('public/scenes/Broken.scene.json', '"prefab"');
    editor.markSaved('C:\\game\\public\\scenes\\Open.scene.json');
    await files.settled();
    expect(notify).not.toHaveBeenCalled();

    setMesh(cube, 'builtin:torus');
    editor.prefabs.apply(cube);
    await files.settled();
    expect(disk.get('public/scenes/Closed.scene.json')).toContain('builtin:torus');
    expect(disk.get('public/scenes/Open.scene.json')).toBe(scene);
    expect(notify.mock.calls).toEqual([['Updated prefabs in other scenes: Closed']]);
  });

  it('updates what uses a prefab whose file was changed by something else', async () => {
    const cube = createCube();
    const { path } = editor.prefabs.prefabOf(cube)!;
    const other = editor.prefabs.instantiate(editor.prefabs.prefabOf(cube)!);
    editor.prefabs.createVariant(other, 'prefabs');
    await files.settled();
    disk.set('public/scenes/Closed.scene.json', editor.serialize());

    const file = `public/${path}`;
    disk.set(file, disk.get(file)!.replace('builtin:cube', 'builtin:torus'));
    const prefabs = [...disk]
      .filter(([name]) => name.endsWith('.prefab.json'))
      .map(([name, contents]) => ({ path: name.slice('public/'.length), contents }));
    editor.prefabs.load(prefabs);
    write.mockClear();
    files.updateUsers([path]);
    await files.settled();
    expect(write.mock.calls.map(([written]) => written.path)).toEqual([
      'public/prefabs/Cube Variant.prefab.json',
      'public/scenes/Closed.scene.json',
    ]);
    for (const contents of disk.values()) expect(contents).not.toContain('builtin:cube');
  });

  it('keeps what is being written when older files are read meanwhile', async () => {
    const cube = createCube();
    await files.settled();
    const old = [{ path: 'prefabs/Cube.prefab.json', contents: [...disk.values()][0]! }];
    setMesh(cube, 'builtin:torus');
    editor.prefabs.apply(cube);
    expect(files.withUnsaved(old)[0]?.contents).toContain('builtin:torus');
    await files.settled();
    expect(files.withUnsaved(old)).toEqual(old);
  });

  it('writes a change that was made while it was writing', async () => {
    const cube = createCube();
    write.mockImplementationOnce(({ path, contents }) => {
      disk.set(path, contents);
      setMesh(cube, 'builtin:cone');
      editor.prefabs.apply(cube);
      return Promise.resolve();
    });
    setMesh(cube, 'builtin:torus');
    editor.prefabs.apply(cube);
    await files.settled();
    expect([...disk.values()][0]).toContain('builtin:cone');
  });

  it('tells when a file could not be written', async () => {
    write.mockRejectedValueOnce(new Error('disk full'));
    createCube();
    await files.settled();
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('disk full'));
  });
});
