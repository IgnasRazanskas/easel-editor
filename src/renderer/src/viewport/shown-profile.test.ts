import { beforeEach, expect, it } from 'vitest';
import { postProcessingToJson } from '../../../shared/post-processing';
import { CameraComponent } from '../core/components/camera';
import { Editor } from '../core/editor';
import { GameObject } from '../core/game-object';
import { shownProfile } from './shown-profile';

let editor: Editor;

beforeEach(() => {
  editor = new Editor();
  editor.library.setContents({
    scripts: [],
    assets: [],
    documents: ['Day', 'Night'].map((name) => ({
      path: `${name}.postprocessing.json`,
      contents: postProcessingToJson({}),
    })),
  });
});

function camera(name: string, profile: string | null, clearColorBuffer = true): GameObject {
  const object = new GameObject(name);
  const postProcessing = profile && `${profile}.postprocessing.json`;
  object.addComponent(new CameraComponent({ postProcessing, clearColorBuffer }));
  editor.scene.add(object);
  return object;
}

it('is that of the selected camera, or else of the first one that is on and has any', () => {
  const { postProcessing } = editor.library;
  const plain = camera('Plain', null);
  const over = camera('Over', 'Night', false);
  const day = camera('Day', 'Day');
  const night = camera('Night', 'Night');
  expect(shownProfile(editor)).toBe(postProcessing.get('Day.postprocessing.json'));
  day.setEnabled(false);
  expect(shownProfile(editor)).toBe(postProcessing.get('Night.postprocessing.json'));

  editor.select(day);
  expect(shownProfile(editor)).toBe(postProcessing.get('Day.postprocessing.json'));
  for (const object of [plain, over]) {
    editor.select(object);
    expect(shownProfile(editor)).toBeNull();
  }
  editor.select(null);
  night
    .getComponent(CameraComponent)!
    .setProperties({ postProcessing: 'Gone.postprocessing.json' });
  expect(shownProfile(editor)).toBeNull();
});
