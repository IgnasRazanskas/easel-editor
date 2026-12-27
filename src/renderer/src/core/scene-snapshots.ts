import type { GameObject } from './game-object';
import {
  describeLink,
  instanceObjects,
  instanceRoot,
  recallLinks,
  toInstanceIds,
} from './prefabs/overrides';
import type { PrefabLinkData } from './prefabs/prefab';
import type { ProjectLibrary } from './project-library';
import type { Scene, SceneChange } from './scene';
import { SCENE_FORMAT, SCENE_FORMAT_VERSION, serializeGameObject } from './serialization';

/** Divides work into pieces that are too short to notice. */
export interface Pace {
  /** Whether the current piece took long enough. */
  readonly isOver: boolean;
  /** Resolves when there is time for the next piece. */
  rest(): Promise<void>;
}

/** An instance of a prefab, for as long as no object joins or leaves it. */
interface Instance {
  /** False if its prefab is missing. */
  readonly hasPrefab: boolean;
  readonly objects: ReadonlyMap<string, GameObject>;
  linkOf(object: GameObject): PrefabLinkData | undefined;
}

/** After the scene changed this often in between, the rest is done without pauses. */
const MAX_ATTEMPTS = 8;

/**
 * Writes a scene again and again while it is edited, in the format of its file, without getting in
 * the way. The text of each object is kept until the object changes, so only the first time takes
 * long, and that is divided into pieces.
 *
 * It leaves out `scripts`, which only the game needs.
 */
export class SceneSnapshots {
  private texts = new WeakMap<GameObject, string>();
  private instances = new WeakMap<GameObject, Instance>();
  /** Objects with other values than in their text. */
  private readonly edited = new Set<GameObject>();
  /** Objects that came to another place or another instance, with everything inside them. */
  private readonly moved = new Set<GameObject>();
  /** Objects that something was taken out of. */
  private readonly left = new Set<GameObject>();
  /** Counts changes, to notice those in between two pieces. */
  private version = 0;
  private isDisposed = false;
  private readonly unsubscribe: (() => void)[];

  /** @param onChange Called after each change of the scene. */
  constructor(
    readonly scene: Scene,
    private readonly library: ProjectLibrary,
    onChange: () => void,
  ) {
    // What an instance overrides depends on its prefab, and on the components of packages.
    const forgetAll = (): void => {
      this.version += 1;
      this.texts = new WeakMap();
      this.instances = new WeakMap();
    };
    this.unsubscribe = [
      scene.events.on('change', (change) => {
        this.note(change);
        onChange();
      }),
      library.events.on('changed', forgetAll),
      library.prefabs.events.on('changed', forgetAll),
    ];
  }

  dispose(): void {
    this.isDisposed = true;
    this.version += 1;
    for (const unsubscribe of this.unsubscribe) unsubscribe();
  }

  /** The file of the scene as it is when this resolves, in many parts. Null once disposed. */
  async take(pace: Pace): Promise<string[] | null> {
    for (let attempt = 1; !this.isDisposed; attempt += 1) {
      const parts = await this.write(pace, attempt >= MAX_ATTEMPTS);
      if (parts) return parts;
    }
    return null;
  }

  /** Null if the scene changed in the meantime. The texts that were made until then are kept. */
  private async write(pace: Pace, isHurried: boolean): Promise<string[] | null> {
    this.forgetChanged();
    const { scene, version } = this;
    const { name, settings } = scene;
    const head = { format: SCENE_FORMAT, version: SCENE_FORMAT_VERSION, name, settings };
    const parts = [`${JSON.stringify(head).slice(0, -1)},"objects":[`];
    for (const object of scene.objects()) {
      parts.push(parts.length > 1 ? ',\n' : '\n', this.textOf(object));
      if (isHurried || !pace.isOver) continue;
      await pace.rest();
      if (this.version !== version) return null;
    }
    parts.push('\n]}\n');
    return parts;
  }

  private textOf(object: GameObject): string {
    let text = this.texts.get(object);
    if (text === undefined) {
      const link = this.linkOf(object);
      text = JSON.stringify(serializeGameObject(object, link && new Map([[object, link]])));
      this.texts.set(object, text);
    }
    return text;
  }

  private linkOf(object: GameObject): PrefabLinkData | undefined {
    const root = instanceRoot(object);
    if (!root) return undefined;
    let instance = this.instances.get(root);
    if (!instance) {
      instance = this.readInstance(root);
      this.instances.set(root, instance);
    }
    // Of two objects that are the same one of the prefab, only the first is a part of the instance.
    const isPart = instance.objects.get(object.prefabLink!.object) === object;
    return isPart ? instance.linkOf(object) : undefined;
  }

  private readInstance(root: GameObject): Instance {
    const prefab = this.library.prefabs.find(root.prefabLink!.prefab);
    const objects = instanceObjects(root);
    if (!prefab) {
      const links = recallLinks(root);
      return { hasPrefab: false, objects, linkOf: (object) => links.get(object) };
    }
    const toInstance = toInstanceIds(objects);
    const linkOf = (object: GameObject): PrefabLinkData =>
      describeLink(object, prefab, objects, toInstance);
    return { hasPrefab: true, objects, linkOf };
  }

  /** This runs for every step of a drag, so everything else waits until the scene is written. */
  private note(change: SceneChange): void {
    this.version += 1;
    switch (change.kind) {
      case 'settings-changed':
        break;
      case 'object-added':
      case 'prefab-link-changed':
        this.moved.add(change.object);
        break;
      case 'object-removed':
        if (change.parent) this.left.add(change.parent);
        break;
      case 'object-moved':
        this.moved.add(change.object);
        if (change.oldParent) this.left.add(change.oldParent);
        break;
      default:
        this.edited.add(change.object);
    }
  }

  private forgetChanged(): void {
    for (const object of this.edited) {
      this.texts.delete(object);
      const root = instanceRoot(object);
      // Without the prefab, the links of all its objects are read together.
      if (root && this.instances.get(root)?.hasPrefab === false) this.forgetInstance(root);
    }
    for (const object of this.moved) {
      for (const node of object.walk()) {
        this.texts.delete(node);
        this.instances.delete(node);
      }
    }
    for (const object of [...this.moved, ...this.left]) {
      for (let node: GameObject | null = object; node; node = node.parent)
        this.forgetInstance(node);
    }
    for (const changed of [this.edited, this.moved, this.left]) changed.clear();
  }

  /** Values can refer to other objects of the instance, so they are all compared again. */
  private forgetInstance(root: GameObject): void {
    const instance = this.instances.get(root);
    if (!instance) return;
    this.instances.delete(root);
    for (const object of instance.objects.values()) this.texts.delete(object);
  }
}
