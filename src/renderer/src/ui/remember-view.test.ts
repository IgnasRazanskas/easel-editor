// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { Editor } from '../core/editor';
import { Emitter } from '../core/events';
import { defaultOrbit, zoom, type OrbitState } from '../viewport/camera-math';
import { HierarchyPanel } from './hierarchy-panel';
import { ProjectPanel } from './project-panel';
import { rememberView, type SceneCamera } from './remember-view';
import { UserSettingsStore, type UserSettings } from './user-settings';

const PROJECT = { path: '/games/rocket', name: 'Rocket' };
const PAD = '/games/rocket/public/Pad.scene.json';
const MOON = '/games/rocket/public/Moon.scene.json';

/** Starts with the default view in every scene, like the real one. */
class FakeCamera implements SceneCamera {
  readonly events = new Emitter<{ 'camera-moved': void; 'speed-changed': number }>();
  cameraView: OrbitState = defaultOrbit();
  cameraOrthographic = false;
  cameraSpeed = 1;

  constructor(editor: Editor) {
    editor.events.on('scene-replaced', () => (this.cameraView = defaultOrbit()));
  }

  moveTo(distance: number): void {
    this.cameraView = { ...this.cameraView, distance };
    this.events.emit('camera-moved', undefined);
  }
}

/** The file with the settings. */
let saved: UserSettings | undefined;
let sceneContents: string;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined; // jsdom has no layout
  saved = undefined;
  const editor = new Editor();
  editor.createEmpty({ parent: editor.createEmpty() });
  sceneContents = editor.serialize();
});

/** Starts the editor with what was saved by the one before. */
function start(scene?: string) {
  const editor = new Editor();
  const camera = new FakeCamera(editor);
  const hierarchy = new HierarchyPanel(editor);
  const project = new ProjectPanel(editor);
  const settings = new UserSettingsStore((next) => {
    saved = JSON.parse(JSON.stringify(next)) as UserSettings;
  });
  rememberView(settings, editor, camera, hierarchy, project);
  const library = { scripts: [], assets: [], files: [] };
  editor.library.setContents({ ...library, folders: ['levels', 'levels/old'] });
  settings.load(PROJECT, saved);
  if (scene) editor.openScene(sceneContents, scene);
  document.body.replaceChildren(hierarchy.element, project.element);
  return { editor, camera, hierarchy, project, distance: () => camera.cameraView.distance };
}

const rows = (): number => document.querySelectorAll('.hierarchy [role="treeitem"]').length;
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)!.click();

describe('rememberView', () => {
  it('saves nothing until something is changed', () => {
    start(PAD);
    expect(saved).toBeUndefined();
  });

  it('brings back the tool, the gizmo space, the UI view and the Project panel', () => {
    const first = start();
    first.editor.setTool('scale');
    first.editor.setSpace('local');
    first.editor.setUiView(true);
    first.editor.setUiSize({ width: 1080, height: 2400 });
    const slider = document.querySelector<HTMLInputElement>('.project-zoom')!;
    slider.value = '0';
    slider.dispatchEvent(new Event('input'));
    click('[data-key="folder:levels"] .tree-caret');
    click('[data-key="folder:levels"]');

    const { editor, project } = start();
    expect([editor.tool, editor.space, editor.uiView]).toEqual(['scale', 'local', true]);
    expect(editor.uiSize).toEqual({ width: 1080, height: 2400 });
    expect(project.view).toEqual({
      zoom: 'list',
      openFolder: 'folder:levels',
      collapsed: ['folder:levels'],
      folderWidth: 180,
    });
    expect(document.querySelector('.breadcrumb')?.textContent).toBe('Assets › levels');
    expect(document.querySelector<HTMLInputElement>('.project-zoom')?.value).toBe('0');
    expect(document.querySelector('[data-key="folder:levels/old"]')).toBeNull();
  });

  it('brings back the fly speed of the camera', () => {
    start(PAD).camera.events.emit('speed-changed', 2.5);
    expect(start(MOON).camera.cameraSpeed).toBe(2.5);
  });

  it('brings back the projection of the camera for every scene', () => {
    const { camera } = start(PAD);
    camera.cameraOrthographic = true;
    camera.events.emit('camera-moved', undefined);
    expect(start(MOON).camera.cameraOrthographic).toBe(true);
  });

  it('remembers a projection switched in prefab mode', () => {
    const { editor, camera } = start(PAD);
    // Only whether there is a focus matters here.
    Object.defineProperty(editor, 'focus', { get: () => ({}) });
    camera.cameraOrthographic = true;
    camera.events.emit('camera-moved', undefined);
    expect(saved?.orthographic).toBe(true);
  });

  it('brings back the camera and the Hierarchy of each scene', () => {
    const first = start(PAD);
    first.camera.moveTo(30);
    expect(rows()).toBe(2);
    click('.hierarchy .tree-caret:not(.empty)');
    expect(rows()).toBe(1);
    first.editor.openScene(sceneContents, MOON);
    expect(first.distance()).toBe(defaultOrbit().distance);
    expect(rows()).toBe(2);
    first.camera.moveTo(40);
    first.editor.openScene(sceneContents, PAD);
    expect(first.distance()).toBe(30);
    expect(rows()).toBe(1);

    expect(start(MOON).distance()).toBe(40);
    expect(rows()).toBe(2);
    expect(start(PAD).distance()).toBe(30);
    expect(rows()).toBe(1);
  });

  it('brings back the objects hidden in each scene', () => {
    const first = start(PAD);
    const root = first.editor.scene.roots[0]!;
    first.editor.setHidden([root], true);
    expect(saved?.scenes['public/Pad.scene.json']?.hidden).toEqual([root.id]);
    first.editor.openScene(sceneContents, MOON);
    expect(first.editor.hiddenObjects).toEqual([]);
    first.editor.openScene(sceneContents, PAD);
    expect(first.editor.hiddenObjects).toEqual([root.id]);

    const second = start(PAD);
    expect(second.editor.isHidden(second.editor.scene.roots[0]!)).toBe(true);
    expect(start(MOON).editor.hiddenObjects).toEqual([]);
  });

  it('keeps the view when a new scene is saved or its file moves', () => {
    const { editor, camera } = start();
    camera.moveTo(30);
    editor.markSaved(PAD);
    expect(start(PAD).distance()).toBe(30);
    editor.setFile(MOON);
    expect(start(MOON).distance()).toBe(30);
  });

  it('brings back the view of a scene that was never saved, but not for the next new one', () => {
    start().camera.moveTo(30);
    const { editor, distance } = start();
    expect(distance()).toBe(30);
    editor.newScene();
    expect(distance()).toBe(defaultOrbit().distance);
    expect(start().distance()).toBe(defaultOrbit().distance);
  });

  it('keeps the camera if the scene view could not start this time', () => {
    start(PAD).camera.moveTo(30);
    const editor = new Editor();
    const hierarchy = new HierarchyPanel(editor);
    const settings = new UserSettingsStore((next) => (saved = next));
    rememberView(settings, editor, null, hierarchy, new ProjectPanel(editor));
    settings.load(PROJECT, saved);
    editor.openScene(sceneContents, PAD);
    document.body.replaceChildren(hierarchy.element);
    click('.hierarchy .tree-caret:not(.empty)');
    const view = zoom(defaultOrbit(), 30 / defaultOrbit().distance);
    expect(saved?.scenes['public/Pad.scene.json']?.camera).toEqual(view);
  });
});
