import { describe, expect, it } from 'vitest';
import { CameraComponent } from './components/camera';
import { MeshRendererComponent } from './components/mesh-renderer';
import { ScriptComponent } from './components/script';
import { Editor } from './editor';
import type { GameObject } from './game-object';

/** A parent with two children, the first of which has a child with a camera. */
function buildTree(editor: Editor): { root: GameObject; leaf: GameObject } {
  const root = editor.createEmpty();
  root.setName('Root');
  root.transform.setPosition([1, 2, 3]);
  const mesh = editor.createMesh('builtin:sphere', { parent: root });
  editor.createEmpty({ parent: root }).setName('Second');
  const leaf = editor.createEmpty({ parent: mesh });
  leaf.setName('Leaf');
  leaf.addComponent(new CameraComponent({ fov: 33 }));
  return { root, leaf };
}

describe('copying and pasting objects', () => {
  it('pastes a parent with all of its children and component values', () => {
    const editor = new Editor();
    const { root } = buildTree(editor);
    editor.copyObjects([root]);
    const [copy] = editor.pasteObjects(null);

    expect(copy?.name).toBe('Root (1)');
    expect(copy?.id).not.toBe(root.id);
    expect(copy?.transform.position).toEqual([1, 2, 3]);
    expect(copy?.children.map((c) => c.name)).toEqual(['Sphere', 'Second']);
    const sphere = copy?.children[0];
    expect(sphere?.getComponent(MeshRendererComponent)?.mesh).toBe('builtin:sphere');
    const leaf = sphere?.children[0];
    expect(leaf?.name).toBe('Leaf');
    expect(leaf?.getComponent(CameraComponent)?.fov).toBe(33);
    expect(leaf?.id).not.toBe(root.children[0]?.children[0]?.id);
    expect(editor.scene.size).toBe(8);
    expect(editor.selection).toEqual([copy]);
  });

  it('leaves the original alone and pastes again as often as wanted', () => {
    const editor = new Editor();
    const { root, leaf } = buildTree(editor);
    editor.copyObjects([root]);
    editor.pasteObjects(null);
    editor.pasteObjects(null);
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Root', 'Root (1)', 'Root (2)']);
    expect(leaf.getComponent(CameraComponent)?.fov).toBe(33);
  });

  it('keeps what was copied when the original changes afterwards', () => {
    const editor = new Editor();
    const { root } = buildTree(editor);
    editor.copyObjects([root]);
    root.transform.setPosition([9, 9, 9]);
    const [copy] = editor.pasteObjects(null);
    expect(copy?.transform.position).toEqual([1, 2, 3]);
  });

  it('copies only the top of a selected hierarchy, in scene order', () => {
    const editor = new Editor();
    const { root, leaf } = buildTree(editor);
    const other = editor.createEmpty();
    editor.copyObjects([other, leaf, root]);
    const copies = editor.pasteObjects(null);
    expect(copies.map((c) => c.name)).toEqual(['Root (1)', 'GameObject (1)']);
    expect(copies[0]?.children).toHaveLength(2);
  });

  it('pastes under a parent, or next to the active object', () => {
    const editor = new Editor();
    const { root } = buildTree(editor);
    const target = editor.createEmpty();
    editor.copyObjects([root.children[1]!]);
    const [child] = editor.pasteObjects(target);
    expect(child?.parent).toBe(target);

    editor.select(root.children[0]!);
    const [sibling] = editor.pasteSelection();
    expect(sibling?.parent).toBe(root);
    expect(root.children.map((c) => c.name)).toEqual(['Sphere', 'Second (1)', 'Second']);
  });

  it('pastes into another scene and undoes as one step', () => {
    const editor = new Editor();
    const { root } = buildTree(editor);
    editor.copyObjects([root]);
    editor.newScene();
    editor.pasteObjects(null);
    expect(editor.scene.size).toBe(4);
    editor.undo();
    expect(editor.scene.size).toBe(0);
  });

  it('points copied attributes at the copied objects, but not at others', () => {
    const editor = new Editor();
    const a = editor.createEmpty();
    const b = editor.createEmpty();
    const outside = editor.createEmpty();
    editor.addComponent(
      a,
      new ScriptComponent('follow', { attributes: { target: b.id, other: outside.id } }),
    );
    editor.copyObjects([a, b]);
    const [copyA, copyB] = editor.pasteObjects(null);
    const attributes = copyA?.getComponent(ScriptComponent)?.attributes;
    expect(attributes).toEqual({ target: copyB?.id, other: outside.id });
  });

  it('does nothing without copied objects', () => {
    const editor = new Editor();
    expect(editor.pasteObjects(null)).toEqual([]);
    expect(editor.hasCopiedObjects).toBe(false);
  });
});

describe('copying and pasting components', () => {
  it('pastes values onto the same component of other objects', () => {
    const editor = new Editor();
    const a = editor.createCamera();
    const b = editor.createCamera();
    a.getComponent(CameraComponent)?.setProperties({ fov: 20, far: 50 });
    editor.copyComponent(a.getComponent(CameraComponent)!);
    editor.pasteComponentValues([b.getComponent(CameraComponent)!]);
    expect(b.getComponent(CameraComponent)?.fov).toBe(20);
    expect(b.getComponent(CameraComponent)?.far).toBe(50);
    editor.undo();
    expect(b.getComponent(CameraComponent)?.fov).toBe(60);
  });

  it('pastes transform values', () => {
    const editor = new Editor();
    const a = editor.createEmpty();
    const b = editor.createEmpty();
    a.transform.setPosition([4, 5, 6]);
    a.transform.setScale([2, 2, 2]);
    editor.copyComponent(a.transform);
    editor.pasteComponentValues([b.transform]);
    expect(b.transform.position).toEqual([4, 5, 6]);
    expect(b.transform.scale).toEqual([2, 2, 2]);
  });

  it('pastes values that are the default too', () => {
    const editor = new Editor();
    const source = editor.createCamera().getComponent(CameraComponent)!;
    const target = editor.createCamera().getComponent(CameraComponent)!;
    target.setProperties({ priority: 2, enabled: false });
    editor.copyComponent(source);
    editor.pasteComponentValues([target]);
    expect(target.priority).toBe(0);
    expect(target.enabled).toBe(true);
  });

  it('ignores components of another type when pasting values', () => {
    const editor = new Editor();
    const camera = editor.createCamera();
    const other = editor.createEmpty();
    editor.copyComponent(camera.getComponent(CameraComponent)!);
    editor.pasteComponentValues([other.transform]);
    expect(other.transform.position).toEqual([0, 0, 0]);
  });

  it('pastes as a new component only where the object does not have one', () => {
    const editor = new Editor();
    const camera = editor.createCamera();
    const other = editor.createEmpty();
    camera.getComponent(CameraComponent)?.setProperties({ fov: 25 });
    editor.copyComponent(camera.getComponent(CameraComponent)!);
    expect(editor.canPasteComponentAsNew(camera)).toBe(false);
    expect(editor.canPasteComponentAsNew(other)).toBe(true);

    editor.pasteComponentAsNew([camera, other]);
    expect(other.getComponent(CameraComponent)?.fov).toBe(25);
    expect(other.getComponent(CameraComponent)).not.toBe(camera.getComponent(CameraComponent));
    editor.undo();
    expect(other.getComponent(CameraComponent)).toBeUndefined();
  });

  it('copies script components with their attribute values', () => {
    const editor = new Editor();
    const a = editor.createEmpty();
    const b = editor.createEmpty();
    editor.addComponent(
      a,
      new ScriptComponent('spin', { enabled: false, attributes: { speed: 7 } }),
    );
    editor.copyComponent(a.getComponent(ScriptComponent)!);
    editor.pasteComponentAsNew([b]);
    const pasted = b.getComponent(ScriptComponent);
    expect(pasted?.scriptName).toBe('spin');
    expect(pasted?.enabled).toBe(false);
    expect(pasted?.attributes).toEqual({ speed: 7 });
  });

  it('never pastes a Transform as new', () => {
    const editor = new Editor();
    const a = editor.createEmpty();
    editor.copyComponent(a.transform);
    expect(editor.canPasteComponentAsNew(a)).toBe(false);
  });
});

describe('select all', () => {
  it('selects every object, children included', () => {
    const editor = new Editor();
    const { root, leaf } = buildTree(editor);
    editor.select(null);
    editor.selectAll();
    expect(editor.selection).toHaveLength(4);
    expect(editor.isSelected(root)).toBe(true);
    expect(editor.isSelected(leaf)).toBe(true);
  });
});
