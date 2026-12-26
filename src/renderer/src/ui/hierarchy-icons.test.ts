// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { uiTypes, WorldUiComponent } from '../core/components/world-ui';
import { Editor } from '../core/editor';
import type { GameObject } from '../core/game-object';
import { closeContextMenu, showContextMenu } from './context-menu';
import { createMenuEntries } from './create-menu';
import { HierarchyPanel } from './hierarchy-panel';
import { icon, type IconName } from './icons';

let editor: Editor;
let hierarchy: HTMLElement;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined; // jsdom does not implement it
  editor = new Editor();
  hierarchy = new HierarchyPanel(editor).element;
  document.body.replaceChildren(hierarchy);
});

/** Once the rows are drawn, which is after an edit. */
const rowIcon = async (object: GameObject): Promise<string> => {
  await Promise.resolve();
  return hierarchy.querySelector(`[data-id="${object.id}"] > svg`)!.outerHTML;
};

describe('object icons', () => {
  it('show what the components of an object are', async () => {
    const expected: [GameObject, IconName][] = [
      [editor.createEmpty(), 'gameObject'],
      [editor.createCamera(), 'camera'],
      [editor.createLight('point'), 'light'],
      [editor.createParticleSystem(), 'particles'],
      [editor.createSound(), 'sound'],
      [editor.createAudioListener(), 'audioListener'],
    ];
    for (const [object, name] of expected) {
      expect(await rowIcon(object)).toBe(icon(name).outerHTML);
    }
  });

  it('mark objects with a UI component, also when they have other components', async () => {
    for (const type of uiTypes) {
      const object = editor.createSound();
      editor.addComponent(object, new WorldUiComponent(type));
      expect(await rowIcon(object)).toBe(icon('ui').outerHTML);
    }
  });
});

describe('create menu', () => {
  it('lists lights and audio, which create objects under the parent', () => {
    const parent = editor.createEmpty();
    const entries = createMenuEntries(editor, parent);
    const submenu = (label: string) => {
      const entry = entries.find((e) => 'label' in e && e.label === label);
      return entry && 'submenu' in entry ? entry.submenu : [];
    };
    expect(submenu('Light').map((e) => ('label' in e ? e.label : ''))).toEqual([
      'Directional Light',
      'Point Light',
      'Spot Light',
    ]);
    const spot = submenu('Light')[2];
    if (spot && 'action' in spot) spot.action();
    expect(editor.activeObject?.name).toBe('Spot Light');
    expect(editor.activeObject?.parent).toBe(parent);
    expect(submenu('Audio')).toHaveLength(2);
  });

  it('has a UI group of templates, with the icon of UI objects', () => {
    const parent = editor.createEmpty();
    const entries = createMenuEntries(editor, parent);
    const group = entries.find((e) => 'label' in e && e.label === 'UI');
    expect(group && 'icon' in group && group.icon?.().outerHTML).toBe(icon('ui').outerHTML);
    const items = group && 'submenu' in group ? group.submenu : [];
    expect(items.map((e) => ('label' in e ? e.label : ''))).toContain('Button');
    const button = items.find((e) => 'label' in e && e.label === 'Button');
    if (button && 'action' in button) button.action();
    expect(editor.activeObject?.name).toBe('Button');
    expect(editor.activeObject?.parent?.name).toBe('Screen');
    expect(editor.activeObject?.parent?.parent).toBe(parent);
  });

  it('shows an icon before each entry and keeps the other entries aligned', () => {
    const paste = { label: 'Paste', action: () => undefined };
    showContextMenu(0, 0, [...createMenuEntries(editor, null), paste]);
    const items = [...document.querySelectorAll('.menu-item')];
    expect(items.every((item) => item.querySelector('.menu-icon'))).toBe(true);
    expect(items[1]?.querySelector('.menu-icon svg')).not.toBeNull();
    expect(items.at(-1)?.querySelector('.menu-icon svg')).toBeNull();
    closeContextMenu();
  });
});
