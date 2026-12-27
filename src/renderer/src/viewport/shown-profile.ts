import type { PostProcessingSettings } from '../../../shared/post-processing';
import { CameraComponent } from '../core/components/camera';
import type { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';

/**
 * The post-processing profile that the scene view shows: that of the camera selected last, or else of
 * the first one in the scene that is on and has any. Null if there is none.
 */
export function shownProfile(editor: Editor): Readonly<PostProcessingSettings> | null {
  const { postProcessing } = editor.library;
  const profileOf = (object: GameObject): Readonly<PostProcessingSettings> | undefined => {
    const camera = object.getComponent(CameraComponent);
    // One that draws over another camera has no effects in the game either.
    if (!camera?.getProperty('clearColorBuffer')) return undefined;
    return postProcessing.get(camera.postProcessing);
  };

  const selected = editor.selection.findLast((object) => object.hasComponent('camera'));
  if (selected) return profileOf(selected) ?? null;
  for (const object of editor.scene.objects()) {
    const isOn = object.getComponent(CameraComponent)?.enabled && object.enabledInHierarchy;
    const profile = isOn ? profileOf(object) : undefined;
    if (profile) return profile;
  }
  return null;
}
