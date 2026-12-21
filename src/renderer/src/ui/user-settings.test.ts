// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_USER_SETTINGS, parseUserSettings, UserSettingsStore } from './user-settings';

const project = { path: 'f:\\games\\Rocket', name: 'Rocket' };
const camera = { pivot: [1, 2, 3], yaw: 10, pitch: -20, distance: 5 };

describe('parseUserSettings', () => {
  it('gives the defaults if nothing was saved', () => {
    for (const nothing of [undefined, null, 5, [], {}]) {
      expect(parseUserSettings(nothing)).toEqual(DEFAULT_USER_SETTINGS);
    }
  });

  it('reads back what was saved', () => {
    const settings = {
      tool: 'scale',
      space: 'local',
      snap: { enabled: true, move: 0.25, rotate: 45, scale: 0.5 },
      sceneView: {
        drawMode: 'wireframe',
        shadows: true,
        grid: false,
        gizmos: false,
        transformGizmos: false,
        cameraIcons: false,
        lightIcons: false,
        particleIcons: true,
        soundIcons: false,
        audioListenerIcons: false,
        cameraFrustums: true,
        colliders: false,
        viewGizmo: true,
      },
      projectPanel: {
        zoom: 'list',
        openFolder: 'folder:levels',
        collapsed: ['folder:textures'],
        folderWidth: 240,
      },
      cameraSpeed: 2.5,
      playInstances: 2,
      scenes: { 'public/Pad.scene.json': { camera, collapsed: ['tower'], hidden: ['lamp'] } },
    };
    expect(parseUserSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
  });

  it('reads every gizmo space', () => {
    for (const space of ['world', 'local', 'normal', 'view', 'parent']) {
      expect(parseUserSettings({ space }).space).toBe(space);
    }
    expect(parseUserSettings({ space: 'gimbal' }).space).toBe('world');
  });

  it('replaces only what is not valid', () => {
    const settings = parseUserSettings({
      tool: 'hammer',
      space: 'local',
      snap: { enabled: 'yes', move: -1, rotate: 500, scale: 0.5 },
      sceneView: {
        drawMode: 'wireframe',
        shadows: 'yes',
        grid: 'no',
        cameraIcons: 'no',
        viewGizmo: false,
      },
      projectPanel: { zoom: 'huge', collapsed: ['folder:a', 1], folderWidth: 5000 },
      cameraSpeed: 50,
      playInstances: 3,
      scenes: {
        broken: { camera: { ...camera, pivot: [1, 2] } },
        far: { camera: { ...camera, pitch: 400, distance: -1 }, hidden: ['lamp', 7] },
      },
    });
    expect(settings).toEqual({
      tool: 'translate',
      space: 'local',
      snap: { enabled: false, move: 1, rotate: 180, scale: 0.5 },
      sceneView: { ...DEFAULT_USER_SETTINGS.sceneView, drawMode: 'wireframe', viewGizmo: false },
      projectPanel: {
        zoom: 'medium',
        openFolder: 'built-in',
        collapsed: ['folder:a'],
        folderWidth: 600,
      },
      cameraSpeed: 10,
      playInstances: 1,
      scenes: {
        broken: { camera: null, collapsed: [], hidden: [] },
        far: {
          camera: { ...camera, pitch: 89.9, distance: 0.05 },
          collapsed: [],
          hidden: ['lamp'],
        },
      },
    });
  });

  it('reads the older "shaded" draw mode as materials, or rendered with shadows', () => {
    const mode = (sceneView: unknown): unknown =>
      parseUserSettings({ sceneView }).sceneView.drawMode;
    expect(mode({ drawMode: 'shaded', shadows: false })).toBe('material');
    expect(mode({ drawMode: 'shaded', shadows: true })).toBe('rendered');
    expect(mode({ drawMode: 'unknown' })).toBe('material');
  });

  it('keeps the grid and gizmos visible for older Scene view settings', () => {
    const { sceneView } = parseUserSettings({
      sceneView: { drawMode: 'wireframe', shadows: true },
    });
    expect(sceneView).toEqual({
      drawMode: 'wireframe',
      shadows: true,
      grid: true,
      gizmos: true,
      transformGizmos: true,
      cameraIcons: true,
      lightIcons: true,
      particleIcons: true,
      soundIcons: true,
      audioListenerIcons: true,
      cameraFrustums: true,
      colliders: true,
      viewGizmo: true,
    });
  });
});

describe('UserSettingsStore', () => {
  it('saves changes, but not before the project is loaded or if nothing is different', () => {
    const save = vi.fn();
    const store = new UserSettingsStore(save);
    store.update({ tool: 'rotate' });
    expect(store.current.tool).toBe('translate');
    store.load(project, undefined);
    store.update({ tool: 'translate' });
    expect(save).not.toHaveBeenCalled();
    store.update({ tool: 'rotate' });
    expect(save.mock.calls).toEqual([[{ ...DEFAULT_USER_SETTINGS, tool: 'rotate' }]]);
  });

  it('names scenes by their place in the project, so that it can be moved', () => {
    const store = new UserSettingsStore(() => undefined);
    store.load(project, undefined);
    const key = 'public/Pad.scene.json';
    expect(store.sceneKey('f:\\games\\Rocket\\public\\Pad.scene.json')).toBe(key);
    expect(store.sceneKey('F:\\games\\Rocket\\public\\Pad.scene.json')).toBe(key);
    expect(store.sceneKey('f:\\games\\Rocket 2\\Pad.scene.json')).toBe(
      'f:/games/Rocket 2/Pad.scene.json',
    );
    expect(store.sceneKey(null)).toBe('');
  });
});
