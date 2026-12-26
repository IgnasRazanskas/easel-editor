import { describe, expect, it } from 'vitest';
import { Component } from './component';
import { MeshRendererComponent } from './components/mesh-renderer';
import { Editor } from './editor';
import { serializeScene } from './serialization';

/** The scene as plain data, to compare states before and after undo/redo. */
const snapshot = (editor: Editor) => serializeScene(editor.scene);

describe('taking an edit back', () => {
  it('cancels an edit that takes time, without a step to redo', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    const before = snapshot(editor);
    const { undoLabel } = editor.history;
    editor.history.begin('Drag');
    cube.transform.set({ position: [1, 2, 3] });
    editor.createEmpty();
    editor.history.cancel();
    expect(snapshot(editor)).toEqual(before);
    expect(editor.selection).toEqual([cube]);
    expect(editor.history.undoLabel).toBe(undoLabel);
    expect(editor.history.canRedo).toBe(false);
    editor.history.end(); // nothing is open any more
    expect(editor.history.isInEdit).toBe(false);
  });

  it('takes back only the part that failed of a longer edit', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    editor.history.begin('Drag');
    cube.setName('Wall');
    const fail = (): void => {
      cube.setName('Door');
      editor.createEmpty();
      throw new Error('No room');
    };
    expect(() => editor.history.attempt('Add Door', fail)).toThrow('No room');
    expect(cube.name).toBe('Wall');
    expect(editor.scene.roots).toEqual([cube]);
    editor.history.end();
    expect(editor.history.undoLabel).toBe('Drag');
    editor.undo();
    expect(cube.name).toBe('Cube');
  });

  it('leaves nothing to undo or redo when an edit of its own fails', () => {
    const editor = new Editor();
    const fail = (): void => {
      editor.createEmpty();
      throw new Error('No room');
    };
    expect(() => editor.history.attempt('Add', fail)).toThrow('No room');
    expect(editor.scene.size).toBe(0);
    expect(editor.history.canUndo).toBe(false);
    expect(editor.history.canRedo).toBe(false);
  });
});

describe('undo/redo', () => {
  it('undoes and redoes creating an object, restoring the selection', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    editor.undo();
    expect(editor.scene.size).toBe(0);
    expect(editor.selection).toEqual([]);
    editor.redo();
    expect(editor.scene.roots).toEqual([cube]);
    expect(editor.selection).toEqual([cube]);
  });

  it('undoes deleting a hierarchy back into the same place', () => {
    const editor = new Editor();
    const a = editor.createEmpty();
    const parent = editor.createEmpty();
    editor.createMesh('builtin:sphere', { parent });
    const last = editor.createEmpty();
    const before = snapshot(editor);
    editor.delete([parent]);
    editor.undo();
    expect(snapshot(editor)).toEqual(before);
    expect(editor.scene.roots[0]).toBe(a);
    expect(editor.selection).toEqual([last]);
  });

  it('undoes switching objects and components off', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    editor.setEnabled([cube], false);
    editor.history.transact('Disable Mesh', () => {
      cube.getComponent(MeshRendererComponent)!.setProperties({ enabled: false });
    });
    expect(cube.enabled).toBe(false);
    editor.undo();
    expect(cube.getComponent(MeshRendererComponent)!.enabled).toBe(true);
    expect(cube.enabled).toBe(false);
    editor.undo();
    expect(cube.enabled).toBe(true);
    editor.redo();
    expect(cube.enabled).toBe(false);
  });

  it('undoes adding and removing tags', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    editor.addTags([cube], ['enemy', 'boss']);
    editor.removeTag([cube], 'enemy');
    expect(cube.tags).toEqual(['boss']);
    editor.undo();
    expect(cube.tags).toEqual(['enemy', 'boss']);
    editor.undo();
    expect(cube.tags).toEqual([]);
    editor.redo();
    expect(cube.tags).toEqual(['enemy', 'boss']);
  });

  it('undoes that an object is static', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    cube.makeStatic(true);
    expect(cube.isStatic).toBe(true);
    editor.undo();
    expect(cube.static).toBe(null);
    editor.redo();
    expect(cube.static).toBe(true);
  });

  it('undoes component property changes', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    editor.history.transact('Move', () => cube.transform.setPosition([1, 2, 3]));
    editor.history.transact('Mesh', () => {
      cube.getComponent(MeshRendererComponent)!.setMesh('builtin:sphere');
    });
    editor.undo();
    expect(cube.getComponent(MeshRendererComponent)!.mesh).toBe('builtin:cube');
    editor.undo();
    expect(cube.transform.position).toEqual([0, 0, 0]);
    editor.redo();
    editor.redo();
    expect(cube.transform.position).toEqual([1, 2, 3]);
    expect(cube.getComponent(MeshRendererComponent)!.mesh).toBe('builtin:sphere');
  });

  it('works for any component that declares its properties', () => {
    class LightComponent extends Component<{ intensity: number; color: number[] }> {
      readonly type = 'test-light';
      constructor() {
        super({ intensity: 1, color: [1, 1, 1] });
      }
    }
    const editor = new Editor();
    const object = editor.createEmpty();
    const light = new LightComponent();
    editor.addComponent(object, light);
    editor.history.transact('Edit', () => light.setProperties({ intensity: 5, color: [1, 0, 0] }));
    editor.undo();
    expect(light.getProperty('intensity')).toBe(1);
    expect(light.getProperty('color')).toEqual([1, 1, 1]);
    editor.undo();
    expect(object.hasComponent('test-light')).toBe(false);
    editor.redo();
    editor.redo();
    expect(object.getComponentByType('test-light')).toBe(light);
    expect(light.getProperty('color')).toEqual([1, 0, 0]);
  });

  it('undoes removing a component back into its slot', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    const mesh = cube.getComponent(MeshRendererComponent)!;
    editor.removeComponent(cube, mesh);
    expect(cube.components).toEqual([cube.transform]);
    editor.undo();
    expect(cube.components).toEqual([cube.transform, mesh]);
  });

  it('undoes reparenting, including the transform kept in world space', () => {
    const editor = new Editor();
    const parent = editor.createEmpty();
    parent.transform.set({ position: [5, 0, 0], scale: [2, 2, 2] });
    const child = editor.createEmpty();
    child.transform.setPosition([1, 1, 1]);
    editor.history.flush();
    const before = snapshot(editor);
    editor.reparent([child], parent);
    expect(child.parent).toBe(parent);
    editor.undo();
    expect(snapshot(editor)).toEqual(before);
    editor.redo();
    expect(child.parent).toBe(parent);
    expect(child.transform.position).toEqual([-2, 0.5, 0.5]);
  });

  it('undoes reordering siblings', () => {
    const editor = new Editor();
    const a = editor.createEmpty();
    const b = editor.createEmpty();
    const c = editor.createEmpty();
    editor.reparent([a], null, { object: c, place: 'after' });
    expect(editor.scene.roots).toEqual([b, c, a]);
    editor.undo();
    expect(editor.scene.roots).toEqual([a, b, c]);
    editor.redo();
    expect(editor.scene.roots).toEqual([b, c, a]);
  });

  it('undoes renames', () => {
    const editor = new Editor();
    const object = editor.createEmpty();
    editor.rename(object, 'Player');
    editor.undo();
    expect(object.name).toBe('GameObject');
    editor.redo();
    expect(object.name).toBe('Player');
  });

  it('groups a continuous edit, like a gizmo drag, into one step', () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    editor.history.begin('Move');
    for (let x = 1; x <= 10; x++) cube.transform.setPosition([x, 0, 0]);
    editor.history.end();
    expect(editor.history.undoLabel).toBe('Move');
    editor.undo();
    expect(cube.transform.position).toEqual([0, 0, 0]);
    expect(editor.scene.size).toBe(1);
  });

  it('nests transactions into the outermost one', () => {
    const editor = new Editor();
    editor.history.transact('Build', () => {
      editor.createEmpty();
      editor.createMesh('builtin:cube');
    });
    editor.undo();
    expect(editor.scene.size).toBe(0);
  });

  it('records changes made outside a transaction as one step per task', async () => {
    const editor = new Editor();
    const cube = editor.createMesh('builtin:cube');
    cube.transform.setPosition([1, 0, 0]);
    cube.transform.setPosition([2, 0, 0]);
    await Promise.resolve();
    cube.transform.setPosition([3, 0, 0]);
    editor.undo();
    expect(cube.transform.position).toEqual([2, 0, 0]);
    editor.undo();
    expect(cube.transform.position).toEqual([0, 0, 0]);
  });

  it('clears the redo stack when something new is done', () => {
    const editor = new Editor();
    editor.createEmpty();
    editor.undo();
    expect(editor.history.canRedo).toBe(true);
    editor.createMesh('builtin:cube');
    expect(editor.history.canRedo).toBe(false);
    expect(() => editor.redo()).not.toThrow();
  });

  it('survives long undo/redo sequences with the scene intact', () => {
    const editor = new Editor();
    const states = [snapshot(editor)];
    const a = editor.createMesh('builtin:cube');
    states.push(snapshot(editor));
    const b = editor.createEmpty();
    states.push(snapshot(editor));
    editor.reparent([a], b);
    states.push(snapshot(editor));
    editor.history.transact('Move', () => a.transform.setPosition([4, 5, 6]));
    states.push(snapshot(editor));
    editor.duplicate([b]);
    states.push(snapshot(editor));
    editor.delete([b]);
    states.push(snapshot(editor));

    for (let i = states.length - 2; i >= 0; i--) {
      editor.undo();
      expect(snapshot(editor)).toEqual(states[i]);
    }
    for (let i = 1; i < states.length; i++) {
      editor.redo();
      expect(snapshot(editor)).toEqual(states[i]);
    }
  });

  it('starts empty for a new scene', () => {
    const editor = new Editor();
    editor.createEmpty();
    editor.newScene();
    expect(editor.history.canUndo).toBe(false);
    editor.undo();
    expect(editor.scene.size).toBe(0);
  });
});
