import { describe, expect, it, vi } from 'vitest';
import { MeshRendererComponent } from './components/mesh-renderer';
import { TransformComponent } from './components/transform';
import { GameObject } from './game-object';
import { Scene } from './scene';

describe('GameObject', () => {
  it('always starts with a Transform as its first component', () => {
    const object = new GameObject('Empty');
    expect(object.components).toHaveLength(1);
    expect(object.components[0]).toBe(object.transform);
    expect(object.getComponent(TransformComponent)).toBe(object.transform);
  });

  it('refuses to remove the Transform', () => {
    const object = new GameObject();
    expect(() => object.removeComponent(object.transform)).toThrow(/cannot be removed/);
    expect(object.components).toContain(object.transform);
  });

  it('adds and removes a Mesh Renderer', () => {
    const object = new GameObject();
    const mesh = object.addComponent(new MeshRendererComponent('builtin:sphere'));
    expect(object.getComponent(MeshRendererComponent)).toBe(mesh);
    expect(mesh.gameObject).toBe(object);
    object.removeComponent(mesh);
    expect(object.getComponent(MeshRendererComponent)).toBeUndefined();
    expect(mesh.gameObject).toBeNull();
  });

  it('refuses a second component of the same type', () => {
    const object = new GameObject();
    object.addComponent(new MeshRendererComponent());
    expect(() => object.addComponent(new MeshRendererComponent())).toThrow(/already has/);
  });

  it('reports component changes through its scene with the source', () => {
    const scene = new Scene();
    const object = scene.add(new GameObject());
    const listener = vi.fn();
    scene.events.on('change', listener);
    const source = {};
    object.transform.setPosition([1, 2, 3], source);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'component-changed', object, source }),
    );
  });

  it('does not report a change when a value is set to what it already is', () => {
    const scene = new Scene();
    const object = scene.add(new GameObject());
    const listener = vi.fn();
    scene.events.on('change', listener);
    object.transform.setScale([1, 1, 1]);
    object.setName(object.name);
    expect(listener).not.toHaveBeenCalled();
  });
});
