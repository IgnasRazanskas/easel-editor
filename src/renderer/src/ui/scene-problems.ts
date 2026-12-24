import { whyMissing } from '../../../shared/component-types';
import { PackageComponent } from '../core/components/package';
import { getComponentDefinition } from '../core/components/registry';
import { ScriptComponent } from '../core/components/script';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { findMissing } from '../core/required-attributes';
import type { Scene } from '../core/scene';
import { standingEntry, type ConsoleEntry } from './console-log';

/** Changes come many at a time, for example while a value is dragged. */
const DELAY_MS = 300;

/**
 * Looks for what cannot work in the open scene, and in the prefab open in prefab mode, each time
 * something changed that it depends on.
 */
export function watchSceneProblems(
  editor: Editor,
  onFound: (entries: readonly ConsoleEntry[]) => void,
): void {
  let timer: number | undefined;
  const check = (): void => {
    timer = undefined;
    const entries = sceneProblems(editor, editor.documentScene, 'Scene');
    if (editor.focus) entries.push(...sceneProblems(editor, editor.scene, 'Prefab'));
    onFound(entries);
  };
  // Not started over by further changes, so that a long drag does not hold the result back.
  const request = (): void => {
    timer ??= window.setTimeout(check, DELAY_MS);
  };

  let unwatch: (() => void)[] = [];
  const watch = (): void => {
    for (const stop of unwatch) stop();
    const scenes = new Set([editor.documentScene, editor.scene]);
    unwatch = [...scenes].map((scene) => scene.events.on('change', request));
    request();
  };
  editor.events.on('scene-replaced', watch);
  editor.events.on('prefab-mode-changed', watch);
  editor.library.events.on('changed', request);
  watch();
}

/**
 * Scripts and components of packages of a scene that cannot work: those that are gone, values of
 * another kind, and empty required ones.
 */
export function sceneProblems(editor: Editor, scene: Scene, origin: string): ConsoleEntry[] {
  // By key: an object can have the same script twice, with the same problem.
  const entries = new Map<string, ConsoleEntry>();
  const add = (text: string, object: GameObject): void => {
    const entry = standingEntry(origin, 'error', text, object.name, object);
    entries.set(entry.key, entry);
  };
  for (const object of scene.objects()) {
    for (const component of object.components) {
      if (component instanceof PackageComponent) {
        const reason = whyPlaceholder(editor, component);
        const title = getComponentDefinition(component.type)?.displayName ?? component.type;
        if (reason !== null) add(`${title}: ${reason}`, object);
        continue;
      }
      if (!(component instanceof ScriptComponent)) continue;
      if (editor.library.findScript(component.scriptName)) continue;
      add(`The project has no script named "${component.scriptName}".`, object);
    }
  }
  for (const { object, path } of findMissing(editor, scene)) {
    add(`Required value is not set: ${path}`, object);
  }
  return [...entries.values()];
}

/** Null for one that works, which it also does in games while its package is off in the editor. */
function whyPlaceholder(editor: Editor, component: PackageComponent): string | null {
  const { problem, type, packageName } = component;
  if (problem === null) return null;
  const { packages } = editor.library;
  if (packages.some(({ name, off }) => name === packageName && off)) return null;
  return whyMissing(packages, type) ?? `A value cannot be used: ${problem}`;
}
