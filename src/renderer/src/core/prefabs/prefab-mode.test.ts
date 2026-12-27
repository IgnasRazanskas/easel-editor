import { beforeEach, describe, expect, it } from 'vitest';
import type { ProjectFile } from '../../../../shared/project';
import { LightComponent } from '../components/light';
import { Editor } from '../editor';
import type { GameObject } from '../game-object';
import type { SceneData } from '../serialization';
import { type Prefab, PrefabError } from './prefab';

let editor: Editor;
/** The prefab files of the project, as the editor wrote them. */
let files: Map<string, string>;

beforeEach(() => {
  files = new Map();
  editor = new Editor();
  editor.library.prefabs.events.on('edited', (prefabs) => {
    for (const prefab of prefabs) {
      const { path, contents } = editor.library.prefabFile(prefab);
      files.set(path, contents);
    }
  });
});

function projectFiles(): ProjectFile[] {
  return [...files].map(([path, contents]) => ({ path, contents }));
}

/** `Lamp` with a child `Bulb` that has a light, made into a prefab, with an instance at x = 5. */
function createLamp(): { prefab: Prefab; lamp: GameObject } {
  const lamp = editor.createEmpty();
  lamp.setName('Lamp');
  lamp.transform.setPosition([5, 0, 0]);
  const bulb = editor.createLight('point', { parent: lamp });
  bulb.setName('Bulb');
  const prefab = editor.prefabs.create(lamp, 'prefabs');
  editor.history.flush();
  return { prefab, lamp };
}

const child = (object: GameObject, name: string): GameObject => {
  const found = [...object.walk()].find((o) => o.name === name);
  if (!found) throw new Error(`${object.name} has no ${name}`);
  return found;
};
const intensityOf = (object: GameObject): unknown =>
  object.getComponent(LightComponent)?.getProperty('intensity');
const setIntensity = (object: GameObject, value: number): void =>
  editor.history.transact('Intensity', () =>
    object.getComponent(LightComponent)!.setProperties({ intensity: value }),
  );
const names = (object: GameObject): string[] => [...object.walk()].map((o) => o.name);
const savedObjects = (prefab: Prefab): string[] => {
  const contents = files.get(prefab.path);
  const data = JSON.parse(contents ?? '{}') as { objects?: { name: string }[] };
  return (data.objects ?? []).map((o) => o.name);
};

it('can open the prefabs of a downloaded version of a package, but not change them', () => {
  const { prefab, lamp } = createLamp();
  const folder = '__packages/lamps/assets';
  const path = `${folder}/Lamp.prefab.json`;
  const file = { path, contents: files.get(prefab.path)! };
  const version = { name: 'lamps', folder: 'C:/lamps', linked: true, available: true };
  const packages = [{ ...version, url: 'https://github.com/ada/lamps' }];
  editor.library.setContents({ scripts: [], assets: [], packages });
  editor.prefabs.load([file]);
  setIntensity(child(lamp, 'Bulb'), 3);
  files.clear();
  expect(() => editor.prefabs.apply(lamp)).toThrow(/downloaded version/);
  expect(() => editor.prefabs.create(editor.createEmpty(), folder)).toThrow(/downloaded version/);
  editor.openPrefab(editor.library.prefabs.find(prefab.id)!);
  editor.focus!.root.setName('Changed');
  expect(() => editor.prefabs.saveOpen()).toThrow(/Edit a Copy/);
  expect(files.size).toBe(0);
});

describe('opening a prefab', () => {
  it('shows its objects with the values of the prefab, not those of the instance', () => {
    const { prefab, lamp } = createLamp();
    setIntensity(child(lamp, 'Bulb'), 3);
    const scene = editor.scene;

    editor.openPrefab(prefab, lamp);

    expect(editor.scene).not.toBe(scene);
    expect(editor.documentScene).toBe(scene);
    expect(editor.scene.roots.map((o) => o.name)).toEqual(['Lamp']);
    const { root } = editor.focus!;
    expect(root.id).toBe(prefab.id);
    expect(intensityOf(child(root, 'Bulb'))).toBe(1);
    expect(root.transform.position).toEqual([0, 0, 0]);
    expect(editor.selection).toEqual([root]);
  });

  it('remembers the instance it came from, around which the scene can be shown', () => {
    const { prefab, lamp } = createLamp();
    editor.openPrefab(prefab, lamp);
    expect(editor.focus).toMatchObject({ prefab: prefab.id, instance: lamp, showsScene: true });

    editor.setShowsScene(false);
    expect(editor.focus?.showsScene).toBe(false);
    editor.closePrefab();
    // The choice is kept for the next time.
    editor.openPrefab(prefab, lamp);
    expect(editor.focus?.showsScene).toBe(false);
  });

  it('opened on its own, has no scene around it', () => {
    const { prefab } = createLamp();
    editor.openPrefab(prefab);
    editor.setShowsScene(true);
    expect(editor.focus).toMatchObject({ instance: null, showsScene: false });
  });

  it('shows the scene again as it was left, with its selection', () => {
    const { prefab, lamp } = createLamp();
    const scene = editor.scene;
    editor.select(lamp);
    editor.setHidden([lamp], true);

    editor.openPrefab(prefab, lamp);
    expect(editor.isHidden(editor.focus!.root)).toBe(false);
    // The scene keeps its own hidden objects, for the scene view to draw it around the prefab.
    expect(editor.isHiddenInView(child(lamp, 'Bulb'))).toBe(true);
    editor.closePrefab();

    expect(editor.focus).toBeNull();
    expect(editor.scene).toBe(scene);
    expect(editor.selection).toEqual([lamp]);
    expect(editor.isHidden(lamp)).toBe(true);
  });

  it('goes back one prefab at a time, the way it came', () => {
    const { prefab, lamp } = createLamp();
    const crate = editor.createMesh('builtin:cube');
    const other = editor.prefabs.create(crate, 'prefabs');
    const scene = editor.scene;
    editor.openPrefab(prefab, lamp);
    editor.openPrefab(other);
    expect(editor.focus).toMatchObject({ prefab: other.id, previous: prefab.id });
    editor.closePrefab();
    expect(editor.focus).toMatchObject({ prefab: prefab.id, instance: lamp, previous: null });
    expect(editor.selection).toEqual([editor.focus!.root]);
    editor.closePrefab();
    expect(editor.focus).toBeNull();
    expect(editor.scene).toBe(scene);
  });

  it('leaves all prefabs at once for another scene', () => {
    const { prefab } = createLamp();
    const other = editor.prefabs.create(editor.createEmpty(), 'prefabs');
    editor.openPrefab(prefab);
    editor.openPrefab(other);
    editor.newScene();
    expect(editor.focus).toBeNull();
  });

  it('skips a deleted prefab on the way back', () => {
    const { prefab } = createLamp();
    const other = editor.prefabs.create(editor.createEmpty(), 'prefabs');
    editor.openPrefab(prefab);
    editor.openPrefab(other);
    files.delete(prefab.path);
    editor.prefabs.load(projectFiles());
    expect(editor.focus).toMatchObject({ prefab: other.id, previous: null });
    editor.closePrefab();
    expect(editor.focus).toBeNull();
  });
});

describe('editing in prefab mode', () => {
  it('keeps the root as the only object at the top', () => {
    const { prefab } = createLamp();
    editor.openPrefab(prefab);
    const { root } = editor.focus!;

    const added = editor.createEmpty();
    expect(added.parent).toBe(root);
    const cube = editor.createMesh('builtin:cube', { worldPosition: [1, 2, 3] });
    expect(cube.parent).toBe(root);
    expect(cube.transform.position).toEqual([1, 2, 3]);
    editor.reparent([cube], null);
    expect(cube.parent).toBe(root);

    editor.delete([root]);
    editor.duplicate([root]);
    editor.reparent([root], cube);
    editor.rename(root, 'Other');
    expect(editor.scene.roots).toEqual([root]);
    expect(root.name).toBe('Lamp');
  });

  it('pastes copies below the root', () => {
    const { prefab } = createLamp();
    editor.openPrefab(prefab);
    const { root } = editor.focus!;
    editor.select(root);
    editor.copySelection();
    const [copy] = editor.pasteSelection();
    expect(copy?.parent).toBe(root);
    expect(editor.scene.roots).toEqual([root]);
  });

  it('undoes only what was done in prefab mode, and the scene goes on from where it was', () => {
    const { prefab, lamp } = createLamp();
    editor.history.transact('Move', () => lamp.transform.setPosition([7, 0, 0]));

    editor.openPrefab(prefab, lamp);
    const bulb = child(editor.focus!.root, 'Bulb');
    setIntensity(bulb, 4);
    editor.undo();
    expect(intensityOf(bulb)).toBe(1);
    editor.undo(); // nothing more in prefab mode
    expect(lamp.transform.position).toEqual([7, 0, 0]);
    editor.redo();
    expect(intensityOf(bulb)).toBe(4);

    editor.closePrefab();
    editor.undo();
    expect(lamp.transform.position).toEqual([5, 0, 0]);
  });

  it('tells apart changes to the prefab and to the scene', () => {
    const { prefab, lamp } = createLamp();
    editor.markSaved('C:/game/public/Level.scene.json');
    editor.openPrefab(prefab, lamp);
    expect(editor.focus?.dirty).toBe(false);

    setIntensity(child(editor.focus!.root, 'Bulb'), 4);
    expect(editor.focus?.dirty).toBe(true);
    expect(editor.document.dirty).toBe(false);
    editor.undo();
    expect(editor.focus?.dirty).toBe(false);
  });

  it('cannot put the prefab inside itself', () => {
    const { prefab } = createLamp();
    editor.openPrefab(prefab);
    expect(() => editor.prefabs.instantiate(prefab)).toThrow(PrefabError);
    expect(names(editor.focus!.root)).toEqual(['Lamp', 'Bulb']);
  });

  it('does not write into other prefabs before it is saved', () => {
    const { prefab } = createLamp();
    const crate = editor.createMesh('builtin:cube');
    const inner = editor.prefabs.create(crate, 'prefabs');
    editor.openPrefab(prefab);
    const instance = editor.prefabs.instantiate(inner);
    instance.transform.setScale([2, 2, 2]);
    expect(() => editor.prefabs.apply(instance)).toThrow(PrefabError);
    expect(() => editor.prefabs.create(editor.focus!.root, 'prefabs')).toThrow(PrefabError);
  });

  it('plays and saves the scene without the changes to the prefab', () => {
    const { prefab, lamp } = createLamp();
    editor.openPrefab(prefab, lamp);
    editor.createEmpty().setName('Shade');
    const scene = JSON.parse(editor.serialize()) as SceneData;
    expect(scene.objects.map((o) => o.name)).toEqual(['Lamp', 'Bulb']);
  });
});

describe('saving in prefab mode', () => {
  it('writes the prefab and brings its instances in the scene up to date', () => {
    const { prefab, lamp } = createLamp();
    setIntensity(child(lamp, 'Bulb'), 3);
    const other = editor.prefabs.instantiate(prefab);
    editor.markSaved('C:/game/public/Level.scene.json');

    editor.openPrefab(prefab, lamp);
    const { root } = editor.focus!;
    setIntensity(child(root, 'Bulb'), 2);
    editor.createEmpty({ parent: root }).setName('Shade');
    editor.prefabs.saveOpen();

    expect(editor.focus?.dirty).toBe(false);
    expect(savedObjects(prefab)).toEqual(['Lamp', 'Bulb', 'Shade']);
    expect(names(other).slice(1)).toEqual(['Bulb', 'Shade']);
    expect(intensityOf(child(other, 'Bulb'))).toBe(2);
    // An override of the instance stays.
    expect(intensityOf(child(lamp, 'Bulb'))).toBe(3);
    expect(names(lamp)).toEqual(['Lamp', 'Bulb', 'Shade']);
    // The scene file has copies of the prefab, which are out of date now.
    expect(editor.document.dirty).toBe(true);
  });

  it('is not undone by undo in the scene, which goes on with what was done before', () => {
    const { prefab, lamp } = createLamp();
    editor.history.transact('Move', () => lamp.transform.setPosition([7, 0, 0]));

    editor.openPrefab(prefab, lamp);
    editor.createEmpty().setName('Shade');
    editor.prefabs.saveOpen();
    editor.closePrefab();

    editor.undo();
    expect(lamp.transform.position).toEqual([5, 0, 0]);
    expect(names(lamp)).toEqual(['Lamp', 'Bulb', 'Shade']);
    expect(editor.prefabs.overridesOf(lamp)).toEqual([]);
  });

  it('keeps the root at the origin of the prefab', () => {
    const { prefab } = createLamp();
    editor.openPrefab(prefab);
    editor.focus!.root.transform.setPosition([3, 0, 0]);
    const saved = editor.prefabs.saveOpen();
    expect(saved.objects[0]?.components[0]?.['position']).toEqual([0, 0, 0]);
  });

  it('is not needed for leaving: the changes are dropped then', () => {
    const { prefab, lamp } = createLamp();
    editor.openPrefab(prefab, lamp);
    editor.createEmpty().setName('Shade');
    editor.closePrefab();
    expect(names(lamp)).toEqual(['Lamp', 'Bulb']);
    expect(editor.library.prefabs.find(prefab.id)?.objects.map((o) => o.name)).toEqual([
      'Lamp',
      'Bulb',
    ]);
  });
});

describe('prefab files in prefab mode', () => {
  it('leave prefab mode when the open prefab is deleted', () => {
    const { prefab } = createLamp();
    editor.openPrefab(prefab);
    files.delete(prefab.path);
    const problems = editor.prefabs.load(projectFiles());
    expect(editor.focus).toBeNull();
    expect(problems).toEqual(['Lamp was deleted, so its changes in prefab mode were dropped.']);
  });

  it('bring the open prefab up to date, with the changes that are not saved', () => {
    const { prefab, lamp } = createLamp();
    /** Adds an object to the file, as another program would. */
    const addToFile = (name: string): void => {
      const data = JSON.parse(files.get(prefab.path)!) as SceneData;
      const components = [{ type: 'transform' }];
      data.objects.push({ id: name, name, parent: prefab.id, components });
      files.set(prefab.path, JSON.stringify(data));
      expect(editor.prefabs.load(projectFiles())).toEqual([]);
    };
    editor.openPrefab(prefab, lamp);
    editor.select(child(editor.focus!.root, 'Bulb'));
    addToFile('Shade');
    expect(names(editor.focus!.root)).toEqual(['Lamp', 'Bulb', 'Shade']);
    expect(editor.focus).toMatchObject({ dirty: false, instance: lamp, showsScene: true });
    expect(editor.selection.map((o) => o.name)).toEqual(['Bulb']);

    setIntensity(child(editor.focus!.root, 'Bulb'), 4);
    addToFile('Cable');
    const { root, dirty } = editor.focus!;
    expect(names(root)).toEqual(['Lamp', 'Bulb', 'Shade', 'Cable']);
    expect(intensityOf(child(root, 'Bulb'))).toBe(4);
    expect(dirty).toBe(true);
    editor.prefabs.saveOpen();
    expect(savedObjects(prefab)).toEqual(['Lamp', 'Bulb', 'Shade', 'Cable']);
    expect(intensityOf(child(lamp, 'Bulb'))).toBe(4);

    // Nothing new, so its undo history stays.
    editor.prefabs.load(projectFiles());
    expect(editor.focus!.root).toBe(root);
  });

  it('keep the open prefab when it was moved', () => {
    const { prefab } = createLamp();
    editor.openPrefab(prefab);
    const contents = files.get(prefab.path)!;
    files.delete(prefab.path);
    files.set('props/Lamp.prefab.json', contents);
    expect(editor.prefabs.load(projectFiles())).toEqual([]);
    expect(editor.focus?.prefab).toBe(prefab.id);
    editor.prefabs.saveOpen();
    expect(editor.library.prefabs.find(prefab.id)?.path).toBe('props/Lamp.prefab.json');
  });
});
