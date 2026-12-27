// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeContextMenu } from './context-menu';
import { defaultTree, group, movePanel, split } from './dock-tree';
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

it('opens the Game for as long as it plays, and then goes back to what it covered', () => {
  let goBack = layout.showForNow('game');
  expect(areas()).toEqual(['Hierarchy', 'Scene+Game', 'Project', 'Inspector']);
  expect(inFront()).toContain('game');
  goBack();
  expect(inFront()).toContain('scene');

  goBack = layout.showForNow('game');
  layout.show('scene');
  goBack();
  expect(inFront()).toContain('scene');
  layout.show('game');
  layout.showForNow('game')();
  expect(inFront()).toContain('game'); // it was there before
});

it('tells when a tab is closed, but not when it is moved', () => {
  const closed = vi.fn();
  layout.onClose('game', closed);
  layout.show('game');
  layout.reset();
  expect(closed).toHaveBeenCalledTimes(1);
  layout.show('game');
  layout.show('scene');
  layout.show('console');
  expect(closed).toHaveBeenCalledTimes(1);
  layout.close('game');
  expect(closed).toHaveBeenCalledTimes(2);
});

it('opens AI Code beside the Inspector, so the scene stays in sight', () => {
  layout.show('claude');
  expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector+AI Code']);
  layout.close('claude');
  layout.close('inspector');
  layout.show('claude');
  expect(areas()).toEqual(['Hierarchy', 'Scene+AI Code', 'Project']);
});

it('keeps the place of a panel of a package that is not there yet', () => {
  const group = (size: number, ...tabs: string[]): object => {
    return { kind: 'group', tabs, active: tabs.at(-1), size };
  };
  const children = [group(800, 'scene'), group(200, 'project', 'package:easel-net/server')];
  localStorage.setItem(LAYOUT_KEY, JSON.stringify({ kind: 'split', axis: 'y', children, size: 0 }));
  create();
  expect(areas()).toEqual(['Scene', 'Project']);
  const panel = { title: 'Server Console', beside: 'console', opens: false } as const;
  layout.addPackagePanel('package:easel-net/server', panel);
  expect(areas()).toEqual(['Scene', 'Project+Server Console']);
  expect(inFront()).toContain('package:easel-net/server');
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

  it('finds the panel by the point that the running game tells', () => {
    hover('.scene-view');
    document.elementFromPoint = (x) => document.querySelector(x === 1 ? '.game-view' : 'body');
    layout.show('game');
    layout.show('scene');
    expect(layout.toggleFullscreen({ x: 1, y: 1 })).toBe(true);
    expect(filling()).toBe('game');
    layout.toggleFullscreen({ x: 1, y: 1 });
    expect(filling()).toBeNull();
    // Away from all panels, it is the game's own panel.
    layout.toggleFullscreen({ x: 2, y: 2 });
    expect(filling()).toBe('game');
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

describe('panels of packages', () => {
  const MAPS = 'package:maps/library';
  const addMaps = (opens = true) =>
    layout.addPackagePanel(MAPS, { title: 'Maps', beside: 'inspector', opens });

  it('opens a panel the first time, and later only if the user left it open', () => {
    const body = addMaps();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector+Maps']);
    expect(layout.isActive(MAPS)).toBe(true);
    expect(body.closest('.panel')!.classList.contains('active')).toBe(true);
    layout.close(MAPS);
    layout.removePackagePanel(MAPS);
    create();
    addMaps();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
    layout.show(MAPS);
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector+Maps']);
  });

  it('keeps the place of a panel while its package is not there', () => {
    addMaps();
    create();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
    expect(layout.isActive('inspector')).toBe(true);
    tab('inspector').click();
    addMaps();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector+Maps']);
    expect(layout.isActive('inspector')).toBe(true);
    layout.removePackagePanel(MAPS);
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
  });

  it('leaves no empty area and no bar beside it when a package goes', () => {
    const tree = movePanel(movePanel(defaultTree(), MAPS, IN_TABS), MAPS, ALONG_LEFT);
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(tree));
    create();
    const bars = document.querySelectorAll('.splitter').length;
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
    addMaps();
    expect(areas()).toEqual(['Maps', 'Hierarchy', 'Scene', 'Project', 'Inspector']);
    expect(document.querySelectorAll('.splitter')).toHaveLength(bars + 1);
    layout.removePackagePanel(MAPS);
    expect(document.querySelectorAll('.splitter')).toHaveLength(bars);
  });

  it('keeps the proportion of a panel in the middle while its package is not there', () => {
    const row = [
      group(200, 'hierarchy'),
      group(500, 'scene'),
      group(500, MAPS),
      group(300, 'inspector'),
    ];
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(split('x', 0, ...row)));
    create();
    // jsdom has no layout. Without Maps, the Scene has its room and that of a bar too.
    const widths: Record<string, number> = { Hierarchy: 200, Scene: 1003, Inspector: 300 };
    const measured = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get');
    measured.mockImplementation(function (this: HTMLElement) {
      return widths[this.querySelector('.panel-tab')?.textContent ?? ''] ?? 0;
    });
    addMaps();
    measured.mockRestore();
    const flexes = [...document.querySelectorAll<HTMLElement>('.dock-group')].map(
      (area) => area.style.flex,
    );
    expect(flexes).toEqual(['0 1 200px', '1003 1 0px', '1003 1 0px', '0 1 300px']);
  });

  it('always shows something', () => {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(group(1, MAPS)));
    create();
    expect(areas()).toEqual(['Hierarchy', 'Scene', 'Project', 'Inspector']);
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(group(1, MAPS, 'scene')));
    create();
    layout.close('scene');
    expect(areas()).toEqual(['Scene']);
  });

  it('gives the window back when a panel that fills it goes', () => {
    addMaps();
    document.elementFromPoint = () => document.querySelector('.package-panel');
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 5, clientY: 5 }));
    layout.toggleFullscreen();
    expect(layout.fullscreen).toBe(MAPS);
    layout.removePackagePanel(MAPS);
    expect(layout.fullscreen).toBeNull();
  });
});

const IN_TABS = { kind: 'tab', beside: 'inspector', index: 1 } as const;
const ALONG_LEFT = { kind: 'split', beside: null, side: 'left', extent: 1000 } as const;
