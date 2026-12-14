import { describe, expect, it, vi } from 'vitest';
import { MeshRendererComponent } from './components/mesh-renderer';
import { Editor, sceneNameFromPath } from './editor';
import { GameObject } from './game-object';
import { worldPosition } from './world-transform';

describe('Editor', () => {
  it('creates a primitive with a Mesh Renderer, names it, and selects it', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    expect(cube.name).toBe('Cube');
    expect(cube.getComponent(MeshRendererComponent)?.mesh).toBe('builtin:cube');
    expect(editor.selection).toBe(cube);
    expect(editor.createMesh('builtin:cube').name).toBe('Cube (1)');
  });

  it('places a mesh at a world position under a moved parent', () => {
    const editor = new Editor();
    const parent = editor.createEmpty();
    parent.transform.setPosition([10, 0, 0]);
    const sphere = editor.createMesh('builtin:sphere', { parent, worldPosition: [3, 1, 0] });
    expect(sphere.parent).toBe(parent);
    expect(sphere.transform.position).toEqual([-7, 1, 0]);
    expect(worldPosition(sphere)).toEqual([3, 1, 0]);
  });

  it('creates an empty object with only a Transform', () => {
    const editor = new Editor();
    const empty = editor.createEmpty();
    expect(empty.name).toBe('GameObject');
    expect(empty.components).toEqual([empty.transform]);
  });

  it('clears the selection when the selected object or its parent is deleted', () => {
    const editor = new Editor();
    const parent = editor.createEmpty();
    const child = editor.createMesh('builtin:cube', { parent });
    expect(editor.selection).toBe(child);
    editor.delete(parent);
    expect(editor.selection).toBeNull();
    expect(editor.scene.size).toBe(0);
  });

  it('duplicates next to the original and selects the copy', () => {
    const editor = new Editor();
    const a = editor.createMesh('builtin:cube');
    editor.createEmpty();
    a.transform.setPosition([1, 2, 3]);
    const copy = editor.duplicate(a)!;
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Cube', 'Cube (1)', 'GameObject']);
    expect(copy.transform.position).toEqual([1, 2, 3]);
    expect(copy.id).not.toBe(a.id);
    expect(editor.selection).toBe(copy);
  });

  it('tracks unsaved changes', () => {
    const editor = new Editor();
    const listener = vi.fn();
    editor.events.on('document-changed', listener);
    expect(editor.document.dirty).toBe(false);
    editor.createEmpty();
    expect(editor.document.dirty).toBe(true);
    editor.markSaved('C:\\scenes\\Level 1.scene.json');
    expect(editor.document).toEqual({
      name: 'Level 1',
      path: 'C:\\scenes\\Level 1.scene.json',
      dirty: false,
    });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('opens a saved scene and replaces the current one', () => {
    const editor = new Editor();
    editor.createMesh('builtin:cube');
    const saved = editor.serialize();
    editor.newScene();
    expect(editor.scene.size).toBe(0);
    expect(editor.selection).toBeNull();

    const replaced = vi.fn();
    editor.events.on('scene-replaced', replaced);
    editor.openScene(saved, '/home/me/Arena.scene.json');
    expect(replaced).toHaveBeenCalledWith(editor.scene);
    expect(editor.scene.name).toBe('Arena');
    expect(editor.scene.roots[0]?.name).toBe('Cube');
    expect(editor.document.dirty).toBe(false);
  });

  it('ignores changes to a scene it no longer has open', () => {
    const editor = new Editor();
    const old = editor.scene;
    editor.newScene();
    const listener = vi.fn();
    editor.events.on('document-changed', listener);
    old.add(new GameObject());
    // The old scene is detached, so nothing is reported.
    expect(listener).not.toHaveBeenCalled();
    expect(editor.document.dirty).toBe(false);
  });
});

describe('sceneNameFromPath', () => {
  it.each([
    ['C:\\a\\Level.scene.json', 'Level'],
    ['/a/b/Arena.json', 'Arena'],
    ['plain', 'plain'],
  ])('%s → %s', (path, name) => {
    expect(sceneNameFromPath(path)).toBe(name);
  });
});
