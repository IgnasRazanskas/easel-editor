// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '../core/editor';
import { h } from './dom';
import { DEFAULT_SIDEBAR, SceneSidebar, type SidebarView } from './scene-sidebar';

describe('SceneSidebar', () => {
  let editor: Editor;
  let view: HTMLElement;
  let onChange: ReturnType<typeof vi.fn<(view: SidebarView) => void>>;
  let sidebar: SceneSidebar;
  const find = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!;
  const tabs = (): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>('.scene-sidebar-tab:not([hidden])'),
  ];
  const shown = (): string[] =>
    find('.scene-sidebar-panel').hidden
      ? []
      : [
          ...document.querySelectorAll(
            '.scene-sidebar-sections > :not([hidden]) > :not([hidden]) .component-title',
          ),
        ].map((title) => title.textContent);
  const covered = (): string => view.style.getPropertyValue('--scene-sidebar');
  const blocks = { title: 'Blocks', tab: 'Maps', view: 'scene', opens: true } as const;
  const trees = { title: 'Trees', tab: 'Forest', view: 'scene', opens: true } as const;

  beforeEach(() => {
    view = h('div', { class: 'scene-view' });
    document.body.replaceChildren(h('div', {}, view));
    onChange = vi.fn();
    editor = new Editor();
    sidebar = new SceneSidebar(view, editor, onChange);
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('is only there while a package adds a section, and starts with its tabs alone', () => {
    expect(find('.scene-sidebar').hidden).toBe(true);
    expect(sidebar.toggle()).toBe(false);
    const section = sidebar.addSection('maps/blocks', blocks);
    expect(find('.scene-sidebar').hidden).toBe(false);
    expect(shown()).toEqual([]);
    expect(covered()).toBe('28px');
    section.remove();
    expect(find('.scene-sidebar').hidden).toBe(true);
    expect(tabs()).toEqual([]);
    expect(covered()).toBe('0px');
  });

  it('shows the sections of the tab that is clicked, until it is clicked again', () => {
    sidebar.addSection('maps/blocks', blocks);
    sidebar.addSection('maps/cuts', { ...blocks, title: 'Cuts' });
    sidebar.addSection('forest/trees', trees);
    expect(tabs().map((tab) => tab.textContent)).toEqual(['Forest', 'Maps']);
    const [forest, maps] = tabs();
    maps!.click();
    expect(shown()).toEqual(['Blocks', 'Cuts']);
    expect(maps!.getAttribute('aria-expanded')).toBe('true');
    expect(covered()).toBe('292px');
    forest!.click();
    expect(shown()).toEqual(['Trees']);
    expect(maps!.getAttribute('aria-expanded')).toBe('false');
    forest!.click();
    expect(shown()).toEqual([]);
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SIDEBAR, open: false, tab: 'Forest' });
    // The key brings back the tab that was used last.
    expect(sidebar.toggle()).toBe(true);
    expect(shown()).toEqual(['Trees']);
  });

  it('keeps the tab for a package that starts again, and does not show another one', () => {
    sidebar.addSection('forest/trees', trees);
    const section = sidebar.addSection('maps/blocks', blocks);
    section.show();
    expect(shown()).toEqual(['Blocks']);
    section.remove();
    expect(shown()).toEqual([]);
    sidebar.addSection('maps/blocks', blocks);
    expect(shown()).toEqual(['Blocks']);
  });

  it('remembers which sections are folded, also for those that are added later', () => {
    sidebar.restore({ open: true, tab: 'Maps', width: 300, sections: { 'maps/blocks': false } });
    const first = sidebar.addSection('maps/blocks', blocks);
    const cuts = sidebar.addSection('maps/cuts', { ...blocks, title: 'Cuts', opens: false });
    const isFolded = ({ body }: { body: HTMLElement }): boolean =>
      body.parentElement!.classList.contains('collapsed');
    expect([isFolded(first), isFolded(cuts)]).toEqual([true, true]);
    cuts.show();
    expect(isFolded(cuts)).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith({
      open: true,
      tab: 'Maps',
      width: 300,
      sections: { 'maps/blocks': false, 'maps/cuts': true },
    });
  });

  it('has only the sections for what the view shows, the scene or UI', () => {
    const block = sidebar.addSection('maps/blocks', blocks);
    block.show();
    editor.setUiView(true);
    expect(find('.scene-sidebar').hidden).toBe(true);
    expect(covered()).toBe('0px');
    expect(sidebar.toggle()).toBe(false);
    editor.setUiView(false);
    expect(shown()).toEqual(['Blocks']);

    sidebar.addSection('maps/notes', { ...blocks, title: 'Notes', view: 'both' });
    const themes = sidebar.addSection('ui/themes', { ...trees, title: 'Themes', view: 'ui' });
    expect(tabs().map((tab) => tab.textContent)).toEqual(['Maps']);
    expect(shown()).toEqual(['Blocks', 'Notes']);
    editor.setUiView(true);
    expect(tabs().map((tab) => tab.textContent)).toEqual(['Forest', 'Maps']);
    expect(shown()).toEqual(['Notes']);

    // One that is to be seen brings its view.
    block.show();
    expect([editor.uiView, shown()]).toEqual([false, ['Blocks', 'Notes']]);
    themes.show();
    expect([editor.uiView, shown()]).toEqual([true, ['Themes']]);
  });

  it('gets wider and narrower by its edge, within limits', () => {
    sidebar.addSection('maps/blocks', blocks).show();
    onChange.mockClear();
    const panel = find('.scene-sidebar-panel');
    const send = (target: EventTarget, type: string, clientX: number): boolean =>
      target.dispatchEvent(new MouseEvent(type, { clientX, button: 0, bubbles: true }));
    send(find('.scene-sidebar-edge'), 'pointerdown', 500);
    send(document, 'pointermove', 440);
    expect(panel.style.width).toBe('320px');
    send(document, 'pointermove', 900);
    expect(panel.style.width).toBe('160px');
    expect(onChange).not.toHaveBeenCalled();
    send(document, 'pointerup', 900);
    expect(onChange).toHaveBeenCalledWith({
      ...DEFAULT_SIDEBAR,
      open: true,
      tab: 'Maps',
      width: 160,
    });
  });
});
