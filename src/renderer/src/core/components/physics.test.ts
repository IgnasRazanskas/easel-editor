import { expect, it } from 'vitest';
import { Editor } from '../editor';
import { ColliderComponent, RigidbodyComponent } from './physics';
import { getComponentDefinition } from './registry';

it('round trips physics settings, including negative gravity and non-default masks', () => {
  const editor = new Editor();
  const box = editor.createEmpty();
  const shape = new ColliderComponent({ size: [1, 0.1, 1], groups: 32768, mask: 3 });
  const body = new RigidbodyComponent({ enabled: false, ccd: true, mass: 2, gravityScale: -1 });
  editor.addComponent(box, shape);
  editor.addComponent(box, body);
  editor.scene.setSettings({ gravity: [0, -2, 1] });
  editor.openScene(editor.serialize(), null);
  const loaded = editor.scene.findById(box.id)!;
  expect(editor.scene.settings.gravity).toEqual([0, -2, 1]);
  expect(loaded.getComponent(ColliderComponent)!.allProperties()).toEqual(shape.allProperties());
  expect(loaded.getComponent(RigidbodyComponent)!.allProperties()).toEqual(body.allProperties());
});

it.each([
  { type: 'collider', radius: 0 },
  { type: 'collider', shape: 'torus' },
  { type: 'collider', groups: -1 },
  { type: 'collider', mask: 65536 },
  { type: 'collider', offset: [0, 0] },
  { type: 'collider', bounciness: 1.01 },
  { type: 'rigidbody', lockPosition: [1, 0, 0] },
  { type: 'rigidbody', mass: -2 },
  { type: 'rigidbody', linearDamping: Infinity },
  { type: 'rigidbody', bodyType: 'moving' },
])('rejects invalid physics data %j', (data) => {
  expect(() => getComponentDefinition(data.type)!.fromJSON(data)).toThrow(TypeError);
});
