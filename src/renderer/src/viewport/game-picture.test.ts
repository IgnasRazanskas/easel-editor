import { Entity, NullGraphicsDevice, Application } from 'playcanvas';
import { expect, it, vi } from 'vitest';
import type { LiveLook, LivePictureRequest } from '../../../shared/live-picture';
import { Editor } from '../core/editor';
import { GamePicture } from './game-picture';
import { SceneSync } from './scene-sync';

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
  effects: true,
  selection: ['a'],
  follow: ['a', 'light'],
};

function create() {
  const sent: LivePictureRequest[] = [];
  const picture = new GamePicture(
    (_, request) => sent.push(request),
    () => false,
  );
  return { picture, sent };
}

it('tells the game only what is different, and a game that starts everything', () => {
  const { picture, sent } = create();
  picture.show(look); // no game
  expect(sent).toEqual([]);
  picture.start('one');
  picture.show(look);
  picture.show(structuredClone(look));
  picture.show({ ...look, selection: ['b'] });
  expect(sent).toEqual([{ look }, { look: { selection: ['b'] } }]);
  picture.start('two');
  picture.show(look);
  expect(sent.at(-1)).toEqual({ look });
});

it('hands each answer to who asked, and none is left waiting when the game ends', async () => {
  const { picture, sent } = create();
  picture.start('one');
  const picked = picture.pick({ x: 1, y: 2, width: 3, height: 4 });
  const point = picture.pointAt(5, 6);
  const bounds = picture.boundsOf(['a']);
  const [first, second] = sent.map(({ questions }) => questions![0]!);
  expect(first).toMatchObject({ kind: 'pick', rect: [1, 2, 3, 4] });
  expect(second).toMatchObject({ kind: 'point', at: [5, 6] });
  picture.receive({
    moved: [],
    answers: [
      { number: second!.number, point: [7, 8, 9] },
      { number: first!.number, ids: ['a'] },
    ],
  });
  expect(await picked).toEqual(['a']);
  expect(await point).toEqual([7, 8, 9]);
  picture.stop();
  expect(await bounds).toBeNull();
  expect(await picture.pick({ x: 0, y: 0, width: 0, height: 0 })).toEqual([]);
});

it('puts handles where the game says without changing the object, and draws no meshes', () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the engine's version
  const canvas = { addEventListener: () => undefined } as unknown as HTMLCanvasElement;
  const app = new Application(canvas, { graphicsDevice: new NullGraphicsDevice(canvas) });
  const root = new Entity('Root', app);
  const editor = new Editor();
  const cube = editor.createMesh('builtin:cube');
  const sync = new SceneSync(root, null, undefined, undefined, false);
  sync.setScene(editor.scene);
  const entity = sync.entityFor(cube)!;
  expect(entity.render).toBeUndefined();
  sync.place(cube, [1, 2, 3, 0, 1, 0, 0, 4, 5, 6]);
  expect(entity.getLocalPosition().toArray()).toEqual([1, 2, 3]);
  expect(entity.getLocalRotation().y).toBe(1);
  expect(entity.getLocalScale().toArray()).toEqual([4, 5, 6]);
  expect(cube.transform.position).toEqual([0, 0, 0]);
});
