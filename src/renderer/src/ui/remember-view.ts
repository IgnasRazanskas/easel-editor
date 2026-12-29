import type { Editor } from '../core/editor';
import type { Emitter } from '../core/events';
import type { OrbitState } from '../viewport/camera-math';
import type { HierarchyPanel } from './hierarchy-panel';
import type { ProjectPanel } from './project-panel';
import type { UserSettingsStore } from './user-settings';

/** What is remembered of the scene view. */
export interface SceneCamera {
  readonly events: Emitter<{ 'camera-moved': void; 'speed-changed': number }>;
  cameraView: OrbitState;
  cameraOrthographic: boolean;
  cameraSpeed: number;
}

/**
 * Shows a project the way the user left it, and remembers how that changes. The camera and the
 * Hierarchy are remembered for each scene, the camera's projection for all of them. Call this after
 * everything else listens to the editor, because it changes what they do when a scene is opened.
 * @param camera Null if the scene view could not start.
 */
export function rememberView(
  settings: UserSettingsStore,
  editor: Editor,
  camera: SceneCamera | null,
  hierarchy: HierarchyPanel,
  project: ProjectPanel,
): void {
  /** Key of the open scene. */
  let scene = settings.sceneKey(null);

  const saveScene = (): void => {
    // In prefab mode, the camera and the Hierarchy show the prefab. The scene's view comes back
    // when prefab mode is left.
    if (editor.focus) return;
    const { scenes } = settings.current;
    const view = {
      camera: camera?.cameraView ?? scenes[scene]?.camera ?? null,
      collapsed: hierarchy.collapsedObjects,
      hidden: editor.hiddenObjects,
    };
    settings.update({ scenes: { ...scenes, [scene]: view } });
  };
  const showScene = (): void => {
    const view = settings.current.scenes[scene];
    if (!view) return;
    if (camera && view.camera) camera.cameraView = view.camera;
    hierarchy.collapsedObjects = view.collapsed;
    editor.setHiddenObjects(view.hidden);
  };

  settings.events.on('loaded', (loaded) => {
    const { tool, space, snap, uiView, uiSize, projectPanel, cameraSpeed, orthographic } = loaded;
    if (camera) {
      camera.cameraSpeed = cameraSpeed;
      camera.cameraOrthographic = orthographic;
    }
    editor.setTool(tool);
    editor.setSpace(space);
    editor.setSnap(snap);
    editor.setUiSize(uiSize);
    editor.setUiView(uiView);
    project.view = projectPanel;
    scene = settings.sceneKey(editor.document.path);
    showScene();
  });

  editor.events.on('tool-changed', (tool) => settings.update({ tool }));
  editor.events.on('space-changed', (space) => settings.update({ space }));
  editor.events.on('snap-changed', (snap) => settings.update({ snap: { ...snap } }));
  editor.events.on('ui-view-changed', (uiView) => settings.update({ uiView }));
  editor.events.on('ui-size-changed', (uiSize) => settings.update({ uiSize }));
  project.events.on('view-changed', () => settings.update({ projectPanel: project.view }));
  camera?.events.on('camera-moved', () => {
    // Switching the projection is a move too. It is kept in prefab mode as well.
    settings.update({ orthographic: camera.cameraOrthographic });
    saveScene();
  });
  camera?.events.on('speed-changed', (cameraSpeed) => settings.update({ cameraSpeed }));
  hierarchy.events.on('collapsed-changed', saveScene);
  editor.events.on('visibility-changed', saveScene);

  editor.events.on('scene-replaced', () => {
    const { path } = editor.document;
    scene = settings.sceneKey(path);
    // A new scene starts afresh, instead of with the view of another one that was never saved.
    if (path === null) saveScene();
    else showScene();
  });
  // The scene was saved to another file, or its file was moved: the view stays with it.
  editor.events.on('document-changed', ({ path }) => {
    const next = settings.sceneKey(path);
    if (next === scene) return;
    scene = next;
    saveScene();
  });
}
