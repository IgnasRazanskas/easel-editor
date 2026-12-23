// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeContextMenu } from './context-menu';
import { defaultTree, group, movePanel } from './dock-tree';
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

it('tells when a panel comes to the front or is opened again', () => {
  shareArea();
  const shown = vi.fn();
  layout.onShow('hierarchy', shown);
  layout.show('hierarchy');
  layout.show('hierarchy');
  expect(shown).toHaveBeenCalledTimes(1);
  layout.close('hierarchy');
  layout.show('hierarchy');
  expect(shown).toHaveBeenCalledTimes(2);
});

it('opens Claude beside the Inspector, so the scene stays in sight', () => {
  layout.show('claude');
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector+Claude Code']);
  layout.close('claude');
  layout.close('inspector');
  layout.show('claude');
  expect(areas()).toEqual(['Hierarchy', 'Scene+Claude Code', 'Project']);
});

it('opens the server console beside the Project panel, and remembers it', () => {
  layout.show('serverConsole');
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project+Server Console', 'Inspector']);
  create();
  expect(inFront()).toContain('serverConsole');
});

it('opens the console beside the Project panel, above the status bar', () => {
  layout.show('console');
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project+Console', 'Inspector']);
  expect(document.querySelector('.editor-layout')!.lastElementChild).toBe(layout.statusBar);
});

describe('tab menus', () => {
  afterEach(closeContextMenu);

  function rightClick(element: Element): void {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  }

  function item(label: string): HTMLElement | undefined {
    return [...document.querySelectorAll<HTMLElement>('.menu-item')].find(
      (entry) => entry.querySelector('.menu-label')?.textContent === label,
    );
  }

  it('closes the clicked background tab and remembers the remaining tabs', () => {
    shareArea();
    rightClick(tab('hierarchy'));
    expect(inFront()).toContain('inspector');
    item('Close Tab')!.click();
    expect(document.activeElement).toBe(tab('inspector'));
    create();
    expect(areas()).toEqual(['Inspector', 'Scene', 'Project']);
    layout.show('hierarchy');
    expect(areas()).toEqual(['Inspector', 'Scene+Hierarchy', 'Project']);
    expect(inFront()).toContain('hierarchy');
  });

  it('adds only closed panels, also from the empty strip', () => {
    const inspector = document.querySelector('.panel[data-panel="inspector"]');
    rightClick(tab('hierarchy'));
    item('Add Tab')!.dispatchEvent(new Event('pointerenter'));
    expect(item('Hierarchy')!.classList.contains('disabled')).toBe(true);
    // Open in another area.
    expect(item('Inspector')!.classList.contains('disabled')).toBe(true);
    item('Inspector')!.click();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
    closeContextMenu();

    layout.close('inspector');
    rightClick(tab('hierarchy'));
    item('Add Tab')!.dispatchEvent(new Event('pointerenter'));
    item('Inspector')!.click();
    expect(areas()).toEqual(['Hierarchy+Inspector', 'Scene', 'Project']);
    expect(document.activeElement).toBe(tab('inspector'));
    rightClick(tab('inspector'));
    item('Close Tab')!.click();
    expect(inFront()).toContain('hierarchy');

    rightClick(tab('project').parentElement!);
    expect(item('Close Tab')).toBeUndefined();
    item('Add Tab')!.dispatchEvent(new Event('pointerenter'));
    item('Inspector')!.click();
    expect(document.querySelector('.panel[data-panel="inspector"]')).toBe(inspector);
    create();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project+Inspector']);
    expect(inFront()).toEqual(['hierarchy', 'scene', 'inspector']);
  });

  it('keeps the last tab and can show a closed panel without the Scene', () => {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(group(0, 'project')));
    create();
    rightClick(tab('project'));
    expect(item('Close Tab')!.classList.contains('disabled')).toBe(true);
    item('Close Tab')!.click();
    closeContextMenu();
    expect(areas()).toEqual(['Project']);
    layout.show('hierarchy');
    expect(areas()).toEqual(['Project+Hierarchy']);
    layout.reset();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
  });
});

it('can be reset, and ignores a saved arrangement that makes no sense', () => {
  shareArea();
  layout.reset();
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);

  localStorage.setItem(LAYOUT_KEY, '{"kind":"group","tabs":["scene"]}');
  create();
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
});

describe('fullscreen', () => {
  const filling = () =>
    document.querySelector<HTMLElement>('.panel.fullscreen')?.dataset['panel'] ?? null;

  /** Puts the mouse over an element. jsdom has no layout to find it with. */
  function hover(selector: string): void {
    document.elementFromPoint = () => document.querySelector(selector);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 5, clientY: 5 }));
  }

  function releaseSpaceAfter(ms: number): void {
    vi.advanceTimersByTime(ms);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
  }

  beforeEach(() => void vi.useFakeTimers({ toFake: ['performance'] }));
  afterEach(() => void vi.useRealTimers());

  it('fills the window with the panel under the mouse until it is toggled again', () => {
    hover('.scene-view');
    expect(layout.toggleFullscreen()).toBe(true);
    expect(filling()).toBe('scene');
    expect(layout.fullscreen).toBe('scene');
    releaseSpaceAfter(100);
    expect(filling()).toBe('scene');

    hover('body');
    expect(layout.toggleFullscreen()).toBe(true);
    expect(filling()).toBeNull();
    expect(layout.toggleFullscreen()).toBe(false);
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
  });

  it('ends when Space is released after holding it', () => {
    hover('.scene-view');
    layout.toggleFullscreen();
    releaseSpaceAfter(800);
    expect(filling()).toBeNull();
  });

  it('brings the panel of a tab to the front', () => {
    shareArea();
    hover('.panel-tab[data-panel="hierarchy"]');
    layout.toggleFullscreen();
    expect(filling()).toBe('hierarchy');
    expect(inFront()).toContain('hierarchy');
  });

  it('ends when another panel is needed, or the layout is reset', () => {
    hover('.scene-view');
    layout.toggleFullscreen();
    layout.show('scene');
    expect(filling()).toBe('scene');
    layout.show('hierarchy');
    expect(filling()).toBeNull();
    layout.toggleFullscreen();
    layout.reset();
    expect(filling()).toBeNull();
  });
});
