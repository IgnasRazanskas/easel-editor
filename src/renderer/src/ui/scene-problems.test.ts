import { expect, it } from 'vitest';
import type { LocalPackage } from '../../../shared/packages';
import { PackageComponent } from '../core/components/package';
import { Editor } from '../core/editor';
import { packageWith } from '../core/package-types.test-helpers';
import { sceneProblems } from './scene-problems';

it('names components of packages that cannot work in the game', () => {
  const type = 'inventory:container';
  const fields = [
    { name: 'slots', type: 'number' },
    { name: 'label', type: 'string', required: true },
  ];
  const inventory = packageWith('inventory', [
    { type, title: 'Container', property: 'container', fields },
  ]);
  const editor = new Editor();
  const use = (...packages: LocalPackage[]): void => {
    editor.library.setContents({ scripts: [], assets: [], packages });
  };
  use(inventory);
  const chest = editor.createEmpty();
  editor.rename(chest, 'Chest');
  const component = new PackageComponent(type, { label: 'Loot' });
  editor.addComponent(chest, component);
  const problems = (): string[] => sceneProblems(editor, editor.scene, 'Scene').map((e) => e.text);

  expect(problems()).toEqual([]);
  component.setProperty('label', '');
  expect(problems()).toEqual(['Required value is not set: Chest ▸ Container ▸ Label']);
  component.replaceValues({ slots: 'many' });
  expect(problems()).toEqual(['Container: A value cannot be used: "slots" has to be a number.']);
  use();
  expect(problems()).toEqual([
    'Container: The project does not have the package inventory, which adds this component.',
  ]);
  // It works in games.
  use({ ...inventory, off: true });
  expect(problems()).toEqual([]);
});
