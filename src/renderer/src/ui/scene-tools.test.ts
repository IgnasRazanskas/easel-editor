// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseShortcut } from '../../../shared/shortcuts';
import { Editor } from '../core/editor';
import { h } from './dom';
import { icon } from './icons';
import { SceneTools, type SceneTool } from './scene-tools';

function toolOf(id: string, log: string[], changes: Partial<SceneTool> = {}): SceneTool {
  const nothing = (): void => undefined;
  return {
    id,
    title: id,
    icon: icon('move'),
    hint: `How to use ${id}`,
    shortcut: '',
    keys: null,
    cursor: 'crosshair',
    activate: () => void log.push(`start ${id}`),
    deactivate: () => void log.push(`stop ${id}`),
    pointerDown: nothing,
    pointerMove: nothing,
    pointerUp: nothing,
    cancel: nothing,
    keyDown: () => false,
    wheel: () => false,
    draw: nothing,
    ...changes,
  };
}

describe('SceneTools', () => {
  let editor: Editor;
  let view: HTMLElement;
  let log: string[];
  let use: ReturnType<typeof vi.fn<(tool: SceneTool | null) => void>>;
  let tools: SceneTools;
  const button = (title: string): HTMLButtonElement =>
    view.querySelector<HTMLButtonElement>(`[aria-label="${title}"]`)!;
  const hint = (): HTMLElement => view.querySelector<HTMLElement>('.scene-tool-hint')!;

  beforeEach(() => {
    editor = new Editor();
    view = h('div');
    log = [];
    use = vi.fn();
    tools = new SceneTools(view, editor, use);
  });

  it('starts one tool at a time, which stops with a tool of Easel', () => {
    const block = toolOf('block', log);
    tools.add(block);
    tools.add(toolOf('cut', log));
    button('block').click();
    expect(use).toHaveBeenLastCalledWith(block);
    expect(button('block').getAttribute('aria-pressed')).toBe('true');
    button('cut').click();
    expect(button('block').getAttribute('aria-pressed')).toBe('false');
    editor.setTool('translate');
    expect(log).toEqual(['start block', 'stop block', 'start cut', 'stop cut']);
    expect(use).toHaveBeenLastCalledWith(null);
  });

  it('says how to use a tool only while the mouse is over its button', () => {
    const remove = tools.add(toolOf('block', log));
    expect(hint().hidden).toBe(true);
    button('block').dispatchEvent(new MouseEvent('mouseenter'));
    expect(hint().hidden).toBe(false);
    expect(hint().textContent).toBe('How to use block');
    button('block').click();
    button('block').dispatchEvent(new MouseEvent('mouseleave'));
    expect(editor.packageTool).toBe('block');
    expect(hint().hidden).toBe(true);
    button('block').dispatchEvent(new MouseEvent('mouseenter'));
    remove();
    expect(hint().hidden).toBe(true);
  });

  it('stops a tool that is taken away, or when another scene opens', () => {
    const remove = tools.add(toolOf('block', log));
    button('block').click();
    remove();
    expect(editor.packageTool).toBeNull();
    expect(button('block')).toBeNull();
    expect(view.querySelector<HTMLElement>('.scene-tools')!.hidden).toBe(true);
    tools.add(toolOf('cut', log));
    tools.toggle('cut');
    editor.newScene();
    expect(log).toEqual(['start block', 'stop block', 'start cut', 'stop cut']);
  });

  it('starts and stops a tool with its keys', () => {
    tools.add(toolOf('block', log, { shortcut: 'Shift+B', keys: parseShortcut('Shift+B') }));
    const press = (options: KeyboardEventInit): boolean =>
      tools.handleShortcut(new KeyboardEvent('keydown', { code: 'KeyB', ...options }));
    expect(press({})).toBe(false);
    expect(press({ shiftKey: true })).toBe(true);
    expect(press({ shiftKey: true, repeat: true })).toBe(true);
    expect(editor.packageTool).toBe('block');
    press({ shiftKey: true });
    expect(editor.packageTool).toBeNull();
    expect(button('block').title).toBe('block (Shift+B)');
  });
});
