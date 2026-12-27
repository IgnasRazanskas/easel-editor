import { clipsOf, layersOf, type AnimGraph } from '../../../shared/anim-graph';
import type { Editor } from './editor';
import type { GameObject } from './game-object';
import type { Prefab } from './prefabs/prefab';
import type { ProjectLibrary } from './project-library';
import type { GameObjectData } from './serialization';

/** An object that an animation graph can move. */
export interface AnimatedObject {
  name: string;
  /** The names from the first object below the one with the Anim component to this one. */
  path: string;
  children: AnimatedObject[];
}

/**
 * The objects that a graph can move: what is below the Anim components that use it, or that play one
 * of its clips, in all prefabs and in the open scene. Objects at the same place in several of them are
 * listed once.
 */
export function animatedObjects(
  editor: Editor,
  path: string,
  graph: Readonly<AnimGraph>,
): AnimatedObject[] {
  const clips = new Set<unknown>(layersOf(graph).flatMap(({ states }) => clipsOf(states)));
  const isUsedBy = (component: object | undefined): boolean => {
    const { graph: used, clip } = (component ?? {}) as { graph?: unknown; clip?: unknown };
    return used === path || clips.has(clip);
  };
  const found: AnimatedObject[] = [];
  for (const { objects } of editor.library.prefabs.all) {
    const animated = objects.filter(({ components }) =>
      isUsedBy(components.find(({ type }) => type === 'anim')),
    );
    if (animated.length === 0) continue;
    const childrenOf = ({ id }: GameObjectData): GameObjectData[] =>
      objects.filter(({ parent }) => parent === id);
    for (const object of animated) merge(found, childrenOf(object), childrenOf, '');
  }
  for (const object of editor.scene.objects()) {
    if (isUsedBy(object.getComponentByType('anim'))) {
      merge(found, object.children, (o: GameObject) => o.children, '');
    }
  }
  return found;
}

/**
 * A prefab to show a clip with, and its object with the Anim component. That is one that plays the clip,
 * by itself or in a graph, or else one in the folder of the clip, where the import of a model puts it.
 */
export function prefabFor(
  { prefabs, animGraphs }: ProjectLibrary,
  clip: string,
): { prefab: Prefab; object: GameObjectData } | undefined {
  const folderOf = (path: string): string => path.slice(0, path.lastIndexOf('/') + 1);
  const animated = prefabs.all.flatMap((prefab) =>
    prefab.objects.flatMap((object) => {
      const component = object.components.find(({ type }) => type === 'anim');
      return component ? [{ prefab, object, component }] : [];
    }),
  );
  const isPlayed = ({ component }: (typeof animated)[number]): boolean => {
    const path = component['graph'];
    const graph = typeof path === 'string' ? animGraphs.get(path) : undefined;
    if (!graph) return component['clip'] === clip;
    return layersOf(graph).some(({ states }) => clipsOf(states).includes(clip));
  };
  return (
    animated.find(isPlayed) ??
    animated.find(({ prefab }) => folderOf(prefab.path) === folderOf(clip))
  );
}

/** The objects and everything below them, those above before the ones in them. */
export function withDescendants(objects: readonly AnimatedObject[]): AnimatedObject[] {
  return objects.flatMap((object) => [object, ...withDescendants(object.children)]);
}

function merge<T extends { name: string }>(
  into: AnimatedObject[],
  objects: readonly T[],
  childrenOf: (object: T) => readonly T[],
  parent: string,
): void {
  for (const object of objects) {
    const { name } = object;
    let known = into.find((other) => other.name === name);
    if (!known) into.push((known = { name, path: parent + name, children: [] }));
    merge(known.children, childrenOf(object), childrenOf, `${known.path}/`);
  }
}
