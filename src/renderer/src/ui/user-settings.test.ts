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
      snap: {
        enabled: true,
        mode: 'edge-center',
        base: 'active',
        move: 0.25,
        rotate: 45,
        scale: 0.5,
        grid: 2,
        distance: 40,
      },
      sceneView: {
        drawMode: 'wireframe',
        shadows: true,
        postProcessing: false,
        grid: false,
        gizmos: false,
        transformGizmos: false,
        parentDots: false,
        parentDotOpacity: 0.5,
        objectIcons: false,
        cameraIcons: false,
        lightIcons: false,
        particleIcons: true,
        soundIcons: false,
        audioListenerIcons: false,
        cameraFrustums: true,
        colliders: false,
        childColliderOpacity: 0,
        particleShapes: false,
        viewGizmo: true,
      },
      projectPanel: {
        zoom: 'list',
        openFolder: 'folder:levels',
        collapsed: ['folder:textures'],
        folderWidth: 240,
      },
      cameraSpeed: 2.5,
      orthographic: true,
      uiView: true,
      uiSize: { width: 1080, height: 2400 },
      playInstances: 2,
      pausePlayWhileEditing: false,
      scenes: { 'public/Pad.scene.json': { camera, collapsed: ['tower'], hidden: ['lamp'] } },
      buildDestinations: { folder: 'site', zip: '', windows: 'app' },
      buildStepDestinations: { 'trees/list': 'D:/trees' },
      sceneSidebar: { open: false, tab: 'Maps', width: 320, sections: { 'maps/blocks': false } },
      newChat: {
        agent: 'chatgpt',
        edits: 'all',
        claude: { model: 'opus', effort: 'medium' },
        chatgpt: { model: null, effort: null },
      },
      chatDraft: 'Make a door\nthat opens',
      packages: { maps: { grid: 0.5, colors: ['#fff'] } },
    };
    expect(parseUserSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
  });

  it('snaps in steps with settings from before there were snap modes', () => {
    const old = { enabled: true, move: 2, rotate: 5, scale: 1 };
    expect(parseUserSettings({ snap: old }).snap).toEqual({
      ...old,
      mode: 'increment',
      base: 'closest',
      grid: 1,
      distance: 24,
    });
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
      snap: { enabled: 'yes', mode: 'corner', base: 'center', move: -1, rotate: 500, scale: 0.5 },
      sceneView: {
        drawMode: 'wireframe',
        shadows: 'yes',
        grid: 'no',
        cameraIcons: 'no',
        viewGizmo: false,
      },
      projectPanel: { zoom: 'huge', collapsed: ['folder:a', 1], folderWidth: 5000 },
      cameraSpeed: 50,
      orthographic: 'yes',
      playInstances: 3,
      pausePlayWhileEditing: 'no',
      buildDestinations: { folder: 5, zip: 'game.zip' },
      buildStepDestinations: { 'trees/list': 5 },
      sceneSidebar: {
        open: 1,
        tab: 2,
        width: 9000,
        sections: { 'maps/blocks': 'yes', 'maps/cuts': true },
      },
      chatDraft: 5,
      newChat: { agent: 'other', edits: 'yes', claude: { model: '-x', effort: 'low' } },
      packages: { maps: 7 },
      scenes: {
        broken: { camera: { ...camera, pivot: [1, 2] } },
        far: { camera: { ...camera, pitch: 400, distance: -1 }, hidden: ['lamp', 7] },
      },
    });
    expect(settings).toEqual({
      tool: 'translate',
      space: 'local',
      snap: { ...DEFAULT_USER_SETTINGS.snap, base: 'center', rotate: 180, scale: 0.5 },
      sceneView: { ...DEFAULT_USER_SETTINGS.sceneView, drawMode: 'wireframe', viewGizmo: false },
      projectPanel: {
        zoom: 'medium',
        openFolder: 'built-in',
        collapsed: ['folder:a'],
        folderWidth: 600,
      },
      cameraSpeed: 10,
      orthographic: false,
      uiView: false,
      uiSize: null,
      playInstances: 1,
      pausePlayWhileEditing: true,
      scenes: {
        broken: { camera: null, collapsed: [], hidden: [] },
        far: {
          camera: { ...camera, pitch: 89.9, distance: 0.05 },
          collapsed: [],
          hidden: ['lamp'],
        },
      },
      buildDestinations: { folder: '', zip: 'game.zip', windows: '' },
      buildStepDestinations: {},
      sceneSidebar: { open: false, tab: '', width: 600, sections: { 'maps/cuts': true } },
      chatDraft: '',
      newChat: {
        ...DEFAULT_USER_SETTINGS.newChat,
        claude: { model: null, effort: 'low' },
      },
      packages: { maps: {} },
    });
  });

  it('reads the older "shaded" draw mode as materials, or rendered with shadows', () => {
    const mode = (sceneView: unknown): unknown =>
      parseUserSettings({ sceneView }).sceneView.drawMode;
    expect(mode({ drawMode: 'shaded', shadows: false })).toBe('material');
    expect(mode({ drawMode: 'shaded', shadows: true })).toBe('rendered');
    expect(mode({ drawMode: 'unknown' })).toBe('material');
  });

  it('keeps the opacity of child colliders between 0 and 1', () => {
    const opacity = (childColliderOpacity: unknown): number =>
      parseUserSettings({ sceneView: { childColliderOpacity } }).sceneView.childColliderOpacity;
    expect([-1, 0.25, 7, '1', null].map(opacity)).toEqual([0, 0.25, 1, 0.4, 0.4]);
  });

  it('keeps the opacity of parent dots between 0 and 1', () => {
    const opacity = (parentDotOpacity: unknown): number =>
      parseUserSettings({ sceneView: { parentDotOpacity } }).sceneView.parentDotOpacity;
    expect([-1, 0.25, 7, '0', null].map(opacity)).toEqual([0, 0.25, 1, 1, 1]);
  });

  it('keeps the grid and gizmos visible for older Scene view settings', () => {
    const { sceneView } = parseUserSettings({
      sceneView: { drawMode: 'wireframe', shadows: true },
    });
    expect(sceneView).toEqual({
      drawMode: 'wireframe',
      shadows: true,
      postProcessing: true,
      grid: true,
      gizmos: true,
      transformGizmos: true,
      parentDots: true,
      parentDotOpacity: 1,
      objectIcons: true,
      cameraIcons: true,
      lightIcons: true,
      particleIcons: true,
      soundIcons: true,
      audioListenerIcons: true,
      cameraFrustums: true,
      colliders: true,
      childColliderOpacity: 0.4,
      particleShapes: true,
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
