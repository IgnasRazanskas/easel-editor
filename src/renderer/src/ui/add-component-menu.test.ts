// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scriptFolders, showAddComponentMenu, type AddItem } from './add-component-menu';
import { closeContextMenu } from './context-menu';
import { listLevel, searchItems } from './search-menu';
import { listComponentDefinitions } from '../core/components/registry';
import { icon } from './icons';

const action = vi.fn();
const component = (label: string): AddItem => ({ label, folders: [], kind: 'component', action });
const script = (label: string, ...folders: string[]): AddItem => ({
  label,
  folders: ['Scripts', ...folders],
  kind: 'script',
  action,
});

const items = [
  component('Mesh Renderer'),
  component('Camera'),
  script('Spin'),
  script('Zombie', 'ai'),
  script('Boss', 'ai', 'bosses'),
  script('Door', 'level'),
];

describe('the folders of the Add Component menu', () => {
  it('start with the components and the folder for scripts', () => {
    const { folders, items: here } = listLevel(items, []);
    expect(folders).toEqual(['Scripts']);
    expect(here.map((i) => i.label)).toEqual(['Camera', 'Mesh Renderer']);
  });

  it('list the folders and scripts that are in a folder', () => {
    const scripts = listLevel(items, ['Scripts']);
    expect(scripts.folders).toEqual(['ai', 'level']);
    expect(scripts.items.map((i) => i.label)).toEqual(['Spin']);
    const ai = listLevel(items, ['Scripts', 'ai']);
    expect(ai.folders).toEqual(['bosses']);
    expect(ai.items.map((i) => i.label)).toEqual(['Zombie']);
  });

  it('have the folders of the files of scripts', () => {
    expect(scriptFolders('src/scripts/spin.mjs')).toEqual(['Scripts']);
    expect(scriptFolders('src/scripts/ai/bosses/boss.mjs')).toEqual(['Scripts', 'ai', 'bosses']);
    // Elsewhere in the project, the Project panel lists them in the scripts folder as well.
    expect(scriptFolders('src/player.mjs')).toEqual(['Scripts']);
    expect(scriptFolders('public/enemies/old.js')).toEqual(['Scripts']);
  });

  it('are searched all at once, by the words in the names of items and folders', () => {
    expect(searchItems(items, 'o').map((i) => i.label)).toEqual(['Boss', 'Door', 'Zombie']);
    expect(searchItems(items, 'AI zom').map((i) => i.label)).toEqual(['Zombie']);
    expect(searchItems(items, 'ai').map((i) => i.label)).toEqual(['Boss', 'Zombie']);
    expect(searchItems(items, 'nothing like it')).toEqual([]);
  });
});

describe('the Add Component menu', () => {
  const search = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.add-search')!;
  const rows = (): (string | null)[] =>
    [...document.querySelectorAll('.add-row .add-label')].map((e) => e.textContent);
  const row = (label: string): HTMLElement =>
    [...document.querySelectorAll<HTMLElement>('.add-row')].find(
      (r) => r.querySelector('.add-label')?.textContent === label,
    )!;
  const back = (): HTMLElement => document.querySelector<HTMLElement>('.add-back')!;
  const type = (text: string): void => {
    search().value = text;
    search().dispatchEvent(new Event('input'));
  };
  const press = (key: string): void => {
    search().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  };

  beforeEach(() => {
    closeContextMenu();
    document.body.replaceChildren();
    action.mockClear();
    showAddComponentMenu(10, 10, items);
  });

  it('has the search field ready to type in', () => {
    expect(document.activeElement).toBe(search());
  });

  it('does not list every script, but a folder for them', () => {
    expect(rows()).toEqual(['Rendering', 'Scripts']);
    expect(back().hidden).toBe(true);
  });

  it('has the built-in components in groups, with the icons of the Hierarchy', () => {
    const iconOf = (label: string): string => row(label).querySelector('svg')!.outerHTML;
    row('Rendering').click();
    expect(rows()).toEqual(['Camera', 'Mesh Renderer']);
    expect(iconOf('Camera')).toBe(icon('camera').outerHTML);
    expect(iconOf('Mesh Renderer')).toBe(icon('gameObject').outerHTML);
    type('rendering cam');
    expect(rows()).toEqual(['Camera']);
    expect(iconOf('Camera')).toBe(icon('camera').outerHTML);
  });

  it('puts every component that can be added in a group', () => {
    const all = listComponentDefinitions()
      .filter((d) => d.addable)
      .map((d) => component(d.displayName));
    closeContextMenu();
    showAddComponentMenu(10, 10, all);
    expect(rows()).toEqual(['Animation', 'Audio', 'Network', 'Physics', 'Rendering', 'UI']);
    const inside = (group: string): (string | null)[] => {
      row(group).click();
      const labels = rows();
      back().click();
      return labels;
    };
    expect(inside('Animation')).toEqual(['Anim']);
    expect(inside('UI')).toEqual(['Button', 'Element', 'Layout Group', 'Screen', 'Scroll View']);
    expect(inside('Audio')).toEqual(['Audio Listener', 'Sound']);
    expect(inside('Network')).toEqual(['Network Object']);
    expect(inside('Physics')).toEqual(['Character Controller', 'Collider', 'Joint', 'Rigidbody']);
    expect(inside('Rendering')).toEqual([
      'Camera',
      'GSplat',
      'Light',
      'Mesh Renderer',
      'Particle System',
      'Sprite',
    ]);
  });

  it('opens folders, one inside the other, and goes back', () => {
    row('Scripts').click();
    expect(rows()).toEqual(['ai', 'level', 'Spin']);
    expect(back().hidden).toBe(false);
    expect(back().textContent).toContain('Scripts');
    row('ai').click();
    expect(rows()).toEqual(['bosses', 'Zombie']);
    expect(back().textContent).toContain('Scripts / ai');
    back().click();
    expect(rows()).toEqual(['ai', 'level', 'Spin']);
    back().click();
    expect(rows()).toEqual(['Rendering', 'Scripts']);
  });

  it('adds what is clicked, and closes', () => {
    row('Scripts').click();
    row('Spin').click();
    expect(action).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.add-popup')).toBeNull();
  });

  it('searches in all folders, and shows where the results are', () => {
    type('boss');
    expect(rows()).toEqual(['Boss']);
    expect(document.querySelector('.add-detail')?.textContent).toBe('Scripts / ai / bosses');
    expect(back().hidden).toBe(true);
    type('zzz');
    expect(document.querySelector('.add-empty')?.textContent).toBe('Nothing found');
    type('');
    expect(rows()).toEqual(['Rendering', 'Scripts']);
  });

  it('can be used with the keyboard', () => {
    press('ArrowRight'); // the first row is a folder
    expect(rows()).toEqual(['Camera', 'Mesh Renderer']);
    press('ArrowLeft');
    expect(rows()).toEqual(['Rendering', 'Scripts']);
    press('ArrowRight');
    press('Enter');
    expect(action).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.add-popup')).toBeNull();
  });

  it('starts at the top of the results after each change of the search', () => {
    const active = (): string | null | undefined =>
      document.querySelector('.add-row.active .add-label')?.textContent;
    type('o');
    press('ArrowDown');
    expect(active()).toBe('Door');
    type('b');
    expect(rows()).toEqual(['Boss', 'Zombie']);
    expect(active()).toBe('Boss');
    type('zo');
    press('Enter');
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('closes with Escape', () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(document.querySelector('.add-popup')).toBeNull();
  });
});
