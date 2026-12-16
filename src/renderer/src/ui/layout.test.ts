// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { defaultTree, movePanel } from './dock-tree';
import { createLayout, LAYOUT_KEY, type Layout } from './layout';

let layout: Layout;

beforeEach(() => {
  localStorage.clear();
  create();
});

function create(): void {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  layout = createLayout(root);
}

const tab = (panel: string) =>
  document.querySelector<HTMLElement>(`.panel-tab[data-panel="${panel}"]`)!;
const areas = () =>
  [...document.querySelectorAll('.dock-group')].map((area) =>
    [...area.querySelectorAll('.panel-tab')].map((t) => t.textContent).join('+'),
  );
const inFront = () =>
  [...document.querySelectorAll<HTMLElement>('.panel.active')].map((p) => p.dataset['panel']);

/** Saves an arrangement with the Inspector in the tabs of the Hierarchy, and starts with that. */
function shareArea(): void {
  const tree = movePanel(defaultTree(), 'inspector', {
    kind: 'tab',
    beside: 'hierarchy',
    index: 1,
  });
  localStorage.setItem(LAYOUT_KEY, JSON.stringify(tree));
  create();
}

it('starts with each panel in its own area', () => {
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
  expect(inFront()).toHaveLength(4);
});

it('brings back the saved arrangement and the tab that was open', () => {
  shareArea();
  expect(areas()).toEqual(['Hierarchy+Inspector', 'Scene', 'Project']);
  expect(inFront()).toEqual(['inspector', 'scene', 'project']);

  tab('hierarchy').click();
  expect(inFront()).toEqual(['hierarchy', 'scene', 'project']);
  expect(tab('hierarchy').getAttribute('aria-selected')).toBe('true');
  expect(tab('inspector').getAttribute('aria-selected')).toBe('false');
  create();
  expect(inFront()).toEqual(['hierarchy', 'scene', 'project']);
});

it('shows a panel that is behind another', () => {
  shareArea();
  layout.show('hierarchy');
  expect(inFront()).toContain('hierarchy');
  expect(inFront()).not.toContain('inspector');
});

it('can be reset, and ignores a saved arrangement that makes no sense', () => {
  shareArea();
  layout.reset();
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);

  localStorage.setItem(LAYOUT_KEY, '{"kind":"group","tabs":["scene"]}');
  create();
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
});
