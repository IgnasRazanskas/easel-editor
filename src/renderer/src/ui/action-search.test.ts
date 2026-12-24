import { describe, expect, it } from 'vitest';
import { searchActions } from './action-search';
import type { Action } from './actions';

const action = (where: string, about = '', disabled = false): Action => {
  const path = where.split(' › ');
  return { label: path.pop()!, path, about, disabled, run: () => undefined };
};

const ACTIONS = [
  action('File › New Scene'),
  action('File › Save'),
  action('File › Save As…'),
  action('File › New Project…'),
  action('File › Build Game…'),
  action('File › Settings…'),
  action('Edit › Duplicate'),
  action('Edit › Delete'),
  action('Edit › Play in New Window'),
  action('GameObject › Create Empty'),
  action('GameObject › 3D Object › Cube'),
  action('GameObject › 3D Object › Capsule'),
  action('GameObject › Light › Point Light'),
  action('GameObject › Light › Spot Light'),
  action('GameObject › Transform › Reset Transform', '', true),
  action('View › Console'),
  action('View › AI Code'),
  action('Toolbar › Tools › Rotate'),
  action('Toolbar › Snap', 'Click to snap to Increment, or hold Ctrl while dragging'),
  action('Scene › Draw mode › Wireframe', 'Wireframe: draw only the edges of meshes'),
  action('Scene › Gizmo options › Camera Icons'),
  action('Inspector › Camera › Remove Component'),
  action('Inspector › Light › Remove Component'),
];

const find = (search: string): string[] => searchActions(ACTIONS, search).map((a) => a.label);

describe('searchActions', () => {
  it('lists everything in its order without a search', () => {
    expect(searchActions(ACTIONS, '  ')).toEqual(ACTIONS);
  });

  it.each([
    ['cube', 'Cube'],
    ['SAVE', 'Save'],
    ['save as', 'Save As…'],
    ['sav', 'Save'],
    ['light point', 'Point Light'],
    ['new proj', 'New Project…'],
    ['edges', 'Wireframe'],
    ['reset', 'Reset Transform'],
  ])('finds "%s"', (search, label) => {
    expect(find(search)[0]).toBe(label);
  });

  it.each([
    ['duplciate', 'Duplicate'],
    ['consle', 'Console'],
    ['wirefarme', 'Wireframe'],
    ['wirefa', 'Wireframe'],
    ['rotaet', 'Rotate'],
    ['np', 'New Project…'],
    ['dlt', 'Delete'],
  ])('guesses what "%s" means', (search, label) => {
    expect(find(search)[0]).toBe(label);
  });

  it.each([
    ['preferences', 'Settings…'],
    ['run', 'Play in New Window'],
    ['export', 'Build Game…'],
    ['claude', 'AI Code'],
  ])('knows "%s" as another word for it', (search, label) => {
    expect(find(search)[0]).toBe(label);
  });

  it('uses where an action is to choose between those with the same name', () => {
    const [first] = searchActions(ACTIONS, 'remove light');
    expect(first?.path).toEqual(['Inspector', 'Light']);
  });

  it('leaves out words that fit nothing, unless none fits', () => {
    expect(find('the console please')[0]).toBe('Console');
    expect(find('qqqq')).toEqual([]);
    expect(find('…')).toEqual([]);
  });

  it('prefers what was used lately and what can be done', () => {
    const [spot] = searchActions(ACTIONS, 'light', (a) => a.label === 'Spot Light');
    expect(spot?.label).toBe('Spot Light');
    const same = [action('A › Paste', '', true), action('B › Paste')];
    expect(searchActions(same, 'paste')[0]?.path).toEqual(['B']);
  });
});
