import { expect, it, vi } from 'vitest';
import { LightComponent } from './components/light';
import { ScriptComponent } from './components/script';
import { Editor } from './editor';
import type { GameObject } from './game-object';
import { SceneSnapshots, type Pace } from './scene-snapshots';

const WITHOUT_PAUSES: Pace = { isOver: false, rest: () => Promise.resolve() };

/** A scene with two instances of `Lamp`, which has a child `Bulb` with a light. */
function start() {
  const editor = new Editor();
  const lamp = editor.createEmpty();
  lamp.setName('Lamp');
  const bulb = editor.createLight('point', { parent: lamp });
  bulb.setName('Bulb');
  bulb.addComponent(new ScriptComponent('glow', { attributes: { target: lamp.id } }));
  const prefab = editor.prefabs.create(lamp, 'prefabs');
  const other = editor.prefabs.instantiate(prefab);
  const box = editor.createEmpty();
  editor.history.flush();
  const snapshots = new SceneSnapshots(editor.scene, editor.library, () => undefined);
  const take = async (pace = WITHOUT_PAUSES): Promise<unknown> =>
    JSON.parse((await snapshots.take(pace))!.join(''));
  const saved = (): unknown => {
    const data = JSON.parse(editor.serialize()) as Record<string, unknown>;
    delete data['scripts'];
    return data;
  };
  return { editor, prefab, lamp, bulb, other, box, snapshots, take, saved };
}

it('writes the same as a save after every kind of edit, undo and redo', async () => {
  const { editor, prefab, lamp, bulb, other, box, take, saved } = start();
  const light = (object: GameObject): LightComponent => object.getComponent(LightComponent)!;
  const otherBulb = other.children[0]!;
  const edits: (() => void)[] = [
    () => box.transform.setPosition([1, 2, 3]),
    () => editor.rename(box, 'Box'),
    () => light(bulb).setProperties({ intensity: 3 }),
    () => editor.addTags([otherBulb], ['bright']),
    () => editor.reparent([box], bulb),
    () => editor.reparent([lamp], other),
    () => editor.reparent([bulb], null),
    () => editor.delete([otherBulb]),
    () => void editor.duplicate([other]),
    () => editor.prefabs.unpack(other),
    () => editor.scene.setSettings({ exposure: 2 }),
    () => void editor.prefabs.instantiate(prefab, { parent: box }),
    () => editor.reparent([box], lamp),
    () => editor.prefabs.revert(lamp),
  ];
  expect(await take()).toEqual(saved());
  for (const edit of edits) {
    edit();
    editor.history.flush();
    expect(await take()).toEqual(saved());
  }
  for (let step = 0; step < edits.length; step += 1) {
    editor.undo();
    expect(await take()).toEqual(saved());
  }
  for (let step = 0; step < edits.length; step += 1) {
    editor.redo();
    expect(await take()).toEqual(saved());
  }
});

it('follows prefabs that change, go missing and come back', async () => {
  const { editor, prefab, lamp, bulb, take, saved } = start();
  const file = editor.library.prefabFile(prefab);
  bulb.getComponent(LightComponent)!.setProperties({ intensity: 3 });
  editor.history.flush();
  await take();
  editor.prefabs.load([]);
  expect(await take()).toEqual(saved());
  editor.rename(bulb, 'Spark');
  expect(await take()).toEqual(saved());
  editor.prefabs.load([file]);
  expect(await take()).toEqual(saved());
  editor.prefabs.apply(lamp);
  expect(await take()).toEqual(saved());
});

it('only writes objects again that changed', async () => {
  const { editor, box, lamp, bulb, take } = start();
  await take();
  const written = [box, lamp, bulb].map((object) => vi.spyOn(object.transform, 'toJSON'));
  box.transform.setPosition([1, 0, 0]);
  bulb.transform.setPosition([0, 1, 0]);
  editor.history.flush();
  await take();
  expect(written.map((spy) => spy.mock.calls.length)).toEqual([1, 0, 1]);
});

it('has the last state of a scene that changes between two pieces', async () => {
  const { box, take, saved } = start();
  let rests = 0;
  const pace: Pace = {
    isOver: true,
    rest: () => {
      rests += 1;
      box.transform.setPosition([rests, 0, 0]);
      return Promise.resolve();
    },
  };
  expect(await take(pace)).toEqual(saved());
  expect(rests).toBeLessThan(10);
});

it('stops when it is disposed', async () => {
  const { snapshots } = start();
  const pace: Pace = {
    isOver: true,
    rest: () => {
      snapshots.dispose();
      return Promise.resolve();
    },
  };
  expect(await snapshots.take(pace)).toBeNull();
});
