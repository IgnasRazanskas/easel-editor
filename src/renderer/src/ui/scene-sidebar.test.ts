// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from './dom';
import { DEFAULT_SIDEBAR, SceneSidebar, type SidebarView } from './scene-sidebar';

describe('SceneSidebar', () => {
  let view: HTMLElement;
  let onChange: ReturnType<typeof vi.fn<(view: SidebarView) => void>>;
  let sidebar: SceneSidebar;
  const element = (): HTMLElement => document.querySelector<HTMLElement>('.scene-sidebar')!;
  const handle = (): HTMLElement => document.querySelector<HTMLElement>('.scene-sidebar-handle')!;

  beforeEach(() => {
    view = h('div', { class: 'scene-view' });
    document.body.replaceChildren(h('div', {}, view));
    onChange = vi.fn();
    sidebar = new SceneSidebar(view, onChange);
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('is only there while a package adds a section, and makes room for itself', () => {
    expect(handle().hidden).toBe(true);
    expect(sidebar.toggle()).toBe(false);
    const section = sidebar.addSection('maps/blocks', 'Blocks', true);
    expect(element().hidden).toBe(false);
    expect(view.style.right).toBe('260px');
    section.remove();
    expect(element().hidden).toBe(true);
    expect(handle().hidden).toBe(true);
    expect(view.style.right).toBe('');
  });

  it('opens and closes with the arrow at its edge, and tells that', () => {
    sidebar.addSection('maps/blocks', 'Blocks', true);
    handle().click();
    expect(element().hidden).toBe(true);
    expect(view.style.right).toBe('');
    expect(handle().getAttribute('aria-expanded')).toBe('false');
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SIDEBAR, open: false });
    expect(sidebar.toggle()).toBe(true);
    expect(element().hidden).toBe(false);
  });

  it('remembers which sections are folded, also for those that are added later', () => {
    sidebar.restore({ open: true, width: 300, sections: { 'maps/blocks': false } });
    const blocks = sidebar.addSection('maps/blocks', 'Blocks', true);
    const cuts = sidebar.addSection('maps/cuts', 'Cuts', false);
    const isFolded = ({ body }: { body: HTMLElement }): boolean =>
      body.parentElement!.classList.contains('collapsed');
    expect([isFolded(blocks), isFolded(cuts)]).toEqual([true, true]);
    cuts.show();
    expect(isFolded(cuts)).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith({
      open: true,
      width: 300,
      sections: { 'maps/blocks': false, 'maps/cuts': true },
    });
  });

  it('gets wider and narrower by its edge, within limits', () => {
    sidebar.addSection('maps/blocks', 'Blocks', true);
    const edge = document.querySelector('.scene-sidebar-edge')!;
    const send = (target: EventTarget, type: string, clientX: number): boolean =>
      target.dispatchEvent(new MouseEvent(type, { clientX, button: 0, bubbles: true }));
    send(edge, 'pointerdown', 500);
    send(document, 'pointermove', 440);
    expect(view.style.right).toBe('320px');
    send(document, 'pointermove', 900);
    expect(view.style.right).toBe('160px');
    expect(onChange).not.toHaveBeenCalled();
    send(document, 'pointerup', 900);
    expect(onChange).toHaveBeenCalledWith({ ...DEFAULT_SIDEBAR, width: 160 });
  });
});
