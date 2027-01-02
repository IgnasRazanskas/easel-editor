import { resolveAttributeValue, type ScriptAttribute } from '../../../shared/scripts';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { ScriptComponent } from '../core/components/script';
import { TransformComponent } from '../core/components/transform';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Scene, SceneChange } from '../core/scene';
import type { Measure } from './attribute-measures';
import type { SceneAssets } from './scene-assets';
import type { SceneSync } from './scene-sync';

/** Smaller differences are not worth changing a file for. */
const TOLERANCE = 1.01e-4;
/** How long to wait for the end of an edit, such as a drag, that changed nothing itself. */
const RETRY_MS = 200;
/** The components, apart from scripts, that decide about the values. */
const WATCHED: ReadonlySet<string> = new Set(['collider', 'rigidbody', 'mesh-renderer']);

/**
 * Keeps the script attributes with `@from` at what the other components of their object say, in the
 * open scene and the open prefab.
 *
 * The values change in the same undo step as what they follow. Those that turn out to be old without an
 * edit, such as after a mesh changed on disk, change without a step, and the file has to be saved.
 */
export class AttributeFollower {
  private scene: Scene | null = null;
  /** The attributes that follow something, by the name of their script. */
  private attributes = new Map<string, ScriptAttribute[]>();
  /** The objects of the scene with such scripts. */
  private readonly objects = new Set<GameObject>();
  /** Those of them whose values may be old. */
  private readonly old = new Set<GameObject>();
  private measure: Measure | null = null;
  private isLoading = false;
  private isScheduled = false;
  private isUpdating = false;
  private unwatch: () => void = () => undefined;
  private readonly disposers: (() => void)[];

  constructor(
    private readonly editor: Editor,
    private readonly sync: Pick<SceneSync, 'entityFor'>,
    assets: Pick<SceneAssets, 'events'>,
  ) {
    this.disposers = [
      editor.library.events.on('changed', () => this.findAll()),
      assets.events.on('geometry-changed', (path) => {
        for (const object of this.objects) {
          if (object.getComponent(MeshRendererComponent)?.mesh === path) this.add(object);
        }
      }),
    ];
  }

  /** Follows the scene that the editor shows now. Call it after the entities of it were made. */
  watch(scene: Scene): void {
    this.unwatch();
    this.scene = scene;
    const stops = [
      scene.events.on('change', (change) => this.onChange(change)),
      this.editor.history.events.on('ending', () => this.update()),
    ];
    this.unwatch = () => stops.forEach((stop) => stop());
    this.findAll();
  }

  dispose(): void {
    this.unwatch();
    this.scene = null;
    for (const dispose of this.disposers) dispose();
  }

  private findAll(): void {
    this.objects.clear();
    this.old.clear();
    this.attributes = new Map(
      this.editor.library.scripts
        .map(({ name, attributes }) => [name, attributes.filter(({ from }) => from)] as const)
        .filter(([, attributes]) => attributes.length > 0),
    );
    if (this.attributes.size === 0 || !this.scene) return;
    for (const object of this.scene.objects()) this.add(object);
  }

  private onChange(change: SceneChange): void {
    if (this.attributes.size === 0 || this.isUpdating) return;
    switch (change.kind) {
      case 'object-added':
      case 'object-moved':
        for (const object of change.object.walk()) this.add(object);
        break;
      case 'component-added':
      case 'component-removed':
      case 'component-changed': {
        const { component, object } = change;
        if (component instanceof TransformComponent) {
          // Only the scale makes a difference, which is also that of everything inside.
          const isScaled =
            change.kind === 'component-changed' &&
            change.changes.some(({ property }) => property === 'scale');
          if (isScaled) for (const inside of object.walk()) this.add(inside);
        } else if (component instanceof ScriptComponent || WATCHED.has(component.type)) {
          this.add(object);
        }
        break;
      }
    }
  }

  private add(object: GameObject): void {
    const follows = object.components.some(
      (c) => c instanceof ScriptComponent && this.attributes.has(c.scriptName),
    );
    if (!follows) return;
    this.objects.add(object);
    this.old.add(object);
    this.schedule();
  }

  private schedule(): void {
    if (this.isScheduled) return;
    this.isScheduled = true;
    queueMicrotask(() => this.settle());
  }

  /** Updates what no undo step did at its end. */
  private settle(): void {
    this.isScheduled = false;
    if (!this.scene || this.old.size === 0) return;
    const { editor } = this;
    if (editor.history.isInEdit) {
      this.isScheduled = true;
      setTimeout(() => this.settle(), RETRY_MS);
    } else if (editor.history.hasPendingSceneChanges) {
      this.update();
    } else {
      editor.changeShownUntracked(() => this.update());
    }
  }

  private update(): void {
    if (this.old.size === 0 || this.isUpdating) return;
    const { measure, scene } = this;
    if (!measure) {
      this.load();
      return;
    }
    const objects = [...this.old];
    this.old.clear();
    this.isUpdating = true;
    try {
      for (const object of objects) {
        if (object.scene === scene) this.updateObject(object, measure);
        else this.objects.delete(object);
      }
    } finally {
      this.isUpdating = false;
    }
  }

  private updateObject(object: GameObject, measure: Measure): void {
    const entity = this.sync.entityFor(object);
    if (!entity) return;
    for (const script of object.components) {
      if (!(script instanceof ScriptComponent)) continue;
      const manual = script.getProperty('manual');
      const next: Record<string, unknown> = {};
      for (const attribute of this.attributes.get(script.scriptName) ?? []) {
        const { name, from } = attribute;
        if (!from || manual.includes(name)) continue;
        const value = measure(object, entity, from);
        if (value === null) continue;
        if (!isClose(value, resolveAttributeValue(attribute, script.attributes[name])))
          next[name] = value;
      }
      if (Object.keys(next).length > 0)
        script.setProperties({ attributes: { ...script.attributes, ...next } });
    }
  }

  /** Loads the physics only for projects with such attributes. */
  private load(): void {
    if (this.isLoading) return;
    this.isLoading = true;
    void import('./attribute-measures')
      .then(async ({ createMeasure }) => {
        this.measure = await createMeasure();
        this.schedule();
      })
      .catch((error: unknown) => console.error('Could not load what measures colliders', error));
  }
}

function isClose(value: number | number[], current: unknown): boolean {
  const wanted = [value].flat();
  const now = [current].flat();
  return wanted.every((n, i) => Math.abs(n - Number(now[i])) <= TOLERANCE);
}
