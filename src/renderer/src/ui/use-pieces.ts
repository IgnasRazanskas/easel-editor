import type { WorldUiComponent } from '../core/components/world-ui';
import type { Editor } from '../core/editor';
import { instanceRoot } from '../core/prefabs/overrides';
import { showNotification } from './notifications';

/** Whether an atlas knows which images were packed into it. */
export function hasSources(editor: Editor, atlas: string): boolean {
  return editor.library.sprites.get(atlas)?.frames.some(({ source }) => source) ?? false;
}

/**
 * Makes the image Elements of the open scene or prefab that use images packed into an atlas use
 * their pieces of it, in one undo step. Those from prefabs are left to the prefabs, because changing
 * them here would only override them. Says what it did.
 */
export function usePieces(editor: Editor, atlas: string): void {
  const frames = editor.library.sprites.get(atlas)?.frames ?? [];
  const names = new Map(frames.map(({ name, source }) => [source, name]));
  const uses: { element: WorldUiComponent; spriteFrame: string }[] = [];
  let inPrefabs = 0;
  for (const object of editor.scene.objects()) {
    const element = object.getComponentByType('element') as WorldUiComponent | undefined;
    const image = element?.getProperty('image');
    const spriteFrame = typeof image === 'string' ? names.get(image) : undefined;
    if (!element || spriteFrame === undefined) continue;
    if (instanceRoot(object)) inPrefabs++;
    else uses.push({ element, spriteFrame });
  }
  if (uses.length > 0) {
    editor.history.transact('Use Atlas', () => {
      for (const { element, spriteFrame } of uses) {
        element.setProperties({ image: atlas, spriteFrame });
      }
    });
  }
  const changed = uses.length === 1 ? '1 Element uses' : `${uses.length} Elements use`;
  const done = uses.length > 0 ? `${changed} the atlas now.` : 'No Elements here had to change.';
  const left = ` ${inPrefabs} in prefabs did not change. Open the prefabs to do it there.`;
  showNotification(inPrefabs > 0 ? done + left : done);
}
