import { describe, expect, it } from 'vitest';
import { withoutLooks, type SceneIcon } from '../../../shared/object-looks';
import type { ProjectFile } from '../../../shared/project';
import { Editor } from './editor';
import type { GameObject } from './game-object';
import { createObjects, updateObjects } from './scene-edits';
import { deserializeScene } from './serialization';

const flag: SceneIcon = { icon: 'flag', color: 'red' };
const label: SceneIcon = { icon: 'label', color: 'blue' };

/** What a file says about an object. */
const saved = (text: string, { id }: GameObject): Record<string, unknown> =>
  (JSON.parse(text) as { objects: Record<string, unknown>[] }).objects.find((o) => o.id === id)!;

describe('scene icons', () => {
  it('are set on several objects as one undo step', () => {
    const editor = new Editor();
    const [a, b] = [editor.createEmpty(), editor.createEmpty()];
    editor.setSceneIcon([a, b], flag);
    editor.setSceneIcon([a, b], { ...flag }); // changes nothing
    editor.setSceneIcon([b], null);
    expect([a.sceneIcon, b.sceneIcon]).toEqual([flag, null]);
    editor.undo();
    expect(b.sceneIcon).toEqual(flag);
    editor.undo();
    expect([a.sceneIcon, b.sceneIcon]).toEqual([null, null]);
    editor.redo();
    expect([a.sceneIcon, b.sceneIcon]).toEqual([flag, flag]);
  });

  it('are saved with their object, and copied with it', () => {
    const editor = new Editor();
    const [a, b] = [editor.createEmpty(), editor.createEmpty()];
    editor.setSceneIcon([a], label);
    expect(saved(editor.serialize(), a)['sceneIcon']).toEqual(label);
    expect(saved(editor.serialize(), b)).not.toHaveProperty('sceneIcon');
    expect(deserializeScene(editor.serialize()).findById(a.id)!.sceneIcon).toEqual(label);
    editor.select(a);
    editor.duplicateSelection();
    expect(editor.activeObject).not.toBe(a);
    expect(editor.activeObject!.sceneIcon).toEqual(label);
  });

  it('do not keep a scene from opening when they are not known', () => {
    for (const sceneIcon of [{ icon: 'rocket', color: 'red' }, { icon: 'flag' }, 'flag', null]) {
      const object = { id: 'a', name: 'A', parent: null, components: [], sceneIcon };
      const scene = deserializeScene({ format: 'easel-scene', version: 1, objects: [object] });
      expect(scene.findById('a')!.sceneIcon).toBeNull();
    }
  });

  it('come from the prefab, unless an instance overrides them', () => {
    const editor = new Editor();
    const files: ProjectFile[] = [];
    editor.library.prefabs.events.on('edited', (prefabs) => {
      for (const prefab of prefabs) files.push(editor.library.prefabFile(prefab));
    });
    const a = editor.createEmpty();
    editor.setSceneIcon([a], flag);
    const prefab = editor.prefabs.create(a, 'prefabs');
    const b = editor.prefabs.instantiate(prefab);
    expect(b.sceneIcon).toEqual(flag);
    expect(editor.prefabs.overridesOf(b)).toEqual([]);

    b.setSceneIcon(label);
    expect(editor.prefabs.overridesOf(b)).toEqual([{ kind: 'sceneIcon', object: b }]);
    editor.prefabs.apply(b);
    expect(a.sceneIcon).toEqual(label);
    expect(files.at(-1)!.contents).toContain('"label"');
    a.setSceneIcon(null);
    editor.prefabs.revert(a);
    expect(a.sceneIcon).toEqual(label);
  });

  it('can be given in edits from JSON, which say what is possible', () => {
    const editor = new Editor();
    const [object] = createObjects(editor, [{ name: 'Start', sceneIcon: flag }], null, []);
    expect(object!.sceneIcon).toEqual(flag);
    updateObjects(editor, [{ id: object!.id, sceneIcon: null }], []);
    expect(object!.sceneIcon).toBeNull();
    const wrong = [{ id: object!.id, sceneIcon: { icon: 'rocket', color: 'red' } }];
    expect(() => updateObjects(editor, wrong, [])).toThrow(/Icons: label, circle/);
  });
});

describe('hierarchy colors', () => {
  it('are saved with their object, as one undo step', () => {
    const editor = new Editor();
    const [a, b] = [editor.createEmpty(), editor.createEmpty()];
    editor.setHierarchyColor([a, b], 'red');
    editor.setHierarchyColor([b], null);
    expect(saved(editor.serialize(), a)['hierarchyColor']).toBe('red');
    expect(saved(editor.serialize(), b)).not.toHaveProperty('hierarchyColor');
    expect(deserializeScene(editor.serialize()).findById(a.id)!.hierarchyColor).toBe('red');
    editor.undo();
    expect(b.hierarchyColor).toBe('red');
    editor.undo();
    expect([a.hierarchyColor, b.hierarchyColor]).toEqual([null, null]);
    editor.redo();
    expect([a.hierarchyColor, b.hierarchyColor]).toEqual(['red', 'red']);
  });

  it('do not keep a scene from opening when they are not known', () => {
    for (const hierarchyColor of ['pink', '#ff0000', 'toString', 1, null]) {
      const object = { id: 'a', name: 'A', parent: null, components: [], hierarchyColor };
      const scene = deserializeScene({ format: 'easel-scene', version: 1, objects: [object] });
      expect(scene.findById('a')!.hierarchyColor).toBeNull();
    }
  });

  it('come along with a prefab, and are up to each instance from then on', () => {
    const editor = new Editor();
    const a = editor.createEmpty();
    editor.setHierarchyColor([a], 'red');
    const prefab = editor.prefabs.create(a, 'prefabs');
    const b = editor.prefabs.instantiate(prefab);
    expect(b.hierarchyColor).toBe('red');
    editor.setHierarchyColor([b], 'blue');
    expect(editor.prefabs.overridesOf(b)).toEqual([]);

    // Neither what is done to the prefab nor taking back overrides touches the color.
    b.setTags(['enemy']);
    editor.prefabs.apply(b);
    expect(a.tags).toEqual(['enemy']);
    b.setTags([]);
    editor.prefabs.revert(b);
    expect([a.hierarchyColor, b.hierarchyColor]).toEqual(['red', 'blue']);
  });

  it('can be given in edits from JSON, which say what is possible', () => {
    const editor = new Editor();
    const [object] = createObjects(editor, [{ name: 'A', hierarchyColor: 'teal' }], null, []);
    expect(object!.hierarchyColor).toBe('teal');
    updateObjects(editor, [{ id: object!.id, hierarchyColor: null }], []);
    expect(object!.hierarchyColor).toBeNull();
    const wrong = [{ id: object!.id, hierarchyColor: 'pink' }];
    expect(() => updateObjects(editor, wrong, [])).toThrow(/one of: red, orange/);
  });
});

describe('withoutLooks', () => {
  it('takes the looks of objects out, and nothing else', () => {
    const object = (more: object): object => ({
      id: 'a',
      name: 'sceneIcon',
      parent: null,
      ...more,
      components: [{ type: 'script:x', enabled: true, attributes: { sceneIcon: 'mine' } }],
    });
    const file = (more: object): string =>
      `${JSON.stringify({ format: 'easel-scene', version: 1, objects: [object(more)] }, null, 2)}\n`;
    const prefab = (overrides: string[]) => ({ prefab: { id: 'p', object: 'p', overrides } });
    expect(withoutLooks(file({ sceneIcon: flag, ...prefab(['sceneIcon', 'tags']) }))).toBe(
      file(prefab(['tags'])),
    );
    expect(withoutLooks(file({ hierarchyColor: 'red' }))).toBe(file({}));
    expect(withoutLooks(file({}))).toBe(file({}));
  });

  it('leaves other texts as they are', () => {
    for (const text of ['{ "sceneIcon": 1 }', '{ "sceneIcon"', '["sceneIcon"]', '']) {
      expect(withoutLooks(text)).toBe(text);
    }
  });
});
