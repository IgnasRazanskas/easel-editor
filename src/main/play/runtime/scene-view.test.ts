// @vitest-environment jsdom
import {
  Application,
  Entity,
  LAYERID_UI,
  NullGraphicsDevice,
  type AppBase,
  type CameraComponent,
} from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LiveLook, LivePictureReport, LivePictureRequest } from '../../../shared/live-picture';
import { overlayUi } from '../../projects/template/src/easel/world-ui.js';

interface SceneView {
  take(request: LivePictureRequest): void;
  onReport: (report: LivePictureReport) => void;
}
interface Runtime {
  SceneView: new (app: AppBase, objects: { known: Set<string> }, pictures: object) => SceneView;
}

// Plain JavaScript without types, as Vite serves it to the game.
const [runtime] = Object.values(import.meta.glob<Runtime>('./scene-view.js', { eager: true }));

const look: LiveLook = {
  camera: {
    position: [0, 1, 5],
    rotation: [0, 0, 0, 1],
    fov: 60,
    near: 0.1,
    far: 1000,
    orthoHeight: null,
  },
  grid: [10, 50],
  effects: false,
  selection: [],
  follow: [],
};

let app: AppBase;
let view: SceneView;
let reports: LivePictureReport[];
let pictures: { scene: HTMLCanvasElement; showsGame: boolean };
/** The names of the cameras that were on in each picture. */
let drawn: string[][];
/** The layers of the first of them. */
let layers: (readonly number[])[];
let known: Set<string>;
let isBroken: boolean;

const cameras = (): CameraComponent[] =>
  (app.systems as unknown as { camera: { cameras: CameraComponent[] } }).camera.cameras;
const names = (): string[] => cameras().map(({ entity }) => entity.name);

/** Like one frame of the game. */
function draw(): void {
  drawn = [];
  layers = [];
  app.fire('prerender');
  app.renderComposition(app.scene.layers);
}

function add(name: string, parent: Entity = app.root): Entity {
  const entity = new Entity(name, app);
  parent.addChild(entity);
  known.add(entity.guid);
  return entity;
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  isBroken = false;
  app.renderComposition = () => {
    if (isBroken) throw new Error('broken');
    drawn.push(names());
    layers.push(cameras()[0]?.layers ?? []);
  };
  known = new Set();
  for (const name of ['First', 'Second']) add(name).addComponent('camera');
  pictures = { scene: document.createElement('canvas'), showsGame: true };
  view = new runtime!.SceneView(app, { known }, pictures);
  reports = [];
  view.onReport = (report) => reports.push(report);
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

it('draws a picture of its own, and the game as before', () => {
  draw();
  expect(drawn).toEqual([['First', 'Second']]); // nobody looks at the Scene view yet
  view.take({ look });
  draw();
  expect(drawn).toEqual([['Scene View Camera'], ['First', 'Second']]);
  expect(names()).toEqual(['First', 'Second']);
  expect(app.root.findByName('Scene View Camera')).toBeNull();

  pictures.showsGame = false;
  draw();
  expect(drawn).toEqual([['Scene View Camera'], []]);
  expect(names()).toEqual(['First', 'Second']);
  pictures.scene.hidden = true;
  draw();
  expect(drawn).toEqual([['First', 'Second']]);
});

it('leaves out UI that covers the window', () => {
  const { layer, camera } = overlayUi(app);
  view.take({ look });
  draw();
  expect(drawn[0]).toEqual(['Scene View Camera']);
  expect(layers[0]).toContain(LAYERID_UI);
  expect(layers[0]).not.toContain(layer.id);
  expect(cameras().at(-1)).toBe(camera);
});

it('leaves the cameras of the game on when drawing fails', () => {
  view.take({ look });
  isBroken = true;
  expect(draw).toThrow('broken');
  expect(names()).toEqual(['First', 'Second']);
});

it('tells where the followed objects are, and only when they move', () => {
  const parent = add('Parent');
  const child = add('Child', parent);
  parent.setLocalPosition(1, 2, 3);
  view.take({ look: { ...look, follow: [child.guid] } });
  draw();
  const rest = [0, 0, 0, 1, 1, 1, 1];
  expect(reports).toEqual([
    {
      moved: [
        [parent.guid, 1, 2, 3, ...rest],
        [child.guid, 0, 0, 0, ...rest],
      ],
      answers: [],
    },
  ]);
  draw();
  expect(reports).toHaveLength(1);
  child.setLocalPosition(4, 0, 0);
  draw();
  expect(reports[1]!.moved).toEqual([[child.guid, 4, 0, 0, ...rest]]);
});

it('tells how much room objects take with what is in them', async () => {
  const parent = add('Parent');
  add('Ball', parent).setLocalPosition(3, 0, 0);
  parent.setLocalPosition(1, 0, 0);
  view.take({ look, questions: [{ number: 7, kind: 'bounds', ids: [parent.guid] }] });
  draw();
  await vi.waitFor(() => expect(reports).toHaveLength(1));
  expect(reports[0]).toEqual({
    moved: [],
    answers: [{ number: 7, bounds: { center: [1, 0, 0], radius: 0 } }],
  });
});
