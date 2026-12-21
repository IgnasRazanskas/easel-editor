import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import type { Prefab } from '../core/prefabs/prefab';
import { h } from './dom';
import { icon } from './icons';

/** Opening, saving and leaving prefab mode, where a prefab is edited on its own. */
export interface PrefabMode {
  /**
   * Opens a prefab in prefab mode. If another one is open with unsaved changes, it asks first
   * whether to save them, and does nothing if that is cancelled. The open prefab stays as it is.
   * @param instance The instance in the scene it is opened from, to show the scene around it.
   */
  openPrefab(prefab: Prefab, instance?: GameObject | null): Promise<void>;
  /** Saves the open prefab. Returns false if it could not be saved; the user was told why. */
  savePrefab(): boolean;
  /**
   * Leaves prefab mode, asking first whether to save its unsaved changes. Resolves to false if that
   * was cancelled, so prefab mode stays.
   */
  closePrefab(): Promise<boolean>;
}

/** Prefab mode that does not ask: unsaved changes are dropped. For panels on their own. */
export function prefabModeOf(editor: Editor): PrefabMode {
  return {
    openPrefab: (prefab, instance = null) => {
      if (editor.focus?.prefab !== prefab.id) editor.openPrefab(prefab, instance);
      return Promise.resolve();
    },
    savePrefab: () => {
      editor.prefabs.saveOpen();
      return true;
    },
    closePrefab: () => {
      editor.closePrefab();
      return Promise.resolve(true);
    },
  };
}

/** The name of the open prefab, which follows its file. Empty while the scene is shown. */
export function prefabName(editor: Editor): string {
  const { focus } = editor;
  return focus ? (editor.prefabs.focused()?.name ?? focus.root.name) : '';
}

/** {@link prefabName}, with `*` if the prefab has unsaved changes. */
export function prefabTitle(editor: Editor): string {
  return `${prefabName(editor)}${editor.focus?.dirty ? '*' : ''}`;
}

/**
 * The strip at the top of the scene view in prefab mode: the way back to the scene, which prefab
 * is open, whether the scene is shown around it, and Save. Hidden while the scene is shown.
 */
export class PrefabModeBar {
  readonly element: HTMLElement;

  constructor(editor: Editor, mode: PrefabMode) {
    const back = h('button', {
      class: 'icon-button prefab-back',
      attrs: { type: 'button' },
    });
    const sceneName = h('span', { class: 'prefab-crumb' });
    back.append(icon('back'), sceneName);
    back.addEventListener('click', () => void mode.closePrefab());

    const prefabIcon = h('span', { class: 'prefab-crumb-icon' });
    const prefabName = h('span', { class: 'prefab-crumb current' });

    const showsScene = h('input', {
      attrs: { type: 'checkbox', 'aria-label': 'Show Scene' },
    });
    showsScene.addEventListener('change', () => editor.setShowsScene(showsScene.checked));
    const sceneToggle = h(
      'label',
      {
        class: 'prefab-show-scene',
        title: 'Show the rest of the scene around the prefab, greyed out',
      },
      showsScene,
      h('span', { text: 'Show Scene' }),
    );

    const save = h('button', {
      class: 'view-option prefab-save',
      text: 'Save',
      title: 'Save the prefab (Ctrl+S). The scene is saved on its own.',
      attrs: { type: 'button' },
    });
    save.addEventListener('click', () => mode.savePrefab());

    this.element = h(
      'div',
      { class: 'prefab-mode-bar', attrs: { role: 'group', 'aria-label': 'Prefab mode' } },
      back,
      h('span', { class: 'prefab-crumb-separator', text: '›' }),
      prefabIcon,
      prefabName,
      sceneToggle,
      save,
    );

    const update = (): void => {
      const { focus } = editor;
      this.element.hidden = !focus;
      if (!focus) return;
      const scene = editor.document.name;
      sceneName.textContent = scene;
      back.title = `Leave prefab mode and go back to ${scene}`;
      const isVariant = (editor.prefabs.focused()?.base ?? null) !== null;
      prefabIcon.replaceChildren(icon(isVariant ? 'prefabVariant' : 'prefab'));
      prefabName.textContent = prefabTitle(editor);
      sceneToggle.hidden = focus.instance === null;
      showsScene.checked = focus.showsScene;
      save.disabled = !focus.dirty;
    };
    editor.events.on('prefab-mode-changed', update);
    editor.events.on('prefab-focus-changed', update);
    editor.events.on('document-changed', update);
    editor.library.prefabs.events.on('changed', update);
    update();
  }
}
