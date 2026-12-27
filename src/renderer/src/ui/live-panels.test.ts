// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_MATERIAL, materialToJson } from '../../../shared/materials';
import type { LiveObject, LiveRequest } from '../../../shared/live-game';
import { toProjectPath } from '../../../shared/project';
import { LightComponent } from '../core/components/light';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { closeContextMenu } from './context-menu';
import { HierarchyPanel } from './hierarchy-panel';
import { InspectorPanel } from './inspector-panel';
import { LivePanels } from './live-panels';
import type { Viewport } from '../viewport/viewport';
import type { ProjectController } from './project-controller';
import { folderKey } from './project-entries';
import { ProjectPanel } from './project-panel';

let editor: Editor;
let lamp: GameObject;
let project: ProjectPanel;
let panels: LivePanels;
let bodies: { hierarchy: HTMLElement; inspector: HTMLElement };
let asked: LiveRequest[];
let editedFiles: string[];
let sceneView: HTMLElement;
let views: { open: FakeView; live: FakeView | null };
let pictureUnder: HTMLElement | null;

/** What the panels need of a Scene view. */
interface FakeView {
  editor: Editor;
  cameraView: string;
  cameraOrthographic: boolean;
  cameraSpeed: number;
  canvas: HTMLElement;
  events: { emit: ReturnType<typeof vi.fn> };
  dispose: () => void;
}

function fakeView(container: HTMLElement, of: Editor): FakeView {
  const canvas = document.createElement('canvas');
  container.append(canvas);
  return {
    editor: of,
    cameraView: 'from the front',
    cameraOrthographic: false,
    cameraSpeed: 1,
    canvas,
    events: { emit: vi.fn() },
    dispose: () => canvas.remove(),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  closeContextMenu();
  document.body.replaceChildren();
  Element.prototype.scrollIntoView = () => undefined; // jsdom has none
  editor = new Editor();
  const paths = ['red.material.json', 'photo.png'];
  editor.library.setContents({
    scripts: [],
    assets: paths.map((path) => ({ path, type: path.endsWith('png') ? 'texture' : 'json' })),
    files: paths.map((path) => ({ path: toProjectPath(path), size: 1, modified: 0 })),
  });
  editor.library.materials.load([
    { path: 'red.material.json', contents: materialToJson({ ...DEFAULT_MATERIAL, gloss: 0.5 }) },
  ]);
  editedFiles = [];
  editor.library.materials.events.on('edited', ({ path }) => editedFiles.push(path));
  lamp = editor.createLight('point');
  editor.createMesh('builtin:cube', { parent: lamp });
  editor.select(lamp);

  const files = {} as ProjectController;
  const hierarchy = new HierarchyPanel(editor);
  project = new ProjectPanel(editor, files);
  project.view = { ...project.view, openFolder: folderKey('') };
  const inspector = new InspectorPanel(editor, project, files);
  bodies = { hierarchy: document.createElement('div'), inspector: document.createElement('div') };
  bodies.hierarchy.append(hierarchy.element);
  bodies.inspector.append(inspector.element);
  document.body.append(bodies.hierarchy, bodies.inspector, project.element);
  asked = [];
  sceneView = document.createElement('div');
  document.body.append(sceneView);
  views = { open: fakeView(sceneView, editor), live: null };
  pictureUnder = null;
  panels = new LivePanels({
    editor,
    hierarchy,
    inspector,
    project,
    files,
    revealHierarchy: () => undefined,
    ask: (_, request) => asked.push(request),
    isShown: () => true,
    sceneView,
    view: () => views.open as unknown as Viewport,
    createView: (container, live) => {
      views.live = fakeView(container, live);
      return views.live as unknown as Viewport;
    },
    look: () => undefined,
    showPicture: (area) => (pictureUnder = area),
  });
});

const object = (id: string, parent: string | null, ...components: object[]): LiveObject => ({
  id,
  name: id === lamp.id ? 'Lamp' : id,
  parent,
  components: components as Record<string, unknown>[],
});

/** Starts a game with the lamp of the scene, a box in it, and an object that a script made. */
function play(): void {
  panels.receive({ session: 's' });
  const objects = [
    object(lamp.id, null, { type: 'transform', position: [7, 0, 0] }, { type: 'light' }),
    object('box', lamp.id, { type: 'mesh-renderer', mesh: 'builtin:cube' }),
    object('made', null, { type: 'mesh-renderer', mesh: 'script:mesh' }),
  ];
  const reply = { name: 'Main', objects, orders: [], removed: [], cost: 0 };
  panels.receive({ session: 's', reply });
}

/** The panel in a body that is shown. There is always one. */
const shown = (body: HTMLElement): HTMLElement => {
  const visible = [...body.children].filter((child) => !(child as HTMLElement).hidden);
  expect(visible).toHaveLength(1);
  return visible[0] as HTMLElement;
};
const rows = (): (string | null)[] =>
  [...shown(bodies.hierarchy).querySelectorAll('.tree .tree-label')].map((e) => e.textContent);
const input = (label: string): HTMLInputElement =>
  shown(bodies.inspector).querySelector(`input[aria-label="${label}"]`)!;
const tile = (name: string): HTMLElement =>
  [...project.element.querySelectorAll<HTMLElement>('.asset-tile')].find((t) =>
    t.dataset['key']?.includes(name),
  )!;
const menu = (): (string | null)[] =>
  [...document.querySelectorAll('.menu-item .menu-label')].map((e) => e.textContent);

function type(field: HTMLInputElement, value: string): void {
  field.value = value;
  field.dispatchEvent(new Event('input'));
  field.dispatchEvent(new Event('change'));
}

it('shows the running game in place of the scene, and the scene as it was afterwards', () => {
  const contents = editor.serialize();
  const { undoLabel } = editor.history;
  const before = [shown(bodies.hierarchy), shown(bodies.inspector)];
  expect(rows()).toEqual(['Point Light', 'Cube']);
  play();
  expect(panels.isLive).toBe(true);
  expect(rows()).toEqual(['Lamp', 'box', 'made']);
  expect(shown(bodies.hierarchy).querySelector('.scene-row')!.textContent).toBe('Main (playing)');
  expect(shown(bodies.hierarchy).querySelector('.tree-eye')).toBeNull();
  expect(shown(bodies.inspector).classList).toContain('shows-game');
  expect(input('Name').value).toBe('Lamp');

  type(input('Name'), 'Sun');
  panels.editor.delete([panels.editor.scene.findById('box')!]);
  vi.advanceTimersByTime(200);
  const { edits } = asked.at(-1)!;
  expect(edits).toMatchObject({ changed: [{ id: lamp.id, name: 'Sun' }], removed: ['box'] });
  expect(editor.serialize()).toBe(contents);

  panels.stop();
  expect([shown(bodies.hierarchy), shown(bodies.inspector)]).toEqual(before);
  expect(rows()).toEqual(['Point Light', 'Cube']);
  expect(input('Name').value).toBe('Point Light');
  expect(editor.serialize()).toBe(contents);
  expect([editor.selection, editor.history.undoLabel]).toEqual([[lamp], undoLabel]);
});

it('has a Scene view of the game while it runs, and goes on from where the user flew', () => {
  views.open.cameraView = 'from above';
  editor.setPackageTool('draw');
  play();
  const live = views.live!;
  expect(panels.view).toBe(live);
  expect(live.editor).toBe(panels.editor);
  expect(live.cameraView).toBe('from above');
  expect(pictureUnder).toBe(live.canvas.parentElement);
  expect(pictureUnder!.previousElementSibling).toBe(sceneView);
  expect(editor.packageTool).toBeNull();
  editor.setTool('scale');
  expect(panels.editor.tool).toBe('scale');

  live.cameraView = 'from below';
  panels.stop();
  expect(panels.view).toBe(views.open);
  expect(views.open.cameraView).toBe('from below');
  expect(views.open.events.emit).toHaveBeenCalledWith('camera-moved', undefined);
  expect(pictureUnder).toBeNull();
  expect(document.querySelectorAll('canvas')).toHaveLength(1);
  expect(document.querySelector('.scene-view.shows-game')).toBeNull();
});

it('keeps values that were copied in the game', () => {
  play();
  const [, light] = panels.editor.activeObject!.components;
  (light as LightComponent).setProperties({ intensity: 4 });
  panels.editor.copyComponent(light!);
  panels.stop();
  editor.pasteComponentValues([lamp.getComponent(LightComponent)!]);
  expect(lamp.getComponent(LightComponent)!.getProperty('intensity')).toBe(4);
});

it('copies nothing that only the game has', () => {
  play();
  const made = panels.editor.scene.findById('made')!;
  panels.editor.select(made);
  expect(shown(bodies.inspector).textContent).toContain('Made by a script');
  panels.editor.copySelection();
  panels.editor.copyComponent(made.getComponent(MeshRendererComponent)!);
  panels.stop();
  const [pasted] = editor.pasteSelection();
  expect(pasted!.components.map((component) => component.type)).toEqual(['transform']);
  editor.pasteComponentAsNew([pasted!]);
  expect(pasted!.getComponent(MeshRendererComponent)!.mesh).toBe('builtin:cube');
});

it('changes materials only for the game, and no other settings of files', () => {
  tile('red').click();
  expect(editor.inspected).toBe('project');
  play();
  const text = (): string => shown(bodies.inspector).textContent;
  expect(text()).toContain('Changes are only for the game that is playing.');
  expect(input('Preload')).toBeNull();
  type(input('Gloss'), '0.9');
  vi.advanceTimersByTime(200);
  expect(asked.at(-1)!.edits!.assets).toMatchObject([
    { path: 'red.material.json', contents: { gloss: 0.9 } },
  ]);
  tile('photo').click();
  expect(text()).toContain('Stop the game to change the tags and settings of files.');
  expect(panels.editor.inspected).toBe('project');
  panels.editor.select(panels.editor.scene.findById('box')!);
  expect(project.selection).toEqual([]);

  panels.stop();
  expect(editedFiles).toEqual([]);
  expect(project.selection).toEqual(['red']);
  expect(Number(input('Gloss').value)).toBe(0.5);
  expect(input('Preload')).not.toBeNull();
});

it('makes no prefabs of the objects of a game', () => {
  play();
  const row = shown(bodies.hierarchy).querySelector('[data-id="made"]')!;
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  expect(menu()).toContain('Duplicate');
  expect(menu()).not.toContain('Duplicate Linked');
  const data = new Map<string, string>();
  const dataTransfer = {
    get types() {
      return [...data.keys()];
    },
    setData: (key: string, value: string) => data.set(key, value),
    getData: (key: string) => data.get(key) ?? '',
  };
  const send = (name: string, target: Element): void => {
    const event = new MouseEvent(name, { bubbles: true, cancelable: true });
    target.dispatchEvent(Object.assign(event, { dataTransfer }));
  };
  send('dragstart', row);
  send('drop', project.element.querySelector('.asset-grid')!);
  expect(editor.library.prefabs.all).toHaveLength(0);
  expect(document.querySelector('.notifications')!.textContent).toContain('Stop the game');
});
