// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { postProcessingToJson } from '../../../shared/post-processing';
import { Editor } from '../core/editor';
import { postProcessingFields } from './post-processing-fields';
import type { Field } from './fields';

const PATHS = ['Day.postprocessing.json', 'Night.postprocessing.json'];

let editor: Editor;
let fields: Field[];

beforeEach(() => {
  editor = new Editor();
  editor.library.setContents({
    scripts: [],
    assets: [],
    documents: PATHS.map((path) => ({ path, contents: postProcessingToJson({}) })),
  });
  fields = postProcessingFields(editor, PATHS);
  document.body.replaceChildren(...fields.map((field) => field.element));
});

/** The rows of an effect that can be seen, by their labels. */
function rows(effect: string): Map<string, HTMLElement> {
  for (const field of fields) field.refresh();
  const group = [...document.querySelectorAll('details')].find(
    (details) => details.querySelector('summary')!.textContent === effect,
  )!;
  const shown = [...group.querySelectorAll<HTMLElement>('.field-row')].filter((row) => !row.hidden);
  return new Map(shown.map((row) => [row.querySelector('.field-label')!.textContent, row]));
}

it('shows the settings of an effect once it is on, and changes all selected profiles', () => {
  const { postProcessing } = editor.library;
  expect([...rows('Depth of Field').keys()]).toEqual(['Enabled']);
  rows('Depth of Field').get('Enabled')!.querySelector('input')!.click();
  expect([...rows('Depth of Field').keys()]).toEqual([
    'Enabled',
    'Focus Distance',
    'Focus Range',
    'Blur',
    'Near Blur',
    'High Quality',
  ]);
  const distance = rows('Depth of Field').get('Focus Distance')!.querySelector('input')!;
  distance.value = '25';
  distance.dispatchEvent(new Event('input'));
  distance.dispatchEvent(new Event('blur'));
  for (const path of PATHS) {
    expect(postProcessing.get(path)!.depthOfField).toMatchObject({
      enabled: true,
      focusDistance: 25,
      blur: 4,
    });
    expect(postProcessing.get(path)!.bloom.enabled).toBe(false);
  }
  editor.history.undo();
  expect(postProcessing.get(PATHS[0]!)!.depthOfField.focusDistance).toBe(10);
});
