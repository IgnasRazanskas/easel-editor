import { beforeEach, describe, expect, it } from 'vitest';
import type { ProjectFile } from '../../../../shared/project';
import { CameraComponent } from '../components/camera';
import { MeshRendererComponent } from '../components/mesh-renderer';
import { ScriptComponent } from '../components/script';
import { Editor } from '../editor';
import type { GameObject } from '../game-object';
import type { GameObjectData, SceneData } from '../serialization';
import { refreshSceneFile } from './instances';
import { instanceRoot, isInstanceRoot, overrideKey, type Override } from './overrides';
import { type Prefab, PrefabError } from './prefab';

let editor: Editor;
/** The prefab files of the project, as the editor wrote them. */
let files: Map<string, string>;

beforeEach(() => {
  files = new Map();
  editor = createEditor();
});

/** An editor for the project in `files`. */
function createEditor(): Editor {
  const created = new Editor();
  created.library.prefabs.events.on('edited', (prefabs) => {
    for (const prefab of prefabs) {
      const { path, contents } = created.library.prefabFile(prefab);
      files.set(path, contents);
    }
  });
  expect(created.prefabs.load(projectFiles())).toEqual([]);
  return created;
}

function projectFiles(): ProjectFile[] {
  return [...files].map(([path, contents]) => ({ path, contents }));
}

/** `Enemy` with the children `Body` and `Gun`. The gun's script refers to the body. */
function createEnemy(): GameObject {
  const enemy = editor.createEmpty();
  enemy.setName('Enemy');
  enemy.transform.setPosition([5, 0, 0]);
  const body = editor.createMesh('builtin:cube', { parent: enemy });
  body.setName('Body');
  const gun = editor.createMesh('builtin:cylinder', { parent: enemy });
  gun.setName('Gun');
  gun.addComponent(new ScriptComponent('aim', { attributes: { speed: 1, owner: body.id } }));
  return enemy;
}

/** A prefab made from {@link createEnemy}, and two instances of it. */
function createEnemyPrefab(): { prefab: Prefab; a: GameObject; b: GameObject } {
  const a = createEnemy();
  const prefab = editor.prefabs.create(a, 'prefabs');
  return { prefab, a, b: editor.prefabs.instantiate(prefab) };
}

const child = (object: GameObject, name: string): GameObject => {
  const found = [...object.walk()].find((o) => o.name === name);
  if (!found) throw new Error(`${object.name} has no ${name}`);
  return found;
};
const meshOf = (object: GameObject): string | undefined =>
  object.getComponent(MeshRendererComponent)?.mesh;
const setMesh = (object: GameObject, mesh: string): void =>
  object.getComponent(MeshRendererComponent)!.setMesh(mesh);
const scriptOf = (object: GameObject): ScriptComponent => object.getComponent(ScriptComponent)!;
const names = (object: GameObject): string[] => [...object.walk()].map((o) => o.name);
const current = (prefab: Prefab): Prefab => editor.library.prefabs.find(prefab.id)!;

/** Overrides as text, e.g. `Gun camera.fov` and `+Hat`. */
function overridesOf(object: GameObject): string[] {
  const describe = (o: Override): string => {
    if (o.kind === 'object-added') return `+${o.object.name}`;
    if (o.kind === 'object-removed') return `-${o.name}`;
    return `${o.object.name} ${overrideKey(o)}`;
  };
  return editor.prefabs.overridesOf(object).map(describe);
}

describe('creating prefabs', () => {
  it('saves the object with its children and turns it into an instance', () => {
    const { prefab, a } = createEnemyPrefab();
    expect(prefab.path).toBe('prefabs/Enemy.prefab.json');
    expect(prefab.name).toBe('Enemy');
    expect(prefab.base).toBeNull();
    expect(prefab.objects.map((o) => o.name)).toEqual(['Enemy', 'Body', 'Gun']);
    expect(prefab.objects[0]?.components[0]?.['position']).toEqual([0, 0, 0]);
    expect(files.has('prefabs/Enemy.prefab.json')).toBe(true);

    expect(a.transform.position).toEqual([5, 0, 0]);
    expect(editor.prefabs.prefabOf(a)).toBe(prefab);
    expect(editor.prefabs.prefabOf(child(a, 'Gun'))).toBe(prefab);
    expect(overridesOf(a)).toEqual([]);
  });

  it('gives every prefab a file of its own', () => {
    const first = editor.createEmpty();
    const second = editor.createEmpty();
    first.setName('Wall');
    second.setName('wall');
    expect(editor.prefabs.create(first, '').path).toBe('Wall.prefab.json');
    expect(editor.prefabs.create(second, '').path).toBe('wall 1.prefab.json');
    const odd = editor.createEmpty();
    odd.setName('a/b: "c".');
    expect(editor.prefabs.create(odd, 'x').path).toBe('x/a_b_ _c_.prefab.json');
  });

  it('places instances with references to their own objects', () => {
    const { prefab } = createEnemyPrefab();
    const parent = editor.createEmpty();
    parent.transform.setPosition([10, 0, 0]);
    const enemy = editor.prefabs.instantiate(prefab, { parent, worldPosition: [1, 2, 3] });
    expect(enemy.transform.position).toEqual([-9, 2, 3]);
    expect(names(enemy)).toEqual(['Enemy', 'Body', 'Gun']);
    const owner = scriptOf(child(enemy, 'Gun')).attributes['owner'];
    expect(owner).toBe(child(enemy, 'Body').id);
    expect(overridesOf(enemy)).toEqual([]);
    expect(editor.selection).toEqual([enemy]);
  });

  it('leaves references to objects outside of the prefab to the instance', () => {
    const target = editor.createEmpty();
    const enemy = createEnemy();
    scriptOf(child(enemy, 'Gun')).setAttribute('target', target.id);
    const prefab = editor.prefabs.create(enemy, '');
    const inPrefab = prefab.objects[2]?.components.at(-1)?.['attributes'];
    expect(inPrefab).toMatchObject({ target: null, owner: prefab.objects[1]?.id });
    expect(scriptOf(child(enemy, 'Gun')).attributes['target']).toBe(target.id);
    expect(overridesOf(enemy)).toEqual(['Gun script:aim.attributes.target']);
  });

  it('undoes the connection but keeps the prefab', () => {
    const { prefab, a } = createEnemyPrefab();
    editor.undo();
    editor.undo();
    expect(a.prefabLink).toBeNull();
    expect(current(prefab)).toBe(prefab);
    editor.redo();
    expect(isInstanceRoot(a)).toBe(true);
  });

  it('copies part of an instance without taking it out of the instance', () => {
    const { a, prefab } = createEnemyPrefab();
    const gun = child(a, 'Gun');
    const gunPrefab = editor.prefabs.create(gun, '');
    expect(gunPrefab.objects.map((o) => o.name)).toEqual(['Gun']);
    expect(gunPrefab.base).toBeNull();
    expect(gun.prefabLink?.prefab).toBe(prefab.id);
  });
});

describe('overrides', () => {
  it('finds everything that differs from the prefab, but not where the instance is', () => {
    const { a, b } = createEnemyPrefab();
    b.transform.set({ position: [1, 1, 1], rotation: [0, 90, 0], scale: [2, 2, 2] });
    b.setName('Boss');
    setMesh(child(b, 'Body'), 'builtin:sphere');
    scriptOf(child(b, 'Gun')).setAttribute('speed', 9);
    child(b, 'Gun').setName('Cannon');
    b.addComponent(new CameraComponent());
    const body = child(b, 'Body');
    body.removeComponent(body.getComponent(MeshRendererComponent)!);
    editor.createEmpty({ parent: body }).setName('Hat');
    expect(overridesOf(b)).toEqual([
      'Boss transform.scale',
      'Boss camera',
      'Body mesh-renderer',
      '+Hat',
      'Cannon name',
      'Cannon script:aim.attributes.speed',
    ]);
    expect(editor.prefabs.overriddenKeys(b)).toEqual(new Set(['transform.scale', 'camera']));
    expect(overridesOf(a)).toEqual([]);
    editor.delete([child(b, 'Cannon')]);
    expect(overridesOf(b)).toContain('-Gun');
  });

  it('counts what is switched off as an override, but not the root being off', () => {
    const { a, b } = createEnemyPrefab();
    b.setEnabled(false);
    expect(overridesOf(b)).toEqual([]);
    child(b, 'Gun').setEnabled(false);
    child(b, 'Body').getComponent(MeshRendererComponent)!.setProperties({ enabled: false });
    expect(overridesOf(b)).toEqual(['Body mesh-renderer.enabled', 'Gun enabled']);

    const [, gun] = editor.prefabs.overridesOf(b);
    editor.prefabs.apply(b, [gun!]);
    expect(child(a, 'Gun').enabled).toBe(false);
    expect(a.enabled).toBe(true);
    expect(overridesOf(b)).toEqual(['Body mesh-renderer.enabled']);

    editor.prefabs.revert(b);
    expect(child(b, 'Body').getComponent(MeshRendererComponent)!.enabled).toBe(true);
    expect(overridesOf(b)).toEqual([]);
  });

  it('counts tags as an override, which can be applied to the prefab', () => {
    const { a, b } = createEnemyPrefab();
    b.setTags(['enemy']);
    expect(overridesOf(b)).toEqual(['Enemy (1) tags']);
    editor.prefabs.apply(b);
    expect(a.tags).toEqual(['enemy']);
    expect(overridesOf(b)).toEqual([]);
    a.setTags([]);
    editor.prefabs.revert(a);
    expect(a.tags).toEqual(['enemy']);
  });

  it('counts being static as an override, also on the root, which can be applied', () => {
    const { a, b } = createEnemyPrefab();
    b.setStatic(true);
    child(b, 'Gun').setStatic(false);
    expect(overridesOf(b)).toEqual(['Enemy (1) static', 'Gun static']);
    editor.prefabs.apply(b);
    expect([a.static, child(a, 'Gun').static]).toEqual([true, false]);
    expect(overridesOf(b)).toEqual([]);
    a.setStatic(null);
    editor.prefabs.revert(a);
    expect(a.static).toBe(true);
  });

  it('follows a field that gets its default back, which files leave out', () => {
    const { prefab, a, b } = createEnemyPrefab();
    const cameraOf = (object: GameObject) => object.getComponent(CameraComponent);
    a.addComponent(new CameraComponent({ priority: 3 }));
    editor.prefabs.apply(a);
    expect(cameraOf(b)?.priority).toBe(3);

    cameraOf(a)?.setProperties({ priority: 0 });
    expect(overridesOf(a)).toEqual(['Enemy camera.priority']);
    editor.prefabs.apply(a);
    expect(current(prefab).objects[0]?.components.at(-1)).not.toHaveProperty('priority');
    expect(cameraOf(b)?.priority).toBe(0);
    expect(overridesOf(b)).toEqual([]);

    cameraOf(b)?.setProperties({ priority: 5 });
    editor.prefabs.revert(b);
    expect(cameraOf(b)?.priority).toBe(0);
  });

  it('applies to the prefab and so to its other instances, unless they override it', () => {
    const { prefab, a, b } = createEnemyPrefab();
    const c = editor.prefabs.instantiate(prefab);
    scriptOf(child(c, 'Gun')).setAttribute('speed', 50);
    a.transform.setScale([3, 3, 3]);
    scriptOf(child(a, 'Gun')).setAttribute('speed', 7);
    const hat = editor.createMesh('builtin:cone', { parent: child(a, 'Body') });
    hat.setName('Hat');
    scriptOf(child(a, 'Gun')).setAttribute('owner', hat.id);

    editor.prefabs.apply(a);
    expect(overridesOf(a)).toEqual([]);
    expect(current(prefab).objects.map((o) => o.name)).toEqual(['Enemy', 'Body', 'Hat', 'Gun']);
    expect(names(b)).toEqual(['Enemy (1)', 'Body', 'Hat', 'Gun']);
    expect(b.transform.scale).toEqual([3, 3, 3]);
    expect(b.transform.position).toEqual([0, 0, 0]);
    expect(scriptOf(child(b, 'Gun')).attributes).toEqual({
      speed: 7,
      owner: child(b, 'Hat').id,
    });
    expect(scriptOf(child(c, 'Gun')).attributes['speed']).toBe(50);
    expect(overridesOf(c)).toEqual(['Gun script:aim.attributes.speed']);
  });

  it('undoes and redoes applying in the scene, the prefab and its file', () => {
    const { prefab, a, b } = createEnemyPrefab();
    editor.history.transact('Edit', () => {
      setMesh(child(a, 'Body'), 'builtin:torus');
      editor.delete([child(a, 'Gun')]);
    });
    const before = { scene: editor.serialize(), file: files.get(prefab.path) };
    editor.prefabs.apply(a);
    const after = { scene: editor.serialize(), file: files.get(prefab.path) };
    expect(names(b)).toEqual(['Enemy (1)', 'Body']);

    editor.undo();
    expect({ scene: editor.serialize(), file: files.get(prefab.path) }).toEqual(before);
    expect(overridesOf(a)).toEqual(['Body mesh-renderer.mesh', '-Gun']);
    editor.redo();
    expect({ scene: editor.serialize(), file: files.get(prefab.path) }).toEqual(after);
  });

  it('applies and reverts single overrides', () => {
    const { a, b } = createEnemyPrefab();
    setMesh(child(a, 'Body'), 'builtin:sphere');
    setMesh(child(a, 'Gun'), 'builtin:cone');
    const [body, gun] = editor.prefabs.overridesOf(a);
    editor.prefabs.apply(a, [body!]);
    expect(meshOf(child(b, 'Body'))).toBe('builtin:sphere');
    expect(meshOf(child(b, 'Gun'))).toBe('builtin:cylinder');
    expect(overridesOf(a)).toEqual(['Gun mesh-renderer.mesh']);
    editor.prefabs.revert(a, [gun!]);
    expect(meshOf(child(a, 'Gun'))).toBe('builtin:cylinder');
    expect(overridesOf(a)).toEqual([]);
  });

  it('reverts everything, bringing back what was removed', () => {
    const { a } = createEnemyPrefab();
    a.transform.setScale([2, 2, 2]);
    a.addComponent(new CameraComponent());
    const body = child(a, 'Body');
    body.removeComponent(body.getComponent(MeshRendererComponent)!);
    editor.createEmpty({ parent: a });
    editor.delete([child(a, 'Gun')]);
    editor.history.flush();

    editor.prefabs.revert(a);
    expect(overridesOf(a)).toEqual([]);
    expect(names(a)).toEqual(['Enemy', 'Body', 'Gun']);
    expect(a.components.map((c) => c.type)).toEqual(['transform']);
    expect(meshOf(body)).toBe('builtin:cube');
    expect(scriptOf(child(a, 'Gun')).attributes['owner']).toBe(body.id);
    expect(a.transform.position).toEqual([5, 0, 0]);
    editor.undo();
    expect(names(a)).toEqual(['Enemy', 'Body', 'GameObject']);
  });
});

describe('replacing a prefab', () => {
  it('updates other instances, recognising objects by their names', () => {
    const { prefab, b } = createEnemyPrefab();
    scriptOf(child(b, 'Gun')).setAttribute('speed', 3);
    const body = child(b, 'Body');

    const tank = editor.createMesh('builtin:cube');
    tank.setName('Tank');
    editor.createMesh('builtin:capsule', { parent: tank }).setName('Body');
    editor.createEmpty({ parent: tank }).setName('Radar');
    editor.prefabs.replace(prefab, tank);

    expect(current(prefab).name).toBe('Enemy');
    expect(overridesOf(tank)).toEqual([]);
    expect(tank.name).toBe('Tank');
    expect(names(b)).toEqual(['Enemy (1)', 'Body', 'Radar']);
    expect(child(b, 'Body')).toBe(body);
    expect(meshOf(body)).toBe('builtin:capsule');
    expect(meshOf(b)).toBe('builtin:cube');
    editor.undo();
    expect(names(b)).toEqual(['Enemy (1)', 'Body', 'Gun']);
    expect(tank.prefabLink).toBeNull();
  });

  it('applies the overrides when it is an instance of that prefab', () => {
    const { prefab, a, b } = createEnemyPrefab();
    setMesh(child(a, 'Body'), 'builtin:plane');
    editor.prefabs.replace(prefab, a);
    expect(meshOf(child(b, 'Body'))).toBe('builtin:plane');
  });

  it('never puts a prefab inside itself', () => {
    const { prefab, a } = createEnemyPrefab();
    editor.prefabs.instantiate(prefab, { parent: child(a, 'Body') });
    expect(() => editor.prefabs.apply(a)).toThrow(PrefabError);

    const variant = editor.prefabs.createVariantOf(prefab, '');
    const instance = editor.prefabs.instantiate(variant);
    expect(() => editor.prefabs.replace(prefab, instance)).toThrow(/is made from it/);
    expect(current(prefab)).toBe(prefab);
  });
});

describe('variants', () => {
  it('keep their own changes and follow their base otherwise', () => {
    const { prefab, a, b } = createEnemyPrefab();
    setMesh(child(b, 'Body'), 'builtin:sphere');
    const variant = editor.prefabs.createVariant(b, 'prefabs');
    expect(variant.path).toBe('prefabs/Enemy Variant.prefab.json');
    expect(variant.base).toBe(prefab.id);
    expect(editor.prefabs.prefabOf(b)).toBe(variant);
    expect(overridesOf(b)).toEqual([]);

    a.transform.setScale([4, 4, 4]);
    setMesh(child(a, 'Body'), 'builtin:torus');
    scriptOf(child(a, 'Gun')).setAttribute('speed', 8);
    editor.prefabs.apply(a);
    expect(b.transform.scale).toEqual([4, 4, 4]);
    expect(meshOf(child(b, 'Body'))).toBe('builtin:sphere');
    expect(scriptOf(child(b, 'Gun')).attributes).toEqual({ speed: 8, owner: child(b, 'Body').id });
    expect(overridesOf(b)).toEqual([]);
    expect(JSON.parse(files.get(variant.path)!)).toMatchObject({
      objects: [{ components: [{ scale: [4, 4, 4] }] }, {}, {}],
    });
  });

  it('can have variants of their own', () => {
    const { prefab, a, b } = createEnemyPrefab();
    setMesh(child(b, 'Body'), 'builtin:sphere');
    const elite = editor.prefabs.createVariant(b, '');
    scriptOf(child(b, 'Gun')).setAttribute('speed', 20);
    editor.createEmpty({ parent: b }).setName('Crown');
    const boss = editor.prefabs.createVariant(b, '');
    expect(boss.base).toBe(elite.id);
    expect(boss.name).toBe('Enemy Variant Variant');
    expect(editor.library.prefabs.dependsOn(boss.id, prefab.id)).toBe(true);

    // A change at the bottom gets through both, except for what each of them overrides.
    const shield = editor.createMesh('builtin:plane', { parent: a });
    shield.setName('Shield');
    setMesh(child(a, 'Body'), 'builtin:torus');
    setMesh(child(a, 'Gun'), 'builtin:cone');
    scriptOf(child(a, 'Gun')).setAttribute('speed', 5);
    editor.prefabs.apply(a);
    expect(names(b).sort()).toEqual(['Body', 'Crown', 'Enemy (1)', 'Gun', 'Shield']);
    expect(meshOf(child(b, 'Body'))).toBe('builtin:sphere');
    expect(meshOf(child(b, 'Gun'))).toBe('builtin:cone');
    expect(scriptOf(child(b, 'Gun')).attributes['speed']).toBe(20);
    const eliteInstance = editor.prefabs.instantiate(current(elite));
    expect(scriptOf(child(eliteInstance, 'Gun')).attributes['speed']).toBe(5);

    editor.prefabs.unpack(b);
    expect(editor.prefabs.prefabOf(b)?.id).toBe(elite.id);
    expect(overridesOf(b)).toEqual(['+Crown', 'Gun script:aim.attributes.speed']);
    editor.prefabs.unpack(b, true);
    expect([...b.walk()].every((o) => o.prefabLink === null)).toBe(true);
  });

  it('survive undo of a change to their base', () => {
    const { a, b } = createEnemyPrefab();
    const variant = editor.prefabs.createVariant(b, '');
    const before = [editor.serialize(), files.get(variant.path)];
    editor.history.transact('Edit', () => setMesh(child(a, 'Body'), 'builtin:torus'));
    editor.prefabs.apply(a);
    expect(meshOf(child(b, 'Body'))).toBe('builtin:torus');
    editor.undo();
    editor.undo();
    expect([editor.serialize(), files.get(variant.path)]).toEqual(before);
  });
});

describe('prefabs inside prefabs', () => {
  it('follow changes to the inner prefab', () => {
    const { prefab, a, b } = createEnemyPrefab();
    const camp = editor.createEmpty();
    camp.setName('Camp');
    editor.reparent([b], camp);
    const campPrefab = editor.prefabs.create(camp, '');
    expect(campPrefab.dependencies()).toEqual(new Set([prefab.id]));
    expect(instanceRoot(b)).toBe(camp);

    setMesh(child(a, 'Gun'), 'builtin:torus');
    editor.createEmpty({ parent: a }).setName('Hat');
    editor.prefabs.apply(a);
    expect(meshOf(child(camp, 'Gun'))).toBe('builtin:torus');
    expect(names(camp)).toContain('Hat');
    expect(overridesOf(camp)).toEqual([]);
    expect(current(campPrefab).objects).toHaveLength(5);

    // Unpacking the camp leaves the enemy in it connected to its own prefab.
    editor.prefabs.unpack(camp);
    expect(camp.prefabLink).toBeNull();
    expect(editor.prefabs.prefabOf(b)?.id).toBe(prefab.id);
    expect(isInstanceRoot(b)).toBe(true);
    expect(overridesOf(b)).toEqual([]);
  });
});

describe('editing instances', () => {
  it('frees a child that is moved out, which counts as removed from the instance', () => {
    const { a } = createEnemyPrefab();
    const gun = child(a, 'Gun');
    editor.reparent([gun], null);
    expect(gun.prefabLink).toBeNull();
    expect(overridesOf(a)).toEqual(['-Gun']);
    editor.undo();
    expect(overridesOf(a)).toEqual([]);
    // Back again without undo, it is a new object to the instance.
    editor.reparent([gun], null);
    editor.prefabs.revert(a);
    expect(names(a)).toEqual(['Enemy', 'Body', 'Gun']);
    expect(gun.scene).toBe(editor.scene);
  });

  it('copies instances as instances and their children as ordinary objects', () => {
    const { prefab, a } = createEnemyPrefab();
    setMesh(child(a, 'Body'), 'builtin:sphere');
    const [copy] = editor.duplicate([a]);
    expect(editor.prefabs.prefabOf(copy!)).toBe(prefab);
    expect(overridesOf(copy!)).toEqual(['Body mesh-renderer.mesh']);

    const [gun] = editor.duplicate([child(a, 'Gun')]);
    expect(gun?.prefabLink).toBeNull();
    expect(overridesOf(a)).toEqual(['+Gun (1)', 'Body mesh-renderer.mesh']);
  });

  it('pastes instances as they are in the prefab by then', () => {
    const { a, b } = createEnemyPrefab();
    scriptOf(child(a, 'Gun')).setAttribute('speed', 3);
    editor.copyObjects([a]);
    setMesh(child(b, 'Body'), 'builtin:torus');
    editor.prefabs.apply(b);
    const [pasted] = editor.pasteObjects(null);
    expect(meshOf(child(pasted!, 'Body'))).toBe('builtin:torus');
    expect(overridesOf(pasted!)).toEqual(['Gun script:aim.attributes.speed']);
  });
});

describe('saved scenes', () => {
  it('follow changes made to the prefab while they were closed', () => {
    const { a, b } = createEnemyPrefab();
    setMesh(child(a, 'Body'), 'builtin:sphere');
    editor.createEmpty({ parent: a }).setName('Hat');
    editor.delete([child(a, 'Gun')]);
    const saved = editor.serialize();
    const [root, body] = (JSON.parse(saved) as SceneData).objects;
    expect(root?.prefab).toMatchObject({ overrides: [], removed: [expect.any(String)] });
    expect(body?.prefab?.overrides).toEqual(['mesh-renderer.mesh']);

    editor.newScene();
    const other = editor.prefabs.instantiate(editor.library.prefabs.all[0]!);
    setMesh(child(other, 'Body'), 'builtin:torus');
    child(other, 'Body').transform.setScale([2, 2, 2]);
    editor.createEmpty({ parent: other }).setName('Boots');
    editor.prefabs.apply(other);

    editor.openScene(saved, null);
    const [first, second] = editor.scene.roots;
    expect(names(first!).sort()).toEqual(['Body', 'Boots', 'Enemy', 'Hat']);
    expect(meshOf(child(first!, 'Body'))).toBe('builtin:sphere');
    expect(child(first!, 'Body').transform.scale).toEqual([2, 2, 2]);
    expect(overridesOf(first!)).toEqual(['+Hat', 'Body mesh-renderer.mesh', '-Gun']);
    expect(second?.id).toBe(b.id);
    expect(meshOf(child(second!, 'Body'))).toBe('builtin:torus');
    expect(editor.document.dirty).toBe(false);
  });

  it('keep the objects of a missing prefab, and their overrides once it is back', () => {
    const { a } = createEnemyPrefab();
    setMesh(child(a, 'Body'), 'builtin:sphere');
    editor.delete([child(a, 'Gun')]);
    const saved = editor.serialize();
    const without = new Editor();
    without.openScene(saved, null);
    expect(names(without.scene.roots[0]!)).toEqual(['Enemy', 'Body']);
    expect(() => without.prefabs.apply(without.scene.roots[0]!)).toThrow(/missing/);

    editor.openScene(without.serialize(), null);
    expect(overridesOf(editor.scene.roots[0]!)).toEqual(['Body mesh-renderer.mesh', '-Gun']);
  });

  it('keep their overrides while the prefab is missing and changes meanwhile', () => {
    const { a, b } = createEnemyPrefab();
    setMesh(child(a, 'Body'), 'builtin:sphere');
    editor.delete([child(b, 'Gun')]);
    const saved = editor.serialize();
    const without = new Editor();
    without.openScene(saved, null);
    expect(without.serialize()).toBe(saved);

    // What is changed now is an override too, also after a copy, a deletion and undo.
    const [first, second] = without.scene.roots;
    child(first!, 'Gun').transform.setScale([3, 3, 3]);
    without.duplicate([first!]);
    without.delete([child(second!, 'Body')]);
    without.delete([first!]);
    without.undo();
    const edited = without.serialize();

    const other = editor.prefabs.instantiate(editor.library.prefabs.all[0]!);
    setMesh(child(other, 'Gun'), 'builtin:cone');
    child(other, 'Body').transform.setScale([2, 2, 2]);
    editor.prefabs.apply(other);
    const check = (scene: Editor): void => {
      const [one, two, copy] = [0, 2, 1].map((i) => scene.scene.roots[i]!);
      for (const root of [one!, copy!]) {
        expect(meshOf(child(root, 'Body'))).toBe('builtin:sphere');
        expect(child(root, 'Body').transform.scale).toEqual([2, 2, 2]);
        expect(meshOf(child(root, 'Gun'))).toBe('builtin:cone');
        expect(child(root, 'Gun').transform.scale).toEqual([3, 3, 3]);
      }
      expect(two!.children).toEqual([]);
    };
    const reopened = createEditor();
    reopened.openScene(edited, null);
    check(reopened);

    // The same if it is back while the scene is open, and goes and comes again.
    expect(without.prefabs.load(projectFiles())).toEqual([]);
    check(without);
    const complete = without.serialize();
    expect(without.prefabs.load([])).toEqual([]);
    expect(without.serialize()).toBe(complete);
    without.prefabs.load(projectFiles());
    expect(without.serialize()).toBe(complete);
  });

  it('are updated without opening them, so undoing that is safe for their overrides', () => {
    const { a, b } = createEnemyPrefab();
    setMesh(child(b, 'Body'), 'builtin:sphere');
    const closed = editor.serialize();
    const update = (contents: string): string | null =>
      refreshSceneFile(contents, editor.library.prefabs.find, () => ({}));
    const bodies = (contents: string | null): unknown[] =>
      (JSON.parse(contents!) as SceneData).objects
        .filter((o: GameObjectData) => o.name === 'Body')
        .map((o) => o.components.find((c) => c.type === 'mesh-renderer')?.['mesh']);
    expect(update(closed)).toBeNull();

    editor.history.transact('Edit', () => setMesh(child(a, 'Body'), 'builtin:sphere'));
    editor.prefabs.apply(a);
    const updated = update(closed);
    expect(bodies(updated)).toEqual(['builtin:sphere', 'builtin:sphere']);
    editor.undo();
    expect(bodies(update(updated!))).toEqual(['builtin:cube', 'builtin:sphere']);
  });
});

describe('prefab files', () => {
  it('are read back the way they were written', () => {
    const { a, b } = createEnemyPrefab();
    setMesh(child(b, 'Body'), 'builtin:sphere');
    editor.prefabs.createVariant(b, '');
    const scene = editor.serialize();
    const { changes } = editor.library.prefabs.load(projectFiles());
    expect(changes).toEqual([]);

    const other = createEditor();
    other.openScene(scene, null);
    expect(other.serialize()).toBe(scene);
    expect(other.scene.findById(a.id)).toBeDefined();
  });

  it('can be renamed and moved', () => {
    const { prefab, a } = createEnemyPrefab();
    const contents = files.get(prefab.path)!;
    editor.prefabs.load([{ path: 'units/Orc.prefab.json', contents }]);
    expect(editor.prefabs.prefabOf(a)?.name).toBe('Orc');
    expect(overridesOf(a)).toEqual([]);
  });

  it('update the open scene when they change on disk', () => {
    const { prefab, a, b } = createEnemyPrefab();
    setMesh(child(b, 'Body'), 'builtin:sphere');
    const contents = files.get(prefab.path)!.replace('builtin:cube', 'builtin:torus');
    editor.prefabs.load([{ path: prefab.path, contents }]);
    expect(meshOf(child(a, 'Body'))).toBe('builtin:torus');
    expect(meshOf(child(b, 'Body'))).toBe('builtin:sphere');
  });

  it('leave objects in the scene that got a script, also if the prefab loses them', () => {
    const { prefab, a, b } = createEnemyPrefab();
    child(a, 'Body').addComponent(new ScriptComponent('armor'));
    const scene = editor.serialize();
    const data = JSON.parse(files.get(prefab.path)!) as SceneData;
    data.objects = data.objects.filter((o) => o.name !== 'Body');
    files.set(prefab.path, JSON.stringify(data));
    editor.prefabs.load(projectFiles());
    expect(names(a)).toEqual(['Enemy', 'Body', 'Gun']);
    expect(child(a, 'Body').prefabLink).toBeNull();
    expect(b.children.map((o) => o.name)).toEqual(['Gun']);
    // Also in a scene that was closed meanwhile.
    const updated = refreshSceneFile(scene, editor.library.prefabs.find, () => ({}))!;
    const bodies = (JSON.parse(updated) as SceneData).objects.filter((o) => o.name === 'Body');
    expect(bodies.map((o) => o.components.at(-1)?.type)).toEqual(['script:armor']);
  });

  it('get the same ids each time for objects that came from a prefab they contain', () => {
    const { prefab, a, b } = createEnemyPrefab();
    const variant = editor.prefabs.createVariant(b, '');
    const outdated = files.get(variant.path)!;
    editor.createEmpty({ parent: a }).setName('Hat');
    editor.prefabs.apply(a);
    const hat = (): string | undefined =>
      current(variant).objects.find((o) => o.name === 'Hat')?.id;
    const id = hat();
    expect(id).toBeDefined();

    // As if only the base came in from version control.
    const base = { path: prefab.path, contents: files.get(prefab.path)! };
    editor.prefabs.load([base]);
    editor.prefabs.load([base, { path: variant.path, contents: outdated }]);
    expect(hat()).toBe(id);
    expect(overridesOf(b)).toEqual([]);
  });

  it('are skipped with a message when they cannot be used', () => {
    const { prefab, a } = createEnemyPrefab();
    const contents = files.get(prefab.path)!;
    const problems = editor.prefabs.load([
      { path: prefab.path, contents },
      { path: 'Copy.prefab.json', contents },
      { path: 'Broken.prefab.json', contents: '{' },
      { path: 'Other.prefab.json', contents: '{}' },
    ]);
    expect(problems).toEqual([
      expect.stringMatching(/^Copy\.prefab\.json is a copy of prefabs\/Enemy\.prefab\.json/),
      expect.stringMatching(/^Broken\.prefab\.json: Not valid JSON/),
      'Other.prefab.json: Not an Easel prefab',
    ]);
    expect(editor.prefabs.prefabOf(a)).toBe(prefab);
  });

  it('are skipped when they contain each other', () => {
    const file = (id: string, inner: string): ProjectFile => ({
      path: `${id}.prefab.json`,
      contents: JSON.stringify({
        format: 'easel-prefab',
        version: 1,
        objects: [
          { id, name: id, parent: null, components: [] },
          {
            id: `${id}-child`,
            name: inner,
            parent: id,
            prefab: { id: inner, object: inner, overrides: [] },
            components: [],
          },
        ],
      }),
    });
    const problems = editor.prefabs.load([file('a', 'b'), file('b', 'a')]);
    expect(problems).toEqual([expect.stringContaining('which contains this prefab')]);
    expect(editor.library.prefabs.all.map((p) => p.name)).toEqual(['a']);
  });
});
