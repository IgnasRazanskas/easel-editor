// @vitest-environment jsdom
import { Application, NullGraphicsDevice, type AppBase, type Entity } from 'playcanvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LiveEdits, LiveObject, LiveReply, LiveRequest } from '../../../shared/live-game';
import { Editor } from './editor';
import { LiveGame } from './live-game';

interface LiveView {
  answer(request: LiveRequest): Promise<LiveReply>;
}
interface Runtime {
  LiveView: new (app: AppBase) => LiveView;
}
interface Loader {
  addScene(app: AppBase, scene: object): Promise<Entity>;
}

let real: Editor;
let live: LiveGame;
let isShown: boolean;
let asked: LiveRequest[];

beforeEach(() => {
  vi.useFakeTimers();
  real = new Editor();
  isShown = true;
  asked = [];
  live = new LiveGame(real, {
    ask: (session, request) => {
      expect(session).toBe('s');
      // It goes through JSON on its way.
      asked.push(JSON.parse(JSON.stringify(request)) as LiveRequest);
    },
    isShown: () => isShown,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function object(id: string, parent: string | null = null, ...components: object[]): LiveObject {
  return { id, name: id, parent, components: components as Record<string, unknown>[] };
}

const at = (x: number, y = 0, z = 0): object => ({ type: 'transform', position: [x, y, z] });

function reply(data: Partial<LiveReply>): void {
  const nothing = { name: 'Main', objects: [], orders: [], removed: [], cost: 0 };
  live.receive({ session: 's', reply: { ...nothing, ...data } });
}

function start(...objects: LiveObject[]): void {
  live.receive({ session: 's' });
  reply({ objects });
}

/** What the editor asked for last, once it had the time to. */
function next(): LiveRequest {
  const { length } = asked;
  vi.advanceTimersByTime(200);
  expect(asked.length).toBe(length + 1);
  return asked.at(-1)!;
}

const edited = (): LiveEdits | undefined => next().edits;

const names = (): string[] => live.editor.scene.roots.map(({ name }) => name);
const find = (id: string): ReturnType<Editor['createEmpty']> => live.editor.scene.findById(id)!;

it('shows the objects of a game once it has told them, and leaves the open scene alone', () => {
  const lamp = real.createLight('point');
  lamp.setHierarchyColor('red');
  real.select(lamp);
  const { undoLabel } = real.history;
  const contents = real.serialize();
  const onActive = vi.fn();
  live.events.on('active-changed', onActive);

  live.receive({ session: 's' });
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ watch: [], schemas: {} });
  expect(live.isActive).toBe(false);
  reply({ objects: [object(lamp.id, null, at(5)), object('b', lamp.id)] });
  expect(onActive.mock.calls).toEqual([[true]]);
  const { editor } = live;
  expect(editor.scene.name).toBe('Main');
  expect(editor.activeObject).toMatchObject({ id: lamp.id, hierarchyColor: 'red' });
  expect(editor.activeObject!.transform.position).toEqual([5, 0, 0]);
  expect(find('b').parent!.id).toBe(lamp.id);
  expect(next()).toEqual({ watch: [lamp.id] });

  editor.delete([editor.activeObject!]);
  expect(editor.document).toMatchObject({ dirty: false, path: null });
  live.stop();
  expect(onActive.mock.calls).toEqual([[true], [false]]);
  expect(editor.scene.size).toBe(0);
  expect(real.serialize()).toBe(contents);
  expect(real.selection).toEqual([lamp]);
  expect(real.history.undoLabel).toBe(undoLabel);
  vi.advanceTimersByTime(5000);
  expect(asked).toHaveLength(2);
});

it('follows what the game changes, without steps to undo', () => {
  start(object('a', null, at(1), { type: 'light' }), object('b'), object('c', 'b'));
  const a = find('a');
  const light = a.getComponentByType('light');
  live.editor.select(a);
  next();
  reply({
    objects: [
      { ...object('a', null, at(2), { type: 'light', intensity: 3 }), name: 'A', tags: ['t'] },
      object('c'),
      { ...object('n', 'c', { type: 'nonsense' }, { type: 'light', layers: 5 }), enabled: false },
    ],
    orders: [{ parent: null, children: ['c', 'a'] }],
    removed: ['b'],
  });
  expect(names()).toEqual(['c', 'A']);
  expect(find('a')).toBe(a);
  expect(a.getComponentByType('light')).toBe(light);
  expect(light!.getProperty('intensity')).toBe(3);
  expect(a).toMatchObject({ tags: ['t'], transform: { position: [2, 0, 0] } });
  expect(find('n')).toMatchObject({ enabled: false, parent: find('c') });
  expect(find('n').components).toHaveLength(1);
  expect(live.editor.history.canUndo).toBe(false);
  expect(live.editor.selection).toEqual([a]);

  live.editor.rename(find('c'), 'C');
  live.editor.rename(a, 'B');
  next();
  reply({ removed: ['c', 'n'] });
  // Only this step is about something that is still there.
  live.editor.undo();
  expect(names()).toEqual(['A']);
  live.editor.undo();
  expect(names()).toEqual(['A']);
});

it('sends only what the user changed', () => {
  start(
    object('a', null, at(1, 2, 3), { type: 'light' }, { type: 'camera' }),
    object('b'),
    object('c', 'b'),
    object('s', null, { type: 'script:x', attributes: { speed: 1, name: 'n' } }),
  );
  next();
  reply({});
  const { editor } = live;
  const a = find('a');
  a.transform.setPosition([9, 2, 3]);
  a.getComponentByType('light')!.applyValues({ intensity: 2 });
  a.removeComponent(a.getComponentByType('camera')!);
  editor.setEnabled([a], false);
  find('s')
    .getComponentByType('script:x')!
    .applyValues({ attributes: { speed: 5, name: 'n' } });
  expect(edited()).toEqual({
    changed: [
      {
        id: 'a',
        enabled: false,
        components: {
          transform: { set: { position: [9, null, null] }, unset: [] },
          light: { set: { intensity: 2 }, unset: [] },
          camera: null,
        },
        order: ['transform', 'light'],
      },
      {
        id: 's',
        components: {
          'script:x': { set: {}, unset: [], attributes: { set: { speed: 5 }, unset: [] } },
        },
      },
    ],
  });
  reply({});

  editor.undo();
  a.getComponentByType('light')!.applyValues({ intensity: 1 });
  expect(edited()!.changed).toMatchObject([
    { id: 's', components: { 'script:x': { attributes: { set: { speed: 1 } } } } },
    { id: 'a', components: { light: { unset: ['intensity'] } } },
  ]);
  reply({});

  editor.reparent([a], find('b'));
  editor.delete([find('c')]);
  const made = editor.createLight('spot', { parent: a });
  made.setPrefabLink({ prefab: 'p', object: 'o' });
  expect(edited()).toMatchObject({
    added: [{ id: made.id, parent: 'a', components: [{ type: 'transform' }, { type: 'light' }] }],
    removed: ['c'],
    changed: [{ id: 'a', parent: 'b' }],
    orders: [
      { parent: 'b', children: ['a'] },
      { parent: 'a', children: [made.id] },
    ],
  });
  expect(asked.at(-1)!.edits!.added![0]).not.toHaveProperty('prefab');
  expect(made.prefabLink).toBeNull();
});

it('does not take back what the user changed while the game answered', () => {
  start(object('a', null, at(1)), object('b'));
  next();
  const a = find('a');
  a.transform.setPosition([5, 0, 0]);
  live.editor.delete([find('b')]);
  reply({
    objects: [object('a', null, at(2)), object('b', null, at(2)), object('d', 'b')],
    orders: [{ parent: null, children: ['a', 'b'] }],
  });
  expect(a.transform.position).toEqual([5, 0, 0]);
  expect(names()).toEqual(['a']);
  expect(next()).toMatchObject({
    edits: { removed: ['b'], changed: [{ id: 'a' }] },
    resend: ['a'],
  });
  reply({ objects: [object('a', null, at(5))], removed: ['d'] });
  expect(next()).toEqual({ watch: [] });

  // An object that comes back is a new one for the game.
  live.editor.undo();
  reply({});
  expect(edited()).toMatchObject({ added: [{ id: 'b' }] });
});

it('starts over with a game that does', () => {
  start(object('a'), object('b'));
  live.editor.select(find('b'));
  live.editor.rename(find('b'), 'mine');
  next();
  live.receive({ session: 's' });
  expect(asked.at(-1)).toMatchObject({ watch: ['b'], schemas: {} });
  live.receive({
    session: 'other',
    reply: { name: '', objects: [], orders: [], removed: [], cost: 0 },
  });
  reply({ objects: [object('b'), object('c')] });
  expect(names()).toEqual(['b', 'c']);
  expect(live.editor.selection).toEqual([find('b')]);
  expect(live.editor.history.canUndo).toBe(false);
});

it('asks less often when that costs much, and not while nobody sees it', () => {
  start(object('a'));
  next();
  reply({ cost: 50 });
  vi.advanceTimersByTime(900);
  expect(asked).toHaveLength(2);
  vi.advanceTimersByTime(200);
  expect(asked).toHaveLength(3);

  isShown = false;
  reply({});
  vi.advanceTimersByTime(5000);
  expect(asked).toHaveLength(3);
  live.editor.rename(find('a'), 'b');
  vi.advanceTimersByTime(20);
  expect(asked).toHaveLength(4);
  reply({});
  vi.advanceTimersByTime(300);
  isShown = true;
  live.refresh();
  vi.advanceTimersByTime(20);
  expect(asked).toHaveLength(5);
  // The game hangs.
  live.editor.rename(find('a'), 'c');
  vi.advanceTimersByTime(60_000);
  expect(asked).toHaveLength(5);
});

it('changes materials for the game only, and takes that back', () => {
  const path = 'Red.material.json';
  const file = (color: number[]): { path: string; contents: string } => ({
    path,
    contents: JSON.stringify({ format: 'easel-material', version: 1, color }),
  });
  real.library.materials.load([file([1, 0, 0])]);
  const onEdited = vi.fn();
  real.library.materials.events.on('edited', onEdited);
  start(object('a'));
  const { library, history } = live.editor;
  const colorIn = ({ materials }: typeof library): unknown => materials.get(path)?.color;
  expect(colorIn(library)).toEqual([1, 0, 0]);
  library.materials.change(path, { color: [0, 1, 0] }, history);
  expect(next().edits!.assets).toMatchObject([{ path, contents: { color: [0, 1, 0] } }]);
  expect(colorIn(real.library)).toEqual([1, 0, 0]);

  // The file changes meanwhile. What was changed for the game stays.
  real.library.materials.load([file([0, 0, 1]), { ...file([1, 1, 1]), path: 'New.material.json' }]);
  expect(colorIn(library)).toEqual([0, 1, 0]);
  expect(library.materials.paths).toContain('New.material.json');
  live.stop();
  expect(colorIn(library)).toEqual([0, 0, 1]);
  expect(onEdited).not.toHaveBeenCalled();
});

it('pastes what was copied in the game into the open scene', () => {
  const lamp = real.createLight('point');
  start(object(lamp.id, null, { type: 'light', intensity: 7 }));
  live.editor.copyComponent(find(lamp.id).getComponentByType('light')!);
  live.stop();
  real.pasteComponentValues(lamp.components);
  expect(lamp.getComponentByType('light')!.getProperty('intensity')).toBe(7);
});

it('works with a game', async () => {
  vi.useRealTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const [runtime] = Object.values(
    import.meta.glob<Runtime>('../../../main/play/runtime/live-view.js', { eager: true }),
  );
  const [loader] = Object.values(
    import.meta.glob<Loader>('../../../main/projects/template/src/easel/load-scene.js', {
      eager: true,
    }),
  );
  const canvas = document.createElement('canvas');
  const app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  const view = new runtime!.LiveView(app);
  const parent = real.createEmpty();
  const lamp = real.createLight('point', { parent });
  const cube = real.createMesh('builtin:cube');
  real.select(lamp);
  await loader!.addScene(app, JSON.parse(real.serialize()) as object);
  const game = new LiveGame(real, {
    ask: (session, request) =>
      void view
        .answer(JSON.parse(JSON.stringify(request)) as LiveRequest)
        .then((answer) => game.receive({ session, reply: answer })),
    isShown: () => true,
  });
  game.receive({ session: 's' });
  await vi.waitFor(() => expect(game.isActive).toBe(true));
  const { editor } = game;
  expect([...editor.scene.objects()].map(({ id }) => id)).toEqual([parent.id, lamp.id, cube.id]);

  const entity = app.getEntityFromIndex(lamp.id);
  entity.setLocalPosition(1, 2, 3);
  await vi.waitFor(() => expect(editor.activeObject!.transform.position).toEqual([1, 2, 3]));
  editor.activeObject!.getComponentByType('light')!.applyValues({ intensity: 4 });
  await vi.waitFor(() => expect(entity.light!.intensity).toBe(4));
  editor.reparent([editor.scene.findById(cube.id)!], editor.activeObject);
  await vi.waitFor(() => expect(app.getEntityFromIndex(cube.id).parent).toBe(entity));
  const [copy] = editor.duplicate([editor.activeObject!]);
  await vi.waitFor(() => expect(app.getEntityFromIndex(copy!.id)?.children).toHaveLength(1));
  editor.undo();
  await vi.waitFor(() => expect(app.getEntityFromIndex(copy!.id)).toBeUndefined());
  entity.destroy();
  await vi.waitFor(() => expect(editor.scene.size).toBe(1));
  game.stop();
  app.destroy();
});
