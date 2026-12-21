import { describe, expect, it, vi } from 'vitest';
import { CameraComponent } from './components/camera';
import { LightComponent } from './components/light';
import { MeshRendererComponent } from './components/mesh-renderer';
import { AudioListenerComponent, SoundComponent } from './components/sound';
import { Editor, sceneNameFromPath } from './editor';
import { GameObject } from './game-object';
import { DEFAULT_SNAP } from './snapping';
import { worldPosition } from './world-transform';

describe('Editor', () => {
  it('saves, undoes and follows the images in scene settings', () => {
    const editor = new Editor();
    editor.history.transact('Environment', () =>
      editor.scene.setSettings({
        lightmap: 'baked.lightmap.json',
        skybox: Array<string>(6).fill('day.png'),
        fog: 'linear',
        cells: [10, 0, 45],
      }),
    );
    expect(editor.document.dirty).toBe(true);
    editor.undo();
    expect(editor.scene.settings.fog).toBe('none');
    editor.redo();
    editor.followFiles(
      new Map([
        ['day.png', 'sky/day.png'],
        ['baked.lightmap.json', 'maps/room.lightmap.json'],
      ]),
    );
    editor.openScene(editor.serialize(), null);
    expect(editor.scene.settings).toMatchObject({
      fog: 'linear',
      cells: [10, 1, 32],
      lightmap: 'maps/room.lightmap.json',
      skybox: Array<string>(6).fill('sky/day.png'),
    });
    editor.newScene();
    expect(editor.scene.settings.skybox.every((face) => !face)).toBe(true);
  });
  it('creates a primitive with a Mesh Renderer, names it, and selects it', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    expect(cube.name).toBe('Cube');
    expect(cube.getComponent(MeshRendererComponent)?.mesh).toBe('builtin:cube');
    expect(editor.selection).toEqual([cube]);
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

  it('creates a Camera object with default settings and selects it', () => {
    const editor = new Editor();
    const camera = editor.createCamera();
    expect(camera.name).toBe('Camera');
    expect(camera.getComponent(CameraComponent)?.fov).toBe(60);
    expect(editor.selection).toEqual([camera]);
  });

  it('creates lights of each type and audio objects', () => {
    const editor = new Editor();
    const spot = editor.createLight('spot');
    expect(spot.name).toBe('Spot Light');
    expect(spot.getComponent(LightComponent)?.getProperty('lightType')).toBe('spot');
    expect(editor.createLight('directional').name).toBe('Directional Light');
    expect(editor.createSound().getComponent(SoundComponent)).toBeDefined();
    expect(editor.createAudioListener().getComponent(AudioListenerComponent)).toBeDefined();
    editor.undo();
    expect(editor.scene.roots.map((o) => o.name)).toEqual([
      'Spot Light',
      'Directional Light',
      'Sound',
    ]);
  });

  it('round-trips a camera through the scene file', () => {
    const editor = new Editor();
    editor.createCamera().getComponent(CameraComponent)?.setProperties({ fov: 45 });
    const other = new Editor();
    other.openScene(editor.serialize(), null);
    expect(other.scene.roots[0]?.getComponent(CameraComponent)?.fov).toBe(45);
  });

  it('creates an empty object with only a Transform', () => {
    const editor = new Editor();
    const empty = editor.createEmpty();
    expect(empty.name).toBe('GameObject');
    expect(empty.components).toEqual([empty.transform]);
  });

  it('drops deleted objects and their children from the selection', () => {
    const editor = new Editor();
    const parent = editor.createEmpty();
    const child = editor.createMesh('builtin:cube', { parent });
    const other = editor.createEmpty();
    editor.setSelection([child, other]);
    editor.delete([parent]);
    expect(editor.selection).toEqual([other]);
    expect(editor.scene.size).toBe(1);
  });

  it('duplicates the selection next to the originals and selects the copies', () => {
    const editor = new Editor();
    const a = editor.createMesh('builtin:cube');
    const b = editor.createEmpty();
    a.transform.setPosition([1, 2, 3]);
    editor.setSelection([a, b]);
    const copies = editor.duplicateSelection();
    expect(editor.scene.roots.map((o) => o.name)).toEqual([
      'Cube',
      'Cube (1)',
      'GameObject',
      'GameObject (1)',
    ]);
    expect(copies[0]?.transform.position).toEqual([1, 2, 3]);
    expect(copies[0]?.id).not.toBe(a.id);
    expect(editor.selection).toEqual(copies);
  });

  it('only acts on the top of a selected hierarchy', () => {
    const editor = new Editor();
    const parent = editor.createEmpty();
    const child = editor.createEmpty({ parent });
    editor.setSelection([child, parent]);
    expect(editor.topLevelSelection()).toEqual([parent]);
    editor.duplicateSelection();
    expect(editor.scene.roots).toHaveLength(2);
    expect(editor.scene.roots[1]?.children).toHaveLength(1);
  });

  describe('multi-selection', () => {
    it('toggles objects in and out, keeping the last as active', () => {
      const editor = new Editor();
      const a = editor.createEmpty();
      const b = editor.createEmpty();
      editor.select(a);
      editor.toggleSelected(b);
      expect(editor.selection).toEqual([a, b]);
      expect(editor.activeObject).toBe(b);
      editor.toggleSelected(a);
      expect(editor.selection).toEqual([b]);
      editor.toggleSelected(b);
      expect(editor.selection).toEqual([]);
      expect(editor.activeObject).toBeNull();
    });

    it('adds to the selection without duplicates', () => {
      const editor = new Editor();
      const a = editor.createEmpty();
      const b = editor.createEmpty();
      editor.select(a);
      editor.addToSelection([a, b]);
      expect(editor.selection).toEqual([a, b]);
    });

    it('only reports real selection changes', () => {
      const editor = new Editor();
      const a = editor.createEmpty();
      const listener = vi.fn();
      editor.events.on('selection-changed', listener);
      editor.setSelection([a]);
      expect(listener).not.toHaveBeenCalled();
    });
  });

  it('reparents and reorders several objects, keeping their order', () => {
    const editor = new Editor();
    const [a, b, c, target] = ['A', 'B', 'C', 'T'].map((n) => {
      const o = editor.createEmpty();
      o.setName(n);
      return o;
    });
    editor.reparent([a!, b!], target!);
    expect(target!.children).toEqual([a, b]);
    editor.reparent([a!, b!], null, { object: c!, place: 'after' });
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['C', 'A', 'B', 'T']);
    editor.reparent([a!, b!], null, { object: c!, place: 'before' });
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['A', 'B', 'C', 'T']);
    // An object cannot go inside itself.
    editor.reparent([target!], target!);
    expect(target!.parent).toBeNull();
  });

  it('toggles the gizmo space', () => {
    const editor = new Editor();
    const listener = vi.fn();
    editor.events.on('space-changed', listener);
    expect(editor.space).toBe('world');
    editor.toggleSpace();
    expect(editor.space).toBe('local');
    expect(listener).toHaveBeenCalledWith('local');
  });

  it('toggles between Global and the other gizmo space chosen last', () => {
    const editor = new Editor();
    editor.setSpace('view');
    editor.toggleSpace();
    expect(editor.space).toBe('world');
    editor.toggleSpace();
    expect(editor.space).toBe('view');
    editor.setSpace('parent');
    editor.setSpace('world');
    editor.toggleSpace();
    expect(editor.space).toBe('parent');
  });

  it('switches snapping and keeps its amounts within their limits', () => {
    const editor = new Editor();
    const listener = vi.fn();
    editor.events.on('snap-changed', listener);
    expect(editor.snap).toEqual(DEFAULT_SNAP);
    editor.toggleSnap();
    expect(editor.snap.enabled).toBe(true);
    editor.setSnap({ move: 0.25, rotate: 1000, scale: -2 });
    expect(editor.snap).toEqual({ ...DEFAULT_SNAP, enabled: true, move: 0.25, rotate: 180 });
    expect(listener).toHaveBeenCalledTimes(2);
    editor.setSnap({ move: 0.25, scale: Number.NaN });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('keeps the snap mode, base and amounts while snapping is switched', () => {
    const editor = new Editor();
    const snap = { mode: 'face', base: 'median', grid: 0.5, distance: 500 } as const;
    editor.setSnap({ ...snap, distance: 9999 });
    expect(editor.snap).toMatchObject({ enabled: false, ...snap });
    editor.toggleSnap();
    editor.toggleSnap();
    expect(editor.snap).toMatchObject({ enabled: false, ...snap });
  });

  it('tracks unsaved changes, including undoing back to the saved state', () => {
    const editor = new Editor();
    expect(editor.document.dirty).toBe(false);
    editor.createEmpty();
    expect(editor.document.dirty).toBe(true);
    editor.markSaved('C:\\scenes\\Level 1.scene.json');
    expect(editor.document).toEqual({
      name: 'Level 1',
      path: 'C:\\scenes\\Level 1.scene.json',
      dirty: false,
    });
    editor.createEmpty();
    expect(editor.document.dirty).toBe(true);
    editor.undo();
    expect(editor.document.dirty).toBe(false);
    editor.undo();
    expect(editor.document.dirty).toBe(true);
    editor.redo();
    expect(editor.document.dirty).toBe(false);
  });

  it('opens a saved scene and replaces the current one', () => {
    const editor = new Editor();
    editor.createMesh('builtin:cube');
    const saved = editor.serialize();
    editor.newScene();
    expect(editor.scene.size).toBe(0);
    expect(editor.selection).toEqual([]);
    expect(editor.history.canUndo).toBe(false);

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
