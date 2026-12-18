import { describe, expect, it } from 'vitest';
import { Editor } from '../editor';
import type { SceneData } from '../serialization';
import { AnimComponent } from './anim';
import { MeshRendererComponent } from './mesh-renderer';

const BODY = 'models/Robot/Body.mesh.glb';

describe('Mesh Renderer', () => {
  it('leaves out of files what has its default', () => {
    const builtin = new MeshRendererComponent();
    expect(builtin.toJSON()).toEqual({ type: 'mesh-renderer', mesh: 'builtin:cube' });
    const data = {
      type: 'mesh-renderer',
      mesh: BODY,
      materials: ['a.material.json', null, 'b.material.json'],
      rootBone: 'hip',
      bounds: { center: [0, 1, 0], halfExtents: [1, 2, 1] },
      enabled: false,
    };
    expect(MeshRendererComponent.fromJSON(data).toJSON()).toEqual(data);
  });

  it('has a material for each part, and the default one where there is none', () => {
    const mesh = new MeshRendererComponent(BODY);
    mesh.setMaterial(2, 'c.material.json');
    expect(mesh.materials).toEqual([null, null, 'c.material.json']);
    mesh.setMaterial(0, 'a.material.json');
    expect(mesh.materialAt(0)).toBe('a.material.json');
    expect(mesh.materialAt(5)).toBeNull();
    mesh.setMaterial(2, null);
    expect(mesh.materials).toEqual(['a.material.json']);
    mesh.setMaterial(0, null);
    expect(mesh.toJSON()).not.toHaveProperty('materials');
  });

  it('says what is wrong with it', () => {
    const read = (fields: object) => () =>
      MeshRendererComponent.fromJSON({ type: 'mesh-renderer', mesh: BODY, ...fields });
    expect(read({ mesh: '' })).toThrow(/mesh must be/);
    expect(read({ materials: 'a' })).toThrow(/materials must be/);
    expect(read({ rootBone: 1 })).toThrow(/rootBone must be/);
    expect(read({ bounds: { center: [0, 0, 0] } })).toThrow(/bounds must have/);
    expect(read({ bounds: { center: [0, 0, 0], halfExtents: [1, -1, 1] } })).toThrow(/bounds/);
  });
});

describe('Anim', () => {
  it('leaves out of files what has its default', () => {
    expect(new AnimComponent().toJSON()).toEqual({ type: 'anim' });
    const data = { type: 'anim', graph: 'Robot.animgraph.json', speed: 2, autoplay: false };
    expect(AnimComponent.fromJSON(data).toJSON()).toEqual(data);
  });

  it('says what is wrong with it', () => {
    const read = (fields: object) => () => AnimComponent.fromJSON({ type: 'anim', ...fields });
    expect(read({ clip: 3 })).toThrow(/anim.clip must be/);
    expect(read({ speed: 'fast' })).toThrow(/anim.speed must be/);
    expect(read({ loop: 1 })).toThrow(/booleans/);
  });
});

describe('references of components', () => {
  it('point to the copies when objects are copied together', () => {
    const editor = new Editor();
    const model = editor.createEmpty();
    const hip = editor.createEmpty({ parent: model });
    const body = editor.createMesh(BODY, { parent: model });
    expect(body.name).toBe('Body');
    body.getComponent(MeshRendererComponent)?.setProperties({ rootBone: hip.id });
    const [copy] = editor.duplicate([model]);
    const [copiedHip, copiedBody] = copy?.children ?? [];
    expect(copiedBody?.getComponent(MeshRendererComponent)?.rootBone).toBe(copiedHip?.id);

    const prefab = editor.prefabs.create(model, '');
    const instance = editor.prefabs.instantiate(prefab);
    const [newHip, newBody] = instance.children;
    expect(newBody?.getComponent(MeshRendererComponent)?.rootBone).toBe(newHip?.id);
    expect(editor.prefabs.overridesOf(instance)).toEqual([]);
  });

  it('follow files that are moved', () => {
    const editor = new Editor();
    const body = editor.createMesh(BODY);
    body.getComponent(MeshRendererComponent)?.setMaterial(0, 'old.material.json');
    body.addComponent(new AnimComponent({ clip: 'Walk.anim.glb' }));
    const moved = new Map([
      [BODY, 'Body.mesh.glb'],
      ['old.material.json', 'new.material.json'],
      ['Walk.anim.glb', 'clips/Walk.anim.glb'],
    ]);
    editor.followFiles(moved);
    const { objects } = JSON.parse(editor.serialize()) as SceneData;
    expect(objects[0]?.components.slice(1)).toEqual([
      { type: 'mesh-renderer', mesh: 'Body.mesh.glb', materials: ['new.material.json'] },
      { type: 'anim', clip: 'clips/Walk.anim.glb' },
    ]);
  });
});
