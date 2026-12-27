// @vitest-environment jsdom
import { Application, NullGraphicsDevice, Script, type AppBase, type Entity } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EaselComponent } from '../../projects/template/src/easel/types';

interface Runtime {
  setPaused: (app: AppBase, isPaused: boolean) => void;
  stepFrame: (app: AppBase) => void;
}
interface Loader {
  addScene(app: AppBase, scene: object): Promise<Entity>;
}

const [runtime] = Object.values(import.meta.glob<Runtime>('./pause.js', { eager: true }));
const [loader] = Object.values(
  import.meta.glob<Loader>('../../projects/template/src/easel/load-scene.js', { eager: true }),
);

let app: AppBase;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = document.createElement('canvas');
  app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
});

afterEach(() => {
  app.destroy();
  vi.restoreAllMocks();
});

const tick = (steps = 1): void => {
  for (let i = 0; i < steps; i++) app.update(1 / 60);
};

it('holds scripts and physics until the game goes on', async () => {
  const updated = vi.fn();
  class Counter extends Script {
    static override scriptName = 'counter';
    update(dt: number): void {
      updated(dt);
    }
  }
  app.scripts.add(Counter);
  const components: EaselComponent[] = [
    { type: 'collider' },
    { type: 'rigidbody' },
    { type: 'script:counter', attributes: {} },
  ];
  await loader!.addScene(app, {
    name: 'Main',
    objects: [{ id: 'crate', name: 'Crate', parent: null, components }],
  });
  const crate = app.getEntityFromIndex('crate');
  tick(10);
  const { y } = crate.getPosition();
  expect(y).toBeLessThan(0);
  expect(updated).toHaveBeenCalledTimes(10);

  runtime!.setPaused(app, true);
  runtime!.setPaused(app, true);
  const { frame } = app;
  tick(30);
  expect(crate.getPosition().y).toBe(y);
  expect(updated).toHaveBeenCalledTimes(10);
  expect(app.frame).toBe(frame + 30);

  runtime!.setPaused(app, false);
  tick(2);
  expect(crate.getPosition().y).toBeLessThan(y);
  // Without the time that passed.
  expect(updated).toHaveBeenCalledTimes(12);
  expect(updated).toHaveBeenLastCalledWith(1 / 60);
});

it('runs single frames while the game is held', () => {
  const update = vi.spyOn(app.systems, 'fire');
  const updates = (): unknown[] =>
    update.mock.calls.filter(([name]) => name === 'update').map(([, dt]) => dt as unknown);
  runtime!.stepFrame(app);
  expect(updates()).toEqual([]); // it is not held

  app.timeScale = 0.5;
  runtime!.setPaused(app, true);
  runtime!.stepFrame(app);
  tick(5);
  expect(updates()).toEqual([1 / 120]);
  expect(app.systems.sound!.manager.suspended).toBe(true);

  runtime!.setPaused(app, false);
  tick();
  expect(updates()).toHaveLength(2);
});

it('stops the sound, unless the game did that itself', () => {
  const { manager } = app.systems.sound!;
  runtime!.setPaused(app, true);
  expect(manager.suspended).toBe(true);
  runtime!.setPaused(app, false);
  expect(manager.suspended).toBe(false);

  manager.suspend();
  runtime!.setPaused(app, true);
  runtime!.setPaused(app, false);
  expect(manager.suspended).toBe(true);
});

it('still puts edited UI in its place', async () => {
  const element = { type: 'element', kind: 'image', width: 10, height: 10 };
  const objects = ['row', 'a', 'b'].map((id) => ({
    id,
    name: id,
    parent: id === 'row' ? 'screen' : 'row',
    components: id === 'row' ? [{ ...element, width: 100 }, { type: 'layout-group' }] : [element],
  }));
  const screen = { id: 'screen', name: 'screen', parent: null, components: [{ type: 'screen' }] };
  await loader!.addScene(app, { name: 'Main', objects: [screen, ...objects] });
  tick();
  const [row, b] = ['row', 'b'].map((id) => app.getEntityFromIndex(id));
  const { x } = b!.getLocalPosition();
  runtime!.setPaused(app, true);
  row!.layoutgroup!.spacing = row!.layoutgroup!.spacing.clone().set(8, 0);
  tick();
  expect(b!.getLocalPosition().x).toBeCloseTo(x + 8);
});
