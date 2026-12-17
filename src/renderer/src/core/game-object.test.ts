import { describe, expect, it, vi } from 'vitest';
import type { Component } from './component';
import { CameraComponent } from './components/camera';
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

  describe('moving components', () => {
    function withComponents(): { object: GameObject; mesh: Component; camera: Component } {
      const object = new GameObject();
      const mesh = object.addComponent(new MeshRendererComponent());
      const camera = object.addComponent(new CameraComponent());
      return { object, mesh, camera };
    }
    const order = (object: GameObject): string[] => object.components.map((c) => c.type);

    it('moves a component to an index and reports it', () => {
      const { object, mesh, camera } = withComponents();
      const scene = new Scene();
      scene.add(object);
      const listener = vi.fn();
      scene.events.on('change', listener);
      object.moveComponent(mesh, 2);
      expect(object.components).toEqual([object.transform, camera, mesh]);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'component-moved',
          component: mesh,
          oldIndex: 1,
          newIndex: 2,
        }),
      );
    });

    it('keeps the Transform first, and does not move it', () => {
      const { object, camera } = withComponents();
      expect(object.canMove(object.transform)).toBe(false);
      expect(() => object.moveComponent(object.transform, 2)).toThrow(/cannot be moved/);
      object.moveComponent(camera, 0);
      expect(object.components[0]).toBe(object.transform);
      expect(object.components[1]).toBe(camera);
    });

    it('does nothing if the component is already there', () => {
      const { object, mesh } = withComponents();
      const before = order(object);
      object.moveComponent(mesh, 1);
      expect(order(object)).toEqual(before);
    });

    it('finds the index next to a component', () => {
      const { object, mesh, camera } = withComponents();
      expect(object.indexNextTo(CameraComponent.type, 'before')).toBe(2);
      expect(object.indexNextTo(CameraComponent.type, 'after')).toBe(3);
      expect(object.indexNextTo('script:none', 'after')).toBeUndefined();
      // Taking the moved component out of the list first shifts what is after it.
      expect(object.indexNextTo(CameraComponent.type, 'after', mesh)).toBe(2);
      expect(object.indexNextTo(MeshRendererComponent.type, 'before', camera)).toBe(1);
    });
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

  describe('enabled', () => {
    it('is on by default, and off for the whole subtree when a parent is off', () => {
      const scene = new Scene();
      const parent = scene.add(new GameObject('Parent'));
      const child = scene.add(new GameObject('Child'), parent);
      expect(child.enabledInHierarchy).toBe(true);
      parent.setEnabled(false);
      expect(child.enabled).toBe(true);
      expect(child.enabledInHierarchy).toBe(false);
      parent.setEnabled(true);
      expect(child.enabledInHierarchy).toBe(true);
    });

    it('reports the change once, with the old and new value', () => {
      const scene = new Scene();
      const object = scene.add(new GameObject());
      const listener = vi.fn();
      scene.events.on('change', listener);
      object.setEnabled(false);
      object.setEnabled(false);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith({
        kind: 'object-enabled-changed',
        object,
        oldValue: true,
        newValue: false,
      });
    });

    it('can be set on every component but the Transform', () => {
      const object = new GameObject();
      const mesh = object.addComponent(new MeshRendererComponent());
      const camera = object.addComponent(new CameraComponent());
      expect(object.transform.canBeDisabled).toBe(false);
      expect(mesh.canBeDisabled && camera.canBeDisabled).toBe(true);
      expect(mesh.enabled).toBe(true);
      camera.setProperties({ enabled: false });
      expect(camera.enabled).toBe(false);
      expect(camera.toJSON()).toMatchObject({ type: 'camera', enabled: false });
    });
  });

  describe('tags', () => {
    it('are cleaned up: no spaces around them, no empty or repeated ones', () => {
      const object = new GameObject('Enemy', { tags: [' enemy ', '', 'enemy', 'boss'] });
      expect(object.tags).toEqual(['enemy', 'boss']);
      expect(object.hasTag('boss')).toBe(true);
      expect(object.hasTag('Boss')).toBe(false);
    });

    it('are reported when they change, but not when they stay the same', () => {
      const scene = new Scene();
      const object = scene.add(new GameObject());
      const listener = vi.fn();
      scene.events.on('change', listener);
      object.setTags(['a', 'b']);
      object.setTags(['a', 'b']);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith({
        kind: 'object-tags-changed',
        object,
        oldTags: [],
        newTags: ['a', 'b'],
      });
    });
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
